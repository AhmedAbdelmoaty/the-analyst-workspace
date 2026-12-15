import type { InsightProvider, StructuredInsightRequest } from "./types";
import { AiServiceError } from "./errors";

const URL = "https://api.groq.com/openai/v1/chat/completions";
const TIMEOUT_MS = 20_000;
const MAX_REQUEST_BYTES = 32_768;
const MAX_RESPONSE_BYTES = 65_536;

function tokenLimit(): number {
  // Worker secrets are injected at request time, not module initialization.
  const value = Number(process.env["GROQ_MAX_OUTPUT_TOKENS"]);
  // The analytical plan's strict schema needs room for JSON plus model reasoning.
  return Number.isInteger(value) && value >= 64 && value <= 4096 ? value : 3072;
}

function retryAfterMs(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds * 1000);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : undefined;
}

async function readBounded(response: Response): Promise<string> {
  const length = response.headers.get("content-length");
  if (length && Number(length) > MAX_RESPONSE_BYTES) throw new AiServiceError("invalid_response");
  if (!response.body) throw new AiServiceError("invalid_response");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new AiServiceError("invalid_response");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function classify(response: Response): AiServiceError {
  if (response.status === 401 || response.status === 403)
    return new AiServiceError("invalid_credentials");
  if (response.status === 429) {
    if (response.headers.get("x-ratelimit-remaining-requests") === "0") {
      return new AiServiceError("quota_exhausted");
    }
    const retryMs = retryAfterMs(response.headers.get("retry-after"));
    return new AiServiceError(
      "rate_limited",
      retryMs === undefined ? undefined : Math.ceil(retryMs / 1000),
    );
  }
  if (response.status >= 400 && response.status < 500) return new AiServiceError("invalid_request");
  return new AiServiceError("provider_error");
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new AiServiceError("timeout"));
    const onAbort = () => {
      clearTimeout(timer);
      reject(new AiServiceError("timeout"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export class GroqInsightProvider<
  TResults = unknown,
  TInsights = unknown,
> implements InsightProvider<TResults, TInsights> {
  readonly id = "groq" as const;

  async generateInsights(
    request: StructuredInsightRequest<TResults, TInsights>,
  ): Promise<TInsights> {
    const key = process.env["GROQ_API_KEY"];
    if (!key || key === "your_groq_api_key_here") throw new AiServiceError("missing_config");
    const body = JSON.stringify({
      model: request.schemaName === "cleaning_plan" ? "openai/gpt-oss-120b" : process.env["GROQ_MODEL"] || "openai/gpt-oss-120b",
      messages: [
        { role: "system", content: request.instructions },
        {
          role: "user",
          content: JSON.stringify({ language: request.language, results: request.results }),
        },
      ],
      reasoning_effort: request.reasoningEffort ?? "medium",
      include_reasoning: false,
      max_completion_tokens: tokenLimit(),
      response_format: {
        type: "json_schema",
        json_schema: { name: request.schemaName, strict: true, schema: request.jsonSchema },
      },
    });
    const requestBytes = new TextEncoder().encode(body).byteLength;
    if (requestBytes > MAX_REQUEST_BYTES) {
      if (request.schemaName === "cleaning_plan") console.warn("cleaner_groq_preflight", request.diagnosticId ?? "standalone", "request_too_large", requestBytes);
      throw new AiServiceError("invalid_request");
    }

    const controller = new AbortController();
    const deadline = Date.now() + TIMEOUT_MS;
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    const onCallerAbort = () => controller.abort();
    request.signal?.addEventListener("abort", onCallerAbort, { once: true });
    if (request.signal?.aborted) controller.abort();
    try {
      for (let attempt = 0; attempt < (request.maxAttempts ?? 2); attempt++) {
        let response: Response;
        const started = Date.now();
        try {
          if (request.schemaName === "cleaning_plan") console.info("cleaner_groq_request", request.diagnosticId ?? "standalone", request.requestIndex ?? 1, attempt + 1);
          response = await fetch(URL, {
            method: "POST",
            headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
            body,
            signal: controller.signal,
          });
        } catch {
          if (request.schemaName === "cleaning_plan") console.warn("cleaner_groq_transport_failure", request.diagnosticId ?? "standalone", Date.now() - started);
          if (controller.signal.aborted) throw new AiServiceError("timeout");
          if (attempt === 0 && (request.maxAttempts ?? 2) > 1 && Date.now() + 250 < deadline) {
            await pause(250, controller.signal);
            continue;
          }
          throw new AiServiceError("network_error");
        }
        if (request.schemaName === "cleaning_plan") console.info("cleaner_groq_http", request.diagnosticId ?? "standalone", request.requestIndex ?? 1, response.status, Date.now() - started);
        if (!response.ok) {
          if (request.schemaName === "cleaning_plan" && response.status >= 400 && response.status < 500) {
            const message = (await response.clone().text().catch(() => "")).slice(0, 4096).toLowerCase();
            const reason = response.status === 429 ? "rate_or_quota" :
              /json.schema|structured.output|schema.validation|schema/.test(message) ? "schema" :
              /token|context.length|too.long/.test(message) ? "token_limit" :
              /model/.test(message) ? "model" :
              /rate.limit|quota/.test(message) ? "rate_or_quota" : "other_client_error";
            console.warn("cleaner_groq_rejection", request.diagnosticId ?? "standalone", response.status, reason);
          }
          const error = classify(response);
          const retryMs =
            error.code === "rate_limited"
              ? retryAfterMs(response.headers.get("retry-after"))
              : error.code === "provider_error"
                ? 250
                : undefined;
          if (attempt === 0 && (request.maxAttempts ?? 2) > 1 && retryMs !== undefined && retryMs < deadline - Date.now()) {
            await response.body?.cancel().catch(() => undefined);
            await pause(retryMs, controller.signal);
            continue;
          }
          throw error;
        }
        let content: unknown;
        let phase = "response_body";
        let finishReason = "unknown";
        try {
          const payload = JSON.parse(await readBounded(response));
          finishReason = String(payload?.choices?.[0]?.finish_reason ?? "unknown").slice(0, 24);
          if (request.schemaName === "cleaning_plan") console.info("cleaner_groq_completion", request.diagnosticId ?? "standalone", request.requestIndex ?? 1, finishReason, Number(payload?.usage?.prompt_tokens ?? 0), Number(payload?.usage?.completion_tokens ?? 0));
          phase = "response_content";
          content = payload?.choices?.[0]?.message?.content;
          if (typeof content !== "string") throw new Error();
          phase = "response_json";
          const parsed = JSON.parse(content);
          phase = "schema_validation";
          return request.validate(parsed);
        } catch {
          if (request.schemaName === "cleaning_plan") console.warn("cleaner_invalid_response", request.diagnosticId ?? "standalone", request.requestIndex ?? 1, phase, finishReason);
          if (controller.signal.aborted) throw new AiServiceError("timeout");
          throw new AiServiceError("invalid_response");
        }
      }
      throw new AiServiceError("provider_error");
    } finally {
      clearTimeout(timer);
      request.signal?.removeEventListener("abort", onCallerAbort);
    }
  }
}

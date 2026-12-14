import { afterEach, expect, it, vi } from "vitest";
import { GroqInsightProvider } from "@/services/ai/groq.server";

const originalKey = process.env["GROQ_API_KEY"];
afterEach(() => {
  vi.unstubAllGlobals();
  if (originalKey === undefined) delete process.env["GROQ_API_KEY"];
  else process.env["GROQ_API_KEY"] = originalKey;
});

const request = {
  language: "en" as const,
  results: { rows: 2 },
  instructions: "Return JSON",
  schemaName: "test_result",
  jsonSchema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false },
  validate: (value: unknown) => value as { ok: boolean },
};

it("does not retry invalid credentials or an exhausted request allowance", async () => {
  process.env["GROQ_API_KEY"] = "test-only";
  const fetchMock = vi.fn().mockResolvedValueOnce(new Response("", { status: 401 }))
    .mockResolvedValueOnce(new Response("", { status: 429, headers: { "x-ratelimit-remaining-requests": "0", "retry-after": "60" } }));
  vi.stubGlobal("fetch", fetchMock);
  const provider = new GroqInsightProvider();
  await expect(provider.generateInsights(request)).rejects.toMatchObject({ code: "invalid_credentials" });
  await expect(provider.generateInsights(request)).rejects.toMatchObject({ code: "quota_exhausted" });
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("uses at most one retry for a short transient provider error", async () => {
  process.env["GROQ_API_KEY"] = "test-only";
  const response = { choices: [{ message: { content: JSON.stringify({ ok: true }) } }] };
  const fetchMock = vi.fn().mockResolvedValueOnce(new Response("", { status: 503 }))
    .mockResolvedValueOnce(new Response(JSON.stringify(response), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  const result = await new GroqInsightProvider().generateInsights(request);
  expect(result).toEqual({ ok: true });
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("honors the cleaner's single-attempt budget", async () => {
  process.env["GROQ_API_KEY"] = "test-only";
  const fetchMock = vi.fn().mockResolvedValue(new Response("", { status: 503 }));
  vi.stubGlobal("fetch", fetchMock);
  await expect(new GroqInsightProvider().generateInsights({ ...request, maxAttempts: 1 })).rejects.toMatchObject({ code: "provider_error" });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

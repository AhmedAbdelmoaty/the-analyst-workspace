import type { Language } from "@/i18n/config";
import { translate, type TranslationKey } from "@/i18n/translations";

export type AiErrorCode =
  | "missing_config"
  | "invalid_credentials"
  | "quota_exhausted"
  | "rate_limited"
  | "invalid_request"
  | "provider_error"
  | "network_error"
  | "timeout"
  | "invalid_response";

const keys: Record<AiErrorCode, TranslationKey> = {
  missing_config: "error.aiMissingConfig",
  invalid_credentials: "error.aiCredentials",
  quota_exhausted: "error.aiQuota",
  rate_limited: "error.aiRateLimit",
  invalid_request: "error.aiInvalidRequest",
  provider_error: "error.aiProvider",
  network_error: "error.aiNetwork",
  timeout: "error.aiTimeout",
  invalid_response: "error.aiInvalidResponse",
};

export class AiServiceError extends Error {
  constructor(
    public readonly code: AiErrorCode,
    public readonly retryAfterSeconds?: number,
  ) {
    super(code);
    this.name = "AiServiceError";
  }
}

export function getAiErrorMessage(error: unknown, language: Language): string {
  return translate(language, keys[error instanceof AiServiceError ? error.code : "provider_error"]);
}

export function aiErrorKey(error: unknown): TranslationKey {
  const message = error instanceof Error ? error.message : "";
  if (message === "AI_DEMO_UNAVAILABLE") return "ai.demoUnavailable";
  return message in keys ? keys[message as AiErrorCode] : "ai.unavailable";
}

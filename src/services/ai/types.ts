import type { Language } from "@/i18n/config";

export type AiProviderId = "groq";

export interface InsightRequest<TResults = unknown> {
  /** Language the user selected in the UI; insights are written in it. */
  language: Language;
  /** Verified output of the deterministic analysis engine. */
  results: TResults;
}

export interface InsightProvider<TResults = unknown, TInsights = unknown> {
  id: AiProviderId;
  generateInsights: (request: StructuredInsightRequest<TResults, TInsights>) => Promise<TInsights>;
}

export interface StructuredInsightRequest<TResults, TInsights> extends InsightRequest<TResults> {
  /** Trusted server-authored instructions; never forward raw browser instructions. */
  instructions: string;
  schemaName: string;
  jsonSchema: Record<string, unknown>;
  /** Validate the parsed JSON against the same schema before returning it. */
  validate: (value: unknown) => TInsights;
  reasoningEffort?: "low" | "medium";
  signal?: AbortSignal;
  maxAttempts?: 1 | 2;
  diagnosticId?: string;
  requestIndex?: number;
}

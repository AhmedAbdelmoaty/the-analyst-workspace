import type { Language } from "@/i18n/config";

/**
 * Contract for the future server-side AI integration. Types only: no provider
 * is wired up yet. Implementations belong in server-only modules
 * (`*.server.ts`, called from `createServerFn`) so keys never reach the browser.
 */
export type AiProviderId = "groq";

export interface InsightRequest<TResults = unknown> {
  /** Language the user selected in the UI; insights are written in it. */
  language: Language;
  /** Verified output of the deterministic analysis engine. */
  results: TResults;
}

export interface InsightProvider<TResults = unknown, TInsights = unknown> {
  id: AiProviderId;
  generateInsights: (request: InsightRequest<TResults>) => Promise<TInsights>;
}

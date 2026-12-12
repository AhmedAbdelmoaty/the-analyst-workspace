/**
 * Planned product workflow. Only "upload" exists today; the remaining stages
 * are deterministic TypeScript calculations to be added under src/analysis.
 * AI interprets verified results from these stages and never produces numbers.
 */
export const PIPELINE_STAGES = [
  "upload",
  "validation",
  "understanding",
  "calculations",
  "dashboard",
  "insights",
] as const;

export type PipelineStage = (typeof PIPELINE_STAGES)[number];

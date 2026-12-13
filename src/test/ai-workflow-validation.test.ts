import { expect, it } from "vitest";
import { validateInterpretation, requestPlan } from "@/services/ai/workflow.server";

it("rejects a false trend direction even with a valid evidence ID", () => {
  const evidence = { trends: [{ evidenceId: "E2", periods: [{ period: "2026-02", value: 10, change: -5 }] }] };
  const finding = { evidenceId: "E2", observation: "trend_increase", hypothesis: null, nextStep: "Investigate the movement" };
  const response = { summary: "A trend was reviewed", findings: [finding], limitations: [] };
  expect(() => validateInterpretation(response, evidence)).toThrow();
  expect(validateInterpretation({ ...response, findings: [{ ...finding, observation: "trend_decrease" }] }, evidence).findings).toHaveLength(1);
  expect(() => validateInterpretation({ ...response, findings: [{ ...finding, observation: "trend_decrease", nextStep: "Down 5" }] }, evidence)).toThrow();
});

it("denies an unauthorized AI plan before contacting the provider", async () => {
  await expect(requestPlan("invalid", "en", {})).rejects.toThrow("AI_DEMO_UNAVAILABLE");
});

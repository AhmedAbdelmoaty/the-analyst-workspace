import { analyzeSheet, buildAiPayload } from "../src/analysis/engine";
import { executePlan, validatePlan } from "../src/analysis/plan";
import { generateInterpretation, generatePlan } from "../src/services/ai/workflow.server";

if (!process.env["GROQ_API_KEY"]) throw new Error("GROQ_API_KEY is not configured");

const sheet = { name: "Synthetic invoices", rows: [
  ["Revenue USD", "Cost USD", "Region", "Date"],
  [100, 40, "North", "2026-01-10"],
  [200, 70, "South", "2026-01-20"],
  [150, 60, "North", "2026-02-10"],
  [50, 20, "South", "2026-02-20"],
] };
const context = "Each row is one invoice. Revenue and costs are USD flows.";
const objective = "Compare regional revenue and observed monthly change.";
const base = analyzeSheet(sheet, {}, { context, objective });
const profile = {
  structure: { ...base.profile, sheet: "Sheet" },
  columns: base.columns.map((c) => ({ name: c.name, kind: c.kind, semantics: c.semantics ?? null,
    missing: c.missing, unique: c.unique, ambiguous: c.ambiguous })),
  quality: base.quality,
  statistics: base.numeric.map((n) => ({ column: n.column, count: n.count, sum: n.sum,
    average: n.average, median: n.median, min: n.min, max: n.max })),
  context,
  objective,
};
const proposed = await generatePlan("en", profile);
const plan = validatePlan(proposed, base);
const executed = executePlan(sheet, plan, base, context, objective);
const evidence = buildAiPayload(executed.result, {
  measures: [plan.derived?.name ?? plan.measure ?? "", ...plan.indicators.map((item) => item.measure)],
  ...(plan.dimension ? { dimension: plan.dimension } : {}),
});
const insights = plan.clarification ? null : await generateInterpretation("en", evidence);
console.log(JSON.stringify({
  planValid: true,
  domain: plan.domain,
  primary: plan.derived?.name ?? plan.measure,
  aggregation: plan.aggregation,
  indicators: plan.indicators.length,
  charts: plan.visualizations,
  revenueSum: executed.result.numeric.find((n) => n.column === "Revenue USD")?.sum,
  derivedValue: executed.result.derivedKpis[0]?.value ?? null,
  findings: insights?.findings.length ?? 0,
  clarification: !!plan.clarification,
}));

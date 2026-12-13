import { analyzeSheet, buildAiPayload } from "../src/analysis/engine";
import { executePlan, validatePlan } from "../src/analysis/plan";
import { generatePlan, generateInterpretation } from "../src/services/ai/workflow.server";

const sheet = { name: "Synthetic", rows: [
  ["Quantity", "Unit Price", "Segment"], [2, 5, "A"], [3, 7, "B"], [null, 4, "A"],
] };
try {
  const base = analyzeSheet(sheet);
  const profile = { structure: base.profile, columns: base.columns.filter((c) => c.kind !== "identifier")
    .map((c) => ({ name: c.name, kind: c.kind, semantics: c.semantics ?? null, missing: c.missing })),
    objective: "Find useful indicators for these product orders without assuming unsupported sums." };
  const plan = validatePlan(await generatePlan("en", profile), base);
  const executed = executePlan(sheet, plan, base);
  const payload = buildAiPayload(executed.result);
  const insights = await generateInterpretation("en", payload);
  if (!insights.summary || !executed.result.evidence.length) throw new Error("Invalid workflow");
  console.log("Synthetic analytical workflow succeeded: validated plan, deterministic results, grounded interpretation.");
} catch (error) {
  console.error(`Synthetic analytical workflow failed: ${error instanceof Error ? error.name : "unknown"}`);
  process.exitCode = 1;
}

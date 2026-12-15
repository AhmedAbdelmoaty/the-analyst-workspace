// Replay a fixed first plan and allow exactly one live follow-up.
// bun --env-file=.env.local scripts/verify-cleaner-adaptive.ts --live
import { applyReviewGroup, groupReviewIssues } from "../src/data/cleaning/engine";
import { findTables } from "../src/data/cleaning/ingest";
import type { CleaningPlan } from "../src/data/cleaning/plan";
import { verifyCleaning } from "../src/data/cleaning/tools";
import { runCleaningAgent } from "../src/data/cleaning/workflow";
import type { DataWorkbook } from "../src/data/parse-file";
import { generateCleaningPlan } from "../src/services/ai/cleaning.server";
import { AiServiceError } from "../src/services/ai/errors";

const live = process.argv.includes("--live");
if (live && !process.env["GROQ_API_KEY"]) throw new Error("GROQ_API_KEY is not configured");

const workbook: DataWorkbook = { sheets: [{
  name: "Synthetic calibration results",
  rows: [
    ["Asset Code", "Check Method", "Calibration Score"],
    ...[10, 11, 12, 13, 36].map((score, index) => [`A${index}`, "Optical", score]),
    ...[20, 21, 22, 23, 47].map((score, index) => [`B${index}`, "Manual", score]),
    ["Ax", "Optical", null], ["Bx", "Manual", null], ["Cx", "Laser", null],
  ],
}] };
const session = { workbook, candidates: findTables(workbook) };
const table = session.candidates[0]!;
const firstPlan: CleaningPlan = {
  domain: "Calibration",
  recordGrain: "One test per record",
  selectedTableId: table.id,
  headerRow: table.headerRow,
  tableReason: "Business records with calibration scores",
  columnMeanings: [],
  categoryMappings: [],
  missingTreatments: [],
  uniqueness: { column: "", verified: false, reason: "" },
  investigations: [{ tool: "subgroup_profile", column: "Calibration Score", conditionColumn: "Check Method" }],
};

const operationId = crypto.randomUUID();
let planning = 0;
let providerAttempts = 0;
let elapsedMs: number | undefined;
let checkedEvidence = false;
const run = await runCleaningAgent(session,
  "Synthetic calibration data for a provisional chart. Scores are comparable only within the same Check Method. Use that method's median as a review-only estimate for missing scores when there are at least five observations.",
  async evidence => {
    if (++planning === 1) return { ok: true, plan: firstPlan };
    if (planning !== 2) return { ok: false, code: "verification_budget" };
    const results = evidence["toolResults"] as { tool: string; status: string }[] | undefined;
    checkedEvidence = results?.some(result => result.tool === "subgroup_profile" && result.status === "ok") ?? false;
    if (!checkedEvidence) return { ok: false, code: "missing_subgroup_evidence" };
    if (!live) return {
      ok: true, plan: { ...firstPlan, missingTreatments: [{
        column: "Calibration Score", method: "median", groupBy: "Check Method", reason: "Compare tests by method", constant: "",
      }] },
    };
    providerAttempts++;
    const started = performance.now();
    try {
      return { ok: true, plan: await generateCleaningPlan("en", evidence, operationId, planning) };
    } catch (error) {
      return { ok: false, code: error instanceof AiServiceError ? error.code : "provider_plan_invalid" };
    } finally {
      elapsedMs = Math.round(performance.now() - started);
    }
  });

const proposed = groupReviewIssues(run.result, "proposed").find(group =>
  group.items.every(item => item.groupBy === "Check Method" && item.column === 2));
const values = proposed?.items.map(item => item.proposed);
const accepted = proposed && applyReviewGroup(run.result, proposed.items.map(item => item.id), "approve");
const intact = run.result.rows.slice(-3).every(row => row.values[2] === null) &&
  workbook.sheets[0]?.rows.slice(-3).every(row => row[2] === null);
const verified = !!accepted && verifyCleaning(session, accepted).ok &&
  accepted.rows.slice(-3).every((row, index) => row.values[2] === [12, 22, null][index]);
const passed = checkedEvidence && run.planningCalls === 2 && run.result.aiStatus === "applied" && intact && verified;

console.log(JSON.stringify({
  mode: live ? "replayed_first_plan_live_follow_up" : "dry_run",
  status: passed ? "PASS" : "FAIL",
  operationId, providerAttempts, planningCalls: run.planningCalls, elapsedMs,
  checkedEvidence, values, intact, verified, failureCode: run.failureCode,
}));
if (!passed) process.exitCode = 1;

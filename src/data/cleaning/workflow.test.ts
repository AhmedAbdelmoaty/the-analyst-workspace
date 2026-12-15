import { expect, it } from "vitest";
import type { DataWorkbook } from "../parse-file";
import { applyManualDecision, cleanTable, issueCounts, parseSafeDate } from "./engine";
import { findTables } from "./ingest";
import { runCleaningAgent } from "./workflow";
import { verifyCleaning } from "./tools";
import { applyCleaningPlan, type CleaningPlan } from "./plan";

const workbook: DataWorkbook = { sheets: [{ name: "Shipments", rows: [
  ["Record ID", "Carrier", "Status", "Delivery Date", "Notes"],
  ["001", "Fast Ship", "Delivered", "06-Sep-2025", null],
  ["002", "Fast Ship", "Delivered", "07-Sep-2025", null],
  ["003", "Fast Ship", "Delivered", "08-Sep-2025", null],
  ["004", "Fats Ship", "Pending", null, null],
  ["005", "Fast Shipping", "Pending", null, null],
  ["006", "Fast Ship", "Delivered", "09-Sep-2025", null],
  ["007", "Fast Ship", "Delivered", "10-Sep-2025", null],
] }] };
const candidates = findTables(workbook);
const session = { workbook, candidates };
const plan: CleaningPlan = {
  domain: "logistics", recordGrain: "one row per shipment", selectedTableId: candidates[0]!.id,
  headerRow: candidates[0]!.headerRow, tableReason: "shipment records",
  columnMeanings: [{ column: "Carrier", meaning: "service category" }, { column: "Status", meaning: "shipment status" }],
  categoryMappings: [], missingTreatments: [],
  missingRules: [{ column: "Delivery Date", kind: "expected_when", conditionColumn: "Status", conditionValue: "Pending" }],
  investigations: [], uniqueness: { column: "Record ID", verified: false, reason: "not established" },
  validationRules: [], clarifications: [],
};

it("preserves expected and optional blanks while converting named dates", async () => {
  const baseline = cleanTable(workbook, candidates[0]!);
  expect(issueCounts(baseline).review).toBe(2);
  const result = await runCleaningAgent(session, "", async () => ({ ok: true, plan: { ...plan, investigations: [{ tool: "column_profile", column: "Carrier", conditionColumn: "" }] } }));
  expect(result.planningCalls).toBe(1);
  expect(result.result.aiStatus).toBe("applied");
  expect(result.result.rows[0]?.values[0]).toBe("001");
  expect(result.result.rows[0]?.values[3]).toBeInstanceOf(Date);
  expect(parseSafeDate("06-Sep-2025").value?.toISOString().slice(0, 10)).toBe("2025-09-06");
  expect(issueCounts(result.result)).toEqual({ found: 0, fixed: 0, review: 0 });
  expect(verifyCleaning(session, result.result).ok).toBe(true);
  expect(workbook.sheets[0]?.rows[1]?.[3]).toBe("06-Sep-2025");
});

it("replans after rejecting an invalid operation, then corrects a supported category", async () => {
  const initial = cleanTable(workbook, candidates[0]!);
  expect(initial.rows[3]?.values[1]).toBe("Fats Ship");
  let calls = 0;
  const accepted: CleaningPlan[] = [];
  const result = await runCleaningAgent(session, "", async evidence => {
    calls++;
    if (calls === 1) return { ok: true, plan: { ...plan, categoryMappings: [{ column: "Invented", from: "x", to: "y", risk: "low", reason: "invalid reference" }] } };
    expect(evidence["priorFailure"]).toBe("rejected_operation");
    return { ok: true, plan: { ...plan, categoryMappings: [{ column: "Carrier", from: "Fats Ship", to: "Fast Ship", risk: "low", reason: "strong variant" }] } };
  }, undefined, undefined, (_evidence, plan) => accepted.push(plan));
  expect(calls).toBe(2);
  expect(accepted).toHaveLength(1);
  expect(result.result.rows[3]?.values[1]).toBe("Fast Ship");
  expect(result.result.rows[4]?.values[1]).toBe("Fast Shipping");
  expect(issueCounts(result.result)).toEqual({ found: 1, fixed: 1, review: 0 });
  expect(verifyCleaning(session, result.result).ok).toBe(true);
});

it("keeps a partial result when a necessary replan fails", async () => {
  let calls = 0;
  const result = await runCleaningAgent(session, "", async () => ++calls === 1
    ? { ok: true, plan: { ...plan, categoryMappings: [{ column: "Invented", from: "x", to: "y", risk: "low", reason: "invalid reference" }] } }
    : { ok: false, code: "rate_limited" });
  expect(calls).toBe(2);
  expect(result.result.aiStatus).toBe("unavailable");
  expect(result.result.rows[3]?.values[1]).toBe("Fats Ship");
  expect(verifyCleaning(session, result.result).ok).toBe(true);
});

it("replans once after an invalid structured response", async () => {
  let calls = 0;
  const result = await runCleaningAgent(session, "", async evidence => {
    calls++;
    if (calls === 1) return { ok: false, code: "invalid_response" };
    expect(evidence["priorFailure"]).toBe("invalid_plan_or_response");
    return { ok: true, plan };
  });
  expect(calls).toBe(2);
  expect(result.result.aiStatus).toBe("applied");
});

it("keeps the selected table profile through a subsequent investigation", async () => {
  const input: DataWorkbook = { sheets: [...workbook.sheets, { name: "Calibrations", rows: [
    ["Asset Code", "Check Method", "Calibration Score"],
    ...Array.from({ length: 5 }, (_, i) => [`A${i}`, "Optical", i + 10]),
    ...Array.from({ length: 5 }, (_, i) => [`B${i}`, "Manual", i + 20]),
    ["Ax", "Optical", null], ["Bx", "Manual", null], ["Cx", "Laser", null],
  ] }] };
  const options = findTables(input);
  const initial = options.find(candidate => candidate.sheet === "Shipments")!;
  const target = options.find(candidate => candidate.sheet === "Calibrations")!;
  const multiTable = { workbook: input, candidates: [initial, target] };
  const targetPlan: CleaningPlan = {
    ...plan, selectedTableId: target.id, headerRow: target.headerRow,
    columnMeanings: [], missingRules: [],
    uniqueness: { column: "", verified: false, reason: "" },
  };
  const requests: Record<string, unknown>[] = [];
  const run = await runCleaningAgent(multiTable, "", async evidence => {
    requests.push(evidence);
    if (requests.length === 1) return { ok: true, plan: targetPlan };
    if (requests.length === 2) return { ok: true, plan: { ...targetPlan, investigations: [{
      tool: "subgroup_profile", column: "Calibration Score", conditionColumn: "Check Method",
    }] } };
    return { ok: true, plan: { ...targetPlan, missingTreatments: [{
      column: "Calibration Score", method: "median", groupBy: "Check Method", constant: "",
      reason: "Comparable calibration readings",
    }] } };
  });
  expect(requests).toHaveLength(3);
  expect(requests.map(evidence => evidence["activeTableId"])).toEqual([initial.id, target.id, target.id]);
  expect(requests[2]?.["columns"]).toMatchObject([
    { name: "Asset Code" }, { name: "Check Method" }, { name: "Calibration Score" },
  ]);
  expect(requests[2]?.["toolResults"]).toMatchObject([{ tool: "subgroup_profile", status: "ok" }]);
  expect(run.result.candidate.id).toBe(target.id);
  expect(run.result.issues.flatMap(issue => issue.proposed === undefined ? [] : [issue.proposed])).toEqual([12, 22]);
  expect(verifyCleaning(multiTable, run.result).ok).toBe(true);
});

it("flags a strongly supported date-order exception without changing it", () => {
  const rows = [["Record ID", "Ordered Date", "Delivered Date"], ...Array.from({ length: 10 }, (_, i) => [
    String(i + 1).padStart(3, "0"), "2025-09-01", i === 9 ? "2025-08-31" : "2025-09-02",
  ])];
  const input: DataWorkbook = { sheets: [{ name: "Records", rows }] };
  const options = findTables(input), base = cleanTable(input, options[0]!);
  const result = applyCleaningPlan(base, {
    ...plan, selectedTableId: options[0]!.id, headerRow: options[0]!.headerRow,
    columnMeanings: [], missingRules: [], consistencyChecks: [{ leftColumn: "Delivered Date", rightColumn: "Ordered Date", relation: "on_or_after" }],
  }, { workbook: input, candidates: options }).result;
  expect(result.issues.filter(issue => issue.message === "cleaner.issueConsistency")).toHaveLength(1);
  expect(result.rows[9]?.values[2]).toBeInstanceOf(Date);
  expect((result.rows[9]?.values[2] as Date).toISOString().slice(0, 10)).toBe("2025-08-31");
  const id = result.issues.find(issue => issue.message === "cleaner.issueConsistency")!.id;
  const stillInvalid = applyManualDecision(result, id, "value", "2025-08-30");
  expect(stillInvalid.issues.find(issue => issue.id === id)?.policy).toBe("unresolved");
  const corrected = applyManualDecision(stillInvalid, id, "value", "2025-09-03");
  expect(corrected.issues.find(issue => issue.id === id)?.policy).toBe("automatic");
  expect(verifyCleaning({ workbook: input, candidates: options }, corrected).ok).toBe(true);
});

it("replays an accepted plan with identical values, exclusions, and issue counts", async () => {
  const accepted: CleaningPlan = { ...plan, categoryMappings: [{ column: "Carrier", from: "Fats Ship", to: "Fast Ship", risk: "low", reason: "supported spelling" }] };
  const first = await runCleaningAgent(session, "", async () => ({ ok: true, plan: accepted }));
  const second = await runCleaningAgent(session, "", async () => ({ ok: true, plan: accepted }));
  expect(JSON.stringify({ rows: first.result.rows, exclusions: first.result.exclusions, counts: issueCounts(first.result) })).toBe(JSON.stringify({ rows: second.result.rows, exclusions: second.result.exclusions, counts: issueCounts(second.result) }));
  expect(first.result.aiStatus).toBe("applied");
});

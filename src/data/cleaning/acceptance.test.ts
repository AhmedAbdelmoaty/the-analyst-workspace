import { expect, it } from "vitest";
import type { DataWorkbook } from "../parse-file";
import { applyManualDecision, applyReviewGroup, cleanTable, groupReviewIssues, outcomeCounts, parseSafeNumber, prepareRecordReview } from "./engine";
import { estimatedCells, exportEstimateRecord } from "./export";
import { findTables } from "./ingest";
import { applyCleaningPlan, buildCleaningEvidence, type CleaningPlan } from "./plan";
import { inspectCleaningTools, verifyCleaning } from "./tools";
import { runCleaningAgent } from "./workflow";

function fixture(rows: DataWorkbook["sheets"][number]["rows"]) {
  const workbook: DataWorkbook = { sheets: [{ name: "Quality checks", rows }] };
  const candidates = findTables(workbook);
  const table = candidates[0]!;
  const plan: CleaningPlan = {
    domain: "equipment", recordGrain: "one inspection", selectedTableId: table.id, headerRow: table.headerRow,
    tableReason: "data table", columnMeanings: [], categoryMappings: [], missingTreatments: [],
    uniqueness: { column: "", verified: false, reason: "" },
  };
  return { workbook, candidates, base: cleanTable(workbook, table), plan };
}

it("ranks late conditional fields by their relationship and preserves a genuine missing measurement", () => {
  const input = fixture([
    ["Check ID", "Building", "Circuit", "Team", "Completion Date", "State"],
    ...Array.from({ length: 24 }, (_, index) => [
      String(index).padStart(3, "0"), index % 2 ? "East" : "West", index % 3 ? "Primary" : "Backup",
      index % 2 ? "Early" : "Late", index < 10 ? "2025-06-03" : null,
      index < 11 ? "Complete" : index < 18 ? "Queued" : index % 2 ? "Waived" : "waived",
    ]),
  ]);
  const evidence = buildCleaningEvidence(input, input.base, "");
  expect(evidence.conditionalMissingness[0]).toMatchObject({ column: "Completion Date", conditionColumn: "State" });
  expect(evidence.conditionalMissingness[0]?.groups.find(group => group.value === "waived" || group.value === "Waived")).toMatchObject({ count: 6, missing: 6 });
  const result = applyCleaningPlan(input.base, {
    ...input.plan, missingRules: ["Queued", "Waived"].map(conditionValue => ({
      kind: "expected_when", column: "Completion Date", conditionColumn: "State", conditionValue,
    })),
  }, input).result;
  expect(result.validBlanks).toHaveLength(13);
  expect(result.issues.filter(item => item.kind === "missing").map(item => item.source.row)).toEqual([12]);
  expect(verifyCleaning(input, result).ok).toBe(true);
});

it("applies one format treatment with different replacements and rejects a stale group atomically", () => {
  const input = fixture([["Record ID", "Calibration Score"], ["001", "1,250"], ["002", "2,500"],
    ["003", "2,7"], ["004", "4,5"], ["005", 8], ["006", 9], ["007", 10], ["008", 15], ["009", 16], ["010", 17]]);
  const planned = applyCleaningPlan(input.base, {
    ...input.plan, formatDecisions: [{ column: "Calibration Score", kind: "number_separator",
      interpretation: "decimal", risk: "review", reason: "Decimal commas occur in the source." }],
  }, input).result;
  const group = groupReviewIssues(planned, "proposed")[0]!;
  expect(group.items.map(item => item.proposed)).toEqual([1.25, 2.5]);
  const ids = group.items.map(item => item.id);
  const approved = applyReviewGroup(planned, ids, "approve");
  expect(approved.rows.slice(0, 2).map(row => row.values[1])).toEqual([1.25, 2.5]);
  expect(verifyCleaning(input, approved).ok).toBe(true);
  const stale = { ...planned, rows: planned.rows.map((row, i) => i === 1 ? { ...row, values: ["002", "7,777"] } : row) };
  expect(() => applyReviewGroup(stale, ids, "approve")).toThrow("ORIGINAL_VALUE_CHANGED");
  expect(stale.rows[0]?.values[1]).toBe("1,250");
  expect(applyReviewGroup(planned, ids.slice(0, 1), "approve").rows[1]?.values[1]).toBe("2,500");
});

it("withholds cell estimates for an incomplete record and requires a record-level decision", () => {
  const input = fixture([["Asset Code", "Calibration Score", "Sample Count", "Completion Date", "State"],
    ...Array.from({ length: 10 }, (_, index) => [`00${index}`, 2, 4, "2025-09-01", "Complete"]),
    ["010", null, null, null, null]]);
  const planned = applyCleaningPlan(input.base, { ...input.plan, missingTreatments: [
    { column: "Sample Count", method: "mode", constant: "", reason: "Common count" },
    { column: "Completion Date", method: "fill_down", constant: "", reason: "Copy previous" },
  ] }, input).result;
  const result = prepareRecordReview(planned);
  expect(result.planAudit?.rejected).toBe(2);
  expect(result.issues).toMatchObject([{ kind: "incomplete", operation: "exclude", missingColumns: [1, 2, 3, 4] }]);
  expect(outcomeCounts(result)).toEqual({ found: 1, fixed: 0, proposed: 1, unresolved: 0 });
  const excluded = applyManualDecision(result, result.issues[0]!.id, "approve");
  expect(excluded.rows).toHaveLength(10);
  expect(result.rows).toHaveLength(11);
  expect(verifyCleaning(input, excluded).ok).toBe(true);
});

it("preserves signed Arabic numbers and records an explicitly approved estimate", async () => {
  expect(parseSafeNumber("−١٬٢٥٠٫١٢٥").value).toBe(-1250.125);
  const input = fixture([["Asset Code", "Calibration Score"], ["001", 12], ["002", 14], ["003", 18], ["004", null]]);
  const planned = applyCleaningPlan(input.base, { ...input.plan, missingTreatments: [
    { column: "Calibration Score", method: "median", constant: "", reason: "Provisional analysis score." },
  ] }, input).result;
  const edited = applyManualDecision(planned, "missing:5:1", "approve");
  expect(estimatedCells(edited).get("5:2")?.after).toBe(14);
  const companion = exportEstimateRecord(edited, ["Source row", "Excel row", "Field", "Estimated value"]);
  const csv = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsText(companion);
  });
  expect(csv).toContain('"5","5","Calibration Score","14"');
});

it("keeps a sparse first record immediately below a recognised header", () => {
  const input = fixture([["Asset Code", "Reading", "State"], ["0001", null, null], ["0002", 20, "Ready"],
    ["0003", 22, "Ready"], ["0004", 23, "Ready"]]);
  expect(input.base.rows[0]).toEqual({ sourceRow: 2, values: ["0001", null, null] });
  expect(verifyCleaning(input, input.base).ok).toBe(true);
});

it("uses a selected subgroup investigation to propose comparable estimates with different values", async () => {
  const input = fixture([
    ["Asset Code", "Check Method", "Calibration Score"],
    ...Array.from({ length: 5 }, (_, i) => [`A${i}`, "Optical", i + 10]),
    ...Array.from({ length: 5 }, (_, i) => [`B${i}`, "Manual", i + 20]),
    ["Ax", "Optical", null], ["Bx", "Manual", null], ["Cx", "Laser", null],
  ]);
  const investigation = { tool: "subgroup_profile" as const, column: "Calibration Score", conditionColumn: "Check Method" };
  expect(inspectCleaningTools(input.base, [investigation])[0]).toMatchObject({
    status: "ok", groups: [
      { label: "Optical", missing: 1, distribution: { count: 5, median: 12 } },
      { label: "Manual", missing: 1, distribution: { count: 5, median: 22 } },
    ],
  });
  let calls = 0;
  const run = await runCleaningAgent(input, "", async evidence => {
    if (++calls === 1) return { ok: true, plan: { ...input.plan, investigations: [investigation] } };
    expect(evidence["toolResults"]).toMatchObject([{ tool: "subgroup_profile", status: "ok" }]);
    return { ok: true, plan: { ...input.plan, missingTreatments: [{
      column: "Calibration Score", groupBy: "Check Method", method: "median", constant: "", reason: "Comparable observations by method",
    }] } };
  });
  expect(calls).toBe(2);
  const group = groupReviewIssues(run.result, "proposed")[0]!;
  expect(group.items.map(item => item.proposed)).toEqual([12, 22]);
  expect(outcomeCounts(run.result)).toEqual({ found: 3, fixed: 0, proposed: 2, unresolved: 1 });
  const approved = applyReviewGroup(run.result, group.items.map(item => item.id), "approve");
  expect(approved.rows.slice(-3).map(row => row.values[2])).toEqual([12, 22, null]);
  expect(verifyCleaning(input, approved).ok).toBe(true);
});

it("stops after supported estimates when another investigation cannot help the remaining row", async () => {
  const input = fixture([
    ["Asset Code", "Check Method", "Calibration Score", "Location"],
    ...Array.from({ length: 5 }, (_, i) => [`A${i}`, "Optical", i + 10, "West"]),
    ...Array.from({ length: 5 }, (_, i) => [`B${i}`, "Manual", i + 20, "East"]),
    ["Ax", "Optical", null, "West"], ["Bx", "Manual", null, "East"], ["Cx", "Laser", null, "North"],
  ]);
  const run = await runCleaningAgent(input, "", async evidence => {
    if (!evidence["toolResults"]) return { ok: true, plan: { ...input.plan, investigations: [
      { tool: "subgroup_profile", column: "Calibration Score", conditionColumn: "Check Method" },
    ] } };
    return { ok: true, plan: {
      ...input.plan,
      missingTreatments: [{
        column: "Calibration Score", groupBy: "Check Method", method: "median", constant: "", reason: "Comparable observations by method",
      }],
      investigations: [
        { tool: "subgroup_profile", column: "Calibration Score", conditionColumn: "Location" },
        { tool: "conditional_missingness", column: "Calibration Score", conditionColumn: "Location" },
        { tool: "column_profile", column: "Calibration Score", conditionColumn: "" },
      ],
    } };
  });
  expect(run.planningCalls).toBe(2);
  expect(run.result.aiStatus).toBe("applied");
  expect(outcomeCounts(run.result)).toEqual({ found: 3, fixed: 0, proposed: 2, unresolved: 1 });
});

it("uses a specific user-confirmed unique key even when the model abstains", async () => {
  const input = fixture([["Ticket Code", "Reading"], ["001", 10], ["002", 20], ["003", 30],
    ["004", 40], ["005", 50], ["006", 60], ["001", 10], ["002", 25]]);
  const planner = async () => ({ ok: true as const, plan: input.plan });
  const result = await runCleaningAgent(input, "Ticket Code is unique and identifies one ticket.", planner);
  expect(result.result.rows).toHaveLength(7);
  expect(result.result.rows.filter(row => row.values[0] === "002")).toHaveLength(2);
  expect(outcomeCounts(result.result)).toEqual({ found: 2, fixed: 1, proposed: 0, unresolved: 1 });
  const negated = await runCleaningAgent(input, "Ticket Code is not unique. Reading is unique.", planner);
  expect(negated.result.rows).toHaveLength(8);
  const scoped = await runCleaningAgent(input, "Ticket Code is unique within each site.", planner);
  expect(scoped.result.rows).toHaveLength(8);
});

import { expect, it } from "vitest";
import type { DataWorkbook } from "../parse-file";
import { cleanTable } from "./engine";
import { findTables } from "./ingest";
import { applyCleaningPlan, buildCleaningEvidence, resolvePlannedCandidate } from "./plan";

it("validates an AI plan and applies only well-supported category corrections", () => {
  const workbook: DataWorkbook = { sheets: [{ name: "Cities", rows: [
    ["Order ID", "City", "Quantity"], ["1", "Cairo", 1], ["2", "Cairo", 2], ["3", "Cairo", 3],
    ["4", "Cario", 4], ["5", "New Cairo", 5], ["6", "Cairoo", 6],
  ] }] };
  const candidates = findTables(workbook), base = cleanTable(workbook, candidates[0]!);
  expect(base.rows[3]?.values[1]).toBe("Cario");
  const evidence = buildCleaningEvidence({ workbook, candidates }, base, "orders");
  expect(JSON.stringify(evidence)).not.toContain('"1","Cairo"');
  const plan = { domain: "orders", recordGrain: "one order per row", selectedTableId: candidates[0]!.id, headerRow: candidates[0]!.headerRow,
    tableReason: "tabular records", columnMeanings: [{ column: "City", meaning: "city" }],
    categoryMappings: [
      { column: "City", from: "Cario", to: "Cairo", reason: "common misspelling", risk: "low" },
      { column: "City", from: "New Cairo", to: "Cairo", reason: "similar name", risk: "low" },
      { column: "City", from: "Cairoo", to: "Cairo", reason: "single-letter suffix", risk: "low" },
    ], missingTreatments: [], uniqueness: { column: "Order ID", verified: false, reason: "insufficient evidence" }, validationRules: [], clarifications: [] };
  const { result } = applyCleaningPlan(base, plan, { workbook, candidates });
  expect(result.rows[3]?.values[1]).toBe("Cairo");
  expect(result.rows[4]?.values[1]).toBe("New Cairo");
  expect(result.rows[5]?.values[1]).toBe("Cairo");
  expect(result.issues.some(i => i.kind === "category" && i.value === "New Cairo")).toBe(true);
  expect(() => applyCleaningPlan(base, { ...plan, categoryMappings: [{ column: "Invented", from: "x", to: "y", reason: "", risk: "low" }] }, { workbook, candidates })).toThrow();
});

it("uses the average of two middle values for an even-sized median proposal", () => {
  const workbook: DataWorkbook = { sheets: [{ name: "Values", rows: [["Record ID", "Calibration Score"], ["a", 10], ["b", 20], ["c", 30], ["d", 40], ["e", null]] }] };
  const candidates = findTables(workbook), base = cleanTable(workbook, candidates[0]!);
  const plan = { domain: "records", recordGrain: "record", selectedTableId: candidates[0]!.id, headerRow: candidates[0]!.headerRow, tableReason: "records",
    columnMeanings: [], categoryMappings: [], missingTreatments: [{ column: "Calibration Score", method: "median", constant: "", reason: "Optional estimate" }],
    uniqueness: { column: "Record ID", verified: false, reason: "unknown" }, validationRules: [], clarifications: [] };
  const { result } = applyCleaningPlan(base, plan, { workbook, candidates });
  expect(result.issues.find(i => i.id === "missing:6:1")?.proposed).toBe(25);
  expect(result.rows[4]?.values[1]).toBeNull();
});

it("uses validated AI table, header, and semantic choices for supported corrections", () => {
  const workbook: DataWorkbook = { sheets: [
    { name: "Report", rows: [["Metric", "Value"], ["Count", 5], ["Total", 50]] },
    { name: "Data", rows: [["Area", "Amount"], ["Cairo", 10], ["Cairo", 20], ["Cairo", 30], ["Cario", 40], ["New Cairo", 50]] },
  ] };
  const candidates = findTables(workbook);
  const chosen = candidates.find(c => c.sheet === "Data")!;
  const plan = { domain: "places", recordGrain: "one record", selectedTableId: chosen.id, headerRow: chosen.headerRow, tableReason: "source data",
    columnMeanings: [{ column: "Area", meaning: "city" }], categoryMappings: [{ column: "Area", from: "Cario", to: "Cairo", reason: "Common misspelling", risk: "low" }],
    missingTreatments: [], uniqueness: { column: "", verified: false, reason: "unknown" }, validationRules: [], clarifications: [] };
  const resolved = resolvePlannedCandidate({ workbook, candidates }, plan as Parameters<typeof resolvePlannedCandidate>[1]);
  expect(resolved.sheet).toBe("Data");
  const base = cleanTable(workbook, resolved);
  expect(base.columns[0]?.semantic).toBe("category");
  const { result } = applyCleaningPlan(base, plan, { workbook, candidates });
  expect(result.columns[0]?.semantic).toBe("city");
  expect(result.rows[3]?.values[0]).toBe("Cairo");
  expect(result.rows[4]?.values[0]).toBe("New Cairo");
  const alternate = { ...chosen, headerRow: 1, firstDataRow: 2, headerOptions: [1, 2] };
  const changedHeader = resolvePlannedCandidate({ workbook, candidates: [alternate] }, { ...plan, headerRow: 2 } as Parameters<typeof resolvePlannedCandidate>[1]);
  expect(changedHeader.firstDataRow).toBe(3);
});

it("recognizes multiple expected-blank statuses without hiding a missing delivered value", () => {
  const rows = [["Shipment ID", "Status", "Delivery Date"], ...Array.from({ length: 10 }, (_, i) => [`D${i}`, "Delivered", i === 9 ? null : "2025-09-10"]), ...Array.from({ length: 20 }, (_, i) => [`T${i}`, "In Transit", i === 19 ? "2025-09-11" : null]), ...Array.from({ length: 5 }, (_, i) => [`R${i}`, "Returned", null]), ...Array.from({ length: 5 }, (_, i) => [`C${i}`, "Cancelled", null])];
  const workbook: DataWorkbook = { sheets: [{ name: "Dispatch", rows }] };
  const candidates = findTables(workbook), base = cleanTable(workbook, candidates[0]!);
  const plan = { domain: "logistics", recordGrain: "shipment", selectedTableId: candidates[0]!.id, headerRow: candidates[0]!.headerRow, tableReason: "records", columnMeanings: [], categoryMappings: [], missingTreatments: [], uniqueness: { column: "Shipment ID", verified: false, reason: "unknown" }, missingRules: ["In Transit", "Returned", "Cancelled"].map(conditionValue => ({ column: "Delivery Date", kind: "expected_when" as const, conditionColumn: "Status", conditionValue })) };
  const result = applyCleaningPlan(base, plan, { workbook, candidates }).result;
  expect(result.issues.filter(item => item.kind === "missing")).toHaveLength(1);
  expect(result.issues.find(item => item.kind === "missing")?.source.row).toBe(11);
  const conditionalOptional = { ...plan, missingRules: plan.missingRules.map(rule => rule.conditionValue === "In Transit" ? { ...rule, kind: "optional" as const } : rule) };
  expect(applyCleaningPlan(base, conditionalOptional, { workbook, candidates }).result.issues.filter(item => item.kind === "missing")).toHaveLength(1);
});

it("executes a supported number-format decision and keeps uncertain date order for review", () => {
  const workbook: DataWorkbook = { sheets: [{ name: "Assets", rows: [
    ["Asset Code", "Measure", "Inspection Date"],
    ["001", "1,25", "2025-09-01"], ["002", "2,50", "2025-09-02"],
    ["003", "3,75", "13/09/2025"], ["004", "4,00", "02/03/2025"],
    ["005", "1,250", "2025-09-05"],
  ] }] };
  const candidates = findTables(workbook), base = cleanTable(workbook, candidates[0]!);
  expect(base.issues.some(item => item.id === "number:6:1")).toBe(true);
  const plan = { domain: "assets", recordGrain: "asset", selectedTableId: candidates[0]!.id, headerRow: candidates[0]!.headerRow, tableReason: "records", columnMeanings: [], categoryMappings: [], missingTreatments: [], uniqueness: { column: "Asset Code", verified: false, reason: "unknown" }, formatDecisions: [
    { column: "Measure", kind: "number_separator" as const, interpretation: "decimal" as const, risk: "low" as const, reason: "consistent decimal commas" },
    { column: "Inspection Date", kind: "date_order" as const, interpretation: "dmy" as const, risk: "review" as const, reason: "one day-first example" },
  ] };
  const result = applyCleaningPlan(base, plan, { workbook, candidates }).result;
  expect(result.rows[4]?.values[1]).toBe(1.25);
  expect(result.issues.find(item => item.id === "number:6:1")?.policy).toBe("automatic");
  expect(result.rows[3]?.values[2]).toBe("02/03/2025");
  expect(result.issues.find(item => item.id === "date:5:2")?.proposed).toBeInstanceOf(Date);
});

it("never proposes copied identifiers or fractional estimates for integer counts", () => {
  const workbook: DataWorkbook = { sheets: [{ name: "Stock", rows: [["Item Code", "Packages", "Location"], ["0001", 1, "A"], ["0002", 2, "A"], ["0003", 2, "A"], [null, null, "A"]] }] };
  const candidates = findTables(workbook), base = cleanTable(workbook, candidates[0]!);
  const plan = { domain: "stock", recordGrain: "item", selectedTableId: candidates[0]!.id, headerRow: candidates[0]!.headerRow, tableReason: "records", columnMeanings: [], categoryMappings: [], uniqueness: { column: "Item Code", verified: false, reason: "unknown" }, missingTreatments: [
    { column: "Item Code", method: "mode" as const, constant: "", reason: "repeat identifier" },
    { column: "Packages", method: "mean" as const, constant: "", reason: "count estimate" },
  ] };
  const result = applyCleaningPlan(base, plan, { workbook, candidates }).result;
  expect(result.issues.find(item => item.id === "missing:5:0")?.proposed).toBeUndefined();
  expect(result.issues.find(item => item.id === "missing:5:1")?.proposed).toBeUndefined();
  expect(result.rows[3]?.values).toEqual([null, null, "A"]);
});

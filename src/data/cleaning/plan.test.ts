import { expect, it } from "vitest";
import type { DataWorkbook } from "../parse-file";
import { cleanTable } from "./engine";
import { findTables } from "./ingest";
import { applyCleaningPlan, buildCleaningEvidence } from "./plan";

it("validates an AI plan and applies only well-supported category corrections", () => {
  const workbook: DataWorkbook = { sheets: [{ name: "Cities", rows: [
    ["Order ID", "City", "Quantity"], ["1", "Cairo", 1], ["2", "Cairo", 2], ["3", "Cairo", 3],
    ["4", "Cario", 4], ["5", "New Cairo", 5],
  ] }] };
  const candidates = findTables(workbook), base = cleanTable(workbook, candidates[0]!);
  expect(base.rows[3]?.values[1]).toBe("Cario");
  const evidence = buildCleaningEvidence({ workbook, candidates }, base, "orders");
  expect(JSON.stringify(evidence)).not.toContain('"1","Cairo"');
  const plan = { domain: "orders", recordGrain: "one order per row", selectedTableId: candidates[0]!.id,
    tableReason: "tabular records", columnMeanings: [{ column: "City", meaning: "city" }],
    categoryMappings: [
      { column: "City", from: "Cario", to: "Cairo", reason: "common misspelling", risk: "low" },
      { column: "City", from: "New Cairo", to: "Cairo", reason: "similar name", risk: "low" },
    ], missingTreatments: [], uniqueness: { column: "Order ID", verified: false, reason: "insufficient evidence" }, validationRules: [], clarifications: [] };
  const { result } = applyCleaningPlan(base, plan, { workbook, candidates });
  expect(result.rows[3]?.values[1]).toBe("Cairo");
  expect(result.rows[4]?.values[1]).toBe("New Cairo");
  expect(result.issues.some(i => i.kind === "category" && i.value === "New Cairo")).toBe(true);
  expect(() => applyCleaningPlan(base, { ...plan, categoryMappings: [{ column: "Invented", from: "x", to: "y", reason: "", risk: "low" }] }, { workbook, candidates })).toThrow();
});

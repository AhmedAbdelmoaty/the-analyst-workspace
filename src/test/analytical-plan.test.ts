import { expect, it } from "vitest";
import { analyzeSheet } from "@/analysis/engine";
import { executePlan, validatePlan, type AnalyticalPlan } from "@/analysis/plan";

it("validates references and computes a safe quantity × unit price metric", () => {
  const sheet = {
    name: "Orders",
    rows: [
      [" Quantity ", "Unit Price", "Segment"],
      [2, 5, "A"],
      [3, 7, "B"],
      [null, 4, "A"],
    ],
  };
  const profile = analyzeSheet(sheet);
  const plan: AnalyticalPlan = {
    domain: "Orders",
    rowGrain: "order line",
    measure: null,
    dimension: "Segment",
    aggregation: "sum",
    semantics: null,
    derived: {
      name: "Computed total",
      level: "row",
      scale: "none",
      operation: "multiply",
      left: "Quantity",
      right: "Unit Price",
    },
    indicators: [],
    visualizations: ["category", "distribution"],
    questions: [],
    clarification: null,
  };
  expect(validatePlan(plan, profile)).toEqual(plan);
  const executed = executePlan(sheet, plan, profile);
  expect(executed.result.numeric.find((n) => n.column === "Computed total")?.sum).toBe(31);
  expect(executed.result.categories[0]?.values.map((v) => v.value)).toEqual([21, 10]);
  expect(sheet.rows[0]?.[0]).toBe(" Quantity ");
  expect(sheet.rows[1]).toEqual([2, 5, "A"]);
  expect(() =>
    validatePlan({ ...plan, derived: { ...plan.derived!, right: "Missing" } }, profile),
  ).toThrow();
  expect(() => validatePlan({ ...plan, derived: null, measure: "Unit Price" }, profile)).toThrow();
  expect(() =>
    validatePlan({ ...plan, derived: { ...plan.derived!, operation: "divide" } }, profile),
  ).toThrow();
});

import { expect, it } from "vitest";
import { analyzeSheet, buildAiPayload } from "@/analysis/engine";
import { executePlan, fallbackPlan, validatePlan, type AnalyticalPlan } from "@/analysis/plan";
import { validateSheet, DataParseError } from "@/data/sheet-validation";

const plan = (changes: Partial<AnalyticalPlan>): AnalyticalPlan => ({
  domain: "General",
  rowGrain: "one record",
  measure: null,
  dimension: null,
  aggregation: "count",
  semantics: null,
  derived: null,
  indicators: [],
  visualizations: [],
  questions: [],
  clarification: null,
  ...changes,
});

it("calculates sales revenue from matching row quantities and unit prices", () => {
  const sheet = { name: "Sales", rows: [
    ["Quantity", "Unit Price", "Region", "Date"],
    [2, 10, "North", "2026-01-10"],
    [3, 20, "South", "2026-01-20"],
    [1, 10, "North", "2026-02-10"],
  ] };
  const profile = analyzeSheet(sheet);
  const local = fallbackPlan(profile);
  expect(local.derived?.operation).toBe("multiply");
  expect(executePlan(sheet, validatePlan(local, profile), profile).result.numeric.find((n) => n.column === local.derived?.name)?.sum).toBe(90);
  const choice = plan({ domain: "Sales", measure: null, dimension: "Region", aggregation: "sum", derived: {
    name: "Revenue", level: "row", scale: "none", operation: "multiply", left: "Quantity", right: "Unit Price",
  }, visualizations: ["category", "trend", "distribution"] });
  const { sheet: calculated, result } = executePlan(sheet, choice, profile);
  expect(result.numeric.find((n) => n.column === "Revenue")?.sum).toBe(90);
  expect(result.categories[0]?.values.map((v) => v.value)).toEqual([60, 30]);
  expect(result.trends[0]?.periods.map((p) => p.value)).toEqual([80, 10]);
  expect(result.trends[0]?.periods[1]?.growthRate).toBe(-87.5);
  const filtered = analyzeSheet(calculated, {}, {
    measure: "Revenue", aggregation: "sum", semantics: { Revenue: "additive" },
    categoryFilter: { column: "Region", value: "North" },
  });
  expect(filtered.profile.rowCount).toBe(2);
  expect(filtered.numeric.find((n) => n.column === "Revenue")?.sum).toBe(30);
  expect(result.profile.rowCount).toBe(3);
});

it("does not turn a generic count and price into a monetary total", () => {
  const sheet = { name: "Generic", rows: [
    ["Count", "Unit Price", "Group"], [2, 5, "A"], [3, 7, "B"],
  ] };
  const profile = analyzeSheet(sheet);
  expect(fallbackPlan(profile).derived).toBeNull();
  expect(() => validatePlan(plan({ aggregation: "sum", derived: {
    name: "Total", level: "row", scale: "none", operation: "multiply",
    left: "Count", right: "Unit Price",
  } }), profile)).toThrow();
});

it("does not double-count a detected subtotal row", () => {
  const sheet = { name: "Orders", rows: [
    ["Quantity", "Unit Price", "Group"], [2, 5, "A"], [3, 7, "B"], [5, 6.2, "Total"],
  ] };
  const profile = analyzeSheet(sheet);
  expect(profile.quality.findings).toContain("summary_rows");
  expect(fallbackPlan(profile).derived).toBeNull();
});

it("keeps HR salary nonadditive and excludes employee identifiers", () => {
  const sheet = { name: "HR", rows: [
    ["Employee ID", "Salary", "Department"], [1000001, 100, "Ops"],
    [1000002, 200, "Ops"], [1000003, 300, "IT"],
  ] };
  const result = analyzeSheet(sheet, {}, { measure: "Salary", aggregation: "average" });
  expect(result.columns[0]?.kind).toBe("identifier");
  expect(result.numeric.find((n) => n.column === "Salary")?.sum).toBeNull();
  expect(result.numeric.find((n) => n.column === "Salary")?.average).toBe(200);
  expect(() => validatePlan(plan({ measure: "Salary", semantics: "additive", aggregation: "sum" }), result)).toThrow();
});

it("rejects invalid marketing indicators and preserves confirmed finance totals", () => {
  const marketing = analyzeSheet({ name: "Marketing", rows: [
    ["Clicks", "Conversion Rate", "Spend", "Campaign"], [10, 0.1, 30, "A"], [20, 0.2, 70, "B"],
  ] });
  expect(marketing.numeric.find((n) => n.column === "Spend")?.sum).toBe(100);
  expect(() => validatePlan(plan({ indicators: [{ measure: "Conversion Rate", aggregation: "sum" }] }), marketing)).toThrow();
  const finance = analyzeSheet({ name: "Finance", rows: [
    ["Revenue", "Cost", "Unit Price", "Period"], [100, 40, 10, "2026-01-01"],
    [200, 70, 20, "2026-02-01"],
  ] }, {}, { semantics: { Revenue: "additive", Cost: "additive" } });
  expect(finance.numeric.find((n) => n.column === "Revenue")?.sum).toBe(300);
  expect(finance.numeric.find((n) => n.column === "Cost")?.sum).toBe(110);
  expect(finance.numeric.find((n) => n.column === "Unit Price")?.sum).toBeNull();
  expect(validatePlan(plan({ measure: "Revenue", semantics: "additive", aggregation: "sum", indicators: [
    { measure: "Cost", aggregation: "sum" },
  ] }), finance).indicators).toHaveLength(1);
  expect(validatePlan(plan({ measure: "Revenue", semantics: "additive", aggregation: "sum", indicators: [
    { measure: "Revenue", aggregation: "average" }, { measure: "Cost", aggregation: "sum" },
  ] }), finance).indicators).toEqual([{ measure: "Cost", aggregation: "sum" }]);
  expect(() => validatePlan(plan({ measure: "Revenue", semantics: "additive", aggregation: "sum", indicators: [
    { measure: "Unit Price", aggregation: "sum" },
  ] }), finance)).toThrow();
});

it("keeps quality exclusions and AI evidence free of category labels", () => {
  expect(() => validateSheet({ name: "Blank", rows: [["Value"], ["   "]] })).toThrow(DataParseError);
  const result = analyzeSheet({ name: "Private file", rows: [
    ["Phone", "Amount", "Region"], ["0123456789", "1,234", "Secret group"],
    ["0123456790", "2,345", "Other group"], [null, null, null],
  ] });
  expect(result.profile.blankRowsExcluded).toBe(1);
  expect(result.columns.find((c) => c.name === "Amount")?.ambiguous).toBe(true);
  expect(result.columns.find((c) => c.name === "Phone")?.kind).toBe("identifier");
  const payload = JSON.stringify(buildAiPayload(result));
  expect(payload).not.toContain("Secret group");
  expect(payload).not.toContain("0123456789");
  expect(payload).not.toContain("Private file");
});

it("calculates margin from compatible aggregate totals and recomputes for filters", () => {
  const sheet = { name: "Finance", rows: [
    ["Revenue USD", "Profit USD", "Region"],
    [100, 20, "North"], [200, 80, "South"], [0, 0, "North"],
  ] };
  const profile = analyzeSheet(sheet);
  expect(profile.columns.find((c) => c.name === "Revenue USD")?.semantics).toBe("additive");
  const choice = plan({ domain: "Finance", aggregation: "average", derived: {
    name: "Profit margin", level: "aggregate", scale: "percent", operation: "divide",
    left: "Profit USD", right: "Revenue USD",
  } });
  const { result } = executePlan(sheet, choice, profile);
  expect(result.derivedKpis[0]?.value).toBeCloseTo(33.3333333333);
  expect(result.derivedKpis[0]?.rowsUsed).toBe(3);
  const filtered = analyzeSheet(sheet, {}, { aggregateDerived: { ...choice.derived!, level: "aggregate", operation: "divide" },
    categoryFilter: { column: "Region", value: "North" } });
  expect(filtered.derivedKpis[0]?.value).toBe(20);
  expect(() => validatePlan({ ...choice, visualizations: ["trend"] }, profile)).toThrow();
  expect(validatePlan({ ...choice, measure: "Revenue USD", semantics: "additive",
    aggregation: "sum", dimension: "Region", visualizations: ["category"] }, profile).visualizations).toEqual(["category"]);
  const profit = executePlan(sheet, { ...choice, derived: { ...choice.derived!,
    name: "Net USD", operation: "subtract", scale: "none", left: "Revenue USD", right: "Profit USD" } }, profile);
  expect(profit.result.derivedKpis[0]?.value).toBe(200);
});

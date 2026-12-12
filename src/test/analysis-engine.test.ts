import { expect, it } from "vitest";
import { analyzeSheet, safeNumber } from "@/analysis/engine";

it("calculates verified measures while excluding identifiers", () => {
  const result = analyzeSheet({
    name: "Data",
    rows: [
      ["Code", "Amount", "Group", "Date"],
      ["A1", 1, "A", "2026-01-01"],
      ["A2", 2, "A", "2026-01-02"],
      ["A3", 3, "B", "2026-02-01"],
      ["A4", 4, "B", "2026-02-02"],
    ],
  });
  expect(result.profile.rowCount).toBe(4);
  expect(result.columns.find((column) => column.name === "Code")?.kind).toBe("identifier");
  expect(result.numeric).toHaveLength(1);
  expect(result.numeric[0]).toMatchObject({ sum: 10, average: 2.5, median: 2.5, min: 1, max: 4 });
  expect(result.categories[0]?.values.map(({ value }) => value)).toEqual([7, 3]);
  expect(result.trends[0]?.periods.map(({ value }) => value)).toEqual([3, 7]);
  expect(safeNumber("١٢٫٥")).toBe(12.5);
});

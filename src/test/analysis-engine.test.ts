import { expect, it } from "vitest";
import { analyzeSheet, safeNumber, safeDate, summarizeNumbers } from "@/analysis/engine";

it("calculates verified measures while excluding identifiers", () => {
  const result = analyzeSheet(
    {
      name: "Data",
      rows: [
        ["Code", "Amount", "Group", "Date"],
        ["A1", 1, "A", "2026-01-01"],
        ["A2", 2, "A", "2026-01-02"],
        ["A3", 3, "B", "2026-02-01"],
        ["A4", 4, "B", "2026-02-02"],
      ],
    },
    {},
    { semantics: { Amount: "additive" } },
  );
  expect(result.profile.rowCount).toBe(4);
  expect(result.columns.find((column) => column.name === "Code")?.kind).toBe("identifier");
  expect(result.numeric).toHaveLength(1);
  expect(result.numeric[0]).toMatchObject({ sum: 10, average: 2.5, median: 2.5, min: 1, max: 4 });
  expect(result.categories[0]?.values.map(({ value }) => value)).toEqual([7, 3]);
  expect(result.trends[0]?.periods.map(({ value }) => value)).toEqual([3, 7]);
  expect(safeNumber("١٢٫٥")).toBe(12.5);
});

it("excludes blank rows and unsafe sums, and avoids invalid period comparisons", () => {
  const sheet = {
    name: "Review",
    rows: [
      ["Phone", "Amount", "Unit Price", "Group", "Date"],
      ["0123456789", 0, 5, "A", "2024-01-01"],
      ["0123456790", 0, 5, "A", "2024-03-01"],
      ["0123456791", 0, 5, "B", "2024-04-01"],
      ["0123456792", 10, 5, "B", "2024-04-02"],
      [null, null, null, null, null],
    ],
  };
  const result = analyzeSheet(
    sheet,
    {},
    { measure: "Amount", aggregation: "sum", semantics: { Amount: "additive" } },
  );
  expect(result.profile.blankRowsExcluded).toBe(1);
  expect(result.profile.rowCount).toBe(4);
  expect(result.columns.find((c) => c.name === "Phone")?.kind).toBe("identifier");
  expect(result.numeric.find((n) => n.column === "Unit Price")?.sum).toBeNull();
  expect(result.numeric.find((n) => n.column === "Amount")?.outliers).toBe(1);
  expect(result.trends[0]?.periods[1]?.change).toBeNull();
  expect(result.trends[0]?.periods[2]?.growthRate).toBeNull();
  expect(result.trends[0]?.periods[2]?.comparisonBasis).toBe("observed");
  expect(result.trends[0]?.periods[2]?.lastObserved).toBe("2024-04-02");
  const filtered = analyzeSheet(
    sheet,
    {},
    {
      measure: "Amount",
      aggregation: "sum",
      semantics: { Amount: "additive" },
      categoryFilter: { column: "Group", value: "B" },
    },
  );
  expect(filtered.profile.rowCount).toBe(2);
  expect(filtered.profile.filteredRows).toBe(2);
  expect(filtered.numeric.find((n) => n.column === "Amount")?.sum).toBe(10);
  expect(
    analyzeSheet({ name: "Ambiguous", rows: [["Value"], ["1,234"], ["2,345"]] }).columns[0]
      ?.ambiguous,
  ).toBe(true);
});

it("resolves explicit locale formats without changing source cells", () => {
  expect(safeNumber("1,234")).toBeNull();
  expect(safeNumber("1,234", "thousands_comma")).toBe(1234);
  expect(safeNumber("1,234", "decimal_comma")).toBe(1.234);
  expect(safeDate("01/02/2024")).toBeNull();
  expect(safeDate("01/02/2024", "dmy")).toBe("2024-02-01");
  expect(safeDate("13/02/2024")).toBe("2024-02-13");
  const sheet = {
    name: "Localized",
    rows: [
      ["Amount", "Date"],
      ["1,234", "01/02/2024"],
      ["2,000", "02/02/2024"],
    ],
  };
  const result = analyzeSheet(
    sheet,
    { Amount: "numeric", Date: "date" },
    {
      numberFormats: { Amount: "thousands_comma" },
      dateFormats: { Date: "dmy" },
      semantics: { Amount: "additive" },
      measure: "Amount",
      aggregation: "sum",
    },
  );
  expect(result.numeric[0]?.sum).toBe(3234);
  expect(sheet.rows[1]?.[0]).toBe("1,234");
});

it("does not claim IQR outliers when spread is zero or observations are insufficient", () => {
  expect(summarizeNumbers([0, 0, 0, 0, 10])).toMatchObject({ outliers: null, outlierMethod: "unavailable_zero_iqr" });
  expect(summarizeNumbers([1, 2, 3])).toMatchObject({ outliers: null, outlierMethod: "insufficient" });
});

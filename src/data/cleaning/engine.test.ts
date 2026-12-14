import { describe, expect, it } from "vitest";
import readExcelFile from "read-excel-file/browser";
import type { DataWorkbook } from "../parse-file";
import { cleanTable } from "./engine";
import { exportCleanedXlsx } from "./export";
import { findTables } from "./ingest";

describe("cleaning known-result fixtures", () => {
  it("selects the raw sales table, reconstructs a verified total, preserves identifiers and reopens XLSX", async () => {
    const workbook: DataWorkbook = { sheets: [
      { name: "Report", rows: [["Monthly report", null], ["Metric", "Value"], ["Revenue", 900]] },
      { name: "Sales", rows: [
        ["Sales export"], [null], ["Order ID", "City", "Quantity", "Unit Price", "Total", "Date"],
        ["001", "Cairo", "٢", 10, 20, "2025-01-13"],
        [null, null, null, null, null, null],
        ["002", "cairo", 3, 10, 30, "13/01/2025"],
        ["Order ID", "City", "Quantity", "Unit Price", "Total", "Date"],
        ["003", "Cario", 4, 10, 40, "2025-01-15"],
        ["004", "New Cairo", 5, 10, 50, "2025-01-16"],
        ["005", "Cairo", 6, 10, 60, "2025-01-17"],
        ["006", "Cairo", 7, 10, null, "2025-01-18"],
        ["006", "Cairo", 7, 10, null, "2025-01-18"],
      ] },
    ] };
    const candidates = findTables(workbook);
    expect(candidates[0]?.sheet).toBe("Sales");
    expect(candidates[0]?.headerRow).toBe(3);
    const result = cleanTable(workbook, candidates[0]!, { verifiedUniqueColumn: "Order ID" });
    expect(result.rows).toHaveLength(6);
    expect(result.rows[0]?.values[0]).toBe("001");
    expect(result.rows[0]?.values[2]).toBe(2);
    expect(result.rows[5]?.values[4]).toBe(70);
    expect(result.rows[2]?.values[1]).toBe("Cario");
    expect(workbook.sheets[1]?.rows[10]?.[4]).toBeNull();
    expect(result.exclusions.some(x => x.reason === "blank_row")).toBe(true);
    expect(result.exclusions.some(x => x.reason === "repeated_header")).toBe(true);
    const blob = await exportCleanedXlsx(result);
    const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(blob);
    });
    const reopened = (await readExcelFile(buffer)).find(x => x.sheet === "Cleaned data")!.data;
    expect(reopened[1]?.[0]).toBe("001");
    expect(reopened[1]?.[2]).toBe(2);
    expect(reopened[6]?.[4]).toBe(70);
    expect(reopened[1]?.[5]).toBeInstanceOf(Date);
  });

  it("retains legitimate HR repeats and unresolved salaries", () => {
    const workbook: DataWorkbook = { sheets: [{ name: "HR", rows: [
      ["Employee ID", "Department", "Salary", "Month"],
      ["0007", "Finance", 1000, "2025-01-01"],
      ["0007", "Finanace", null, "2025-02-01"],
      ["0008", "Finance", 1200, "2025-01-01"],
    ] }] };
    const result = cleanTable(workbook, findTables(workbook)[0]!);
    expect(result.rows).toHaveLength(3);
    expect(result.rows[1]?.values[0]).toBe("0007");
    expect(result.rows[1]?.values[2]).toBeNull();
    expect(result.issues.find(x => x.id === "missing:3:2")?.policy).toBe("unresolved");
  });

  it("preserves ambiguous property data, outliers, and similar distinct locations", () => {
    const workbook: DataWorkbook = { sheets: [{ name: "Properties", rows: [
      ["Property Code", "Location", "Price", "Date"],
      ["0001", "Cairo", 100, "01/02/2025"],
      ["0002", "New Cairo", 999999, "2025-02-14"],
      ["0003", "Cairo", null, "2025-02-15"],
    ] }] };
    const result = cleanTable(workbook, findTables(workbook)[0]!);
    expect(result.rows[0]?.values[3]).toBe("01/02/2025");
    expect(result.rows[1]?.values[2]).toBe(999999);
    expect(result.rows[1]?.values[1]).toBe("New Cairo");
    expect(result.rows[2]?.values[2]).toBeNull();
  });

  it("keeps the first record in a headerless table and neutralizes spreadsheet formulas on export", async () => {
    const workbook: DataWorkbook = { sheets: [{ name: "Raw", rows: [
      ["Cairo", "=2+2", 10], ["Giza", "ordinary", 20], ["Alex", "safe", 30],
    ] }] };
    const candidate = findTables(workbook)[0]!;
    expect(candidate.headerRow).toBeNull();
    const result = cleanTable(workbook, candidate);
    expect(result.rows).toHaveLength(3);
    const blob = await exportCleanedXlsx(result);
    const buffer = await new Promise<ArrayBuffer>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result as ArrayBuffer); reader.onerror = () => reject(reader.error); reader.readAsArrayBuffer(blob); });
    const reopened = (await readExcelFile(buffer)).find(x => x.sheet === "Cleaned data")!.data;
    expect(reopened[1]?.[0]).toBe("Cairo");
    expect(reopened[1]?.[1]).toBe("'=2+2");
  });
});

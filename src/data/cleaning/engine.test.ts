import { describe, expect, it } from "vitest";
import readExcelFile from "read-excel-file/browser";
import type { DataWorkbook } from "../parse-file";
import { applyManualDecision, cleanTable, hasVerifiedTotalRule, issueCounts, parseSafeDate } from "./engine";
import { cleanedFilename, exportCleanedXlsx } from "./export";
import { findTables } from "./ingest";
import { verifyCleaning } from "./tools";

describe("cleaning known-result fixtures", () => {
  it("keeps literal headers distinct from generated labels through export and re-upload", async () => {
    const rows = [
      ["Asset Code", "Score", "score", "Score (2)", null, "Column 5", "Column 5 (2)"],
      ["001", 11, 12, 13, 14, 15, 16],
      ["002", 21, 22, 23, 24, 25, 26],
      ["003", 31, 32, 33, 34, 35, 36],
    ];
    const workbook: DataWorkbook = { sheets: [{ name: "Calibrations", rows }] };
    const candidates = findTables(workbook);
    expect(candidates[0]?.headerRow).toBe(1);
    const result = cleanTable(workbook, candidates[0]!);
    const headers = ["Asset Code", "Score", "score (3)", "Score (2)", "Column 5 (3)", "Column 5", "Column 5 (2)"];
    expect(result.headers).toEqual(headers);
    expect(result.changes.filter(change => change.method === "header_name").map(change => change.source.column)).toEqual([3, 5]);
    expect(verifyCleaning({ workbook, candidates }, result).ok).toBe(true);
    const blob = await exportCleanedXlsx(result);
    const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(blob);
    });
    const [reopened] = await readExcelFile(buffer);
    expect(reopened?.data).toEqual([headers, ...rows.slice(1)]);
    const uploaded = { sheets: [{ name: reopened!.sheet, rows: reopened!.data }] };
    expect(cleanTable(uploaded, findTables(uploaded)[0]!).headers).toEqual(headers);
  });

  it("rejects a reported repair missing from the actual cleaned cells", () => {
    const workbook: DataWorkbook = { sheets: [{ name: "Calibration", rows: [
      ["Asset Code", "Score"], ["001", "12"], ["002", 20], ["003", 24],
    ] }] };
    const candidates = findTables(workbook);
    const result = cleanTable(workbook, candidates[0]!);
    expect(result.rows[0]?.values[1]).toBe(12);
    expect(verifyCleaning({ workbook, candidates }, result).ok).toBe(true);
    const rows = [{ ...result.rows[0]!, values: ["001", "12"] }, ...result.rows.slice(1)];
    expect(verifyCleaning({ workbook, candidates }, { ...result, rows })).toMatchObject({
      ok: false, errors: ["unapplied_change"],
    });
  });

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
    const result = cleanTable(workbook, candidates[0]!, { verifiedUniqueColumn: "Order ID", verifiedTotalRule: true });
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
    expect((await readExcelFile(buffer)).map(x => x.sheet)).toEqual(["Cleaned data"]);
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

  it("re-uploads business data instead of a larger legacy audit log", async () => {
    const workbook: DataWorkbook = { sheets: [
      { name: "Cleaned data", rows: [["Order ID", "City", "Total"], ["001", "Cairo", 10], ["002", "Giza", 20], ["003", "Alex", null]] },
      { name: "Cleaning audit", rows: [["Sheet", "Row", "Column", "Action", "Before", "After", "Basis"], ...Array.from({ length: 30 }, (_, i) => ["Raw", i + 1, 1, "number_parse", "1", 1, "observed"])] },
    ] };
    expect(findTables(workbook).map(c => c.sheet)).toEqual(["Cleaned data"]);
    const result = cleanTable(workbook, findTables(workbook)[0]!);
    const blob = await exportCleanedXlsx(result);
    const buffer = await new Promise<ArrayBuffer>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result as ArrayBuffer); reader.onerror = () => reject(reader.error); reader.readAsArrayBuffer(blob); });
    const reopened = await readExcelFile(buffer);
    expect(reopened.map(s => s.sheet)).toEqual(["Cleaned data"]);
    expect(reopened[0]?.data[1]?.[0]).toBe("001");
    expect(findTables({ sheets: reopened.map(s => ({ name: s.sheet, rows: s.data })) })[0]?.sheet).toBe("Cleaned data");
    expect(cleanedFilename("orders_cleaned_cleaned.xlsx")).toBe("orders_cleaned.xlsx");
  });

  it("keeps unresolved values counted and exports a verified manual repair", async () => {
    const workbook: DataWorkbook = { sheets: [{ name: "HR", rows: [["Employee ID", "Salary", "Department"], ["0001", 100, "HR"], ["0002", null, "HR"], ["0003", 120, "Ops"]] }] };
    const candidate = findTables(workbook)[0]!;
    const base = cleanTable(workbook, candidate);
    const initial = issueCounts(base);
    expect(initial.found).toBe(initial.fixed + initial.review);
    expect(base.issues.filter(i => i.policy !== "automatic")).toHaveLength(initial.review);
    const kept = applyManualDecision(base, "missing:3:1", "preserve");
    expect(issueCounts(kept).review).toBe(initial.review);
    const corrected = applyManualDecision(kept, "missing:3:1", "value", "110");
    expect(issueCounts(corrected)).toEqual({ found: initial.found, fixed: initial.fixed + 1, review: initial.review - 1 });
    const blob = await exportCleanedXlsx(corrected);
    const buffer = await new Promise<ArrayBuffer>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result as ArrayBuffer); reader.onerror = () => reject(reader.error); reader.readAsArrayBuffer(blob); });
    const reopened = await readExcelFile(buffer);
    expect(reopened[0]?.data[2]?.[1]).toBe(110);
    expect(workbook.sheets[0]?.rows[2]?.[1]).toBeNull();
  });

  it("requires an explicit verified relationship before filling a missing total", () => {
    const workbook: DataWorkbook = { sheets: [{ name: "Orders", rows: [["Order ID", "Quantity", "Unit Price", "Total"], ["001",1,10,10], ["002",2,10,20], ["003",3,10,30], ["004",4,10,40], ["005",5,10,50], ["006",6,10,null]] }] };
    const candidate = findTables(workbook)[0]!;
    expect(cleanTable(workbook, candidate).rows[5]?.values[3]).toBeNull();
    expect(hasVerifiedTotalRule("Total = Quantity * Unit Price")).toBe(true);
    expect(cleanTable(workbook, candidate, { verifiedTotalRule: true }).rows[5]?.values[3]).toBe(60);
  });

  it("parses equal day and month and uses only consistent column evidence for other dates", () => {
    expect(parseSafeDate("11/11/2025").value?.toISOString().slice(0, 10)).toBe("2025-11-11");
    const workbook: DataWorkbook = { sheets: [{ name: "Dates", rows: [["Record ID", "Event Date"], ["001", "13/01/2025"], ["002", "14/01/2025"], ["003", "02/03/2025"], ["004", "11/11/2025"]] }] };
    const result = cleanTable(workbook, findTables(workbook)[0]!);
    expect((result.rows[2]?.values[1] as Date).toISOString().slice(0, 10)).toBe("2025-03-02");
    expect(workbook.sheets[0]?.rows[3]?.[1]).toBe("02/03/2025");
  });

  it("removes only exact rows under an established unique key and preserves conflicting records", () => {
    const workbook: DataWorkbook = { sheets: [{ name: "Records", rows: [["Record ID", "Amount"], ["001", 10], ["001", 10], ["002", 20], ["002", 25], ["003", 30], ["004", 40], ["005", 50], ["006", 60]] }] };
    const candidate = findTables(workbook)[0]!;
    const result = cleanTable(workbook, candidate, { verifiedUniqueColumn: "Record ID" });
    expect(result.rows).toHaveLength(7);
    expect(result.exclusions.filter(item => item.reason === "verified_duplicate_key_and_record")).toHaveLength(1);
    expect(result.rows.filter(row => row.values[0] === "002")).toHaveLength(2);
    expect(result.issues.find(item => item.id === "duplicate:3")?.policy).toBe("automatic");
    const conflict = result.issues.find(item => item.id === "duplicate:5");
    expect(conflict?.policy).toBe("unresolved");
    expect(conflict?.operation).toBeUndefined();
  });

  it("supports an explicit duplicate exclusion with an undoable source record", () => {
    const workbook: DataWorkbook = { sheets: [{ name: "Records", rows: [["Record ID", "Amount"], ["001", 10], ["001", 10], ["002", 20], ["003", 30]] }] };
    const candidates = findTables(workbook);
    const base = cleanTable(workbook, candidates[0]!);
    expect(base.rows).toHaveLength(4);
    const excluded = applyManualDecision(base, "duplicate:3", "exclude");
    expect(excluded.rows).toHaveLength(3);
    expect(excluded.exclusions.some(item => item.reason === "user_approved_duplicate" && item.source.row === 3)).toBe(true);
    expect(verifyCleaning({ workbook, candidates }, excluded).ok).toBe(true);
    expect(base.rows).toHaveLength(4);
  });

  it("counts a severely incomplete record once while keeping each missing cell editable", () => {
    const workbook: DataWorkbook = { sheets: [{ name: "Records", rows: [["Record ID", "A", "B", "C"], ["001", 1, 2, 3], ["002", 2, 3, 4], ["003", 3, 4, 5], ["004", null, null, null]] }] };
    const candidate = findTables(workbook)[0]!;
    const base = cleanTable(workbook, candidate);
    expect(base.issues.filter(item => item.group === "incomplete_records")).toHaveLength(3);
    expect(issueCounts(base)).toEqual({ found: 1, fixed: 0, review: 1 });
    const one = applyManualDecision(base, "missing:5:1", "value", "4");
    expect(issueCounts(one)).toEqual({ found: 1, fixed: 0, review: 1 });
    const all = applyManualDecision(applyManualDecision(one, "missing:5:2", "value", "5"), "missing:5:3", "value", "6");
    expect(issueCounts(all)).toEqual({ found: 1, fixed: 1, review: 0 });
    expect(all.rows[3]?.values).toEqual(["004", 4, 5, 6]);
  });
});

import writeExcelFile, { type Row } from "write-excel-file/browser";
import type { Cell } from "../parse-file";
import type { CleaningResult } from "./types";

function safeString(value: string): string {
  return /^[\s\u0000-\u001f]*[=+@\-\t\r]/.test(value) ? `'${value}` : value;
}
function cell(value: Cell) {
  if (value === null) return null;
  if (value instanceof Date) return { value, type: Date, format: "yyyy-mm-dd" };
  if (typeof value === "number") return { value, type: Number };
  if (typeof value === "boolean") return { value, type: Boolean };
  return { value: safeString(value), type: String };
}
const text = (value: string): Row[number] => ({ value: safeString(value), type: String });

export function cleanedFilename(originalName: string): string {
  const base = (originalName.replace(/\.[^.]+$/, "").replace(/(?:_cleaned)+$/i, "").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").slice(0, 100) || "dataset");
  return `${base}_cleaned.xlsx`;
}

export async function exportCleanedXlsx(result: CleaningResult): Promise<Blob> {
  const estimated = estimatedCells(result);
  const data: Row[] = [result.headers.map(text), ...result.rows.map(row => row.values.map((value, index) => {
    const item = cell(value);
    const key = `${row.sourceRow}:${result.columns[index]!.sourceColumn}`;
    return item && estimated.has(key) ? { ...item, backgroundColor: "#FFF0C2" } : item;
  }))];
  return writeExcelFile(data, { sheet: "Cleaned data", stickyRowsCount: 1 }).toBlob();
}

export function estimatedCells(result: CleaningResult) {
  const latest = new Map(result.changes.map(change => [`${change.source.row}:${change.source.column}`, change]));
  const retained = new Set(result.rows.map(row => row.sourceRow));
  return new Map([...latest].filter(([, change]) => change.basis === "estimated" && retained.has(change.source.row)));
}

export function exportEstimateRecord(result: CleaningResult, headers: string[]): Blob {
  const excelRows = new Map(result.rows.map((row, index) => [row.sourceRow, index + 2]));
  const rows = [...estimatedCells(result).values()].map(change => [
    change.source.row,
    excelRows.get(change.source.row),
    result.columns.find(column => column.sourceColumn === change.source.column)?.name,
    change.after instanceof Date ? change.after.toISOString().slice(0, 10) : change.after,
  ]);
  const csv = [headers, ...rows].map(row => row.map(value => {
    const content = typeof value === "string" ? safeString(value) : String(value ?? "");
    return `"${content.replaceAll('"', '""')}"`;
  }).join(",")).join("\r\n");
  return new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
}

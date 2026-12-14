import writeExcelFile, { type Row } from "write-excel-file/browser";
import type { Cell } from "../parse-file";
import type { CleaningResult } from "./types";

function safeString(value: string): string {
  return /^[\s\u0000-\u001f]*[=+@\-\t\r]/.test(value) ? `'${value}` : value;
}
function cell(value: Cell): Row[number] {
  if (value === null) return null;
  if (value instanceof Date) return { value, type: Date, format: "yyyy-mm-dd" };
  if (typeof value === "number") return { value, type: Number };
  if (typeof value === "boolean") return { value, type: Boolean };
  return { value: safeString(value), type: String };
}
const text = (value: string): Row[number] => ({ value: safeString(value), type: String });

export function cleanedFilename(originalName: string): string {
  const base = originalName.replace(/\.[^.]+$/, "").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").slice(0, 100) || "dataset";
  return `${base}_cleaned.xlsx`;
}

export async function exportCleanedXlsx(result: CleaningResult): Promise<Blob> {
  const data: Row[] = [result.headers.map(text), ...result.rows.map(row => row.values.map(cell))];
  const audit: Row[] = [
    ["Sheet", "Row", "Column", "Action", "Before", "After", "Basis"].map(text),
    ...result.changes.map(change => [
      text(change.source.sheet), cell(change.source.row), cell(change.source.column), text(change.method),
      text(String(change.before ?? "")), text(String(change.after ?? "")), text(change.basis),
    ]),
    ...result.exclusions.map(excluded => [
      text(excluded.source.sheet), cell(excluded.source.row), cell(excluded.source.column), text(excluded.reason),
      text(excluded.values.map(v => String(v ?? "")).join(" | ")), text(""), text("observed"),
    ]),
  ];
  return writeExcelFile([
    { sheet: "Cleaned data", data, stickyRowsCount: 1 },
    { sheet: "Cleaning audit", data: audit, stickyRowsCount: 1 },
  ]).toBlob();
}

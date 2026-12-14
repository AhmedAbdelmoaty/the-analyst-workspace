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
  const base = (originalName.replace(/\.[^.]+$/, "").replace(/(?:_cleaned)+$/i, "").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").slice(0, 100) || "dataset");
  return `${base}_cleaned.xlsx`;
}

export async function exportCleanedXlsx(result: CleaningResult): Promise<Blob> {
  const data: Row[] = [result.headers.map(text), ...result.rows.map(row => row.values.map(cell))];
  return writeExcelFile(data, { sheet: "Cleaned data", stickyRowsCount: 1 }).toBlob();
}

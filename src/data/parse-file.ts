import Papa from "papaparse";
import readExcelFile from "read-excel-file/browser";
import { validateDataFile } from "./file-validation";
import { DataParseError } from "./sheet-validation";

export type Cell = string | number | boolean | Date | null;
export interface DataSheet {
  name: string;
  rows: Cell[][];
}
export interface DataWorkbook {
  sheets: DataSheet[];
}
export async function parseDataFile(file: File): Promise<DataWorkbook> {
  const valid = validateDataFile(file);
  if (!valid.ok)
    throw new DataParseError(valid.reason === "file-too-large" ? "limits" : "unsupported");
  try {
    if (valid.extension === "xlsx") {
      const sheets = await readExcelFile(file);
      if (!sheets.length || sheets.length > 20) throw new DataParseError("limits");
      return { sheets: sheets.map(({ sheet, data }) => ({ name: sheet, rows: data })) };
    }
    const buffer = await file.arrayBuffer();
    const source = new TextDecoder("utf-8", { fatal: true }).decode(buffer).replace(/^\uFEFF/, "");
    const parsed = Papa.parse<string[]>(source, { skipEmptyLines: "greedy", dynamicTyping: false });
    if (parsed.errors.length) throw new DataParseError("malformed");
    return { sheets: [{ name: file.name, rows: parsed.data as Cell[][] }] };
  } catch (error) {
    if (error instanceof DataParseError) throw error;
    throw new DataParseError("malformed");
  }
}

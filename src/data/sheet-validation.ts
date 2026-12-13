import type { Cell, DataSheet } from "./parse-file";
import { MAX_COLUMNS, MAX_ROWS } from "./file-validation";

export type ParseErrorCode = "malformed" | "empty" | "headers" | "limits" | "unsupported";
export class DataParseError extends Error {
  constructor(public readonly code: ParseErrorCode) {
    super(code);
  }
}

export function validateSheet(sheet: DataSheet): {
  headers: string[];
  rows: Cell[][];
  blankRows: number;
} {
  const [header, ...rows] = sheet.rows;
  if (
    !header ||
    !rows.length ||
    rows.every((row) => row.every((cell) => cell == null || cell === ""))
  ) {
    throw new DataParseError("empty");
  }
  if (header.length > MAX_COLUMNS || rows.length > MAX_ROWS) throw new DataParseError("limits");
  const headers = header.map((value) => String(value ?? "").trim());
  if (
    !headers.length ||
    headers.some((name) => !name) ||
    new Set(headers.map((name) => name.toLocaleLowerCase())).size !== headers.length
  ) {
    throw new DataParseError("headers");
  }
  if (
    rows.some(
      (row) =>
        row.length > headers.length && row.slice(headers.length).some((v) => v != null && v !== ""),
    )
  ) {
    throw new DataParseError("malformed");
  }
  const nonblank = rows.filter((row) =>
    row.some((value) => value != null && String(value).trim() !== ""),
  );
  if (!nonblank.length) throw new DataParseError("empty");
  return {
    headers,
    rows: nonblank.map((row) => headers.map((_, i) => row[i] ?? null)),
    blankRows: rows.length - nonblank.length,
  };
}

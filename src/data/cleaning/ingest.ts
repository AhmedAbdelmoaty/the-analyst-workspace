import { MAX_COLUMNS, MAX_ROWS } from "../file-validation";
import { parseDataFile, type Cell, type DataWorkbook } from "../parse-file";
import type { CleaningSession, TableCandidate } from "./types";

const filled = (v: Cell) => v !== null && String(v).trim() !== "";
const density = (row: Cell[]) => row.filter(filled).length;
const texty = (v: Cell) => typeof v === "string" && !!v.trim() && !/^[-+]?\d+(?:[.,]\d+)?$/.test(v.trim());
const cellKind = (v: Cell) => v instanceof Date ? "date" : typeof v === "number" ? "number" : typeof v === "boolean" ? "boolean" : texty(v) ? "text" : filled(v) ? "number" : "empty";
const HEADER_HINT = /id|name|city|department|date|price|quantity|total|amount|status|region|code|رقم|اسم|مدينة|قسم|تاريخ|سعر|كمية|إجمالي|حالة|منطقة/i;
const auditHeaders = new Set(["sheet", "row", "column", "action", "before", "after", "basis"]);
function isCleaningHistory(name: string, rows: Cell[][]): boolean {
  if (/^(cleaning audit|transformation history|سجل التنظيف)$/i.test(name.trim())) return true;
  return rows.slice(0, 8).some(row => {
    const labels = new Set(row.map(v => String(v ?? "").trim().toLowerCase()));
    return [...auditHeaders].filter(label => labels.has(label)).length >= 5;
  });
}

function makeCandidate(workbook: DataWorkbook, sheetIndex: number, start: number, end: number, ordinal: number): TableCandidate | null {
  const sheet = workbook.sheets[sheetIndex];
  if (!sheet) return null;
  const rows = sheet.rows;
  const dense = Array.from({ length: end - start + 1 }, (_, i) => start + i).filter(i => density(rows[i] ?? []) >= 2);
  if (dense.length < 2) return null;
  const candidates = dense.slice(0, 4).map(i => {
    const row = rows[i] ?? [];
    const next = dense.filter(j => j > i).slice(0, 5).map(j => rows[j] ?? []);
    const n = density(row);
    const width = Math.max(...next.map(r => density(r)), 0);
    const names = row.filter(filled).map(v => String(v).trim().toLowerCase());
    const unique = new Set(names).size / Math.max(1, names.length);
    const textRatio = row.filter(texty).length / Math.max(1, n);
    const followingNumbers = !row.some(v => cellKind(v) === "number") && next.some(r => r.some(v => cellKind(v) === "number"));
    const kindSimilarity = next.length ? next.reduce<number>((sum, r) => sum + row.reduce<number>((s, v, k) => s + (cellKind(v) === cellKind(r[k] ?? null) ? 1 : 0), 0) / Math.max(row.length, 1), 0) / next.length : 0;
    const score = textRatio * 3 + unique + (followingNumbers ? 0.7 : 0) + (n >= Math.max(2, width * 0.7) ? 0.6 : 0) - kindSimilarity * 1.2 - (next.length < 2 ? 2 : 0);
    return { i, score, n, textRatio, followingNumbers, kindSimilarity, hint: row.some(v => typeof v === "string" && HEADER_HINT.test(v)) };
  });
  const best = candidates.sort((a, b) => b.score - a.score)[0];
  if (!best) return null;
  const hasHeader = best.textRatio >= 0.55 && best.score >= 2.2 && (best.hint || best.followingNumbers || best.kindSimilarity < 0.65);
  const headerRow = hasHeader ? (dense.find(i => i < best.i && JSON.stringify((rows[i] ?? []).map(v => String(v ?? "").trim().toLocaleLowerCase())) === JSON.stringify((rows[best.i] ?? []).map(v => String(v ?? "").trim().toLocaleLowerCase()))) ?? best.i) : null;
  const firstDataRow = headerRow === null ? dense[0] : headerRow + 1;
  if (firstDataRow === undefined || firstDataRow > end) return null;
  const dataRows = Array.from({ length: end - firstDataRow + 1 }, (_, i) => firstDataRow + i).filter(i => (rows[i] ?? []).some(filled));
  const usedColumns = new Set<number>();
  for (const i of [headerRow, ...dataRows].filter((i): i is number => i !== null)) {
    (rows[i] ?? []).forEach((v, j) => { if (filled(v)) usedColumns.add(j); });
  }
  const columns = [...usedColumns].sort((a, b) => a - b);
  if (columns.length < 2 || columns.length > MAX_COLUMNS || dataRows.length > MAX_ROWS) return null;
  const maxWidth = Math.max(...dataRows.slice(0, 30).map(i => density(rows[i] ?? [])));
  const regularity = dataRows.slice(0, 30).filter(i => density(rows[i] ?? []) >= Math.max(2, maxWidth * 0.6)).length / Math.min(dataRows.length, 30);
  const headerNames = headerRow === null ? [] : columns.map(i => String(rows[headerRow]?.[i] ?? ""));
  const businessSignals = headerNames.filter(name => HEADER_HINT.test(name)).length;
  const reportPenalty = /summary|report|pivot|ملخص|تقرير/i.test(sheet.name) ? 7 : 0;
  const score = Math.round((Math.min(dataRows.length, 50) * 0.35 + columns.length + regularity * 8 + (hasHeader ? 3 : 0) + Math.min(6, businessSignals * 1.5) - reportPenalty) * 10) / 10;
  const headerOptions = candidates.filter(x => x.textRatio >= 0.5 && x.hint && x.i < dataRows.at(-1)!).map(x => x.i + 1);
  return {
    id: `${sheetIndex}:${ordinal}`, sheetIndex, sheet: sheet.name, headerRow: headerRow === null ? null : headerRow + 1,
    firstDataRow: firstDataRow + 1, lastDataRow: dataRows.at(-1)! + 1, columns, score,
    headerOptions: [...new Set(headerOptions)],
    preview: dataRows.slice(0, 3).map(i => columns.map(j => String(rows[i]?.[j] ?? ""))),
    ...(regularity < 0.6 ? { warning: "irregular" } : {}),
  };
}

export function findTables(workbook: DataWorkbook): TableCandidate[] {
  const found: TableCandidate[] = [];
  workbook.sheets.forEach((sheet, sheetIndex) => {
    if (isCleaningHistory(sheet.name, sheet.rows)) return;
    let start = -1; let lastContent = -1; let ordinal = 0;
    sheet.rows.forEach((row, i) => {
      if (density(row) >= 2 && start < 0) start = i;
      if (start >= 0 && row.some(filled)) lastContent = i;
      if (start >= 0 && i - lastContent > 2) {
        const candidate = makeCandidate(workbook, sheetIndex, start, lastContent, ordinal++);
        if (candidate) found.push(candidate);
        start = -1;
      }
    });
    if (start >= 0) {
      const candidate = makeCandidate(workbook, sheetIndex, start, lastContent, ordinal);
      if (candidate) found.push(candidate);
    }
  });
  return found.sort((a, b) => b.score - a.score);
}

export async function ingestFile(file: File): Promise<CleaningSession> {
  const workbook = await parseDataFile(file);
  const candidates = findTables(workbook);
  if (!candidates.length) throw new Error("NO_TABULAR_DATA");
  return { workbook, candidates };
}

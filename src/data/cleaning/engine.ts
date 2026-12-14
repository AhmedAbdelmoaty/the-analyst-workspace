import type { Cell, DataWorkbook } from "../parse-file";
import type { Change, CleaningResult, CleaningValue, ColumnProfile, ColumnType, QualityIssue, SourceRef, TableCandidate } from "./types";

const ID = /(^|[\s_-])(id|identifier|code|sku|phone|mobile|tel|postal|zip|رقم|معرف|هوية|كود|رمز|هاتف|جوال|تليفون)([\s_-]|$)/i;
const CITY = /city|town|governorate|مدينة|محافظة/i;
const DEPT = /department|dept|قسم|إدارة/i;
const TOTAL = /total|amount|revenue|الإجمالي|الاجمالي|مجموع/i;
const QUANTITY = /quantity|qty|units|كمية|عدد الوحدات/i;
const PRICE = /unit.?price|price.?per|سعر الوحدة|ثمن الوحدة/i;
const DATE = /date|time|تاريخ|وقت/i;
const PERCENT = /percent|percentage|rate|نسبة|معدل/i;
const blank = (v: Cell) => v === null || (typeof v === "string" && v.trim() === "");
const digits = (s: string) => s.replace(/[٠-٩۰-۹]/g, c => String("٠١٢٣٤٥٦٧٨٩".indexOf(c) >= 0 ? "٠١٢٣٤٥٦٧٨٩".indexOf(c) : "۰۱۲۳۴۵۶۷۸۹".indexOf(c)));
const plain = (v: Cell) => v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? "");
const reference = (sheet: string, row: number, column: number): SourceRef => ({ sheet, row, column });

export function parseSafeNumber(value: Cell): { value: number | null; ambiguous: boolean; unit?: string; percentage?: boolean } {
  if (typeof value === "number") return { value: Number.isFinite(value) ? value : null, ambiguous: false };
  if (typeof value !== "string" || !value.trim()) return { value: null, ambiguous: false };
  let s = digits(value.trim()).replace(/\u00a0/g, " ");
  const percentage = /[%٪]$/.test(s);
  if (percentage) s = s.replace(/[%٪]$/, "").trim();
  const currency = s.match(/^(?:[$€£]|EGP|USD|EUR|جنيه|ر\.س)\s*/i) ?? s.match(/\s*(?:[$€£]|EGP|USD|EUR|جنيه|ر\.س)$/i);
  const unit = currency?.[0].trim();
  if (currency) s = s.replace(currency[0], "").trim();
  s = s.replace(/\u066b/g, ".").replace(/\u066c/g, ",").replace(/\s/g, "");
  if (!/^[-+]?\d[\d.,]*$/.test(s)) return { value: null, ambiguous: false, unit, percentage };
  const commas = (s.match(/,/g) ?? []).length, dots = (s.match(/\./g) ?? []).length;
  if (commas && dots) {
    const decimal = s.lastIndexOf(",") > s.lastIndexOf(".") ? "," : ".";
    const groups = s.split(decimal)[0].split(decimal === "," ? "." : ",");
    if (groups.slice(1).some(g => g.length !== 3) || s.split(decimal).length !== 2) return { value: null, ambiguous: true, unit, percentage };
    s = decimal === "," ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (commas || dots) {
    const sep = commas ? "," : ".";
    const parts = s.split(sep);
    if (parts.length > 2) {
      if (parts.slice(1).some(g => g.length !== 3)) return { value: null, ambiguous: true, unit, percentage };
      s = parts.join("");
    } else if (parts[1]?.length === 3) {
      return { value: null, ambiguous: true, unit, percentage };
    } else if (sep === ",") s = s.replace(",", ".");
  }
  const number = Number(s);
  return { value: Number.isFinite(number) ? number : null, ambiguous: false, unit, percentage };
}

export function parseSafeDate(value: Cell): { value: Date | null; ambiguous: boolean } {
  if (value instanceof Date) return { value: Number.isFinite(value.getTime()) ? value : null, ambiguous: false };
  if (typeof value !== "string") return { value: null, ambiguous: false };
  const s = digits(value.trim());
  let year: number, month: number, day: number;
  const iso = s.match(/^(\d{4})[-/]([0-1]?\d)[-/]([0-3]?\d)$/);
  if (iso) { year = +iso[1]; month = +iso[2]; day = +iso[3]; }
  else {
    const local = s.match(/^([0-3]?\d)[-/]([0-3]?\d)[-/](\d{4})$/);
    if (!local) return { value: null, ambiguous: false };
    const a = +local[1], b = +local[2]; year = +local[3];
    if (a <= 12 && b <= 12) return { value: null, ambiguous: true };
    day = a > 12 ? a : b; month = a > 12 ? b : a;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return { value: date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null, ambiguous: false };
}

function typeOfColumn(name: string, values: Cell[]): { type: ColumnType; ambiguous: number; semantic: string; leadingZero: boolean } {
  const observed = values.filter(v => !blank(v));
  const leadingZero = observed.some(v => typeof v === "string" && /^0[0-9٠-٩۰-۹]{2,}$/.test(v.trim()));
  if (ID.test(name) || leadingZero || observed.some(v => typeof v === "string" && /^\+?\d{10,15}$/.test(digits(v.trim())))) return { type: "identifier", ambiguous: 0, semantic: "identifier", leadingZero };
  if (DATE.test(name) || observed.filter(v => v instanceof Date).length > observed.length / 2) {
    const parsed = observed.map(parseSafeDate);
    return { type: "date", ambiguous: parsed.filter(x => x.ambiguous).length, semantic: "date", leadingZero };
  }
  const numeric = observed.map(parseSafeNumber);
  const n = numeric.filter(x => x.value !== null).length;
  if (PERCENT.test(name) && n >= Math.max(1, observed.length * 0.7)) return { type: "percentage", ambiguous: numeric.filter(x => x.ambiguous).length, semantic: "percentage", leadingZero };
  if (n >= Math.max(1, observed.length * 0.8)) return { type: "number", ambiguous: numeric.filter(x => x.ambiguous).length, semantic: PRICE.test(name) ? "unit_price" : QUANTITY.test(name) ? "quantity" : TOTAL.test(name) ? "total" : "number", leadingZero };
  if (observed.every(v => typeof v === "boolean" || /^(true|false|yes|no|نعم|لا)$/i.test(plain(v)))) return { type: "boolean", ambiguous: 0, semantic: "boolean", leadingZero };
  const distinct = new Set(observed.map(v => plain(v).trim().toLocaleLowerCase())).size;
  if (CITY.test(name) || DEPT.test(name) || distinct <= Math.max(12, observed.length * 0.35)) return { type: "category", ambiguous: 0, semantic: CITY.test(name) ? "city" : DEPT.test(name) ? "department" : "category", leadingZero };
  return { type: n > 0 ? "mixed" : "text", ambiguous: numeric.filter(x => x.ambiguous).length, semantic: "text", leadingZero };
}

function issue(id: string, kind: QualityIssue["kind"], policy: QualityIssue["policy"], message: string, source: SourceRef, more: Partial<QualityIssue> = {}): QualityIssue {
  return { id, kind, policy, message, source, ...more };
}

export function cleanTable(workbook: DataWorkbook, candidate: TableCandidate): CleaningResult {
  const sheet = workbook.sheets[candidate.sheetIndex];
  const header = candidate.headerRow === null ? null : sheet.rows[candidate.headerRow - 1];
  const seenHeaders = new Map<string, number>();
  const headers = candidate.columns.map((c, i) => {
    const raw = String(header?.[c] ?? "").trim();
    const base = raw || `Column ${i + 1}`;
    const key = base.toLocaleLowerCase();
    const count = (seenHeaders.get(key) ?? 0) + 1; seenHeaders.set(key, count);
    return count === 1 ? base : `${base} (${count})`;
  });
  const issues: QualityIssue[] = [], changes: Change[] = [], exclusions: CleaningResult["exclusions"] = [];
  headers.forEach((name, i) => {
    const original = header?.[candidate.columns[i]] ?? null;
    if (name !== plain(original).trim()) {
      const source = reference(sheet.name, candidate.headerRow ?? 0, candidate.columns[i] + 1);
      changes.push({ source, before: original, after: name, method: "header_name", basis: "observed" });
    }
  });
  const sourceRows = [] as { sourceRow: number; values: Cell[] }[];
  for (let rowNo = candidate.firstDataRow; rowNo <= candidate.lastDataRow; rowNo++) {
    const raw = sheet.rows[rowNo - 1] ?? [];
    const values = candidate.columns.map(c => raw[c] ?? null);
    if (raw.every(blank)) { exclusions.push({ source: reference(sheet.name, rowNo, 0), reason: "blank_row", values: raw }); continue; }
    const sameHeader = header && candidate.columns.every((c, i) => plain(raw[c] ?? null).trim().toLocaleLowerCase() === plain(header[c] ?? null).trim().toLocaleLowerCase());
    if (sameHeader) { exclusions.push({ source: reference(sheet.name, rowNo, 0), reason: "repeated_header", values: raw }); continue; }
    if (raw.some((v, c) => !candidate.columns.includes(c) && !blank(v))) {
      issues.push(issue(`structure:${rowNo}`, "structure", "review", "Non-table content appears beside this row and remains in the audit record.", reference(sheet.name, rowNo, 0)));
      exclusions.push({ source: reference(sheet.name, rowNo, 0), reason: "non_table_cells", values: raw });
    }
    sourceRows.push({ sourceRow: rowNo, values });
  }
  if (!sourceRows.length) throw new Error("NO_DATA_ROWS");
  const columns: ColumnProfile[] = headers.map((name, i) => {
    const values = sourceRows.map(r => r.values[i]);
    const inferred = typeOfColumn(name, values);
    const freq = new Map<string, number>();
    values.filter(v => !blank(v)).forEach(v => { const k = plain(v).trim(); freq.set(k, (freq.get(k) ?? 0) + 1); });
    const numbers = values.map(parseSafeNumber).map(x => x.value).filter((x): x is number => x !== null);
    return { name, sourceColumn: candidate.columns[i] + 1, ...inferred, missing: values.filter(blank).length, distinct: freq.size,
      frequencies: [...freq].sort((a,b) => b[1]-a[1]).slice(0, 30).map(([value,count]) => ({value,count})),
      numeric: numbers.length ? { min: Math.min(...numbers), max: Math.max(...numbers), mean: numbers.reduce((a,b)=>a+b,0)/numbers.length } : undefined };
  });
  const rows = sourceRows.map(r => ({ sourceRow: r.sourceRow, values: [...r.values] }));
  for (const row of rows) for (let i = 0; i < columns.length; i++) {
    const col = columns[i], before = row.values[i], source = reference(sheet.name, row.sourceRow, col.sourceColumn);
    if (blank(before)) { issues.push(issue(`missing:${row.sourceRow}:${i}`, "missing", "unresolved", "Value is missing; no verified replacement is available.", source, { column: i, value: before, group: `missing:${i}` })); continue; }
    let after: CleaningValue = before;
    if (typeof before === "string") {
      after = before.trim();
      if (col.type === "number" || col.type === "percentage") {
        const parsed = parseSafeNumber(after);
        if (parsed.ambiguous) issues.push(issue(`number:${row.sourceRow}:${i}`, "ambiguous", "review", "Number separator is ambiguous; original text was preserved.", source, { column: i, value: before, group: `number:${i}` }));
        else if (parsed.value !== null) {
          if (parsed.unit) issues.push(issue(`unit:${row.sourceRow}:${i}`, "ambiguous", "review", "Currency or unit must be checked before removing its label.", source, { column: i, value: before, group: `unit:${i}` }));
          else after = col.type === "percentage" && parsed.percentage ? parsed.value / 100 : parsed.value;
        }
      } else if (col.type === "date") {
        const parsed = parseSafeDate(after);
        if (parsed.ambiguous) issues.push(issue(`date:${row.sourceRow}:${i}`, "ambiguous", "review", "Day and month order is ambiguous; original text was preserved.", source, { column: i, value: before, group: `date:${i}` }));
        else if (parsed.value) after = parsed.value;
        else issues.push(issue(`invalid-date:${row.sourceRow}:${i}`, "invalid", "unresolved", "Date could not be validated.", source, { column: i, value: before }));
      }
    }
    if (after !== before) { row.values[i] = after; changes.push({ source, before, after, method: typeof after === "string" ? "trim" : col.type === "date" ? "date_parse" : "number_parse", basis: "observed" }); }
  }
  // Exact duplicates are removed only with an established record key and no conflicting rows for that key.
  const idIndex = columns.findIndex(c => c.type === "identifier" && ID.test(c.name) && c.missing === 0);
  if (idIndex >= 0 && rows.length >= 3) {
    const byKey = new Map<string, typeof rows>();
    rows.forEach(r => { const key = plain(r.values[idIndex]); byKey.set(key, [...(byKey.get(key) ?? []), r]); });
    const repeated = [...byKey.values()].filter(group => group.length > 1);
    const conflict = repeated.some(group => group.some(r => JSON.stringify(r.values) !== JSON.stringify(group[0].values)));
    if (!conflict && repeated.length && byKey.size / rows.length >= 0.7) {
      const drop = new Set<number>();
      repeated.forEach(group => group.slice(1).forEach(r => { drop.add(r.sourceRow); exclusions.push({ source: reference(sheet.name, r.sourceRow, 0), reason: "verified_duplicate_key_and_record", values: r.values }); issues.push(issue(`duplicate:${r.sourceRow}`, "duplicate", "automatic", "Exact duplicate of a record with the same verified key was removed.", reference(sheet.name, r.sourceRow, 0))); }));
      rows.splice(0, rows.length, ...rows.filter(r => !drop.has(r.sourceRow)));
    } else if (repeated.length) repeated.forEach(group => group.slice(1).forEach(r => issues.push(issue(`duplicate:${r.sourceRow}`, "duplicate", "review", "Identifier repeats; record retained because it may be a legitimate repeat or conflict.", reference(sheet.name, r.sourceRow, columns[idIndex].sourceColumn), { column: idIndex, value: r.values[idIndex] }))));
  }
  // Reconstruct only an explicitly labelled total from a stable quantity × unit-price rule.
  const q = columns.findIndex(c => c.semantic === "quantity" && c.type === "number");
  const p = columns.findIndex(c => c.semantic === "unit_price" && c.type === "number");
  const total = columns.findIndex(c => c.semantic === "total" && c.type === "number");
  if (q >= 0 && p >= 0 && total >= 0) {
    const complete = rows.filter(r => [q,p,total].every(i => typeof r.values[i] === "number"));
    const consistent = complete.length >= 5 && complete.every(r => Math.abs((r.values[q] as number)*(r.values[p] as number)-(r.values[total] as number)) <= Math.max(0.01, Math.abs(r.values[total] as number)*0.001));
    if (consistent) rows.forEach(r => {
      if (!blank(r.values[total]) || typeof r.values[q] !== "number" || typeof r.values[p] !== "number") return;
      const after = (r.values[q] as number)*(r.values[p] as number), source = reference(sheet.name, r.sourceRow, columns[total].sourceColumn);
      const missing = issues.find(x => x.id === `missing:${r.sourceRow}:${total}`);
      if (missing) { missing.policy = "automatic"; missing.message = "Reconstructed from verified quantity × unit price rule."; missing.proposed = after; }
      changes.push({ source, before: r.values[total], after, method: "verified_quantity_times_unit_price", basis: "reconstructed", issueId: missing?.id }); r.values[total] = after;
    });
  }
  return { candidate, headers, columns, rows, issues, changes, exclusions, aiStatus: "not_requested" };
}

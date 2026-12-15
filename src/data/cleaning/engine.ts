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
const blank = (v: Cell | undefined) => v == null || (typeof v === "string" && v.trim() === "");
const digits = (s: string) => s.replace(/[٠-٩۰-۹]/g, c => String("٠١٢٣٤٥٦٧٨٩".indexOf(c) >= 0 ? "٠١٢٣٤٥٦٧٨٩".indexOf(c) : "۰۱۲۳۴۵۶۷۸۹".indexOf(c)));
const plain = (v: Cell | undefined) => v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? "");
const sameCell = (a: Cell | undefined, b: Cell | undefined) => a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : a === b;
const reference = (sheet: string, row: number, column: number): SourceRef => ({ sheet, row, column });
export function hasVerifiedTotalRule(context: string): boolean {
  return /(?:total|amount|revenue|الإجمالي|الاجمالي|المجموع)\s*(?:=|equals|يساوي)\s*(?:quantity|qty|الكمية)\s*(?:\*|×|x|times|multiplied by|ضرب|في)\s*(?:unit\s*price|price per unit|سعر الوحدة)/i.test(context);
}
export function hasVerifiedUniqueRule(context: string, column: string): boolean {
  if (/(?:unique|فريد|لا يتكرر)/i.test(context) && context.toLocaleLowerCase().includes(column.toLocaleLowerCase())) return true;
  return /(?:one row per order|صف واحد لكل طلب)/i.test(context) && /order|طلب/i.test(column);
}

export function parseSafeNumber(value: Cell | undefined): { value: number | null; ambiguous: boolean; unit: string | undefined; percentage?: boolean } {
  if (typeof value === "number") return { value: Number.isFinite(value) ? value : null, ambiguous: false, unit: undefined };
  if (typeof value !== "string" || !value.trim()) return { value: null, ambiguous: false, unit: undefined };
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
    const groups = (s.split(decimal)[0] ?? "").split(decimal === "," ? "." : ",");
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

export function parseSafeDate(value: Cell | undefined, preferredOrder?: "dmy" | "mdy"): { value: Date | null; ambiguous: boolean } {
  if (value instanceof Date) return { value: Number.isFinite(value.getTime()) ? value : null, ambiguous: false };
  if (typeof value !== "string") return { value: null, ambiguous: false };
  const s = digits(value.trim());
  let year: number, month: number, day: number;
  const iso = s.match(/^(\d{4})[-/]([0-1]?\d)[-/]([0-3]?\d)$/);
  if (iso) { year = +iso[1]!; month = +iso[2]!; day = +iso[3]!; }
  else {
    const named = s.match(/^([0-3]?\d)[\s/-]([A-Za-z]{3,9})[\s/-](\d{4})$/);
    if (named) {
      const names = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
      month = names.findIndex(name => named[2]!.toLowerCase().startsWith(name)) + 1;
      day = +named[1]!; year = +named[3]!;
      if (month < 1) return { value: null, ambiguous: false };
      const date = new Date(Date.UTC(year, month - 1, day));
      return { value: date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null, ambiguous: false };
    }
    const local = s.match(/^([0-3]?\d)[-/]([0-3]?\d)[-/](\d{4})$/);
    if (!local) return { value: null, ambiguous: false };
    const a = +local[1]!, b = +local[2]!; year = +local[3]!;
    if (a <= 12 && b <= 12 && a !== b && !preferredOrder) return { value: null, ambiguous: true };
    day = a > 12 || a === b || preferredOrder === "dmy" ? a : b;
    month = a > 12 || a === b || preferredOrder === "dmy" ? b : a;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return { value: date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null, ambiguous: false };
}

function typeOfColumn(name: string, values: Cell[]): { type: ColumnType; ambiguous: number; semantic: string; leadingZero: boolean } {
  const observed = values.filter(v => !blank(v));
  const leadingZero = observed.some(v => typeof v === "string" && /^0[0-9٠-٩۰-۹]{2,}$/.test(v.trim()));
  if (ID.test(name) || leadingZero || observed.some(v => typeof v === "string" && /^\+?\d{10,15}$/.test(digits(v.trim())))) return { type: "identifier", ambiguous: 0, semantic: "identifier", leadingZero };
  if (DATE.test(name) || observed.filter(v => parseSafeDate(v).value !== null).length >= Math.max(2, observed.length * 0.8)) {
    const parsed = observed.map(value => parseSafeDate(value));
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

export function cleanTable(workbook: DataWorkbook, candidate: TableCandidate, options: { verifiedUniqueColumn?: string; verifiedTotalRule?: boolean } = {}): CleaningResult {
  const sheet = workbook.sheets[candidate.sheetIndex];
  if (!sheet) throw new Error("INVALID_SHEET_REFERENCE");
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
  for (let rowNo = 1; rowNo < (candidate.headerRow ?? candidate.firstDataRow); rowNo++) {
    const values = sheet.rows[rowNo - 1] ?? [];
    if (values.some(v => !blank(v))) exclusions.push({ source: reference(sheet.name, rowNo, 0), reason: "introductory_content", values });
  }
  headers.forEach((name, i) => {
    const original = header?.[candidate.columns[i]!] ?? null;
    if (name !== plain(original).trim()) {
      const source = reference(sheet.name, candidate.headerRow ?? 0, candidate.columns[i]! + 1);
      changes.push({ source, before: original, after: name, method: "header_name", basis: "observed" });
      issues.push(issue(`header:${i}`, "structure", "automatic", "cleaner.issueHeader", source, { column: i, value: original, proposed: name }));
    }
  });
  const sourceRows = [] as { sourceRow: number; values: Cell[] }[];
  for (let rowNo = candidate.firstDataRow; rowNo <= candidate.lastDataRow; rowNo++) {
    const raw = sheet.rows[rowNo - 1] ?? [];
    const values = candidate.columns.map(c => raw[c] ?? null);
    if (raw.every(blank)) { exclusions.push({ source: reference(sheet.name, rowNo, 0), reason: "blank_row", values: raw }); issues.push(issue(`blank:${rowNo}`, "structure", "automatic", "cleaner.issueBlankRow", reference(sheet.name, rowNo, 0))); continue; }
    const sameHeader = header && candidate.columns.every((c, i) => plain(raw[c] ?? null).trim().toLocaleLowerCase() === plain(header[c] ?? null).trim().toLocaleLowerCase());
    if (sameHeader) { exclusions.push({ source: reference(sheet.name, rowNo, 0), reason: "repeated_header", values: raw }); issues.push(issue(`repeated-header:${rowNo}`, "structure", "automatic", "cleaner.issueRepeatedHeader", reference(sheet.name, rowNo, 0))); continue; }
    if (raw.some((v, c) => !candidate.columns.includes(c) && !blank(v))) {
      issues.push(issue(`structure:${rowNo}`, "structure", "review", "cleaner.issueStructure", reference(sheet.name, rowNo, 0)));
      exclusions.push({ source: reference(sheet.name, rowNo, 0), reason: "non_table_cells", values: raw });
    }
    if (values.some(v => typeof v === "string" && /^(subtotal|grand total|total|المجموع|الإجمالي|الاجمالي)\b/i.test(v.trim()))) {
      issues.push(issue(`subtotal:${rowNo}`, "subtotal", "review", "cleaner.issueSubtotal", reference(sheet.name, rowNo, 0)));
    }
    sourceRows.push({ sourceRow: rowNo, values });
  }
  if (!sourceRows.length) throw new Error("NO_DATA_ROWS");
  const columns: ColumnProfile[] = headers.map((name, i) => {
    const values = sourceRows.map(r => r.values[i] ?? null);
    const inferred = typeOfColumn(name, values);
    const freq = new Map<string, number>();
    values.filter(v => !blank(v)).forEach(v => { const k = plain(v).trim(); freq.set(k, (freq.get(k) ?? 0) + 1); });
    const numbers = values.map(parseSafeNumber).map(x => x.value).filter((x): x is number => x !== null);
    const strings = values.filter((v): v is string => typeof v === "string");
    const patterns = { decimalComma: strings.filter(v => /\d,\d{1,2}$/.test(digits(v))).length,
      decimalDot: strings.filter(v => /\d\.\d{1,2}$/.test(digits(v))).length,
      separatorAmbiguous: values.map(parseSafeNumber).filter(x => x.ambiguous).length,
      negative: values.filter(v => typeof v === "number" ? v < 0 : typeof v === "string" && /^[-−]/.test(v.trim())).length,
      isoDate: strings.filter(v => /^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(digits(v.trim()))).length,
      localDate: strings.filter(v => /^\d{1,2}[-/]\d{1,2}[-/]\d{4}$/.test(digits(v.trim()))).length };
    return { name, sourceColumn: candidate.columns[i]! + 1, ...inferred, patterns, missing: values.filter(blank).length, distinct: freq.size,
      frequencies: [...freq].sort((a,b) => b[1]-a[1]).slice(0, 30).map(([value,count]) => ({value,count})),
      ...(numbers.length ? { numeric: { min: Math.min(...numbers), max: Math.max(...numbers), mean: numbers.reduce((a,b)=>a+b,0)/numbers.length } } : {}) };
  });
  const rows = sourceRows.map(r => ({ sourceRow: r.sourceRow, values: [...r.values] }));
  for (let rowNo = candidate.lastDataRow + 1; rowNo <= sheet.rows.length; rowNo++) {
    const values = sheet.rows[rowNo - 1] ?? [];
    if (values.some(v => !blank(v))) exclusions.push({ source: reference(sheet.name, rowNo, 0), reason: "outside_selected_table", values });
  }
  const dateOrders = columns.map((col, i) => {
    if (col.type !== "date") return undefined;
    let dmy = 0, mdy = 0;
    sourceRows.forEach(row => {
      const value = row.values[i];
      if (typeof value !== "string") return;
      const match = digits(value.trim()).match(/^([0-3]?\d)[-/]([0-3]?\d)[-/]\d{4}$/);
      if (!match) return;
      if (+match[1]! > 12 && +match[2]! <= 12) dmy++;
      if (+match[2]! > 12 && +match[1]! <= 12) mdy++;
    });
    return dmy >= 2 && !mdy ? "dmy" : mdy >= 2 && !dmy ? "mdy" : undefined;
  });
  for (const row of rows) for (let i = 0; i < columns.length; i++) {
    const col = columns[i]!, before = row.values[i] ?? null, source = reference(sheet.name, row.sourceRow, col.sourceColumn);
    if (blank(before)) {
      if (!/note|comment|remark|optional|ملاحظ|تعليق|اختياري/i.test(col.name)) issues.push(issue(`missing:${row.sourceRow}:${i}`, "missing", "unresolved", "cleaner.issueMissing", source, { column: i, value: before, group: `missing:${i}` }));
      continue;
    }
    let after: CleaningValue = before;
    if (typeof before === "string") {
      after = before.trim();
      if (col.type === "number" || col.type === "percentage") {
        const parsed = parseSafeNumber(after);
        if (parsed.ambiguous) issues.push(issue(`number:${row.sourceRow}:${i}`, "ambiguous", "review", "cleaner.issueNumber", source, { column: i, value: before, group: `number:${i}` }));
        else if (parsed.value !== null) {
          if (parsed.unit) issues.push(issue(`unit:${row.sourceRow}:${i}`, "ambiguous", "review", "cleaner.issueUnit", source, { column: i, value: before, group: `unit:${i}` }));
          else after = col.type === "percentage" && parsed.percentage ? parsed.value / 100 : parsed.value;
        }
      } else if (col.type === "date") {
        const parsed = parseSafeDate(after, dateOrders[i]);
        if (parsed.ambiguous) issues.push(issue(`date:${row.sourceRow}:${i}`, "ambiguous", "review", "cleaner.issueDate", source, { column: i, value: before, group: `date:${i}` }));
        else if (parsed.value) after = parsed.value;
        else issues.push(issue(`invalid-date:${row.sourceRow}:${i}`, "invalid", "unresolved", "cleaner.issueInvalidDate", source, { column: i, value: before }));
      }
    }
    if (after !== before) { row.values[i] = after; changes.push({ source, before, after, method: typeof after === "string" ? "trim" : col.type === "date" ? "date_parse" : "number_parse", basis: "observed" }); }
  }
  for (let i = 0; i < columns.length; i++) {
    if (!["city", "department"].includes(columns[i]!.semantic)) continue;
    const groups = new Map<string, Map<string, number>>();
    rows.forEach(r => { const v = r.values[i]; if (typeof v !== "string") return; const key = v.toLocaleLowerCase(); const group = groups.get(key) ?? new Map<string, number>(); group.set(v, (group.get(v) ?? 0)+1); groups.set(key, group); });
    for (const row of rows) {
      const before = row.values[i]; if (typeof before !== "string") continue;
      const variants = groups.get(before.toLocaleLowerCase()); if (!variants || variants.size < 2) continue;
      const [canonical, count] = [...variants].sort((a,b)=>b[1]-a[1])[0]!;
      if (before === canonical || count < 2) continue;
      row.values[i] = canonical;
      changes.push({ source: reference(sheet.name, row.sourceRow, columns[i]!.sourceColumn), before, after: canonical, method: "category_case", basis: "observed" });
      issues.push(issue(`category-case:${row.sourceRow}:${i}`, "category", "automatic", "cleaner.issueCategory", reference(sheet.name, row.sourceRow, columns[i]!.sourceColumn), { column: i, value: before, proposed: canonical }));
    }
  }
  // Exact duplicates are removed only with an established record key and no conflicting rows for that key.
  const idIndex = columns.findIndex(c => c.type === "identifier" && ID.test(c.name) && c.missing === 0);
  if (idIndex >= 0 && rows.length >= 3) {
    const byKey = new Map<string, typeof rows>();
    rows.forEach(r => { const key = plain(r.values[idIndex]); byKey.set(key, [...(byKey.get(key) ?? []), r]); });
    const repeated = [...byKey.values()].filter(group => group.length > 1);
    if (repeated.length && byKey.size / rows.length >= 0.7 && options.verifiedUniqueColumn === columns[idIndex]!.name) {
      const drop = new Set<number>();
      repeated.forEach(group => group.slice(1).forEach(r => {
        const exact = JSON.stringify(r.values) === JSON.stringify(group[0]!.values);
        if (exact) { drop.add(r.sourceRow); exclusions.push({ source: reference(sheet.name, r.sourceRow, 0), reason: "verified_duplicate_key_and_record", values: r.values }); }
        issues.push(issue(`duplicate:${r.sourceRow}`, "duplicate", exact ? "automatic" : "review", exact ? "cleaner.issueDuplicateRemoved" : "cleaner.issueDuplicateRetained", reference(sheet.name, r.sourceRow, 0), exact ? {} : { column: idIndex, value: r.values[idIndex] ?? null, group: `duplicate-key:${idIndex}:${plain(r.values[idIndex])}` }));
      }));
      rows.splice(0, rows.length, ...rows.filter(r => !drop.has(r.sourceRow)));
    } else if (repeated.length) repeated.forEach(group => group.slice(1).forEach(r => issues.push(issue(`duplicate:${r.sourceRow}`, "duplicate", "review", "cleaner.issueDuplicateRetained", reference(sheet.name, r.sourceRow, columns[idIndex]!.sourceColumn), { column: idIndex, value: r.values[idIndex] ?? null, group: `duplicate-key:${idIndex}:${plain(r.values[idIndex])}` }))));
  }
  const seenRecords = new Map<string, number>();
  for (const row of rows) {
    const key = JSON.stringify(row.values);
    if (seenRecords.has(key) && !issues.some(x => x.id === `duplicate:${row.sourceRow}`))
      issues.push(issue(`duplicate:${row.sourceRow}`, "duplicate", "review", "cleaner.issueDuplicateRetained", reference(sheet.name, row.sourceRow, 0), { group: `duplicate-record:${seenRecords.get(key)}` }));
    seenRecords.set(key, row.sourceRow);
  }
  // Reconstruct only an explicitly labelled total from a stable quantity × unit-price rule.
  const q = columns.findIndex(c => c.semantic === "quantity" && c.type === "number");
  const p = columns.findIndex(c => c.semantic === "unit_price" && c.type === "number");
  const total = columns.findIndex(c => c.semantic === "total" && c.type === "number");
  if (q >= 0 && p >= 0 && total >= 0) {
    const complete = rows.filter(r => [q,p,total].every(i => typeof r.values[i] === "number"));
    const consistent = complete.length >= 5 && complete.every(r => Math.abs((r.values[q] as number)*(r.values[p] as number)-(r.values[total] as number)) <= Math.max(0.01, Math.abs(r.values[total] as number)*0.001));
    const mixedUnits = rows.some(r => [p,total].some(i => parseSafeNumber(r.values[i]).unit));
    if (consistent && options.verifiedTotalRule && !mixedUnits) rows.forEach(r => {
      if (!blank(r.values[total]) || typeof r.values[q] !== "number" || typeof r.values[p] !== "number") return;
      const after = (r.values[q] as number)*(r.values[p] as number), source = reference(sheet.name, r.sourceRow, columns[total]!.sourceColumn);
      const missing = issues.find(x => x.id === `missing:${r.sourceRow}:${total}`);
      if (missing) { missing.policy = "automatic"; missing.message = "cleaner.issueReconstructed"; missing.proposed = after; }
      changes.push({ source, before: r.values[total] ?? null, after, method: "verified_quantity_times_unit_price", basis: "reconstructed", ...(missing ? { issueId: missing.id } : {}) }); r.values[total] = after;
    });
  }
  for (let i = 0; i < columns.length; i++) {
    const col = columns[i]!;
    if (col.type !== "number" || ["identifier", "quantity", "unit_price"].includes(col.semantic)) continue;
    const observed = rows.map(r => ({ row: r.sourceRow, value: r.values[i] })).filter((x): x is { row: number; value: number } => typeof x.value === "number").sort((a,b) => a.value-b.value);
    if (observed.length < 5) continue;
    const at = (p: number) => observed[Math.floor((observed.length-1)*p)]!.value;
    const q1 = at(0.25), q3 = at(0.75), iqr = q3-q1;
    if (iqr <= 0) continue;
    for (const x of observed) if (x.value < q1-1.5*iqr || x.value > q3+1.5*iqr)
      issues.push(issue(`outlier:${x.row}:${i}`, "anomaly", "review", "cleaner.issueOutlier", reference(sheet.name, x.row, col.sourceColumn), { column: i, value: x.value }));
  }
  for (const row of rows) {
    const missing = issues.filter(item => item.kind === "missing" && item.source.row === row.sourceRow);
    if (missing.length >= Math.max(2, Math.ceil(columns.length / 2))) missing.forEach(item => { item.group = "incomplete_records"; });
  }
  return { candidate, headers, columns, rows, issues, changes, exclusions, aiStatus: "not_requested" };
}

export function applyManualDecision(base: CleaningResult, issueId: string, decision: "approve" | "preserve" | "value" | "exclude", typedValue?: string): CleaningResult {
  const target = base.issues.find(x => x.id === issueId);
  if (!target || target.policy === "automatic") throw new Error("INVALID_REVIEW_DECISION");
  const result: CleaningResult = { ...base, rows: base.rows.map(r => ({ ...r, values: [...r.values] })), issues: base.issues.map(i => ({ ...i })), changes: [...base.changes], exclusions: [...base.exclusions] };
  const issueItem = result.issues.find(i => i.id === issueId)!;
  if (decision === "preserve") { issueItem.policy = "unresolved"; issueItem.kept = true; return result; }
  if (decision === "exclude") {
    if (target.kind !== "duplicate") throw new Error("INVALID_EXCLUSION_DECISION");
    const row = result.rows.find(item => item.sourceRow === target.source.row);
    if (!row) throw new Error("ROW_NOT_FOUND");
    result.exclusions.push({ source: reference(base.candidate.sheet, row.sourceRow, 0), reason: "user_approved_duplicate", values: [...row.values] });
    result.rows = result.rows.filter(item => item.sourceRow !== row.sourceRow);
    result.issues = result.issues.filter(item => item.source.row !== row.sourceRow || item.id === issueId);
    issueItem.policy = "automatic";
    issueItem.message = "cleaner.issueUserExcluded";
    return result;
  }
  const column = target.column;
  if (column === undefined) throw new Error("INVALID_REVIEW_COLUMN");
  let after: CleaningValue;
  if (decision === "approve") {
    if (target.proposed === undefined) throw new Error("NO_SUPPORTED_SUGGESTION");
    after = target.proposed;
    const columnType = base.columns[column]!.type;
    if (columnType === "identifier" && target.kind === "missing") throw new Error("IDENTIFIER_REQUIRES_VERIFIED_VALUE");
    if (["number", "percentage"].includes(columnType) && (typeof after !== "number" || !Number.isFinite(after))) throw new Error("INVALID_NUMERIC_REPLACEMENT");
    if (columnType === "date" && (!(after instanceof Date) || !Number.isFinite(after.getTime()))) throw new Error("INVALID_DATE_REPLACEMENT");
  } else {
    if (!typedValue?.trim()) throw new Error("EMPTY_REPLACEMENT");
    const kind = base.columns[column]!.type;
    if (kind === "number" || kind === "percentage") {
      const parsed = parseSafeNumber(typedValue);
      if (parsed.value === null || parsed.ambiguous || parsed.unit) throw new Error("INVALID_NUMERIC_REPLACEMENT");
      after = kind === "percentage" && parsed.percentage ? parsed.value / 100 : parsed.value;
    } else if (kind === "date") {
      const parsed = parseSafeDate(typedValue);
      if (!parsed.value || parsed.ambiguous) throw new Error("INVALID_DATE_REPLACEMENT");
      after = parsed.value;
    } else after = typedValue.trim();
  }
  const targets = result.rows.filter(r => r.sourceRow === target.source.row);
  let changed = false;
  for (const row of targets) {
    const before = row.values[column];
    if (sameCell(before, after)) continue;
    changed = true;
    result.changes.push({ source: { sheet: base.candidate.sheet, row: row.sourceRow, column: base.columns[column]!.sourceColumn }, before: before ?? null, after, method: target.suggestedMethod ?? "user_verified", basis: decision === "approve" && target.kind === "missing" ? "estimated" : "observed", issueId });
    row.values[column] = after;
  }
  issueItem.policy = changed ? "automatic" : "unresolved";
  if (changed) issueItem.message = decision === "approve" && target.kind === "missing" && target.suggestedMethod?.startsWith("approved_") ? "cleaner.issueApprovedEstimate" : "cleaner.issueManualCorrected";
  issueItem.proposed = after;
  return result;
}

export function issueCounts(result: CleaningResult): { found: number; fixed: number; review: number } {
  const groups = new Map<string, QualityIssue[]>();
  result.issues.filter(item => item.kind !== "anomaly").forEach(item => {
    const key = item.group === "incomplete_records" ? `incomplete:${item.source.sheet}:${item.source.row}` : item.id;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  });
  const fixed = [...groups.values()].filter(items => items.every(item => item.policy === "automatic")).length;
  return { found: groups.size, fixed, review: groups.size - fixed };
}

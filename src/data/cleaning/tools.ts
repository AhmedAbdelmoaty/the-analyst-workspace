import type { Cell } from "../parse-file";
import { parseSafeDate, parseSafeNumber, issueCounts } from "./engine";
import type { CleaningResult, CleaningSession } from "./types";
import type { CleaningPlan } from "./plan";

type Investigation = NonNullable<CleaningPlan["investigations"]>[number];
const present = (value: Cell | undefined) => value != null && (typeof value !== "string" || value.trim() !== "");
const sensitive = /name|person|employee|customer|client|patient|company|product|address|email|phone|mobile|id|code|sku|اسم|موظف|عميل|مريض|شركة|منتج|عنوان|هاتف|رقم|كود/i;
const safeValue = (value: string) => value.length <= 60 && !/@|https?:\/\/|(?:\+?\d[\d\s().-]{8,}\d)/i.test(value);

export function inspectCleaningTools(result: CleaningResult, selected: Investigation[]) {
  return selected.slice(0, 6).map(request => {
    const index = result.headers.indexOf(request.column);
    const conditionIndex = result.headers.indexOf(request.conditionColumn);
    if (index < 0 || (request.conditionColumn && conditionIndex < 0)) return { tool: request.tool, status: "rejected_reference" };
    const column = result.columns[index]!;
    const values = result.rows.map(row => row.values[index]);
    if (request.tool === "column_profile") return { tool: request.tool, column: column.name, status: "ok", type: column.type, semantic: column.semantic, missing: column.missing, distinct: column.distinct, patterns: column.patterns, numeric: sensitive.test(column.name) ? undefined : column.numeric };
    if (request.tool === "date_number_patterns") return { tool: request.tool, column: column.name, status: "ok", patterns: column.patterns, dateValid: values.filter(value => parseSafeDate(value).value).length, dateAmbiguous: values.filter(value => parseSafeDate(value).ambiguous).length, numberValid: values.filter(value => parseSafeNumber(value).value !== null).length, numberAmbiguous: values.filter(value => parseSafeNumber(value).ambiguous).length };
    if (request.tool === "category_similarity") return { tool: request.tool, column: column.name, status: sensitive.test(column.name) || !["category", "boolean"].includes(column.type) ? "unsafe_or_inapplicable" : "ok", frequencies: sensitive.test(column.name) ? [] : column.frequencies.filter(entry => safeValue(entry.value)).slice(0, 20) };
    if (request.tool === "duplicate_keys") {
      const counts = new Map(values.filter(present).map(value => [String(value), 0]));
      values.filter(present).forEach(value => counts.set(String(value), (counts.get(String(value)) ?? 0) + 1));
      return { tool: request.tool, column: column.name, status: "ok", distinct: counts.size, repeatedKeys: [...counts.values()].filter(n => n > 1).length, conflictingKeys: [...counts].filter(([key, n]) => n > 1 && new Set(result.rows.filter(row => String(row.values[index]) === key).map(row => JSON.stringify(row.values))).size > 1).length };
    }
    if (conditionIndex < 0) return { tool: request.tool, column: column.name, status: "missing_condition_column" };
    const condition = result.columns[conditionIndex]!;
    if (request.tool === "conditional_missingness") {
      if (sensitive.test(condition.name) || !["category", "boolean"].includes(condition.type)) return { tool: request.tool, column: column.name, status: "unsafe_or_inapplicable" };
      const groups = new Map<string, { count: number; missing: number }>();
      result.rows.forEach(row => { const key = String(row.values[conditionIndex] ?? ""); const entry = groups.get(key) ?? { count: 0, missing: 0 }; entry.count++; if (!present(row.values[index])) entry.missing++; groups.set(key, entry); });
      return { tool: request.tool, column: column.name, conditionColumn: condition.name, status: "ok", groups: [...groups].filter(([value]) => safeValue(value)).sort((a,b) => b[1].count-a[1].count).slice(0, 12).map(([value, summary]) => ({ value, ...summary })) };
    }
    const paired = result.rows.map(row => [parseSafeNumber(row.values[index]).value, parseSafeNumber(row.values[conditionIndex]).value]).filter((pair): pair is number[] => pair[0] !== null && pair[1] !== null);
    if (column.type === "date" && condition.type === "date") {
      const dates = result.rows.map(row => [parseSafeDate(row.values[index]).value, parseSafeDate(row.values[conditionIndex]).value]).filter((pair): pair is Date[] => pair[0] !== null && pair[1] !== null);
      return { tool: request.tool, column: column.name, conditionColumn: condition.name, status: dates.length >= 5 ? "ok" : "inapplicable", observations: dates.length, onOrAfter: dates.filter(pair => pair[0]!.getTime() >= pair[1]!.getTime()).length };
    }
    if (column.type !== "number" || condition.type !== "number" || sensitive.test(column.name) || sensitive.test(condition.name) || paired.length < 5) return { tool: request.tool, column: column.name, status: "inapplicable" };
    const meanA = paired.reduce((sum, pair) => sum + pair[0]!, 0) / paired.length;
    const meanB = paired.reduce((sum, pair) => sum + pair[1]!, 0) / paired.length;
    const covariance = paired.reduce((sum, pair) => sum + (pair[0]!-meanA)*(pair[1]!-meanB), 0);
    const varA = paired.reduce((sum, pair) => sum + (pair[0]!-meanA)**2, 0);
    const varB = paired.reduce((sum, pair) => sum + (pair[1]!-meanB)**2, 0);
    return { tool: request.tool, column: column.name, conditionColumn: condition.name, status: "ok", observations: paired.length, correlation: varA && varB ? covariance / Math.sqrt(varA*varB) : null };
  });
}

export function verifyCleaning(session: CleaningSession, result: CleaningResult) {
  const original = session.workbook.sheets[result.candidate.sheetIndex];
  const errors: string[] = [];
  const changed = new Map(result.changes.filter(change => change.source.row > 0).map(change => [`${change.source.row}:${change.source.column}`, change.after]));
  if (!original || result.headers.length !== result.columns.length || result.rows.some(row => row.values.length !== result.headers.length)) errors.push("shape");
  const sources = new Set<number>();
  for (const row of result.rows) {
    if (sources.has(row.sourceRow) || row.sourceRow < result.candidate.firstDataRow || row.sourceRow > result.candidate.lastDataRow) errors.push("row_reference");
    sources.add(row.sourceRow);
    for (let i = 0; i < row.values.length; i++) {
      const value = row.values[i];
      if (typeof value === "number" && !Number.isFinite(value) || value instanceof Date && !Number.isFinite(value.getTime())) errors.push("invalid_value");
      const before = original?.rows[row.sourceRow - 1]?.[result.candidate.columns[i]!] ?? null;
      const same = before instanceof Date && value instanceof Date ? before.getTime() === value.getTime() : before === value;
      const recorded = changed.get(`${row.sourceRow}:${result.columns[i]!.sourceColumn}`);
      const matchesChange = recorded instanceof Date && value instanceof Date ? recorded.getTime() === value.getTime() : recorded === value;
      if (!same && !matchesChange) errors.push("untracked_change");
    }
  }
  const removed = result.exclusions.filter(item => item.reason === "verified_duplicate_key_and_record");
  if (removed.some(item => sources.has(item.source.row))) errors.push("duplicate_integrity");
  const excludedRows = new Set(result.exclusions.map(item => item.source.row));
  for (let row = result.candidate.firstDataRow; row <= result.candidate.lastDataRow; row++) {
    const values = original?.rows[row - 1] ?? [];
    if (values.some(present) && !sources.has(row) && !excludedRows.has(row)) errors.push("unaccounted_row");
  }
  const counts = issueCounts(result);
  if (counts.found !== counts.fixed + counts.review) errors.push("issue_counts");
  return { ok: errors.length === 0, errors: [...new Set(errors)], affectedCells: result.changes.filter(change => change.source.row > 0).length, excludedRecords: removed.length, unresolved: counts.review };
}

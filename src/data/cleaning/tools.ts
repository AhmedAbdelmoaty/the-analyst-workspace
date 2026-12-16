import type { Cell } from "../parse-file";
import { parseSafeDate, parseSafeNumber, outcomeCounts, sameCell } from "./engine";
import { conditionalGroups, conditionKey, numericDistribution, safeCategoryValue, sensitiveField } from "./evidence";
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
    if (request.tool === "column_profile") return { tool: request.tool, column: column.name, status: "ok", type: column.type, semantic: column.semantic, missing: values.filter(value => !present(value)).length, distinct: new Set(values.filter(present).map(String)).size, patterns: column.patterns, numeric: sensitiveField.test(column.name) || column.type === "identifier" ? undefined : numericDistribution(values) };
    if (request.tool === "date_number_patterns") return { tool: request.tool, column: column.name, status: "ok", patterns: column.patterns, dateValid: values.filter(value => parseSafeDate(value).value).length, dateAmbiguous: values.filter(value => parseSafeDate(value).ambiguous).length, numberValid: values.filter(value => parseSafeNumber(value).value !== null).length, numberAmbiguous: values.filter(value => parseSafeNumber(value).ambiguous).length };
    if (request.tool === "category_similarity") return { tool: request.tool, column: column.name, status: sensitiveField.test(column.name) || !["category", "boolean"].includes(column.type) ? "unsafe_or_inapplicable" : "ok", frequencies: sensitiveField.test(column.name) ? [] : column.frequencies.filter(entry => safeCategoryValue(entry.value)).slice(0, 20) };
    if (request.tool === "duplicate_keys") {
      const keys = new Map<string, Set<string>>();
      let presentCount = 0;
      for (const row of result.rows) {
        if (!present(row.values[index])) continue;
        presentCount++;
        const key = JSON.stringify(row.values[index]);
        const variants = keys.get(key) ?? new Set<string>();
        variants.add(JSON.stringify(row.values));
        keys.set(key, variants);
      }
      return { tool: request.tool, column: column.name, status: "ok", distinct: keys.size,
        missing: result.rows.length - presentCount, conflictingKeys: [...keys.values()].filter(group => group.size > 1).length,
        exactRepeatedRecords: presentCount - [...keys.values()].reduce((sum, group) => sum + group.size, 0) };
    }
    if (conditionIndex < 0) return { tool: request.tool, column: column.name, status: "missing_condition_column" };
    const condition = result.columns[conditionIndex]!;
    if (request.tool === "conditional_missingness") {
      if (sensitiveField.test(condition.name) || !["category", "boolean"].includes(condition.type)) return { tool: request.tool, column: column.name, status: "unsafe_or_inapplicable" };
      return { tool: request.tool, column: column.name, conditionColumn: condition.name, status: "ok", groups: conditionalGroups(result, index, conditionIndex).slice(0, 12) };
    }
    if (request.tool === "subgroup_profile") {
      if (!["number", "percentage"].includes(column.type) || !["category", "boolean"].includes(condition.type) ||
        condition.distinct > 16 || [column.name, condition.name].some(name => sensitiveField.test(name))) {
        return { tool: request.tool, column: column.name, status: "unsafe_or_inapplicable" };
      }
      const groups = new Map<string, { label: string; values: Cell[]; missing: number }>();
      for (const row of result.rows) {
        const label = String(row.values[conditionIndex] ?? "").trim();
        if (!safeCategoryValue(label)) continue;
        const key = conditionKey(label);
        const group = groups.get(key) ?? { label, values: [], missing: 0 };
        const value = row.values[index];
        if (typeof value === "number") group.values.push(value);
        else if (!present(value)) group.missing++;
        groups.set(key, group);
      }
      const summaries = [...groups.values()].filter(group => group.values.length >= 5)
        .sort((a, b) => b.values.length - a.values.length).slice(0, 8).map(group => ({
          label: group.label, missing: group.missing, distribution: numericDistribution(group.values),
        }));
      return { tool: request.tool, column: column.name, conditionColumn: condition.name,
        status: summaries.length ? "ok" : "insufficient_data", groups: summaries };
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
  const changed = new Map<string, Cell>();
  const columnIndex = new Map(result.columns.map((column, i) => [column.sourceColumn, i]));
  const dataChanges = result.changes.filter(change => change.method !== "header_name");
  for (const change of dataChanges) {
    const { row, column, sheet } = change.source;
    const key = `${row}:${column}`;
    const index = columnIndex.get(column);
    const before = changed.has(key) ? changed.get(key) : original?.rows[row - 1]?.[column - 1] ?? null;
    if (index === undefined || sheet !== result.candidate.sheet || row < result.candidate.firstDataRow ||
        row > result.candidate.lastDataRow || !sameCell(before, change.before)) errors.push("invalid_change_chain");
    if (index !== undefined && result.columns[index]!.type === "identifier" && change.method !== "user_verified" &&
        !(typeof before === "string" && before.trim() === change.after)) errors.push("identifier_integrity");
    changed.set(key, change.after);
  }
  if (!original || result.headers.length !== result.columns.length || result.rows.some(row => row.values.length !== result.headers.length)) errors.push("shape");
  const names = result.headers.map(header => header.trim().toLowerCase());
  if (names.some(name => !name) || new Set(names).size !== names.length ||
      result.columns.some((column, index) => column.name !== result.headers[index] ||
        column.sourceColumn !== result.candidate.columns[index]! + 1)) errors.push("column_integrity");
  const sources = new Set<number>();
  for (const row of result.rows) {
    if (sources.has(row.sourceRow) || row.sourceRow < result.candidate.firstDataRow || row.sourceRow > result.candidate.lastDataRow) errors.push("row_reference");
    sources.add(row.sourceRow);
    for (let i = 0; i < row.values.length; i++) {
      const value = row.values[i];
      if (typeof value === "number" && !Number.isFinite(value) || value instanceof Date && !Number.isFinite(value.getTime())) errors.push("invalid_value");
      const key = `${row.sourceRow}:${result.columns[i]?.sourceColumn}`;
      const expected = changed.has(key) ? changed.get(key) : original?.rows[row.sourceRow - 1]?.[result.candidate.columns[i]!] ?? null;
      if (!sameCell(expected, value)) errors.push(changed.has(key) ? "unapplied_change" : "untracked_change");
    }
  }
  const removed = result.exclusions.filter(item => ["verified_duplicate_key_and_record", "user_approved_duplicate", "user_approved_incomplete"].includes(item.reason));
  const serialized = new Map(result.rows.map(row => [row.sourceRow, JSON.stringify(row.values)]));
  for (const item of removed) {
    const { row } = item.source;
    const finding = result.issues.find(issue => issue.source.row === row && issue.policy === "automatic" && ["duplicate", "incomplete"].includes(issue.kind));
    if (sources.has(row) || !finding || item.values.length !== result.headers.length) errors.push("invalid_exclusion");
    if (finding?.kind === "duplicate" && (finding.relatedRow === undefined || !serialized.has(finding.relatedRow))) errors.push("duplicate_integrity");
    for (const [index, value] of item.values.entries()) {
      const col = result.candidate.columns[index]! + 1;
      const key = `${row}:${col}`;
      const before = changed.has(key) ? changed.get(key) : original?.rows[row - 1]?.[col - 1] ?? null;
      if (!sameCell(before, value)) errors.push("untracked_exclusion");
    }
  }
  const excludedRows = new Set(result.exclusions.filter(item => item.reason !== "non_table_cells").map(item => item.source.row));
  for (let row = result.candidate.firstDataRow; row <= result.candidate.lastDataRow; row++) {
    const values = original?.rows[row - 1] ?? [];
    if (values.some(present) && !sources.has(row) && !excludedRows.has(row)) errors.push("unaccounted_row");
  }
  if (new Set(result.issues.map(issue => issue.id)).size !== result.issues.length) errors.push("duplicate_issue_ids");
  const counts = outcomeCounts(result);
  if (counts.found !== counts.fixed + counts.proposed + counts.unresolved) errors.push("issue_counts");
  return { ok: errors.length === 0, errors: [...new Set(errors)], affectedCells: dataChanges.length,
    excludedRecords: removed.length, unresolved: counts.proposed + counts.unresolved, validBlanks: result.validBlanks?.length ?? 0 };
}

import type { CleaningResult } from "./types";

export const sensitiveField = /\b(?:id|identifier|code|sku|name|person|employee|customer|client|patient|company|product|address|email|phone|mobile|salary|wage|income|compensation|diagnosis|note|notes|remarks?|comments?|description)\b|اسم|موظف|عميل|مريض|شركة|منتج|عنوان|هاتف|رقم|كود|راتب|أجر|دخل|ملاحظ|تعليق|وصف/i;
export const safeCategoryValue = (value: string) =>
  value.length <= 60 && /^[\p{L}\p{M}\d][\p{L}\p{M}\d _./()-]*$/u.test(value) && !/\d{4}|https?:|www\./i.test(value);
export const conditionKey = (value: unknown) => String(value ?? "").trim().normalize("NFC").toLowerCase();
const absent = (value: unknown) => value == null || typeof value === "string" && !value.trim();

export function conditionalGroups(result: CleaningResult, target: number, condition: number) {
  const groups = new Map<string, { value: string; count: number; missing: number }>();
  for (const { values } of result.rows) {
    const label = String(values[condition] ?? "").trim();
    if (!safeCategoryValue(label)) continue;
    const key = conditionKey(label);
    const summary = groups.get(key) ?? { value: label, count: 0, missing: 0 };
    summary.count++;
    if (absent(values[target])) summary.missing++;
    groups.set(key, summary);
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || a.value.localeCompare(b.value, "en"));
}

export function rankConditionalEvidence(result: CleaningResult) {
  const findings = new Set(result.issues.filter(issue => issue.kind === "missing" && issue.policy !== "automatic").map(issue => issue.column));
  const conditions = result.columns.flatMap((column, index) =>
    ["category", "boolean"].includes(column.type) && column.distinct >= 2 && column.distinct <= 16 && !sensitiveField.test(column.name) ? [index] : []);
  const candidates = [...findings].flatMap(target => {
    if (target === undefined) return [];
    return conditions.filter(index => index !== target).flatMap(condition => {
      const groups = conditionalGroups(result, target, condition);
      const comparable = groups.filter(group => group.count >= 2);
      if (comparable.length < 2) return [];
      const total = comparable.reduce((sum, group) => sum + group.count, 0);
      const mean = comparable.reduce((sum, group) => sum + group.missing, 0) / total;
      const signal = comparable.reduce((sum, group) => sum + group.count * (group.missing / group.count - mean) ** 2, 0);
      if (!signal) return [];
      const hasObservedComparator = comparable.some(group => group.count >= 5 && group.missing / group.count <= .1);
      const expectedBlankCandidates = hasObservedComparator
        ? comparable.filter(group => group.missing / group.count >= .95).map(group => group.value)
        : [];
      return [{
        column: result.headers[target]!,
        conditionColumn: result.headers[condition]!,
        covered: total,
        groups: comparable.slice(0, 8),
        expectedBlankCandidates,
        signal,
      }];
    });
  });
  return candidates.sort((a, b) => b.signal - a.signal || b.covered - a.covered ||
    a.column.localeCompare(b.column, "en") || a.conditionColumn.localeCompare(b.conditionColumn, "en"));
}

export function numericDistribution(values: unknown[]) {
  const sorted = values.filter((value): value is number => typeof value === "number" && Number.isFinite(value)).sort((a, b) => a - b);
  if (!sorted.length) return undefined;
  const percentile = (p: number) => {
    const index = (sorted.length - 1) * p;
    const low = Math.floor(index);
    return sorted[low]! + (sorted[Math.ceil(index)]! - sorted[low]!) * (index - low);
  };
  const frequencies = new Map<number, number>();
  for (const value of sorted) frequencies.set(value, (frequencies.get(value) ?? 0) + 1);
  const top = [...frequencies].sort((a, b) => b[1] - a[1]).slice(0, 2);
  return {
    count: sorted.length, min: sorted[0]!, max: sorted.at(-1)!,
    mean: sorted.reduce((sum, value) => sum + value / sorted.length, 0),
    q1: percentile(.25), median: percentile(.5), q3: percentile(.75),
    mode: top[0]![1] > (top[1]?.[1] ?? 1) ? top[0]![0] : null,
    integers: sorted.every(Number.isInteger),
  };
}

import type { Cell, DataSheet } from "@/data/parse-file";
import { validateSheet } from "@/data/sheet-validation";

export type ColumnKind = "numeric" | "categorical" | "date" | "text" | "identifier";
export interface ColumnProfile {
  name: string;
  kind: ColumnKind;
  inferredKind: ColumnKind;
  ambiguous: boolean;
  missing: number;
  unique: number;
  inconsistent: number;
  measure: boolean;
  dimension: boolean;
}
export interface NumericSummary {
  column: string;
  count: number;
  sum: number | null;
  average: number;
  median: number;
  min: number;
  max: number;
  standardDeviation: number | null;
  distribution: { min: number; q1: number; median: number; q3: number; max: number };
  outliers: number;
  evidenceId: string;
}
export interface CategorySummary {
  column: string;
  measure: string | null;
  values: { category: string; count: number; value: number; percentage: number | null }[];
  evidenceId: string;
}
export interface TrendSummary {
  dateColumn: string;
  measure: string;
  periods: { period: string; value: number; change: number | null; growthRate: number | null }[];
  evidenceId: string;
}
export interface CorrelationSummary {
  x: string;
  y: string;
  count: number;
  coefficient: number;
  evidenceId: string;
}
export interface Evidence {
  id: string;
  method: string;
  columns: string[];
  rowsUsed: number;
  rowsExcluded: number;
}
export interface AnalysisResult {
  profile: { sheet: string; rowCount: number; columnCount: number };
  columns: ColumnProfile[];
  quality: { duplicateRows: number; missingCells: number; findings: string[] };
  numeric: NumericSummary[];
  categories: CategorySummary[];
  trends: TrendSummary[];
  correlations: CorrelationSummary[];
  suggestedKpis: { label: string; value: number; evidenceId: string }[];
  charts: {
    kind: "category" | "trend";
    evidenceId: string;
    data: CategorySummary["values"] | TrendSummary["periods"];
  }[];
  evidence: Evidence[];
  /** No source rows, categorical values, or cell contents are included. */
  aiSummary: { rows: number; columns: { name: string; kind: ColumnKind }[]; evidence: Evidence[] };
}

const ID_NAME =
  /(^|[\s_-])(id|code|sku|phone|mobile|tel|postal|zip|رقم|معرف|كود|هاتف|جوال)([\s_-]|$)/i;
const ADDITIVE_NAME =
  /(amount|revenue|sales|total|cost|quantity|qty|units|profit|expense|مبلغ|إيراد|مبيعات|إجمالي|تكلفة|كمية|ربح|مصروف)/i;
const DATE_NAME = /(date|day|month|year|تاريخ|يوم|شهر|سنة)/i;
const normalizeDigits = (value: string) =>
  value
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0))
    .replace(/٫/g, ".")
    .replace(/٬/g, ",");
const missing = (value: Cell) => value == null || (typeof value === "string" && !value.trim());

export function safeNumber(value: Cell): number | null {
  if (typeof value === "number")
    return Number.isFinite(value) && Math.abs(value) <= 1e12 ? value : null;
  if (typeof value !== "string") return null;
  const text = normalizeDigits(value.trim());
  if (!/^[+-]?(?:\d+(?:\.\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?)$/.test(text)) return null;
  // A single comma is ambiguous between a decimal mark and a thousands separator.
  if (/^[+-]?\d{1,3},\d{3}$/.test(text)) return null;
  const number = Number(text.replace(/,/g, ""));
  return Number.isFinite(number) && Math.abs(number) <= 1e12 ? number : null;
}

export function safeDate(value: Cell): string | null {
  if (value instanceof Date)
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  if (typeof value !== "string") return null;
  const text = normalizeDigits(value.trim());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text ? text : null;
}

function quantile(sorted: number[], p: number): number {
  const position = (sorted.length - 1) * p;
  const low = Math.floor(position);
  const high = Math.ceil(position);
  return (sorted[low] ?? 0) + ((sorted[high] ?? 0) - (sorted[low] ?? 0)) * (position - low);
}

export function summarizeNumbers(
  values: number[],
): Omit<NumericSummary, "column" | "evidenceId" | "sum"> | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const sum = values.reduce((a, b) => a + b, 0);
  const average = sum / values.length;
  const q1 = quantile(sorted, 0.25),
    q3 = quantile(sorted, 0.75);
  const iqr = q3 - q1;
  return {
    count: values.length,
    average,
    median: quantile(sorted, 0.5),
    min: sorted[0]!,
    max: sorted.at(-1)!,
    standardDeviation:
      values.length > 1
        ? Math.sqrt(values.reduce((a, b) => a + (b - average) ** 2, 0) / (values.length - 1))
        : null,
    distribution: { min: sorted[0]!, q1, median: quantile(sorted, 0.5), q3, max: sorted.at(-1)! },
    outliers: iqr === 0 ? 0 : values.filter((v) => v < q1 - 1.5 * iqr || v > q3 + 1.5 * iqr).length,
  };
}

function infer(
  name: string,
  values: Cell[],
): { kind: ColumnKind; ambiguous: boolean; inconsistent: number } {
  const present = values.filter((v) => !missing(v));
  if (ID_NAME.test(name)) return { kind: "identifier", ambiguous: false, inconsistent: 0 };
  const numeric = present.filter((v) => safeNumber(v) !== null).length;
  const dates = present.filter((v) => safeDate(v) !== null).length;
  if (DATE_NAME.test(name) && numeric === present.length && present.length)
    return { kind: "text", ambiguous: true, inconsistent: present.length };
  if (numeric === present.length && present.length)
    return { kind: "numeric", ambiguous: false, inconsistent: 0 };
  if (dates === present.length && present.length)
    return { kind: "date", ambiguous: false, inconsistent: 0 };
  const mixed = (numeric > 0 && numeric < present.length) || (dates > 0 && dates < present.length);
  if (mixed)
    return {
      kind: "text",
      ambiguous: true,
      inconsistent: Math.min(present.length - numeric, present.length - dates),
    };
  if (DATE_NAME.test(name) && present.length)
    return { kind: "text", ambiguous: true, inconsistent: present.length };
  if (
    present.some(
      (v) =>
        typeof v === "string" && /^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}$/.test(normalizeDigits(v.trim())),
    )
  )
    return { kind: "text", ambiguous: true, inconsistent: present.length };
  const unique = new Set(present.map(String)).size;
  return {
    kind: unique <= Math.min(50, Math.max(2, present.length / 2)) ? "categorical" : "text",
    ambiguous: false,
    inconsistent: 0,
  };
}

export function analyzeSheet(
  sheet: DataSheet,
  overrides: Record<string, ColumnKind> = {},
): AnalysisResult {
  const { headers, rows } = validateSheet(sheet);
  const evidence: Evidence[] = [];
  const addEvidence = (method: string, columns: string[], used: number) => {
    const id = `E${evidence.length + 1}`;
    evidence.push({ id, method, columns, rowsUsed: used, rowsExcluded: rows.length - used });
    return id;
  };
  const columns = headers.map((name, i): ColumnProfile => {
    const values = rows.map((row) => row[i] ?? null);
    const inferred = infer(name, values);
    const kind = overrides[name] ?? inferred.kind;
    return {
      name,
      kind,
      inferredKind: inferred.kind,
      ambiguous: inferred.ambiguous && !overrides[name],
      missing: values.filter(missing).length,
      unique: new Set(values.filter((v) => !missing(v)).map(String)).size,
      inconsistent: inferred.inconsistent,
      measure: kind === "numeric",
      dimension: kind === "categorical" || kind === "date",
    };
  });
  const duplicateRows = rows.length - new Set(rows.map((row) => JSON.stringify(row))).size;
  const missingCells = columns.reduce((sum, column) => sum + column.missing, 0);
  const findings: string[] = [];
  if (duplicateRows) findings.push("duplicates");
  if (missingCells) findings.push("missing");
  if (columns.some((c) => c.ambiguous)) findings.push("ambiguous");
  if (columns.some((c) => c.inconsistent)) findings.push("inconsistent");

  const numeric: NumericSummary[] = [];
  for (const column of columns.filter((c) => c.kind === "numeric")) {
    const index = headers.indexOf(column.name);
    const values = rows
      .map((row) => safeNumber(row[index] ?? null))
      .filter((v): v is number => v !== null);
    const summary = summarizeNumbers(values);
    if (!summary) continue;
    const additive =
      ADDITIVE_NAME.test(column.name) && !/(rate|ratio|percent|نسبة|معدل)/i.test(column.name);
    numeric.push({
      column: column.name,
      ...summary,
      sum: additive ? values.reduce((a, b) => a + b, 0) : null,
      evidenceId: addEvidence("descriptive_statistics", [column.name], values.length),
    });
  }
  const additive = numeric.find((n) => n.sum !== null);
  const categories: CategorySummary[] = [];
  for (const column of columns.filter((c) => c.kind === "categorical").slice(0, 5)) {
    const index = headers.indexOf(column.name),
      measureIndex = additive ? headers.indexOf(additive.column) : -1;
    const groups = new Map<string, { count: number; value: number }>();
    let used = 0;
    for (const row of rows) {
      const key = row[index];
      if (missing(key ?? null)) continue;
      const measureValue = measureIndex < 0 ? null : safeNumber(row[measureIndex] ?? null);
      if (measureIndex >= 0 && measureValue === null) continue;
      const label = String(key);
      const group = groups.get(label) ?? { count: 0, value: 0 };
      group.count++;
      group.value += measureIndex < 0 ? 1 : measureValue!;
      groups.set(label, group);
      used++;
    }
    if (groups.size > 50) continue;
    const total = [...groups.values()].reduce((a, b) => a + b.value, 0);
    categories.push({
      column: column.name,
      measure: additive?.column ?? null,
      values: [...groups]
        .map(([category, value]) => ({
          category,
          ...value,
          percentage: total === 0 ? null : (100 * value.value) / total,
        }))
        .sort((a, b) => b.value - a.value),
      evidenceId: addEvidence(
        measureIndex < 0 ? "category_count" : "category_sum",
        [column.name, ...(additive ? [additive.column] : [])],
        used,
      ),
    });
  }
  const trends: TrendSummary[] = [];
  const dateColumn = columns.find((c) => c.kind === "date");
  if (dateColumn && additive) {
    const dateIndex = headers.indexOf(dateColumn.name),
      measureIndex = headers.indexOf(additive.column);
    const periods = new Map<string, number>();
    let used = 0;
    for (const row of rows) {
      const date = safeDate(row[dateIndex] ?? null),
        value = safeNumber(row[measureIndex] ?? null);
      if (!date || value === null) continue;
      const period = date.slice(0, 7);
      periods.set(period, (periods.get(period) ?? 0) + value);
      used++;
    }
    const sorted = [...periods].sort(([a], [b]) => a.localeCompare(b));
    if (sorted.length > 1)
      trends.push({
        dateColumn: dateColumn.name,
        measure: additive.column,
        periods: sorted.map(([period, value], i) => {
          const previous = sorted[i - 1]?.[1];
          return {
            period,
            value,
            change: previous === undefined ? null : value - previous,
            growthRate:
              previous === undefined || previous === 0
                ? null
                : (100 * (value - previous)) / Math.abs(previous),
          };
        }),
        evidenceId: addEvidence(
          "monthly_sum_and_period_change",
          [dateColumn.name, additive.column],
          used,
        ),
      });
  }
  const correlations: CorrelationSummary[] = [];
  for (let a = 0; a < numeric.length; a++)
    for (let b = a + 1; b < numeric.length; b++) {
      const xIndex = headers.indexOf(numeric[a]!.column),
        yIndex = headers.indexOf(numeric[b]!.column);
      const pairs = rows
        .map((row) => [safeNumber(row[xIndex] ?? null), safeNumber(row[yIndex] ?? null)])
        .filter((pair): pair is number[] => pair[0] !== null && pair[1] !== null);
      if (pairs.length < 3) continue;
      const xMean = pairs.reduce((s, p) => s + p[0]!, 0) / pairs.length;
      const yMean = pairs.reduce((s, p) => s + p[1]!, 0) / pairs.length;
      const numerator = pairs.reduce((s, p) => s + (p[0]! - xMean) * (p[1]! - yMean), 0);
      const dx = pairs.reduce((s, p) => s + (p[0]! - xMean) ** 2, 0);
      const dy = pairs.reduce((s, p) => s + (p[1]! - yMean) ** 2, 0);
      if (dx && dy)
        correlations.push({
          x: numeric[a]!.column,
          y: numeric[b]!.column,
          count: pairs.length,
          coefficient: numerator / Math.sqrt(dx * dy),
          evidenceId: addEvidence(
            "pearson_correlation",
            [numeric[a]!.column, numeric[b]!.column],
            pairs.length,
          ),
        });
    }
  const countId = addEvidence("row_count", [], rows.length);
  const suggestedKpis = [
    { label: "rows", value: rows.length, evidenceId: countId },
    ...numeric
      .filter((n) => n.sum !== null)
      .map((n) => ({ label: `sum:${n.column}`, value: n.sum!, evidenceId: n.evidenceId })),
  ];
  return {
    profile: { sheet: sheet.name, rowCount: rows.length, columnCount: headers.length },
    columns,
    quality: { duplicateRows, missingCells, findings },
    numeric,
    categories,
    trends,
    correlations,
    suggestedKpis,
    charts: [
      ...categories.map((c) => ({
        kind: "category" as const,
        evidenceId: c.evidenceId,
        data: c.values,
      })),
      ...trends.map((t) => ({ kind: "trend" as const, evidenceId: t.evidenceId, data: t.periods })),
    ],
    evidence,
    aiSummary: {
      rows: rows.length,
      columns: columns.map((c) => ({ name: c.name, kind: c.kind })),
      evidence,
    },
  };
}

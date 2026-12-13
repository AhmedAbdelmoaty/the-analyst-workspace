import type { Cell, DataSheet } from "@/data/parse-file";
import { validateSheet } from "@/data/sheet-validation";

export type ColumnKind = "numeric" | "categorical" | "date" | "text" | "identifier";
export type Aggregation = "sum" | "average" | "count";
export type NumberFormat = "decimal_dot" | "decimal_comma" | "thousands_comma" | "thousands_dot";
export type DateFormat = "dmy" | "mdy";
export type MeasureSemantics =
  "additive" | "nonadditive" | "unit_price" | "percentage" | "ratio" | "count";
export interface AggregateDerivedSpec {
  name: string;
  level: "aggregate";
  scale: "none" | "percent";
  operation: "divide" | "add" | "subtract";
  left: string;
  right: string;
}
export interface AnalysisOptions {
  semantics?: Record<string, MeasureSemantics>;
  numberFormats?: Record<string, NumberFormat>;
  dateFormats?: Record<string, DateFormat>;
  measure?: string;
  dimension?: string;
  aggregation?: Aggregation;
  categoryFilter?: { column: string; value: string };
  dateFilter?: { column: string; from?: string; to?: string };
  context?: string;
  objective?: string;
  aggregateDerived?: AggregateDerivedSpec;
}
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
  semantics?: MeasureSemantics;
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
  outliers: number | null;
  outlierMethod: "iqr" | "unavailable_zero_iqr" | "insufficient";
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
  aggregation: "sum" | "average";
  periods: {
    period: string;
    value: number;
    count: number;
    change: number | null;
    growthRate: number | null;
    comparisonBasis: "observed" | "none";
    firstObserved: string;
    lastObserved: string;
  }[];
  evidenceId: string;
}
export interface CorrelationSummary {
  x: string;
  y: string;
  count: number;
  coefficient: number;
  evidenceId: string;
}
export interface SegmentChange {
  category: string;
  previous: number;
  current: number;
  change: number;
  shareOfAbsoluteChange: number | null;
}
export interface Evidence {
  id: string;
  method: string;
  columns: string[];
  rowsUsed: number;
  rowsExcluded: number;
}
export interface AnalysisResult {
  profile: {
    sheet: string;
    rowCount: number;
    columnCount: number;
    blankRowsExcluded: number;
    filteredRows: number;
  };
  columns: ColumnProfile[];
  quality: { duplicateRows: number; missingCells: number; findings: string[] };
  numeric: NumericSummary[];
  categories: CategorySummary[];
  trends: TrendSummary[];
  correlations: CorrelationSummary[];
  segmentChanges: {
    dimension: string;
    measure: string;
    from: string;
    to: string;
    values: SegmentChange[];
    evidenceId: string;
  }[];
  derivedKpis: { name: string; value: number; method: string; evidenceId: string; rowsUsed: number }[];
  suggestedKpis: { label: string; value: number; evidenceId: string }[];
  charts: {
    kind: "category" | "trend";
    evidenceId: string;
    data: CategorySummary["values"] | TrendSummary["periods"];
  }[];
  evidence: Evidence[];
  /** No source rows, categorical values, or cell contents are included. */
  evidencePackage: {
    structure: AnalysisResult["profile"];
    columns: ColumnProfile[];
    quality: AnalysisResult["quality"];
    numeric: NumericSummary[];
    categories: CategorySummary[];
    trends: TrendSummary[];
    correlations: CorrelationSummary[];
    segmentChanges: AnalysisResult["segmentChanges"];
    derivedKpis: AnalysisResult["derivedKpis"];
    evidence: Evidence[];
    context?: string;
    objective?: string;
  };
}

const ID_NAME =
  /(^|[\s_-])(id|identifier|code|sku|phone|mobile|tel|postal|zip|number|رقم|معرف|هوية|كود|رمز|هاتف|جوال|تليفون)([\s_-]|$)/i;
const DATE_NAME = /(date|day|month|year|تاريخ|يوم|شهر|سنة)/i;
const normalizeDigits = (value: string) =>
  value
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0))
    .replace(/٫/g, ".")
    .replace(/٬/g, ",");
const missing = (value: Cell) => value == null || (typeof value === "string" && !value.trim());
const normalizedCell = (value: Cell) => typeof value === "string" ? value.trim() : value;
const monthIndex = (period: string) => Number(period.slice(0, 4)) * 12 + Number(period.slice(5, 7));
function inferSemantics(name: string, sourceRows: Cell[][], index: number, headers: string[]): MeasureSemantics {
  if (/(percent|percentage|pct|margin|%|نسبة|هامش)/i.test(name)) return "percentage";
  if (/(ratio|rate|معدل)/i.test(name)) return "ratio";
  if (/(unit.price|price.per|unit cost|سعر|سعر الوحدة)/i.test(name)) return "unit_price";
  if (/(count|quantity|qty|units|عدد|كمية)/i.test(name)) return "count";
  const eventCountLabel = /(^|[\s_-])(clicks|visitors|leads|conversions|impressions|sessions|registrations|نقرات|زوار|زيارات|تحويلات|ظهور|جلسات|تسجيلات)([\s_-]|$)/i.test(name);
  const eventCountsValid = sourceRows.length >= 2 && sourceRows.every((row) => {
    const cell = row[index] ?? null;
    const value = safeNumber(cell);
    return missing(cell) || (value !== null && Number.isInteger(value) && value >= 0);
  });
  const hasGrain = headers.some((header, i) => i !== index &&
    (DATE_NAME.test(header) || /region|department|category|segment|campaign|product|منطقة|قسم|فئة|حملة|منتج/i.test(header)));
  const hasSummaryRow = sourceRows.some((row) => row.some((cell, i) => i !== index &&
    typeof cell === "string" && /^(total|subtotal|grand total|الإجمالي|الاجمالي|المجموع)$/i.test(cell.trim())));
  if (eventCountLabel && eventCountsValid && hasGrain && !hasSummaryRow) return "count";
  const flowLabel = /(^|[\s_-])(revenue|sales amount|expense|expenses|spend|cost|profit|income|turnover|إيراد|ايراد|مبيعات|مصروفات|إنفاق|انفاق|تكلفة|ربح)([\s_-]|$)/i.test(name);
  const completeNumbers = sourceRows.length >= 2 && sourceRows.every((row) =>
    missing(row[index] ?? null) || safeNumber(row[index] ?? null) !== null);
  if (flowLabel && hasGrain && completeNumbers && !hasSummaryRow) return "additive";
  // A name alone never confirms additivity.
  return "nonadditive";
}

export function safeNumber(value: Cell, format?: NumberFormat): number | null {
  if (typeof value === "number")
    return Number.isFinite(value) && Math.abs(value) <= 1e12 ? value : null;
  if (typeof value !== "string") return null;
  const text = normalizeDigits(value.trim());
  let normalized = text;
  if (format === "decimal_comma") {
    if (!/^[+-]?\d+(?:,\d+)?$/.test(text)) return null;
    normalized = text.replace(",", ".");
  } else if (format === "thousands_dot") {
    if (!/^[+-]?\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(text)) return null;
    normalized = text.replace(/\./g, "").replace(",", ".");
  } else if (format === "thousands_comma") {
    if (!/^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(text)) return null;
    normalized = text.replace(/,/g, "");
  } else {
    if (!/^[+-]?(?:\d+(?:\.\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?)$/.test(text)) return null;
    if (!format && (/^[+-]?\d{1,3},\d{3}$/.test(text) || /^[+-]?\d{1,3}\.\d{3}$/.test(text)))
      return null;
    normalized = text.replace(/,/g, "");
  }
  const number = Number(normalized);
  return Number.isFinite(number) && Math.abs(number) <= 1e12 ? number : null;
}

export function safeDate(value: Cell, format?: DateFormat): string | null {
  if (value instanceof Date)
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  if (typeof value !== "string") return null;
  const text = normalizeDigits(value.trim());
  let iso = text.replace(/^(\d{4})\/(\d{2})\/(\d{2})$/, "$1-$2-$3");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const parts = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (!parts) return null;
    const first = Number(parts[1]),
      second = Number(parts[2]);
    const order =
      format ?? (first > 12 && second <= 12 ? "dmy" : second > 12 && first <= 12 ? "mdy" : null);
    if (!order) return null;
    const month = order === "dmy" ? second : first,
      day = order === "dmy" ? first : second;
    iso = `${parts[3]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : null;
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
    outliers: values.length < 4 || iqr === 0
      ? null : values.filter((v) => v < q1 - 1.5 * iqr || v > q3 + 1.5 * iqr).length,
    outlierMethod: values.length < 4 ? "insufficient" : iqr === 0 ? "unavailable_zero_iqr" : "iqr",
  };
}

function infer(
  name: string,
  values: Cell[],
): { kind: ColumnKind; ambiguous: boolean; inconsistent: number } {
  const present = values.filter((v) => !missing(v));
  if (ID_NAME.test(name)) return { kind: "identifier", ambiguous: false, inconsistent: 0 };
  if (
    present.length > 1 &&
    present.every((v) => typeof v === "string" && /^0[0-9٠-٩۰-۹]{2,}$/.test(v.trim()))
  )
    return { kind: "identifier", ambiguous: false, inconsistent: 0 };
  if (
    present.length > 2 &&
    present.every((v) => safeNumber(v) !== null) &&
    new Set(present.map(String)).size === present.length &&
    present.every((v) => Number.isInteger(safeNumber(v)) && Math.abs(safeNumber(v)!) >= 1e6)
  )
    return { kind: "identifier", ambiguous: true, inconsistent: 0 };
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
  if (
    present.some(
      (v) => typeof v === "string" && /^[+-]?\d{1,3}[,.]\d{3}$/.test(normalizeDigits(v.trim())),
    )
  )
    return { kind: "text", ambiguous: true, inconsistent: present.length };
  const unique = new Set(present.map((value) => String(normalizedCell(value)))).size;
  return {
    kind: unique <= Math.min(50, Math.max(2, present.length / 2)) ? "categorical" : "text",
    ambiguous: false,
    inconsistent: 0,
  };
}

export function analyzeSheet(
  sheet: DataSheet,
  overrides: Record<string, ColumnKind> = {},
  options: AnalysisOptions = {},
): AnalysisResult {
  const validated = validateSheet(sheet);
  const { headers, blankRows } = validated;
  const numberAt = (value: Cell, column: string) =>
    safeNumber(value, options.numberFormats?.[column]);
  const dateAt = (value: Cell, column: string) => safeDate(value, options.dateFormats?.[column]);
  const rows = validated.rows.filter((row) => {
    const category = options.categoryFilter;
    if (category && String(row[headers.indexOf(category.column)] ?? "").trim() !== category.value)
      return false;
    const date = options.dateFilter;
    if (date) {
      const value = dateAt(row[headers.indexOf(date.column)] ?? null, date.column);
      if (!value || (date.from && value < date.from) || (date.to && value > date.to)) return false;
    }
    return true;
  });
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
    const semantics =
      kind === "numeric" ? (options.semantics?.[name] ?? inferSemantics(name, validated.rows, i, headers)) : undefined;
    return {
      name,
      kind,
      inferredKind: inferred.kind,
      ambiguous: inferred.ambiguous && !overrides[name],
      missing: values.filter(missing).length,
      unique: new Set(values.filter((v) => !missing(v)).map((value) => String(normalizedCell(value)))).size,
      inconsistent: inferred.inconsistent,
      measure: kind === "numeric",
      dimension: kind === "categorical" || kind === "date",
      ...(semantics ? { semantics } : {}),
    };
  });
  const duplicateRows = rows.length - new Set(rows.map((row) => JSON.stringify(row.map(normalizedCell)))).size;
  const missingCells = columns.reduce((sum, column) => sum + column.missing, 0);
  const findings: string[] = [];
  if (duplicateRows) findings.push("duplicates");
  if (missingCells) findings.push("missing");
  if (columns.some((c) => c.ambiguous)) findings.push("ambiguous");
  if (columns.some((c) => c.inconsistent)) findings.push("inconsistent");
  if (validated.rows.some((row) => row.some((cell) =>
    typeof cell === "string" && /^(total|subtotal|grand total|الإجمالي|الاجمالي|المجموع)$/i.test(cell.trim()))))
    findings.push("summary_rows");

  const numeric: NumericSummary[] = [];
  for (const column of columns.filter((c) => c.kind === "numeric")) {
    const index = headers.indexOf(column.name);
    const values = rows
      .map((row) => numberAt(row[index] ?? null, column.name))
      .filter((v): v is number => v !== null);
    const summary = summarizeNumbers(values);
    if (!summary) continue;
    const additive = column.semantics === "additive";
    numeric.push({
      column: column.name,
      ...summary,
      sum: additive ? values.reduce((a, b) => a + b, 0) : null,
      evidenceId: addEvidence("descriptive_statistics", [column.name], values.length),
    });
  }
  const selected =
    numeric.find((n) => n.column === options.measure) ?? numeric.find((n) => n.sum !== null);
  const aggregation: Aggregation =
    options.aggregation === "sum" && selected?.sum === null
      ? "average"
      : (options.aggregation ?? (selected?.sum != null ? "sum" : "count"));
  const measure = aggregation === "count" ? null : selected;
  const categories: CategorySummary[] = [];
  for (const column of columns
    .filter((c) => c.kind === "categorical" && (!options.dimension || c.name === options.dimension))
    .slice(0, 5)) {
    const index = headers.indexOf(column.name),
      measureIndex = measure ? headers.indexOf(measure.column) : -1;
    const groups = new Map<string, { count: number; value: number }>();
    let used = 0;
    for (const row of rows) {
      const key = row[index];
      if (missing(key ?? null)) continue;
      const measureValue =
        measureIndex < 0 ? null : numberAt(row[measureIndex] ?? null, measure!.column);
      if (measureIndex >= 0 && measureValue === null) continue;
      const label = String(key).trim();
      const group = groups.get(label) ?? { count: 0, value: 0 };
      group.count++;
      group.value += measureIndex < 0 ? 1 : measureValue!;
      groups.set(label, group);
      used++;
    }
    if (groups.size > 50) continue;
    if (aggregation === "average") for (const group of groups.values()) group.value /= group.count;
    const total = [...groups.values()].reduce((a, b) => a + b.value, 0);
    categories.push({
      column: column.name,
      measure: measure?.column ?? null,
      values: [...groups]
        .map(([category, value]) => ({
          category,
          ...value,
          percentage:
            aggregation !== "average" &&
            total > 0 &&
            [...groups.values()].every((g) => g.value >= 0)
              ? (100 * value.value) / total
              : null,
        }))
        .sort((a, b) => b.value - a.value),
      evidenceId: addEvidence(
        measureIndex < 0
          ? "category_count"
          : aggregation === "average"
            ? "category_average"
            : "category_sum",
        [column.name, ...(measure ? [measure.column] : [])],
        used,
      ),
    });
  }
  const trends: TrendSummary[] = [];
  const dateColumn = columns.find((c) => c.kind === "date");
  if (dateColumn && measure && (aggregation === "average" || measure.sum !== null)) {
    const dateIndex = headers.indexOf(dateColumn.name),
      measureIndex = headers.indexOf(measure.column);
    const periods = new Map<string, { sum: number; count: number }>();
    const coverage = new Map<string, { first: string; last: string }>();
    let used = 0;
    for (const row of rows) {
      const date = dateAt(row[dateIndex] ?? null, dateColumn.name),
        value = numberAt(row[measureIndex] ?? null, measure.column);
      if (!date || value === null) continue;
      const period = date.slice(0, 7);
      const periodValues = periods.get(period) ?? { sum: 0, count: 0 };
      periodValues.sum += value;
      periodValues.count++;
      periods.set(period, periodValues);
      const bounds = coverage.get(period);
      coverage.set(period, {
        first: bounds && bounds.first < date ? bounds.first : date,
        last: bounds && bounds.last > date ? bounds.last : date,
      });
      used++;
    }
    const sorted = [...periods]
      .map(([period, values]) => [period, aggregation === "average" ? values.sum / values.count : values.sum, values.count] as const)
      .sort(([a], [b]) => a.localeCompare(b));
    if (sorted.length > 1)
      trends.push({
        dateColumn: dateColumn.name,
        measure: measure.column,
        aggregation: aggregation === "average" ? "average" : "sum",
        periods: sorted.map(([period, value, count], i) => {
          const prior = sorted[i - 1];
          const previous =
            prior && monthIndex(period) - monthIndex(prior[0]) === 1 ? prior[1] : undefined;
          const observed = previous !== undefined;
          const bounds = coverage.get(period)!;
          return {
            period,
            value,
            count,
            comparisonBasis: observed ? ("observed" as const) : ("none" as const),
            firstObserved: bounds.first,
            lastObserved: bounds.last,
            change: previous === undefined ? null : value - previous,
            growthRate:
              previous === undefined || previous <= 0
                ? null
                : (100 * (value - previous)) / Math.abs(previous),
          };
        }),
        evidenceId: addEvidence(
          aggregation === "average"
            ? "observed_monthly_average_and_change_no_completeness_claim"
            : "observed_monthly_sum_and_change_no_completeness_claim",
          [dateColumn.name, measure.column],
          used,
        ),
      });
  }
  const correlations: CorrelationSummary[] = [];
  const segmentChanges: AnalysisResult["segmentChanges"] = [];
  const latestTrend = trends[0];
  const latestPeriod = latestTrend?.periods.at(-1);
  const previousPeriod = latestTrend?.periods.at(-2);
  const segmentColumn = columns.find(
    (c) => c.kind === "categorical" && (!options.dimension || c.name === options.dimension),
  );
  if (
    latestTrend &&
    aggregation === "sum" &&
    latestPeriod?.change !== null &&
    latestPeriod?.change !== undefined &&
    previousPeriod &&
    segmentColumn &&
    measure
  ) {
    const categoryIndex = headers.indexOf(segmentColumn.name),
      dateIndex = headers.indexOf(latestTrend.dateColumn),
      measureIndex = headers.indexOf(measure.column);
    const groups = new Map<string, { previous: number; current: number }>();
    let used = 0;
    for (const row of rows) {
      const period = dateAt(row[dateIndex] ?? null, latestTrend.dateColumn)?.slice(0, 7);
      const category = row[categoryIndex],
        value = numberAt(row[measureIndex] ?? null, measure.column);
      if (
        (period !== previousPeriod.period && period !== latestPeriod.period) ||
        missing(category ?? null) ||
        value === null
      )
        continue;
      const label = String(category).trim();
      const group = groups.get(label) ?? { previous: 0, current: 0 };
      if (period === previousPeriod.period) group.previous += value;
      else group.current += value;
      groups.set(label, group);
      used++;
    }
    if (groups.size <= 50) {
      const absoluteTotal = [...groups.values()].reduce(
        (total, g) => total + Math.abs(g.current - g.previous),
        0,
      );
      segmentChanges.push({
        dimension: segmentColumn.name,
        measure: measure.column,
        from: previousPeriod.period,
        to: latestPeriod.period,
        values: [...groups]
          .map(([category, g]) => ({
            category,
            ...g,
            change: g.current - g.previous,
            shareOfAbsoluteChange:
              absoluteTotal === 0 ? null : (100 * Math.abs(g.current - g.previous)) / absoluteTotal,
          }))
          .sort((a, b) => Math.abs(b.change) - Math.abs(a.change)),
        evidenceId: addEvidence(
          "segment_absolute_change_share",
          [segmentColumn.name, latestTrend.dateColumn, measure.column],
          used,
        ),
      });
    }
  }
  for (let a = 0; a < Math.min(numeric.length, 6); a++)
    for (let b = a + 1; b < Math.min(numeric.length, 6); b++) {
      const xIndex = headers.indexOf(numeric[a]!.column),
        yIndex = headers.indexOf(numeric[b]!.column);
      const pairs = rows
        .map((row) => [
          numberAt(row[xIndex] ?? null, numeric[a]!.column),
          numberAt(row[yIndex] ?? null, numeric[b]!.column),
        ])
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
  const derivedKpis: AnalysisResult["derivedKpis"] = [];
  const derived = options.aggregateDerived;
  if (derived) {
    const leftIndex = headers.indexOf(derived.left), rightIndex = headers.indexOf(derived.right);
    if (leftIndex >= 0 && rightIndex >= 0) {
      let leftTotal = 0, rightTotal = 0, used = 0;
      const countSubset = derived.operation === "divide" &&
        columns.find((column) => column.name === derived.left)?.semantics === "count" &&
        columns.find((column) => column.name === derived.right)?.semantics === "count";
      let invalidSubset = false;
      for (const row of rows) {
        const left = numberAt(row[leftIndex] ?? null, derived.left);
        const right = numberAt(row[rightIndex] ?? null, derived.right);
        if (left === null || right === null) continue;
        if (countSubset && (!Number.isInteger(left) || !Number.isInteger(right) || left < 0 || right < 0 || left > right))
          invalidSubset = true;
        leftTotal += left;
        rightTotal += right;
        used++;
      }
      if (used && !invalidSubset) {
        const raw = derived.operation === "divide"
          ? rightTotal === 0 ? null : leftTotal / rightTotal
          : derived.operation === "add" ? leftTotal + rightTotal : leftTotal - rightTotal;
        const value = raw === null ? null : raw * (derived.scale === "percent" ? 100 : 1);
        if (value !== null && Number.isFinite(value) && Math.abs(value) <= 1e12)
          derivedKpis.push({ name: derived.name, value,
            method: `paired_aggregate_${derived.operation}_${derived.scale}`,
            evidenceId: addEvidence(`paired_aggregate_${derived.operation}_${derived.scale}`, [derived.left, derived.right], used),
            rowsUsed: used });
      }
    }
    if (!derivedKpis.length) findings.push("derived_unavailable");
  }
  const countId = addEvidence("row_count", [], rows.length);
  const suggestedKpis = [
    { label: "rows", value: rows.length, evidenceId: countId },
    ...numeric
      .filter((n) => n.sum !== null)
      .map((n) => ({ label: `sum:${n.column}`, value: n.sum!, evidenceId: n.evidenceId })),
  ];
  return {
    profile: {
      sheet: sheet.name,
      rowCount: rows.length,
      columnCount: headers.length,
      blankRowsExcluded: blankRows,
      filteredRows: validated.rows.length - rows.length,
    },
    columns,
    quality: { duplicateRows, missingCells, findings },
    numeric,
    categories,
    trends,
    correlations,
    segmentChanges,
    derivedKpis,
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
    evidencePackage: {
      structure: {
        sheet: sheet.name,
        rowCount: rows.length,
        columnCount: headers.length,
        blankRowsExcluded: blankRows,
        filteredRows: validated.rows.length - rows.length,
      },
      columns,
      quality: { duplicateRows, missingCells, findings },
      numeric,
      categories,
      trends,
      correlations,
      segmentChanges,
      derivedKpis,
      evidence,
      ...(options.context ? { context: options.context } : {}),
      ...(options.objective ? { objective: options.objective } : {}),
    },
  };
}

/** Bounded, relevance-selected facts for AI calls. Source rows and category labels stay local. */
export function buildAiPayload(
  result: AnalysisResult,
  focus: { measures?: string[]; dimension?: string } = {},
) {
  const rank = (name: string) => focus.measures?.indexOf(name) ?? -1;
  const numeric = [...result.numeric].sort((a, b) => {
    const ar = rank(a.column), br = rank(b.column);
    return (ar < 0 ? 100 : ar) - (br < 0 ? 100 : br);
  }).slice(0, 8);
  const categories = [...result.categories].sort((a, b) =>
    Number(b.column === focus.dimension) - Number(a.column === focus.dimension),
  ).slice(0, 3);
  const chosenIds = new Set([
    ...numeric.map((n) => n.evidenceId),
    ...categories.map((c) => c.evidenceId),
    ...result.trends.slice(0, 2).map((t) => t.evidenceId),
    ...result.segmentChanges.slice(0, 2).map((c) => c.evidenceId),
    ...result.correlations.slice(0, 6).map((c) => c.evidenceId),
    ...result.derivedKpis.map((c) => c.evidenceId),
  ]);
  const payload = {
    structure: { ...result.profile, sheet: "Sheet" },
    columns: result.columns
      .filter((c) => c.kind !== "identifier")
      .map((c) => ({ kind: c.kind, semantics: c.semantics, missing: c.missing })),
    quality: result.quality,
    statistics: numeric,
    categories: categories.map((c) => ({
      evidenceId: c.evidenceId,
      dimension: c.column,
      measure: c.measure,
      method: result.evidence.find((e) => e.id === c.evidenceId)?.method,
      values: c.values.slice(0, 12).map((v, i) => ({
        segment: i + 1,
        count: v.count,
        value: v.value,
        percentage: v.percentage,
      })),
    })),
    trends: result.trends.slice(0, 2).map((t) => ({ ...t, periods: t.periods.slice(-36) })),
    segmentChanges: result.segmentChanges.slice(0, 2).map((change) => ({
      ...change,
      values: change.values.slice(0, 12).map((value, i) => ({
        segment: i + 1,
        previous: value.previous,
        current: value.current,
        change: value.change,
        shareOfAbsoluteChange: value.shareOfAbsoluteChange,
      })),
    })),
    correlations: result.correlations.slice(0, 6),
    derivedKpis: result.derivedKpis,
    evidence: result.evidence.filter((entry) => chosenIds.has(entry.id)).slice(0, 30),
    ...(result.evidencePackage.context ? { context: result.evidencePackage.context.slice(0, 500) } : {}),
    ...(result.evidencePackage.objective ? { objective: result.evidencePackage.objective.slice(0, 500) } : {}),
  };
  if (new TextEncoder().encode(JSON.stringify(payload)).length > 32_768)
    throw new Error("AI payload exceeds 32 KB");
  return payload;
}

import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  analyzeSheet,
  safeDate,
  type Aggregation,
  type AnalysisResult,
  type ColumnKind,
  type MeasureSemantics,
  type NumberFormat,
  type DateFormat,
} from "@/analysis/engine";
import { Button } from "@/components/ui/button";
import { DashboardGrid, FilterBar, ScrollFrame } from "./DashboardGrid";
import { Panel } from "./Panel";
import type { DataSheet } from "@/data/parse-file";
import { useLanguage } from "@/i18n/LanguageProvider";
import type { TranslationKey } from "@/i18n/translations";
import type { AnalyticalPlan } from "@/analysis/plan";
import type { AiInterpretation } from "@/services/ai/workflow.server";

const kinds: ColumnKind[] = ["numeric", "categorical", "date", "text", "identifier"];
const semantics: MeasureSemantics[] = [
  "additive",
  "nonadditive",
  "unit_price",
  "percentage",
  "ratio",
  "count",
];
const kindKeys: Record<ColumnKind, TranslationKey> = {
  numeric: "analysis.numeric",
  categorical: "analysis.categorical",
  date: "analysis.date",
  text: "analysis.text",
  identifier: "analysis.identifier",
};
const semanticKeys: Record<MeasureSemantics, TranslationKey> = {
  additive: "dashboard.additive",
  nonadditive: "dashboard.nonadditive",
  unit_price: "dashboard.unitPrice",
  percentage: "dashboard.percentage",
  ratio: "dashboard.ratio",
  count: "dashboard.countSemantics",
};

export function AnalyticsDashboard({
  sheet,
  sourceSheet,
  initialResult,
  fileName,
  sheetNames,
  sheetIndex,
  onSheet,
  onReplace,
  initialPlan,
  initialInsights,
  insightsLanguage,
  aiIssue,
  onRefine,
}: {
  sheet: DataSheet;
  sourceSheet?: DataSheet;
  initialResult: AnalysisResult;
  fileName: string;
  sheetNames: string[];
  sheetIndex: number;
  onSheet: (index: number) => void;
  onReplace: () => void;
  initialPlan: AnalyticalPlan | null;
  initialInsights: AiInterpretation | null;
  insightsLanguage: "en" | "ar";
  aiIssue: TranslationKey | null;
  onRefine: () => void;
}) {
  const { t, locale, language } = useLanguage();
  const [kindsOverride, setKinds] = useState<Record<string, ColumnKind>>({});
  const [numberFormats, setNumberFormats] = useState<Record<string, NumberFormat>>({});
  const [dateFormats, setDateFormats] = useState<Record<string, DateFormat>>({});
  const [semanticsOverride, setSemantics] = useState<Record<string, MeasureSemantics>>(
    initialPlan?.derived?.level === "row"
      ? { [initialPlan.derived.name]: initialResult.columns.find((c) => c.name === initialPlan.derived?.name)?.semantics ?? "nonadditive" }
      : initialPlan?.measure && initialPlan.semantics
        ? { [initialPlan.measure]: initialPlan.semantics }
        : {},
  );
  const initialMeasure = initialPlan?.derived?.level === "aggregate"
    ? initialPlan.measure ?? initialPlan.derived.left : initialPlan?.derived?.name ?? initialPlan?.measure ?? "";
  const [measure, setMeasure] = useState(initialMeasure);
  const [dimension, setDimension] = useState(initialPlan?.dimension ?? "");
  const [aggregation, setAggregation] = useState<Aggregation>(initialPlan?.aggregation ?? "count");
  const [categoryValue, setCategoryValue] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [context, setContext] = useState(initialResult.evidencePackage.context ?? "");
  const [objective, setObjective] = useState(initialResult.evidencePackage.objective ?? "");
  const [contextDraft, setContextDraft] = useState(initialResult.evidencePackage.context ?? "");
  const [objectiveDraft, setObjectiveDraft] = useState(
    initialResult.evidencePackage.objective ?? "",
  );
  const derivedInputsChanged = initialPlan?.derived?.level === "row" &&
    [initialPlan.derived.left, initialPlan.derived.right].some((name) =>
      !!kindsOverride[name] || !!semanticsOverride[name] || !!numberFormats[name] || !!dateFormats[name]);
  const analysisSheet = derivedInputsChanged ? sourceSheet ?? sheet : sheet;
  const base = useMemo(
    () => {
      if (!Object.keys(kindsOverride).length && !Object.keys(numberFormats).length &&
        !Object.keys(dateFormats).length &&
        Object.entries(semanticsOverride).every(([name, value]) =>
          initialResult.columns.find((column) => column.name === name)?.semantics === value))
        return initialResult;
      return analyzeSheet(analysisSheet, kindsOverride, {
        semantics: semanticsOverride,
        numberFormats,
        dateFormats,
      });
    },
    [analysisSheet, initialResult, kindsOverride, semanticsOverride, numberFormats, dateFormats],
  );
  const categories = base.columns.filter((column) => column.kind === "categorical");
  const dates = base.columns.filter((column) => column.kind === "date");
  const numeric = base.columns.filter((column) => column.kind === "numeric");
  const selectedMeasure = numeric.find((column) => column.name === measure) ?? numeric[0];
  const effectiveAggregation: Aggregation =
    aggregation === "sum" && selectedMeasure?.semantics !== "additive" ? "average" : aggregation;
  const selectedDimension = categories.find((column) => column.name === dimension) ?? categories[0];
  const dateName = dates[0]?.name;
  const settingsChanged =
    measure !== initialMeasure ||
    dimension !== (initialPlan?.dimension ?? "") ||
    aggregation !== (initialPlan?.aggregation ?? "count") ||
    !!categoryValue ||
    !!from ||
    !!to ||
    Object.keys(kindsOverride).length > 0 ||
    Object.keys(numberFormats).length > 0 ||
    Object.keys(dateFormats).length > 0 ||
    context !== (initialResult.evidencePackage.context ?? "") ||
    objective !== (initialResult.evidencePackage.objective ?? "") ||
    JSON.stringify(semanticsOverride) !==
      JSON.stringify(
        initialPlan?.derived?.level === "row"
          ? { [initialPlan.derived.name]: initialResult.columns.find((c) => c.name === initialPlan.derived?.name)?.semantics ?? "nonadditive" }
          : initialPlan?.measure && initialPlan.semantics
            ? { [initialPlan.measure]: initialPlan.semantics }
            : {},
      );
  const result = useMemo(
    () =>
      settingsChanged
        ? analyzeSheet(analysisSheet, kindsOverride, {
            semantics: semanticsOverride,
            numberFormats,
            dateFormats,
            ...(selectedMeasure ? { measure: selectedMeasure.name } : {}),
            ...(selectedDimension ? { dimension: selectedDimension.name } : {}),
            aggregation: effectiveAggregation,
            ...(initialPlan?.derived?.level === "aggregate" &&
              !kindsOverride[initialPlan.derived.left] && !kindsOverride[initialPlan.derived.right] &&
              [initialPlan.derived.left, initialPlan.derived.right].every((name) =>
                !semanticsOverride[name] || semanticsOverride[name] ===
                  initialResult.columns.find((column) => column.name === name)?.semantics) &&
              !numberFormats[initialPlan.derived.left] && !numberFormats[initialPlan.derived.right]
              ? { aggregateDerived: { ...initialPlan.derived,
                  level: "aggregate" as const,
                  operation: initialPlan.derived.operation as "divide" | "add" | "subtract" } }
              : {}),
            ...(categoryValue && selectedDimension
              ? { categoryFilter: { column: selectedDimension.name, value: categoryValue } }
              : {}),
            ...(dateName && (from || to)
              ? {
                  dateFilter: {
                    column: dateName,
                    ...(from ? { from } : {}),
                    ...(to ? { to } : {}),
                  },
                }
              : {}),
            ...(context ? { context } : {}),
            ...(objective ? { objective } : {}),
          })
        : initialResult,
    [
      analysisSheet,
      kindsOverride,
      semanticsOverride,
      numberFormats,
      dateFormats,
      selectedMeasure?.name,
      selectedDimension?.name,
      effectiveAggregation,
      categoryValue,
      dateName,
      from,
      to,
      context,
      objective,
      settingsChanged,
      initialResult,
    ],
  );
  const format = (value: number) =>
    new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value);
  const metric = result.numeric.find((item) => item.column === selectedMeasure?.name);
  const insightsStale = !!initialInsights && (language !== insightsLanguage || settingsChanged);
  const category = result.categories[0];
  const trend = result.trends[0];
  const showChart = (kind: "category" | "trend" | "distribution" | "correlation") =>
    !initialPlan || initialPlan.visualizations.includes(kind);
  const kpis = (() => {
    const chosen = initialPlan
      ? [
          ...(initialPlan.derived?.level === "aggregate"
            ? [{ measure: initialPlan.derived.name, aggregation: initialPlan.aggregation }]
            : []),
          ...(initialPlan.derived?.level === "aggregate" && !initialPlan.measure
            ? [] : [{ measure: measure ? selectedMeasure?.name ?? null : null,
                aggregation: effectiveAggregation }]),
          ...initialPlan.indicators,
        ]
      : result.numeric.slice(0, 3).map((item) => ({ measure: item.column, aggregation: item.sum === null ? "average" as const : "sum" as const }));
    const seen = new Set<string>();
    const values = chosen.flatMap(({ measure: name, aggregation: method }) => {
      const key = name ?? "__rows__";
      if (seen.has(key)) return [];
      seen.add(key);
      if (method === "count" && !name)
        return [{ label: t("analysis.rows"), value: result.profile.rowCount }];
      const aggregate = result.derivedKpis.find((entry) => entry.name === name);
      if (aggregate) return [{ label: `${aggregate.name}${aggregate.method.endsWith("percent") ? " (%)" : ""}`, value: aggregate.value }];
      const item = result.numeric.find((entry) => entry.column === name);
      if (!item) return [];
      const value = method === "sum" ? item.sum : method === "count" ? item.count : item.average;
      return value === null ? [] : [{ label: `${item.column} · ${t(`analysis.${method}`)}`, value }];
    });
    return values.length ? values.slice(0, 4) : [{ label: t("analysis.rows"), value: result.profile.rowCount }];
  })();
  const categoryOptions = selectedDimension
    ? [
        ...new Set(
          analysisSheet.rows
            .slice(1)
            .map((row) =>
              String(
                row[base.columns.findIndex((c) => c.name === selectedDimension.name)] ?? "",
              ).trim(),
            )
            .filter(Boolean),
        ),
      ].slice(0, 50)
    : [];
  const field = "h-9 max-w-full rounded-md border border-input bg-background px-2 text-sm";
  return (
    <div className="container-dashboard mx-auto flex min-w-0 flex-col gap-3 py-4 sm:gap-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold">{t("dashboard.title")}</h1>
          <p className="truncate text-xs text-muted-foreground" dir="auto">
            {fileName} · {sheet.name}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={onReplace}>
          {t("dashboard.replace")}
        </Button>
      </header>
      <Panel title={t("dashboard.controls")}>
        <FilterBar>
          {sheetNames.length > 1 && (
            <label className="flex flex-col gap-1 text-xs">
              {t("analysis.sheet")}
              <select
                className={field}
                value={sheetIndex}
                onChange={(e) => onSheet(Number(e.target.value))}
              >
                {sheetNames.map((name, i) => (
                  <option key={i} value={i}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </FilterBar>
        <details className="mt-2">
          <summary className="cursor-pointer text-xs text-muted-foreground">
            {t("ai.advanced")}
          </summary>
          <FilterBar className="mt-2">
            {numeric.length > 0 && (
              <label className="flex flex-col gap-1 text-xs">
                {t("dashboard.measure")}
                <select
                  className={field}
                  value={selectedMeasure?.name ?? ""}
                  onChange={(e) => setMeasure(e.target.value)}
                >
                  {numeric.map((column) => (
                    <option key={column.name} value={column.name}>
                      {column.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {categories.length > 0 && (
              <label className="flex flex-col gap-1 text-xs">
                {t("dashboard.dimension")}
                <select
                  className={field}
                  value={selectedDimension?.name ?? ""}
                  onChange={(e) => {
                    setDimension(e.target.value);
                    setCategoryValue("");
                  }}
                >
                  {categories.map((column) => (
                    <option key={column.name} value={column.name}>
                      {column.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="flex flex-col gap-1 text-xs">
              {t("dashboard.aggregation")}
              <select
                className={field}
                value={effectiveAggregation}
                onChange={(e) => setAggregation(e.target.value as Aggregation)}
              >
                <option value="count">{t("analysis.count")}</option>
                {selectedMeasure && (
                  <>
                    <option value="average">{t("analysis.average")}</option>
                    {selectedMeasure.semantics === "additive" ? (
                      <option value="sum">{t("analysis.sum")}</option>
                    ) : null}
                  </>
                )}
              </select>
            </label>
          </FilterBar>
        </details>
        <FilterBar className="mt-2">
          {selectedDimension && (
            <label className="flex flex-col gap-1 text-xs">
              {t("dashboard.categoryFilter")}
              <select
                className={field}
                value={categoryValue}
                onChange={(e) => setCategoryValue(e.target.value)}
              >
                <option value="">{t("dashboard.all")}</option>
                {categoryOptions.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
          )}
          {dates[0] && (
            <>
              <label className="flex flex-col gap-1 text-xs">
                {t("dashboard.from")}
                <input
                  className={field}
                  type="date"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1 text-xs">
                {t("dashboard.to")}
                <input
                  className={field}
                  type="date"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                />
              </label>
            </>
          )}
        </FilterBar>
      </Panel>
      {initialPlan?.clarification && (
        <Panel title={t("ai.clarification")}>
          <p className="text-sm">{initialPlan.clarification}</p>
          <Button variant="outline" size="sm" className="mt-2" onClick={onRefine}>
            {t("ai.refine")}
          </Button>
        </Panel>
      )}
      {aiIssue && (
        <Panel title={t("ai.insights")}>
          <p role="status" className="text-sm text-muted-foreground">{t(aiIssue)}</p>
          <Button variant="outline" size="sm" className="mt-2" onClick={onRefine}>
            {t("ai.refine")}
          </Button>
        </Panel>
      )}
      {insightsStale && (
        <Panel title={t("ai.insights")}>
          <p className="text-sm text-muted-foreground">{t("ai.stale")}</p>
          <Button variant="outline" size="sm" className="mt-2" onClick={onRefine}>
            {t("ai.refine")}
          </Button>
        </Panel>
      )}
      {initialInsights && !insightsStale && (
        <Panel title={t("ai.insights")}>
          {insightsStale && <p className="mb-2 text-xs text-muted-foreground">{t("ai.stale")}</p>}
          <p className="text-sm leading-relaxed">{initialInsights.summary}</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {initialInsights.findings.map((finding, index) => {
              const numericEvidence = result.numeric.find(
                (n) => n.evidenceId === finding.evidenceId,
              );
              const categoryEvidence = result.categories.find(
                (c) => c.evidenceId === finding.evidenceId,
              );
              const trendEvidence = result.trends.find((c) => c.evidenceId === finding.evidenceId);
              const correlationEvidence = result.correlations.find((c) => c.evidenceId === finding.evidenceId);
              const segmentEvidence = result.segmentChanges.find((c) => c.evidenceId === finding.evidenceId);
              const derivedEvidence = result.derivedKpis.find((c) => c.evidenceId === finding.evidenceId);
              const leader = categoryEvidence?.values[0];
              const latest = trendEvidence?.periods.at(-1);
              const changed = segmentEvidence?.values[0];
              return (
                <div key={index} className="rounded-md border border-border p-3 text-sm">
                  <p className="font-medium">
                    {numericEvidence && `${numericEvidence.column} · ${t("analysis.average")}: ${format(numericEvidence.average)}`}
                    {leader && `${categoryEvidence?.column}: ${leader.category} · ${format(leader.value)}`}
                    {latest && `${trendEvidence?.measure} · ${latest.period}: ${format(latest.value)}`}
                    {correlationEvidence && `${correlationEvidence.x} ↔ ${correlationEvidence.y}: ${format(correlationEvidence.coefficient)}`}
                    {changed && `${changed.category} · ${t("dashboard.change")}: ${format(changed.change)}`}
                    {derivedEvidence && `${derivedEvidence.name}: ${format(derivedEvidence.value)}${derivedEvidence.method.endsWith("percent") ? "%" : ""}`}
                  </p>
                  {numericEvidence && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {numericEvidence.column}: {t("analysis.average")}{" "}
                      {format(numericEvidence.average)} · n={format(numericEvidence.count)}
                    </p>
                  )}
                  {categoryEvidence && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {categoryEvidence.column}: {t("analysis.count")}{" "}
                      {format(categoryEvidence.values.reduce((s, v) => s + v.count, 0))}
                    </p>
                  )}
                  {trendEvidence && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t("dashboard.change")}: {latest?.change == null ? t("analysis.blank") : format(latest.change)}
                    </p>
                  )}
                  {finding.hypothesis && (
                    <p className="mt-2 text-xs">
                      <strong>{t("ai.hypothesis")}: </strong>
                      {finding.hypothesis}
                    </p>
                  )}
                  <p className="mt-2 text-xs text-muted-foreground">
                    {t("ai.nextStep")}: {finding.nextStep}
                  </p>
                </div>
              );
            })}
          </div>
          {initialInsights.limitations.length > 0 && (
            <p className="mt-3 text-xs text-muted-foreground">
              {t("ai.limitations")}: {initialInsights.limitations.join(" · ")}
            </p>
          )}
        </Panel>
      )}
      <DashboardGrid layout="kpi">
        {kpis.map(({ label, value }, i) => (
          <Panel key={i}>
            <p className="line-clamp-2 text-xs text-muted-foreground" dir="auto">{label}</p>
            <p className="mt-1 truncate text-xl font-semibold">{format(value)}</p>
          </Panel>
        ))}
      </DashboardGrid>
      <DashboardGrid layout="charts">
        {showChart("category") && category && category.values.length > 0 && (
          <Panel
            title={`${category.column} · ${effectiveAggregation === "count" ? t("analysis.count") : `${selectedMeasure?.name ?? ""} · ${t(`analysis.${effectiveAggregation}`)}`}`}
          >
            <div className="h-56" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={category.values.slice(0, 12)}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="category" tick={{ fontSize: 10 }} tickFormatter={(value) => String(value).length > 12 ? `${String(value).slice(0, 12)}…` : String(value)} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v) => format(Number(v))} />
                  <Bar dataKey="value" fill="#A61E25" maxBarSize={64} name={t("dashboard.value")} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Panel>
        )}
        {showChart("trend") && trend && (
          <Panel title={`${t("dashboard.trendObserved")} · ${trend.measure} · ${t(`analysis.${trend.aggregation}`)}`}>
            <div className="h-56" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trend.periods}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="period" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v) => format(Number(v))} />
                  <Line
                    dataKey="value"
                    stroke="#A61E25"
                    strokeWidth={2}
                    dot={false}
                    name={trend.measure}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Panel>
        )}
        {showChart("distribution") && metric && (
          <Panel title={`${t("dashboard.distribution")} · ${metric.column}`}>
            <dl className="grid grid-cols-2 gap-2 text-sm">
              {[
                [t("analysis.min"), metric.min],
                ["Q1", metric.distribution.q1],
                [t("analysis.median"), metric.median],
                ["Q3", metric.distribution.q3],
                [t("analysis.max"), metric.max],
                [t("analysis.outliers"), metric.outliers],
              ].map(([label, value]) => (
                <div key={String(label)}>
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="font-medium">{value === null ? t("analysis.blank") : format(Number(value))}</dd>
                </div>
              ))}
            </dl>
            {metric.outlierMethod !== "iqr" &&
              <p className="mt-2 text-xs text-muted-foreground">{t("analysis.outlierUnavailable")}</p>}
          </Panel>
        )}
        {showChart("correlation") && result.correlations.length > 0 && (
          <Panel title={t("dashboard.correlations")}>
            <div className="space-y-2 text-sm">
              {result.correlations.slice(0, 6).map((item) => (
                <p key={item.evidenceId}>
                  {item.x} ↔ {item.y}: {format(item.coefficient)}{" "}
                  <span className="text-muted-foreground">(n={item.count})</span>
                </p>
              ))}
            </div>
          </Panel>
        )}
      </DashboardGrid>
      <details className="rounded-lg border border-border bg-card p-3">
        <summary className="cursor-pointer text-sm font-semibold">
          {t("analysis.quality")} · {t("dashboard.methodology")}
        </summary>
        <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <p>{t("analysis.rows")}: {format(result.profile.rowCount)}</p>
            <p>{t("analysis.columns")}: {format(result.profile.columnCount)}</p>
            <p>
              {t("analysis.duplicates")}: {format(result.quality.duplicateRows)}
            </p>
            <p>
              {t("analysis.missing")}: {format(result.quality.missingCells)}
            </p>
            <p>
              {t("dashboard.blankExcluded")}: {format(result.profile.blankRowsExcluded)}
            </p>
            <p>
              {t("dashboard.filteredExcluded")}: {format(result.profile.filteredRows)}
            </p>
          </div>
          <div>
            <p>
              {t("dashboard.evidenceCount")}: {format(result.evidence.length)}
            </p>
            <p>{t("dashboard.methodNote")}</p>
            {result.quality.findings.includes("summary_rows") &&
              <p>{t("analysis.summaryRows")}</p>}
            {result.quality.findings.includes("derived_unavailable") &&
              <p>{t("analysis.derivedUnavailable")}</p>}
          </div>
        </div>
      </details>
      <details className="rounded-lg border border-border bg-card p-3">
        <summary className="cursor-pointer text-sm font-semibold">
          {t("analysis.classifications")}
        </summary>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {base.columns.map((column) => (
            <div
              key={column.name}
              className="flex flex-wrap items-center gap-2 rounded border p-2 text-xs"
            >
              <span className="min-w-0 flex-1 truncate" dir="auto">
                {column.name}
                {column.ambiguous ? " *" : ""}
              </span>
              <select
                className={field}
                value={column.kind}
                onChange={(e) =>
                  setKinds({ ...kindsOverride, [column.name]: e.target.value as ColumnKind })
                }
              >
                {kinds.map((kind) => (
                  <option key={kind} value={kind}>
                    {t(kindKeys[kind])}
                  </option>
                ))}
              </select>
              {column.kind === "numeric" && (
                <select
                  className={field}
                  value={column.semantics}
                  onChange={(e) =>
                    setSemantics({
                      ...semanticsOverride,
                      [column.name]: e.target.value as MeasureSemantics,
                    })
                  }
                >
                  {semantics.map((kind) => (
                    <option key={kind} value={kind}>
                      {t(semanticKeys[kind])}
                    </option>
                  ))}
                </select>
              )}
              {(column.kind === "numeric" || column.ambiguous) && (
                <select
                  className={field}
                  aria-label={`${column.name} ${t("dashboard.numberFormat")}`}
                  value={numberFormats[column.name] ?? ""}
                  onChange={(e) => {
                    const next = { ...numberFormats };
                    if (e.target.value) {
                      next[column.name] = e.target.value as NumberFormat;
                      setKinds({ ...kindsOverride, [column.name]: "numeric" });
                    } else delete next[column.name];
                    setNumberFormats(next);
                  }}
                >
                  <option value="">{t("dashboard.autoFormat")}</option>
                  <option value="decimal_dot">{t("dashboard.decimalDot")}</option>
                  <option value="decimal_comma">{t("dashboard.decimalComma")}</option>
                  <option value="thousands_comma">{t("dashboard.thousandsComma")}</option>
                  <option value="thousands_dot">{t("dashboard.thousandsDot")}</option>
                </select>
              )}
              {(column.kind === "date" || column.ambiguous) && (
                <select
                  className={field}
                  aria-label={`${column.name} ${t("dashboard.dateFormat")}`}
                  value={dateFormats[column.name] ?? ""}
                  onChange={(e) => {
                    const next = { ...dateFormats };
                    if (e.target.value) {
                      next[column.name] = e.target.value as DateFormat;
                      setKinds({ ...kindsOverride, [column.name]: "date" });
                    } else delete next[column.name];
                    setDateFormats(next);
                  }}
                >
                  <option value="">{t("dashboard.autoFormat")}</option>
                  <option value="dmy">{t("dashboard.dayFirst")}</option>
                  <option value="mdy">{t("dashboard.monthFirst")}</option>
                </select>
              )}
            </div>
          ))}
        </div>
      </details>
      <details className="rounded-lg border border-border bg-card p-3">
        <summary className="cursor-pointer text-sm font-semibold">{t("analysis.preview")}</summary>
        <ScrollFrame className="mt-3">
          <table className="w-full text-xs">
            <thead>
              <tr>
                {base.columns.map((c) => (
                  <th key={c.name} className="px-2 py-1 text-start">
                    {c.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {analysisSheet.rows.slice(1, 6).map((row, i) => (
                <tr key={i} className="border-t">
                  {base.columns.map((c, j) => (
                    <td key={c.name} className="max-w-48 truncate px-2 py-1" dir="auto">
                      {row[j] instanceof Date ? safeDate(row[j]) : String(row[j] ?? "")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollFrame>
      </details>
      <details className="rounded-lg border border-border bg-card p-3">
        <summary className="cursor-pointer text-sm font-semibold">{t("dashboard.context")}</summary>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          <input
            className={field}
            value={contextDraft}
            onChange={(e) => setContextDraft(e.target.value.slice(0, 500))}
            onBlur={() => setContext(contextDraft)}
            placeholder={t("dashboard.context")}
          />
          <input
            className={field}
            value={objectiveDraft}
            onChange={(e) => setObjectiveDraft(e.target.value.slice(0, 500))}
            onBlur={() => setObjective(objectiveDraft)}
            placeholder={t("dashboard.objective")}
          />
        </div>
      </details>
    </div>
  );
}

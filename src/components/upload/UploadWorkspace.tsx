import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { AnalyticsDashboard } from "@/components/dashboard/AnalyticsDashboard";
import {
  analyzeSheet,
  buildAiPayload,
  type AnalysisResult,
  type ColumnKind,
} from "@/analysis/engine";
import { executePlan, fallbackPlan, validatePlan, type AnalyticalPlan } from "@/analysis/plan";
import { validateDataFile, type FileRejectionReason } from "@/data/file-validation";
import type { DataSheet, DataWorkbook } from "@/data/parse-file";
import { planAnalysis, interpretAnalysis } from "@/services/ai/workflow.functions";
import type { AiInterpretation } from "@/services/ai/workflow.server";
import { aiErrorKey } from "@/services/ai/errors";
import { DataParseError, type ParseErrorCode } from "@/data/sheet-validation";
import { useLanguage } from "@/i18n/LanguageProvider";
import type { TranslationKey } from "@/i18n/translations";

import { FileDropzone } from "./FileDropzone";

const REJECTION_MESSAGES: Record<FileRejectionReason, TranslationKey> = {
  "unsupported-format": "error.unsupportedFormat",
  "empty-file": "error.emptyFile",
  "file-too-large": "error.fileTooLarge",
};
const PARSE_MESSAGES: Record<ParseErrorCode, TranslationKey> = {
  malformed: "error.parseMalformed",
  empty: "error.parseEmpty",
  headers: "error.parseHeaders",
  limits: "error.parseLimits",
  unsupported: "error.parseUnsupported",
};
const KINDS: ColumnKind[] = ["numeric", "categorical", "date", "text", "identifier"];
const KIND_LABELS: Record<ColumnKind, TranslationKey> = {
  numeric: "analysis.numeric",
  categorical: "analysis.categorical",
  date: "analysis.date",
  text: "analysis.text",
  identifier: "analysis.identifier",
};

export function UploadWorkspace() {
  const { t, locale, language } = useLanguage();
  const [file, setFile] = useState<File | null>(null);
  // Stored as a reason, not text, so the message follows the selected language.
  const [rejection, setRejection] = useState<FileRejectionReason | null>(null);
  const [workbook, setWorkbook] = useState<DataWorkbook | null>(null);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [error, setError] = useState<TranslationKey | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingStage, setLoadingStage] = useState<TranslationKey>("analysis.loading");
  const [overrides, setOverrides] = useState<Record<string, ColumnKind>>({});
  const [confirmed, setConfirmed] = useState(false);
  const [context, setContext] = useState("");
  const [objective, setObjective] = useState("");
  const [demoToken, setDemoToken] = useState("");
  const [consent, setConsent] = useState(false);
  const [aiIssue, setAiIssue] = useState<TranslationKey | null>(null);
  const [plan, setPlan] = useState<AnalyticalPlan | null>(null);
  const [insights, setInsights] = useState<AiInterpretation | null>(null);
  const [activeSheet, setActiveSheet] = useState<DataSheet | null>(null);
  const requestId = useRef(0);
  const inFlight = useRef(false);
  const [insightsLanguage, setInsightsLanguage] = useState(language);
  const number = (value: number) =>
    new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value);
  const selectedSheet = workbook?.sheets[sheetIndex];

  const handleFileSelected = (candidate: File) => {
    const result = validateDataFile(candidate);
    if (result.ok) {
      requestId.current++;
      inFlight.current = false;
      setFile(candidate);
      setSheetIndex(0);
      setLoading(false);
      setRejection(null);
      setWorkbook(null);
      setResult(null);
      setError(null);
      setOverrides({});
      setConfirmed(false);
      setPlan(null);
      setInsights(null);
      setActiveSheet(null);
      setAiIssue(null);
      setConsent(false);
      setDemoToken("");
      setContext("");
      setObjective("");
    } else {
      // A rejected file never replaces a valid one that is already selected.
      setRejection(result.reason);
    }
  };

  const runAnalysis = async () => {
    if (!file || inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    setLoadingStage("analysis.loading");
    const currentRequest = ++requestId.current;
    setError(null);
    setAiIssue(null);
    try {
      const { parseDataFile } = await import("@/data/parse-file");
      const parsed = workbook ?? (await parseDataFile(file));
      if (currentRequest !== requestId.current) return;
      setWorkbook(parsed);
      const sheet = parsed.sheets[sheetIndex];
      if (!sheet) throw new DataParseError("empty");
      const base = analyzeSheet(sheet, overrides, {
        context: context.slice(0, 500),
        objective: objective.slice(0, 500),
      });
      let nextResult = base;
      let nextSheet = sheet;
      let nextPlan: AnalyticalPlan | null = null;
      let nextInsights: AiInterpretation | null = null;
      if (consent && demoToken.length >= 16) {
        try {
          const profile = {
            structure: { ...base.profile, sheet: "Sheet" },
            columns: base.columns
              .filter((c) => c.kind !== "identifier")
              .map((c) => ({
                name: c.name,
                kind: c.kind,
                semantics: c.semantics ?? null,
                missing: c.missing,
                unique: c.unique,
                ambiguous: c.ambiguous,
              })),
            quality: base.quality,
            statistics: base.numeric.slice(0, 12).map((n) => ({
              column: n.column,
              count: n.count,
              sum: n.sum,
              average: n.average,
              median: n.median,
              min: n.min,
              max: n.max,
            })),
            context: context.slice(0, 500),
            objective: objective.slice(0, 500),
          };
          setLoadingStage("analysis.planning");
          const proposed = await planAnalysis({ data: { token: demoToken, language, profile } });
          if (currentRequest !== requestId.current) return;
          nextPlan = validatePlan(proposed, base);
          const executed = executePlan(sheet, nextPlan, base, context, objective);
          nextResult = executed.result;
          nextSheet = executed.sheet;
          if (!nextPlan.clarification) {
            setLoadingStage("analysis.interpreting");
            const evidence = buildAiPayload(nextResult, {
              measures: [nextPlan.derived?.name ?? nextPlan.measure ?? "", ...nextPlan.indicators.map((item) => item.measure)],
              ...(nextPlan.dimension ? { dimension: nextPlan.dimension } : {}),
            });
            nextInsights = await interpretAnalysis({
              data: { token: demoToken, language, evidence },
            });
            if (currentRequest !== requestId.current) return;
          }
        } catch (cause) {
          if (currentRequest !== requestId.current) return;
          setAiIssue(aiErrorKey(cause));
        }
      } else if (consent) setAiIssue("ai.demoUnavailable");
      if (!nextPlan) {
        nextPlan = validatePlan(fallbackPlan(base), base);
        const executed = executePlan(sheet, nextPlan, base, context, objective);
        nextResult = executed.result;
        nextSheet = executed.sheet;
      }
      if (currentRequest !== requestId.current) return;
      setPlan(nextPlan);
      setInsights(nextInsights);
      setInsightsLanguage(language);
      setActiveSheet(nextSheet);
      setResult(nextResult);
      setConfirmed(false);
    } catch (cause) {
      if (currentRequest !== requestId.current) return;
      setResult(null);
      setError(
        cause instanceof DataParseError ? PARSE_MESSAGES[cause.code] : "error.parseMalformed",
      );
    } finally {
      if (currentRequest === requestId.current) {
        inFlight.current = false;
        setLoading(false);
      }
    }
  };

  if (file && selectedSheet && result)
    return (
      <AnalyticsDashboard
        key={`${requestId.current}-${sheetIndex}`}
        sheet={activeSheet ?? selectedSheet}
        sourceSheet={selectedSheet}
        initialResult={result}
        initialPlan={plan}
        initialInsights={insights}
        insightsLanguage={insightsLanguage}
        aiIssue={aiIssue}
        onRefine={() => {
          setResult(null);
          setPlan(null);
          setInsights(null);
          setActiveSheet(null);
        }}
        fileName={file.name}
        sheetNames={workbook!.sheets.map((s) => s.name)}
        sheetIndex={sheetIndex}
        onSheet={(next) => {
          setSheetIndex(next);
          setOverrides({});
          setConfirmed(false);
          setPlan(null);
          setInsights(null);
          setActiveSheet(null);
          setAiIssue(null);
          setResult(null);
          setError(null);
        }}
        onReplace={() => {
          requestId.current++;
          inFlight.current = false;
          setFile(null);
          setSheetIndex(0);
          setWorkbook(null);
          setResult(null);
          setError(null);
          setOverrides({});
          setConfirmed(false);
          setRejection(null);
          setConsent(false);
          setDemoToken("");
          setContext("");
          setObjective("");
          setLoading(false);
          setPlan(null);
          setInsights(null);
          setActiveSheet(null);
          setAiIssue(null);
        }}
      />
    );

  return (
    <section className="container-workspace mx-auto my-4 rounded-lg border border-border bg-card p-3 sm:my-6 sm:p-4">
      <FileDropzone
        file={file}
        onFileSelected={handleFileSelected}
        onFileRemoved={() => {
          requestId.current++;
          inFlight.current = false;
          setFile(null);
          setSheetIndex(0);
          setLoading(false);
          setPlan(null);
          setInsights(null);
          setActiveSheet(null);
          setAiIssue(null);
          setRejection(null);
          setWorkbook(null);
          setResult(null);
          setError(null);
          setOverrides({});
          setConfirmed(false);
          setConsent(false);
          setDemoToken("");
          setContext("");
          setObjective("");
        }}
        errorMessage={rejection ? t(REJECTION_MESSAGES[rejection]) : null}
      />
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          {t("dashboard.context")}
          <input
            className="h-10 rounded-md border border-input bg-background px-3"
            value={context}
            maxLength={500}
            onChange={(e) => setContext(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {t("dashboard.objective")}
          <input
            className="h-10 rounded-md border border-input bg-background px-3"
            value={objective}
            maxLength={500}
            onChange={(e) => setObjective(e.target.value)}
          />
        </label>
      </div>
      <div className="mt-3 rounded-md bg-muted p-3 text-sm">
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            className="mt-1"
          />
          {t("ai.consent")}
        </label>
        {consent && (
          <label className="mt-2 flex flex-col gap-1">
            {t("ai.demoToken")}
            <input
              type="password"
              autoComplete="off"
              className="h-9 rounded-md border border-input bg-background px-3"
              value={demoToken}
              onChange={(e) => setDemoToken(e.target.value)}
            />
          </label>
        )}
      </div>

      <div className="mt-4 flex flex-col gap-2 border-t border-border pt-4 sm:flex-row sm:items-center sm:gap-3">
        <Button
          type="button"
          disabled={!file || loading}
          onClick={runAnalysis}
          aria-describedby="analysis-status"
          className="h-11 w-full px-4 sm:h-10 sm:w-auto"
        >
          {t("analysis.action")}
        </Button>
        <p id="analysis-status" role="status" className="text-xs text-muted-foreground sm:text-sm">
          {loading ? t(loadingStage) : null}
        </p>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {t(error)}
        </p>
      )}
      {workbook && workbook.sheets.length > 1 && (
        <label className="mt-4 flex flex-col gap-2 text-sm font-medium">
          {t("analysis.sheet")}
          <select
            className="h-10 rounded-md border border-input bg-background px-3"
            value={sheetIndex}
            onChange={(event) => {
              const next = Number(event.target.value);
              setSheetIndex(next);
              setOverrides({});
              setConfirmed(false);
              setPlan(null);
              setInsights(null);
              setActiveSheet(null);
              setAiIssue(null);
              setResult(null);
              setError(null);
            }}
          >
            {workbook.sheets.map((sheet, index) => (
              <option key={index} value={index}>
                {sheet.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {selectedSheet && result && (
        <div className="mt-4 flex flex-col gap-4 border-t border-border pt-4">
          <section>
            <h2 className="text-base font-semibold">{t("analysis.preview")}</h2>
            <div className="mt-2 overflow-x-auto rounded-md border border-border">
              <table className="w-full text-start text-xs">
                <thead className="bg-muted">
                  <tr>
                    {result.columns.map((column) => (
                      <th
                        key={column.name}
                        scope="col"
                        className="whitespace-nowrap px-3 py-2 text-start"
                      >
                        {column.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {selectedSheet.rows.slice(1, 6).map((row, index) => (
                    <tr key={index} className="border-t border-border">
                      {result.columns.map((column, i) => (
                        <td key={column.name} dir="auto" className="max-w-48 truncate px-3 py-2">
                          {row[i] instanceof Date
                            ? row[i].toISOString().slice(0, 10)
                            : String(row[i] ?? t("analysis.blank"))}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section>
            <h2 className="text-base font-semibold">{t("analysis.summary")}</h2>
            <dl className="mt-2 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              {(
                [
                  ["analysis.rows", result.profile.rowCount],
                  ["analysis.columns", result.profile.columnCount],
                  ["analysis.duplicates", result.quality.duplicateRows],
                  ["analysis.missing", result.quality.missingCells],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="rounded-md bg-muted p-3">
                  <dt className="text-muted-foreground">{t(label)}</dt>
                  <dd className="font-semibold">{number(value)}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section>
            <h2 className="text-base font-semibold">{t("analysis.quality")}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {result.quality.findings.length
                ? result.quality.findings
                    .map((finding) =>
                      t(
                        finding === "ambiguous"
                          ? "analysis.ambiguous"
                          : finding === "inconsistent"
                            ? "analysis.inconsistent"
                            : finding === "duplicates"
                              ? "analysis.duplicates"
                              : finding === "summary_rows"
                                ? "analysis.summaryRows"
                                : finding === "derived_unavailable"
                                  ? "analysis.derivedUnavailable"
                              : "analysis.missing",
                      ),
                    )
                    .join(" · ")
                : t("analysis.noIssues")}
            </p>
          </section>
          <section>
            <h2 className="text-base font-semibold">{t("analysis.classifications")}</h2>
            <p className="text-xs text-muted-foreground">{t("analysis.reviewHint")}</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {result.columns.map((column) => (
                <label
                  key={column.name}
                  className="flex items-center justify-between gap-2 rounded-md border border-border p-2 text-sm"
                >
                  <span className="min-w-0 truncate" dir="auto">
                    {column.name}
                    {column.ambiguous ? " *" : ""}
                  </span>
                  <select
                    className="h-9 rounded-md border border-input bg-background px-2"
                    value={column.kind}
                    onChange={(event) => {
                      const next = {
                        ...overrides,
                        [column.name]: event.target.value as ColumnKind,
                      };
                      setOverrides(next);
                      setConfirmed(false);
                      setResult(analyzeSheet(selectedSheet, next));
                    }}
                  >
                    {KINDS.map((kind) => (
                      <option key={kind} value={kind}>
                        {t(KIND_LABELS[kind])}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            <div className="mt-3 flex items-center gap-3">
              <Button type="button" variant="outline" onClick={() => setConfirmed(true)}>
                {t("analysis.confirmTypes")}
              </Button>
              {confirmed && (
                <span className="text-sm text-muted-foreground">
                  {t("analysis.typesConfirmed")}
                </span>
              )}
            </div>
          </section>
          <section>
            <h2 className="text-base font-semibold">{t("analysis.metrics")}</h2>
            {result.numeric.length ? (
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {result.numeric.map((metric) => (
                  <div key={metric.column} className="rounded-md border border-border p-3 text-sm">
                    <h3 className="font-medium" dir="auto">
                      {metric.column}
                    </h3>
                    <p>
                      {t("analysis.count")}: {number(metric.count)} · {t("analysis.average")}:{" "}
                      {number(metric.average)}
                    </p>
                    <p>
                      {t("analysis.median")}: {number(metric.median)} · {t("analysis.min")}:{" "}
                      {number(metric.min)} · {t("analysis.max")}: {number(metric.max)}
                    </p>
                    {metric.sum !== null && (
                      <p>
                        {t("analysis.sum")}: {number(metric.sum)}
                      </p>
                    )}
                    <p>
                      {t("analysis.stddev")}:{" "}
                      {metric.standardDeviation === null
                        ? t("analysis.blank")
                        : number(metric.standardDeviation)}{" "}
                      · {t("analysis.outliers")}: {metric.outliers === null ? t("analysis.blank") : number(metric.outliers)}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">{t("analysis.noMeasures")}</p>
            )}
          </section>
        </div>
      )}
    </section>
  );
}

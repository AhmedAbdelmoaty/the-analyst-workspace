import { useEffect, useMemo, useState } from "react";
import { AlertCircle, ArrowUpRight, Check, CircleCheck, ClipboardCheck, Download, FileSpreadsheet, ListChecks, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { groupReviewIssues, outcomeCounts, type ReviewDecision } from "@/data/cleaning/engine";
import { estimatedCells } from "@/data/cleaning/export";
import type { CleanRow, CleaningResult, CleaningSession, QualityIssue } from "@/data/cleaning/types";
import type { Cell } from "@/data/parse-file";
import { useLanguage } from "@/i18n/LanguageProvider";
import type { TranslationKey } from "@/i18n/translations";

export type ResultView = "result" | "fixed" | "proposed" | "unresolved";
const pageSize = 8;
const labels = {
  fixed: { title: "cleaner.fixed", hint: "cleaner.fixedHint", icon: CircleCheck, color: "fixed" },
  proposed: { title: "cleaner.proposed", hint: "cleaner.proposedHint", icon: ListChecks, color: "proposed" },
  unresolved: { title: "cleaner.unresolved", hint: "cleaner.unresolvedHint", icon: AlertCircle, color: "unresolved" },
} as const;

function formatValue(value: Cell | undefined, locale: string) {
  if (value == null || value === "") return "—";
  if (value instanceof Date) return new Intl.DateTimeFormat(locale, {
    timeZone: "UTC", year: "numeric", month: "short", day: "numeric",
  }).format(value);
  return typeof value === "number" ? new Intl.NumberFormat(locale, { maximumFractionDigits: 8 }).format(value) : String(value);
}

function Paging({ page, total, onPage }: { page: number; total: number; onPage: (page: number) => void }) {
  const { t, locale } = useLanguage();
  if (total <= pageSize) return null;
  return <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3">
    <span className="text-sm tabular-nums" dir="ltr">{(page * pageSize + 1).toLocaleString(locale)}–{Math.min(total, (page + 1) * pageSize).toLocaleString(locale)} / {total.toLocaleString(locale)}</span>
    <div className="flex gap-2">
      <Button size="sm" variant="outline" onClick={() => onPage(page - 1)} disabled={!page}>{t("cleaner.previous")}</Button>
      <Button size="sm" variant="outline" onClick={() => onPage(page + 1)} disabled={(page + 1) * pageSize >= total}>{t("cleaner.next")}</Button>
    </div>
  </div>;
}

function DataPreview({ result, session }: { result: CleaningResult; session: CleaningSession }) {
  const { t, locale } = useLanguage();
  const [before, setBefore] = useState(false);
  const [page, setPage] = useState(0);
  const source = session.workbook.sheets[result.candidate.sheetIndex];
  const sourceHeader = result.candidate.headerRow === null ? undefined : source?.rows[result.candidate.headerRow - 1];
  const changes = new Set(result.changes.filter(change => change.method !== "header_name").map(change => `${change.source.row}:${change.source.column}`));
  const excluded = new Set(result.exclusions.filter(item => item.source.row >= result.candidate.firstDataRow &&
    item.source.row <= result.candidate.lastDataRow && item.reason !== "non_table_cells").map(item => item.source.row));
  const rowNumbers = before ? [...new Set([...result.rows.map(row => row.sourceRow), ...excluded])].sort((a, b) => a - b)
    : result.rows.map(row => row.sourceRow);
  const currentPage = Math.min(page, Math.max(0, Math.ceil(rowNumbers.length / pageSize) - 1));
  const bySource = new Map(result.rows.map(row => [row.sourceRow, row]));
  return <section className="cleaner-panel min-w-0 overflow-hidden">
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
      <h2 className="text-lg font-bold">{t("cleaner.preview")}</h2>
      <div className="flex gap-1 rounded-lg bg-muted p-1" role="group" aria-label={t("cleaner.preview")}>
        {[true, false].map(showBefore => <Button key={String(showBefore)} size="sm" variant={before === showBefore ? "outline" : "ghost"}
          aria-pressed={before === showBefore} onClick={() => { setBefore(showBefore); setPage(0); }}>
          {t(showBefore ? "cleaner.before" : "cleaner.after")}
        </Button>)}
      </div>
    </div>
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t("cleaner.preview")}>
      <table className="cleaner-table w-full">
        <thead><tr><th>{t("cleaner.row")}</th>{result.headers.map((name, index) =>
          <th key={index} dir="auto">{before ? String(sourceHeader?.[result.candidate.columns[index]!] ?? name) : name}</th>)}</tr></thead>
        <tbody>{rowNumbers.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map(row => <tr key={row}>
          <th scope="row" className="tabular-nums">{row}{before && excluded.has(row) ? <span className="ms-2 font-medium text-amber-800">{t("cleaner.excluded")}</span> : null}</th>
          {result.columns.map((column, index) => {
            const value = before ? source?.rows[row - 1]?.[column.sourceColumn - 1] : bySource.get(row)?.values[index];
            return <td key={column.sourceColumn} dir="auto" className={!before && changes.has(`${row}:${column.sourceColumn}`) ? "bg-emerald-50 text-emerald-950" : ""}>{formatValue(value, locale)}</td>;
          })}
        </tr>)}</tbody>
      </table>
    </div>
    <Paging page={currentPage} total={rowNumbers.length} onPage={setPage} />
  </section>;
}

function FixedRepairs({ result }: { result: CleaningResult }) {
  const { t, locale } = useLanguage();
  const counts = new Map<string, number>();
  const groups = new Map<string, CleaningResult["changes"]>();
  const methodLabels: Record<string, TranslationKey> = {
    trim: "cleaner.repairText", category_case: "cleaner.repairText", ai_supported_category: "cleaner.repairText",
    date_parse: "cleaner.repairDates", number_parse: "cleaner.repairNumbers",
    header_name: "cleaner.issueHeader", verified_quantity_times_unit_price: "cleaner.issueReconstructed",
  };
  for (const change of result.changes) {
    const key = change.basis === "estimated" ? "cleaner.issueApprovedEstimate" :
      change.method === "ai_supported_format" ? change.after instanceof Date ? "cleaner.repairDates" : "cleaner.repairNumbers"
      : methodLabels[change.method] ?? "cleaner.issueManualCorrected";
    const group = groups.get(key) ?? [];
    group.push(change);
    groups.set(key, group);
  }
  for (const exclusion of result.exclusions) {
    const key = ({ blank_row: "cleaner.issueBlankRow", repeated_header: "cleaner.issueRepeatedHeader",
      verified_duplicate_key_and_record: "cleaner.issueDuplicateRemoved",
      user_approved_duplicate: "cleaner.issueUserExcluded", user_approved_incomplete: "cleaner.issueUserExcluded" } as Record<string, string>)[exclusion.reason];
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return <div className="space-y-3">
    {groups.size || counts.size ? <p className="text-sm text-muted-foreground">{t("cleaner.repairExplanation")}</p> : <p className="cleaner-panel p-5">{t("cleaner.noFixed")}</p>}
    {[...groups].map(([key, changes]) => <details key={key} className="cleaner-panel overflow-hidden">
      <summary className="cursor-pointer px-4 py-4 font-semibold"><Check aria-hidden className="me-2 inline size-4 text-emerald-700" />{t(key as TranslationKey)} <span className="ms-1 text-muted-foreground">({changes.length.toLocaleString(locale)})</span></summary>
      <div className="overflow-x-auto">
        <table className="cleaner-table w-full">
          <thead><tr>{["cleaner.row", "cleaner.field", "cleaner.original", "cleaner.after"].map(label => <th key={label}>{t(label as TranslationKey)}</th>)}</tr></thead>
          <tbody>{changes.slice(0, 5).map((change, index) => <tr key={index}>
            <th scope="row">{change.source.row || "—"}</th>
            <td dir="auto">{result.columns.find(column => column.sourceColumn === change.source.column)?.name}</td>
            <td dir="auto" className="text-muted-foreground line-through">{formatValue(change.before, locale)}</td>
            <td dir="auto" className="font-semibold text-emerald-800">{formatValue(change.after, locale)}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </details>)}
    {[...counts].map(([key, count]) => <div key={key} className="cleaner-panel flex items-center justify-between gap-3 p-4"><span><Check aria-hidden className="me-2 inline size-4 text-emerald-700" />{t(key as TranslationKey)}</span><strong>{count.toLocaleString(locale)}</strong></div>)}
  </div>;
}

type OnDecision = (id: string, decision: ReviewDecision, value?: string) => void;
type OnBulk = (ids: string[], decision: "approve" | "preserve") => void;

function GroupDetails({ items, result, sourceRows, proposed, disabled, onDecision, onBulk }: {
  items: QualityIssue[]; result: CleaningResult; proposed: boolean; disabled: boolean;
  sourceRows: Map<number, CleanRow>;
  onDecision: OnDecision; onBulk: OnBulk;
}) {
  const { t, locale } = useLanguage();
  const [page, setPage] = useState(0);
  const [skipped, setSkipped] = useState(new Set<string>());
  const [editing, setEditing] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const first = items[0]!;
  const title = first.kind === "incomplete" ? t("cleaner.incompleteRows")
    : first.kind === "duplicate" ? t(proposed ? "cleaner.exactDuplicates" : "cleaner.conflictingRows")
    : first.column === undefined ? t("cleaner.row") : result.headers[first.column];
  const explanation = first.kind === "incomplete" ? "cleaner.incompleteExplain"
    : first.kind === "duplicate" ? proposed ? "cleaner.exactExplain" : "cleaner.conflictExplain"
    : first.message as TranslationKey;
  const stats = first.evidence;
  const method = first.suggestedMethod?.replace(/^approved_/, "");
  const methodKey = method && ["mean", "median", "mode", "constant", "fill_up", "fill_down"].includes(method)
    ? `cleaner.method.${method}` as TranslationKey : undefined;
  const currentPage = Math.min(page, Math.ceil(items.length / pageSize) - 1);
  const activeIds = items.filter(item => !skipped.has(item.id)).map(item => item.id);
  return <details className="cleaner-panel overflow-hidden">
    <summary className="cursor-pointer px-4 py-4 sm:px-6">
      <span className="font-bold" dir="auto">{title}</span>
      <span className="ms-2 inline-flex rounded-full bg-muted px-2 py-0.5 text-sm tabular-nums">{items.length.toLocaleString(locale)}</span>
      <span className="ms-2 text-sm text-muted-foreground">{t(explanation)}</span>
    </summary>
    <div className="border-t border-border">
      {proposed || items.length > 1 && items.some(item => !item.kept) ? <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3 sm:px-6">
        {methodKey ? <strong className="text-amber-900">{t(methodKey)}</strong> : null}
        {first.groupBy ? <span className="text-sm">{t("cleaner.estimateBy")} <bdi>{first.groupBy}</bdi></span> : null}
        {stats && !first.groupBy ? <span className="text-sm">{t("cleaner.sample")} {stats.sample.toLocaleString(locale)}{stats.median !== undefined ? <> · {t("cleaner.median")} {formatValue(stats.median, locale)} · {t("cleaner.mean")} {formatValue(stats.mean, locale)} · {t("cleaner.mode")} {formatValue(stats.mode, locale)}</> : null}</span> : null}
        {methodKey ? <p className="w-full text-sm">{t(method === "median" ? "cleaner.medianReason" : method === "mean" ? "cleaner.meanReason" : method === "mode" ? "cleaner.modeReason" : "cleaner.estimateNote")}</p> : null}
        {proposed ? <div className="flex w-full flex-wrap gap-2 pt-1">
          <Button disabled={disabled || !activeIds.length} onClick={() => onBulk(activeIds, "approve")}>{t(items.length === 1 ? "cleaner.approve" : "cleaner.applyGroup")}</Button>
          <Button disabled={disabled || !activeIds.length} variant="outline" onClick={() => onBulk(activeIds, "preserve")}>{t("cleaner.keepGroup")}</Button>
        </div> : <Button disabled={disabled} variant="outline" size="sm" onClick={() => onBulk(items.filter(item => !item.kept).map(item => item.id), "preserve")}>{t("cleaner.keepGroup")}</Button>}
      </div> : null}
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={title}>
        <table className="cleaner-table w-full">
          <thead><tr>
            {proposed && items.length > 1 ? <th>{t("cleaner.include")}</th> : null}
            <th>{t("cleaner.row")}</th><th>{t("cleaner.original")}</th>
            {proposed ? <th>{t("cleaner.suggestion")}</th> : null}<th>{t("cleaner.reviewAction")}</th>
          </tr></thead>
          <tbody>{items.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map(item => {
            const row = sourceRows.get(item.source.row);
            const related = item.relatedRow === undefined ? undefined : sourceRows.get(item.relatedRow);
            const excerpt = (related && row ? row.values.map((value, index) => String(value) !== String(related.values[index]) ? index : -1).filter(index => index >= 0) : [])
              .concat(result.columns.map((_, index) => index)).filter((index, n, all) => all.indexOf(index) === n).slice(0, 4);
            return <tr key={item.id}>
              {proposed && items.length > 1 ? <td><input type="checkbox" aria-label={`${t("cleaner.include")} ${item.source.row}`} checked={!skipped.has(item.id)} disabled={disabled} onChange={event => setSkipped(previous => {
                const next = new Set(previous);
                if (event.target.checked) next.delete(item.id); else next.add(item.id);
                return next;
              })} className="size-4 accent-primary" /></td> : null}
              <th scope="row">{item.source.row}{related ? <span className="block text-xs font-medium">{t("cleaner.compareRow")} {related.sourceRow}</span> : null}</th>
              <td dir="auto">{item.column === undefined && row ? <>
                {excerpt.map(index => <span key={index} className="block"><b>{result.headers[index]}</b> {formatValue(row.values[index], locale)}
                  {related && String(row.values[index]) !== String(related.values[index]) ? <> / {formatValue(related.values[index], locale)}</> : null}
                </span>)}
                {item.missingColumns ? <span className="block text-muted-foreground">{item.missingColumns.length} / {result.headers.length} {t("cleaner.emptyFields")}</span> : null}
              </> : formatValue(item.value, locale)}{item.kept ? <span className="block text-muted-foreground">{t("cleaner.kept")}</span> : null}</td>
              {proposed ? <td dir="auto" className="font-semibold text-amber-900">
                {item.operation === "exclude" ? t("cleaner.exclude") : formatValue(item.proposed, locale)}
                {item.groupBy && item.evidence ? <span className="block text-xs font-normal text-muted-foreground">
                  <bdi>{formatValue(row?.values[result.headers.indexOf(item.groupBy)], locale)}</bdi> · {t("cleaner.sample")} {item.evidence.sample}
                </span> : null}
              </td> : null}
              <td>
                {editing === item.id ? <form className="flex flex-wrap gap-2" onSubmit={event => {
                  event.preventDefault(); onDecision(item.id, "value", typed);
                }}>
                  <input value={typed} required aria-label={t("cleaner.verifiedValue")} onChange={event => setTyped(event.target.value)}
                    className="w-36 rounded-md border border-input px-2 py-1.5" dir="auto" />
                  <Button type="submit" size="sm" disabled={disabled}>{t("cleaner.applyValue")}</Button>
                </form> : <div className="flex flex-wrap gap-2">
                  {item.column !== undefined ? <Button size="sm" variant="outline" disabled={disabled} onClick={() => { setTyped(""); setEditing(item.id); }}>{t("cleaner.editValue")}</Button> : null}
                  {!proposed && !item.kept ? <Button size="sm" variant="ghost" disabled={disabled} onClick={() => onDecision(item.id, "preserve")}>{t("cleaner.preserve")}</Button> : null}
                </div>}
              </td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      <Paging page={currentPage} total={items.length} onPage={setPage} />
    </div>
  </details>;
}

export function CleanerResults({ result, session, filename, view, onView, onDownload, onEstimateRecord, onReset, onFresh, onRetry, busy, error, canUndo, onUndo, onDecision, onBulk }: {
  result: CleaningResult; session: CleaningSession; filename: string; view: ResultView; onView: (view: ResultView) => void;
  onDownload: () => void; onEstimateRecord: () => void; onReset: () => void; onFresh: () => void; onRetry?: () => void;
  busy: boolean; error: string | null; canUndo: boolean; onUndo: () => void; onDecision: OnDecision; onBulk: OnBulk;
}) {
  const { t, locale } = useLanguage();
  const counts = outcomeCounts(result);
  const sourceRows = useMemo(() => new Map(result.rows.map(row => [row.sourceRow, row])), [result.rows]);
  const headline = t(result.aiStatus === "applied" ? "cleaner.ready" : "cleaner.partial");
  const solutions = view === "proposed" || view === "unresolved" ? groupReviewIssues(result, view) : [];
  const estimates = estimatedCells(result).size;
  useEffect(() => { document.querySelector<HTMLElement>("#cleaner-result-heading")?.focus({ preventScroll: true }); }, [view]);
  return <section className="mx-auto min-w-0 max-w-6xl space-y-5">
    <div className="cleaner-panel cleaner-result-header flex flex-wrap items-center justify-between gap-5 p-5 sm:p-6">
      <div className="flex min-w-0 items-start gap-4">
        <span className={`grid size-11 shrink-0 place-items-center rounded-xl ${result.aiStatus === "applied" ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>
          {result.aiStatus === "applied" ? <ClipboardCheck className="size-6" aria-hidden /> : <AlertCircle className="size-6" aria-hidden />}
        </span>
        <div className="min-w-0">
          {view === "result" ? <h1 id="cleaner-result-heading" tabIndex={-1} className="text-2xl font-bold outline-none sm:text-3xl">{headline}</h1> : <p className="font-bold">{headline}</p>}
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground"><FileSpreadsheet className="size-4 shrink-0" aria-hidden /><bdi className="break-all">{filename}</bdi></p>
          {onRetry ? <Button variant="link" className="h-auto px-0 py-1" disabled={busy} onClick={onRetry}>{t("cleaner.retry")}</Button> : null}
        </div>
      </div>
      <Button className="min-h-11 w-full whitespace-normal sm:w-auto" onClick={onDownload} disabled={busy}><Download aria-hidden />{t("cleaner.download")}</Button>
    </div>
    {estimates ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950">
      <p>{t("cleaner.estimateExport")}</p><Button size="sm" variant="outline" onClick={onEstimateRecord}>{t("cleaner.downloadEstimates")}</Button>
    </div> : null}
    {error ? <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p> : null}
    {view === "result" ? <>
      <section className="cleaner-panel p-5 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-lg font-bold">{t("cleaner.outcomes")}</h2>
          <p className="text-sm"><b className="me-1 tabular-nums">{counts.found.toLocaleString(locale)}</b>{t("cleaner.detected")}</p></div>
        <div className="mb-5 mt-3 flex h-2 gap-0.5 overflow-hidden rounded-full bg-muted" aria-hidden>
          {(Object.keys(labels) as (keyof typeof labels)[]).map(key => counts[key] > 0 ? <span key={key} data-outcome={key} style={{ flex: counts[key] }} /> : null)}
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {(Object.keys(labels) as (keyof typeof labels)[]).map(key => {
            const { icon: Icon, title, hint } = labels[key];
            return <button key={key} type="button" className="cleaner-outcome text-start" data-outcome={key} onClick={() => onView(key)}>
              <span className="flex items-center justify-between"><Icon className="size-5" aria-hidden /><ArrowUpRight aria-hidden className="size-4 rtl:-scale-x-100" /></span>
              <strong className="mt-3 block text-3xl tabular-nums">{counts[key].toLocaleString(locale)}</strong>
              <span className="mt-1 block font-bold">{t(title)}</span>
              <span className="mt-1 block text-sm text-foreground/75">{t(hint)}</span>
            </button>;
          })}
        </div>
      </section>
      <DataPreview result={result} session={session} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">{t("cleaner.scope")}</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" disabled={busy} onClick={onFresh}>{t("cleaner.fresh")}</Button>
          <Button variant="outline" disabled={busy} onClick={onReset}>{t("cleaner.another")}</Button>
        </div>
      </div>
    </> : <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 id="cleaner-result-heading" tabIndex={-1} className="text-2xl font-bold outline-none">{t(labels[view].title)}</h1>
        <div className="flex flex-wrap gap-2">
          {canUndo ? <Button variant="ghost" disabled={busy} onClick={onUndo}><RotateCcw aria-hidden />{t("cleaner.undo")}</Button> : null}
          <Button variant="outline" onClick={() => onView("result")}>{t("cleaner.back")}</Button>
        </div>
      </div>
      {view === "fixed" ? <FixedRepairs result={result} /> : solutions.length ?
        solutions.map(group => <GroupDetails key={group.id} items={group.items} result={result} sourceRows={sourceRows} proposed={view === "proposed"}
          disabled={busy} onDecision={onDecision} onBulk={onBulk} />)
        : <p className="cleaner-panel p-5">{t(view === "proposed" ? "cleaner.noProposed" : "cleaner.noUnresolved")}</p>}
    </>}
  </section>;
}

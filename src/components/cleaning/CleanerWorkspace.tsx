import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Download, FileSpreadsheet, LoaderCircle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FileDropzone } from "@/components/upload/FileDropzone";
import { PageContainer } from "@/components/layout/PageContainer";
import { validateDataFile } from "@/data/file-validation";
import { DataParseError } from "@/data/sheet-validation";
import { ingestFile } from "@/data/cleaning/ingest";
import { applyManualDecision, applyReviewGroup, cleanTable, hasVerifiedTotalRule, issueCounts, prepareRecordReview } from "@/data/cleaning/engine";
import { cleanedFilename, exportCleanedXlsx } from "@/data/cleaning/export";
import { runCleaningAgent } from "@/data/cleaning/workflow";
import type { CleaningPlan } from "@/data/cleaning/plan";
import { verifyCleaning } from "@/data/cleaning/tools";
import type { CleaningResult, CleaningSession, TableCandidate, QualityIssue } from "@/data/cleaning/types";
import type { Cell } from "@/data/parse-file";
import { planCleaning } from "@/services/ai/cleaning.functions";
import { useLanguage } from "@/i18n/LanguageProvider";
import type { TranslationKey } from "@/i18n/translations";

const stages = ["cleaner.checking", "cleaner.detecting", "cleaner.repairing", "cleaner.verifying", "cleaner.preparing"] as const;
type Stage = (typeof stages)[number];
const PRIVACY_KEY = "the-analyst.cleaning-privacy-v1";
const POLICY_VERSION = "cleaner-v3:openai/gpt-oss-120b:medium";
async function cacheKeyFor(file: File, context: string, table: TableCandidate): Promise<string | null> {
  if (!crypto.subtle) return null;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()));
  const hash = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
  return JSON.stringify([POLICY_VERSION, hash, context, table.id, table.headerRow, table.firstDataRow, table.lastDataRow, table.columns]);
}
const yieldPaint = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
const issueMessage = (message: string, t: (key: TranslationKey) => string) => message.startsWith("cleaner.issue") ? t(message as TranslationKey) : message;
const displayValue = (value: Cell | undefined, locale: string) => value instanceof Date
  ? new Intl.DateTimeFormat(locale, { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" }).format(value)
  : typeof value === "number" ? new Intl.NumberFormat(locale, { maximumFractionDigits: 8 }).format(value)
  : value == null || value === "" ? "—" : String(value);

function Preview({ result, session }: { result: CleaningResult; session: CleaningSession }) {
  const { t, locale } = useLanguage();
  const [after, setAfter] = useState(true);
  const source = session.workbook.sheets[result.candidate.sheetIndex];
  const sourceHeader = result.candidate.headerRow === null ? null : source?.rows[result.candidate.headerRow - 1];
  const changed = new Set(result.changes.filter(c => c.source.row > 0).map(c => `${c.source.row}:${c.source.column}`));
  return <details className="rounded-md border border-border bg-card p-4">
    <summary className="cursor-pointer text-sm font-medium">{t("cleaner.preview")}</summary>
    <div className="mt-3 flex gap-2" role="group" aria-label={t("cleaner.preview")}>
      <Button size="sm" variant={after ? "outline" : "default"} onClick={() => setAfter(false)}>{t("cleaner.before")}</Button>
      <Button size="sm" variant={after ? "default" : "outline"} onClick={() => setAfter(true)}>{t("cleaner.after")}</Button>
    </div>
    <div className="mt-3 overflow-x-auto rounded border border-border"><table className="w-full min-w-max text-start text-xs">
      <thead className="bg-muted"><tr><th className="border-b border-border px-3 py-2 text-start font-semibold">{t("cleaner.row")}</th>{result.headers.map((name, i) => <th key={i} className="border-b border-border px-3 py-2 text-start font-semibold" dir="auto">{after ? name : String(sourceHeader?.[result.candidate.columns[i]!] ?? name)}</th>)}</tr></thead>
      <tbody>{result.rows.slice(0, 10).map(row => <tr key={row.sourceRow} className="border-b border-border last:border-0"><td className="px-3 py-2 text-muted-foreground">{row.sourceRow}</td>{result.headers.map((_, i) => {
        const original = source?.rows[row.sourceRow - 1]?.[result.candidate.columns[i]!] ?? null;
        const value = after ? row.values[i] : original;
        const highlighted = changed.has(`${row.sourceRow}:${result.columns[i]!.sourceColumn}`);
        return <td key={i} className={`px-3 py-2 ${highlighted ? "bg-primary/5" : ""}`} dir="auto">{displayValue(value, locale)}</td>;
      })}</tr>)}</tbody>
    </table></div>
  </details>;
}

function ReviewIssue({ item, result, onDecision }: { item: QualityIssue; result: CleaningResult; onDecision: (id: string, decision: "approve" | "preserve" | "value" | "exclude", value?: string) => void }) {
  const { t, locale } = useLanguage();
  const [value, setValue] = useState("");
  const columnName = item.column === undefined ? t("cleaner.row") : result.headers[item.column];
  return <div className="grid gap-2 border-b border-border py-2 text-sm last:border-0 sm:grid-cols-[minmax(110px,1fr)_minmax(160px,2fr)_minmax(230px,2fr)] sm:items-center">
    <div><p className="font-medium">{issueMessage(item.message, t)}</p><p className="text-xs text-muted-foreground">{item.source.sheet} · {t("cleaner.row")} {item.source.row} · <span dir="auto">{columnName}</span></p></div>
    <p className="text-xs" dir="auto">{t("cleaner.original")}: {displayValue(item.value, locale)}{item.proposed !== undefined ? <> · {t("cleaner.suggestion")}: <strong>{displayValue(item.proposed, locale)}</strong></> : null}{item.kept ? <> · {t("cleaner.kept")}</> : null}</p>
    <div className="flex flex-wrap items-center gap-1.5">
      {item.proposed !== undefined ? <Button size="sm" onClick={() => onDecision(item.id, "approve")}>{t("cleaner.approve")}</Button> : null}
      {item.kind === "duplicate" ? <Button size="sm" variant="outline" onClick={() => onDecision(item.id, "exclude")}>{t("cleaner.exclude")}</Button> : null}
      {item.column !== undefined ? <><input aria-label={`${t("cleaner.verifiedValue")} ${item.source.row}`} value={value} onChange={e => setValue(e.target.value)} placeholder={t("cleaner.verifiedValue")} className="h-8 min-w-32 flex-1 rounded border border-input bg-background px-2 text-xs" /><Button size="sm" variant="outline" onClick={() => onDecision(item.id, "value", value)}>{t("cleaner.applyValue")}</Button></> : null}
      <Button size="sm" variant="ghost" disabled={item.kept} onClick={() => onDecision(item.id, "preserve")}>{t("cleaner.preserve")}</Button>
    </div>
  </div>;
}

function ReviewGroup({ items, result, onDecision, onBulk }: { items: QualityIssue[]; result: CleaningResult; onDecision: (id: string, decision: "approve" | "preserve" | "value" | "exclude", value?: string) => void; onBulk: (ids: string[], decision: "approve" | "preserve") => void }) {
  const { t, locale } = useLanguage();
  const [visible, setVisible] = useState(12);
  const first = items[0]!;
  const compatible = items.length > 1 && items.every(item => !item.kept && (item.proposed !== undefined || item.operation === "exclude") && item.kind === first.kind && item.column === first.column);
  const targetRow = result.rows.find(row => row.sourceRow === first.source.row);
  const compared = first.kind === "duplicate" && targetRow ? result.rows.filter(row => first.column !== undefined ? row.values[first.column] === targetRow.values[first.column] : JSON.stringify(row.values) === JSON.stringify(targetRow.values)).slice(0, 6)
    : first.group === "incomplete_records" ? result.rows.filter(row => items.some(item => item.source.row === row.sourceRow)).slice(0, 6) : [];
  const affected = first.group === "incomplete_records" ? new Set(items.map(item => item.source.row)).size : items.length;
  return <details className="rounded-md border border-border bg-card p-3">
    <summary className="cursor-pointer text-sm font-medium"><span dir="auto">{first.group === "incomplete_records" ? t("cleaner.incompleteRows") : first.column === undefined ? t("cleaner.row") : result.headers[first.column]}</span> · {issueMessage(first.message, t)} <span className="text-muted-foreground">({affected})</span></summary>
    <div className="mt-2">
      {first.reason ? <p className="mb-2 text-xs text-muted-foreground">{first.reason}</p> : null}
      {compared.length > (first.group === "incomplete_records" ? 0 : 1) ? <div className="mb-2 overflow-x-auto rounded border border-border"><table className="w-full min-w-max text-xs"><thead className="bg-muted"><tr><th className="px-2 py-1 text-start">{t("cleaner.row")}</th>{result.headers.map((name, i) => <th key={i} className="px-2 py-1 text-start" dir="auto">{name}</th>)}</tr></thead><tbody>{compared.map(row => <tr key={row.sourceRow} className="border-t border-border"><td className="px-2 py-1">{row.sourceRow}</td>{row.values.map((value, i) => <td key={i} className="px-2 py-1" dir="auto">{displayValue(value, locale)}</td>)}</tr>)}</tbody></table></div> : null}
      <div className="flex flex-wrap gap-2">
        {compatible ? <Button size="sm" variant="outline" onClick={() => onBulk(items.map(item => item.id), "approve")}>{t("cleaner.applyGroup")}</Button> : null}
        {items.length > 1 && items.some(item => !item.kept) ? <Button size="sm" variant="ghost" onClick={() => onBulk(items.map(item => item.id), "preserve")}>{t("cleaner.keepGroup")}</Button> : null}
      </div>
      {items.slice(0, visible).map(item => <ReviewIssue key={item.id} item={item} result={result} onDecision={onDecision} />)}
      {items.length > visible ? <Button size="sm" variant="outline" onClick={() => setVisible(n => n + 20)}>{t("cleaner.showMore")}</Button> : null}
    </div>
  </details>;
}

export function CleanerWorkspace() {
  const { t, locale } = useLanguage();
  const [file, setFile] = useState<File | null>(null);
  const [context, setContext] = useState("");
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [privacyReady, setPrivacyReady] = useState(false);
  const [stage, setStage] = useState<Stage | null>(null);
  const [session, setSession] = useState<CleaningSession | null>(null);
  const [candidateId, setCandidateId] = useState("");
  const [choosing, setChoosing] = useState(false);
  const [result, setResult] = useState<CleaningResult | null>(null);
  const [history, setHistory] = useState<CleaningResult[]>([]);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryable, setRetryable] = useState(false);
  const [view, setView] = useState<"result" | "review">("result");
  const runId = useRef(0);
  const processing = useRef(false);
  const operationId = useRef(crypto.randomUUID());
  const acceptedPlans = useRef(new Map<string, CleaningPlan>());
  const externalCalls = useRef(0);
  const completedPlanCache = useRef(new Map<string, Map<string, CleaningPlan>>()).current;
  const selection = useRef<TableCandidate | undefined>(undefined);
  const completedKey = useRef<string | null>(null);
  const active = (id: number) => id === runId.current;
  useEffect(() => { try { setPrivacyAccepted(localStorage.getItem(PRIVACY_KEY) === "accepted"); } catch { /* session only */ } setPrivacyReady(true); }, []);
  useEffect(() => () => { runId.current++; }, []);
  const reset = () => { runId.current++; processing.current = false; operationId.current = crypto.randomUUID(); acceptedPlans.current.clear(); completedKey.current = null; externalCalls.current = 0; setFile(null); setSession(null); setResult(null); setBlob(null); setHistory([]); setStage(null); setChoosing(false); setCandidateId(""); setError(null); setRetryable(false); setView("result"); setContext(""); };
  const fileError = (code: string) => {
    const keys: Record<string, TranslationKey> = { "unsupported-format": "error.unsupportedFormat", "empty-file": "error.emptyFile", "file-too-large": "error.fileTooLarge", malformed: "error.parseMalformed", empty: "error.parseEmpty", headers: "error.parseHeaders", limits: "error.parseLimits", unsupported: "error.parseUnsupported", NO_TABULAR_DATA: "cleaner.noTable" };
    return t(keys[code] ?? "cleaner.error");
  };
  const onFile = (next: File) => { reset(); const valid = validateDataFile(next); if (valid.ok) setFile(next); else setError(fileError(valid.reason)); };
  const process = async (selected?: TableCandidate, existing?: CleaningSession, skipAi = false) => {
    if (!file || stage || processing.current) return;
    processing.current = true;
    const id = ++runId.current;
    const currentOperationId = operationId.current;
    setError(null); setResult(null); setChoosing(false);
    try {
      setStage("cleaner.checking"); await yieldPaint();
      const currentSession = existing ?? await ingestFile(file); if (!active(id)) return;
      setSession(currentSession);
      const top = selected ?? currentSession.candidates[0];
      if (!top) throw new Error("NO_TABULAR_DATA");
      selection.current = selected;
      const cacheKey = await cacheKeyFor(file, context, top); if (!active(id)) return;
      completedKey.current = cacheKey;
      let cleaned: CleaningResult;
      if (skipAi) {
        setStage("cleaner.detecting"); await yieldPaint();
        cleaned = { ...prepareRecordReview(cleanTable(currentSession.workbook, top, { verifiedTotalRule: hasVerifiedTotalRule(context) })), aiStatus: "unavailable" };
      } else {
        const operation = await runCleaningAgent(currentSession, context,
          async evidence => {
            const key = JSON.stringify(evidence);
            const accepted = acceptedPlans.current.get(key) ?? (cacheKey ? completedPlanCache.get(cacheKey)?.get(key) : undefined);
            if (accepted) return { ok: true as const, plan: accepted };
            if (!active(id) || externalCalls.current >= 3) return { ok: false as const, code: "AI_BUDGET_EXHAUSTED" };
            externalCalls.current++;
            return planCleaning({ data: { language: "en", evidence, operationId: currentOperationId } });
          },
          selected,
          next => { if (active(id)) setStage(`cleaner.${next}` as Stage); },
          (evidence, plan) => { if (active(id)) acceptedPlans.current.set(JSON.stringify(evidence), plan); });
        if (!active(id)) return;
        cleaned = operation.result;
        console.info("cleaner_agent_result", currentOperationId, operation.planningCalls, cleaned.aiStatus, issueCounts(cleaned), cleaned.rows.length, cleaned.changes.length);
        if (operation.failureCode) console.warn("cleaner_plan_status", currentOperationId, operation.failureCode);
        setRetryable(externalCalls.current < 3 && ["rate_limited", "network_error", "timeout", "provider_error", "invalid_response", "request_unavailable"].includes(operation.failureCode ?? ""));
      }
      const plausible = currentSession.candidates.filter(c => c.score >= (currentSession.candidates[0]?.score ?? Infinity) * 0.9);
      if (cleaned.aiStatus === "unavailable" && !selected && plausible.length > 1) {
        setCandidateId(top.id); setChoosing(true); setStage(null); return;
      }
      setStage("cleaner.verifying"); await yieldPaint();
      if (!cleaned.rows.length || !verifyCleaning(currentSession, cleaned).ok) throw new Error("INVALID_CLEANED_DATA");
      setStage("cleaner.preparing"); await yieldPaint();
      const nextBlob = await exportCleanedXlsx(cleaned); if (!active(id)) return;
      if (cacheKey && cleaned.aiStatus === "applied" && acceptedPlans.current.size) {
        completedPlanCache.set(cacheKey, new Map(acceptedPlans.current));
        if (completedPlanCache.size > 4) completedPlanCache.delete(completedPlanCache.keys().next().value!);
      }
      setResult(cleaned); setBlob(nextBlob); setHistory([]); setView("result"); setStage(null);
    } catch (cause) { if (active(id)) { setStage(null); setError(fileError(cause instanceof DataParseError ? cause.code : cause instanceof Error ? cause.message : "")); } }
    finally { if (active(id)) processing.current = false; }
  };
  const start = () => { if (file && privacyAccepted) void process(); };
  const fresh = () => { if (!file) return; if (completedKey.current) completedPlanCache.delete(completedKey.current); acceptedPlans.current.clear(); externalCalls.current = 0; operationId.current = crypto.randomUUID(); void process(selection.current, session ?? undefined); };
  const approvePrivacy = () => { try { localStorage.setItem(PRIVACY_KEY, "accepted"); } catch { /* session only */ } setPrivacyAccepted(true); };
  const download = () => { if (!blob || !file) return; const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url; link.download = cleanedFilename(file.name); link.click(); setTimeout(() => URL.revokeObjectURL(url), 60_000); };
  const decide = async (id: string, kind: "approve" | "preserve" | "value" | "exclude", value?: string) => {
    if (!result) return;
    try { const next = applyManualDecision(result, id, kind, value); const nextBlob = await exportCleanedXlsx(next); setHistory(h => [...h, result]); setResult(next); setBlob(nextBlob); setError(null); }
    catch { setError(t("cleaner.reviewError")); }
  };
  const decideMany = async (ids: string[], decision: "approve" | "preserve") => {
    if (!result) return;
    try {
      const next = applyReviewGroup(result, ids, decision);
      const nextBlob = await exportCleanedXlsx(next);
      setHistory(h => [...h, result]); setResult(next); setBlob(nextBlob); setError(null);
    } catch { setError(t("cleaner.reviewError")); }
  };
  const undo = async () => { const previous = history.at(-1); if (!previous) return; setResult(previous); setBlob(await exportCleanedXlsx(previous)); setHistory(h => h.slice(0, -1)); };
  const remaining = result?.issues.filter(item => item.policy !== "automatic" && item.kind !== "anomaly") ?? [];
  const groups = [...remaining.reduce((map, item) => {
    const key = item.group === "incomplete_records" ? item.group : `${item.kind}:${item.column ?? -1}:${item.group ?? ""}`;
    map.set(key, [...(map.get(key) ?? []), item]);
    return map;
  }, new Map<string, QualityIssue[]>()).values()];
  const counts = result ? issueCounts(result) : { found: 0, fixed: 0, review: 0 };
  const repairSummary = result ? [...result.issues.filter(item => item.policy === "automatic").reduce((map, item) => map.set(item.message, (map.get(item.message) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]).slice(0, 5) : [];
  const repairExamples = result ? result.changes.filter(change => change.source.row > 0 && result.issues.some(item => item.policy === "automatic" && item.source.row === change.source.row && item.source.column === change.source.column)).slice(0, 5) : [];

  return <PageContainer width={view === "review" ? "dashboard" : "workspace"} className="py-6 sm:py-10">
    {privacyReady && !privacyAccepted ? <section className="mx-auto max-w-md space-y-4 rounded-md border border-border bg-card p-6"><h1 className="text-xl font-semibold">{t("cleaner.privacyTitle")}</h1><p className="text-sm leading-6 text-muted-foreground">{t("cleaner.privacyBody")}</p><Button onClick={approvePrivacy}>{t("cleaner.privacyContinue")}</Button></section> : null}
    {privacyAccepted && !result && !stage && !choosing ? <section className="mx-auto max-w-[900px] space-y-5">
      <div><h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t("cleaner.title")}</h1><p className="mt-2 text-sm text-muted-foreground">{t("cleaner.description")}</p></div>
      <div className="space-y-4 rounded-xl border border-border/70 bg-card p-4 shadow-sm sm:p-6">
        <FileDropzone file={file} onFileSelected={onFile} onFileRemoved={reset} errorMessage={error} />
        <div><label htmlFor="cleaner-context" className="mb-1 block text-sm font-medium">{t("cleaner.context")}</label><textarea id="cleaner-context" maxLength={600} value={context} onChange={e => setContext(e.target.value)} placeholder={t("cleaner.contextHint")} className="min-h-20 w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring" /></div>
        <Button type="button" onClick={start} disabled={!file} className="h-11 w-full sm:w-auto">{t("cleaner.action")}</Button>
      </div>
    </section> : null}
    {choosing && session && !stage ? <section className="space-y-4"><h1 className="text-xl font-semibold">{t("cleaner.chooseTable")}</h1><div className="space-y-2">{session.candidates.filter(c => c.score >= (session.candidates[0]?.score ?? Infinity) * 0.9).map(c => <label key={c.id} className="block cursor-pointer rounded-md border border-border bg-card p-3 text-sm"><span className="flex items-center gap-2"><input type="radio" name="candidate" checked={candidateId === c.id} onChange={() => setCandidateId(c.id)} className="accent-primary" /><strong dir="auto">{c.sheet}</strong><span className="text-muted-foreground">· {c.lastDataRow - c.firstDataRow + 1} {t("cleaner.rows")}</span></span><span className="mt-1 block truncate ps-6 text-xs text-muted-foreground" dir="auto">{c.preview[0]?.join(" · ")}</span></label>)}</div><Button onClick={() => { const chosen = session.candidates.find(c => c.id === candidateId); if (chosen) void process(chosen, session, true); }}>{t("cleaner.continue")}</Button></section> : null}
    {stage ? <section className="mx-auto max-w-xl rounded-xl border border-border/70 bg-card p-6 shadow-sm" aria-live="polite" role="status"><div className="mb-4 flex items-center gap-2"><FileSpreadsheet className="size-5 text-primary" /><h1 className="text-lg font-semibold">{t("cleaner.action")}</h1></div><div className="mb-4 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={t(stage)}><div className="h-full w-1/3 rounded-full bg-primary motion-safe:animate-pulse" /></div><ol className="space-y-2">{stages.map((step, i) => <li key={step} className={`flex items-center gap-2 text-sm ${stages.indexOf(stage) === i ? "font-semibold text-primary" : stages.indexOf(stage) > i ? "text-foreground" : "text-muted-foreground"}`}><span className="flex size-5 items-center justify-center rounded-full border border-current text-xs">{stages.indexOf(stage) > i ? "✓" : stages.indexOf(stage) === i ? <LoaderCircle className="size-3 motion-safe:animate-spin" /> : i + 1}</span>{t(step)}</li>)}</ol></section> : null}
    {result && session && file && !stage && view === "result" ? <section className="mx-auto max-w-[900px] space-y-4">
      <div className="rounded-xl bg-primary/5 px-4 py-5 text-center"><CheckCircle2 className={`mx-auto size-8 ${result.aiStatus === "applied" ? "text-primary" : "text-muted-foreground"}`} /><h1 className="mt-2 text-xl font-semibold sm:text-2xl">{t(result.aiStatus === "applied" ? "cleaner.ready" : "cleaner.partial")}</h1><p className="mt-1 break-all text-sm text-muted-foreground" dir="auto">{cleanedFilename(file.name)}</p>{result.aiStatus !== "applied" && retryable ? <Button variant="link" size="sm" onClick={() => void process(selection.current, session)}>{t("cleaner.retry")}</Button> : null}</div>
      <div className="grid grid-cols-3 gap-2">{([["cleaner.detected", counts.found], ["cleaner.fixed", counts.fixed], ["cleaner.unresolved", counts.review]] as const).map(([key, count]) => <div key={key} className="rounded-md border border-border bg-card p-3 text-center"><div className="text-xl font-semibold tabular-nums">{count.toLocaleString(locale)}</div><div className="text-xs text-muted-foreground">{t(key)}</div></div>)}</div>
      <div className="text-center"><Button onClick={download} className="h-11 w-full sm:w-auto"><Download className="me-2 size-4" />{t("cleaner.download")}</Button><p className="mt-2 text-xs text-muted-foreground">{t("cleaner.scope")}</p></div>
      {repairSummary.length ? <div className="rounded-md border border-border bg-card p-3 text-sm"><h2 className="font-medium">{t("cleaner.repairSummary")}</h2><p className="mt-1 text-xs leading-6 text-muted-foreground">{repairSummary.map(([message, count]) => `${issueMessage(message, t)} (${count.toLocaleString(locale)})`).join(" · ")}</p>{repairExamples.length ? <details className="mt-2 border-t border-border pt-2"><summary className="cursor-pointer text-xs font-medium text-primary">{t("cleaner.examples")}</summary><div className="mt-2 space-y-1">{repairExamples.map((change, index) => <div key={`${change.source.row}:${change.source.column}:${index}`} className="flex flex-wrap gap-1 text-xs"><span className="text-muted-foreground">{t("cleaner.row")} {change.source.row} · {result.headers[result.columns.findIndex(column => column.sourceColumn === change.source.column)]}</span><span dir="auto" className="text-muted-foreground line-through">{displayValue(change.before, locale)}</span><span aria-hidden="true">→</span><strong dir="auto" className="text-primary">{displayValue(change.after, locale)}</strong></div>)}</div></details> : null}</div> : null}
      <Preview result={result} session={session} />
      {remaining.length ? <Button variant="outline" className="w-full justify-between" onClick={() => setView("review")}>{t("cleaner.review")} <span className="tabular-nums">{counts.review.toLocaleString(locale)}</span></Button> : null}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {history.length ? <Button variant="ghost" size="sm" onClick={() => void undo()}><RotateCcw className="me-2 size-4" />{t("cleaner.undo")}</Button> : null}
      <div className="flex flex-wrap justify-center gap-2 border-t border-border pt-3"><Button variant="outline" onClick={reset}>{t("cleaner.another")}</Button><Button variant="ghost" size="sm" onClick={fresh}>{t("cleaner.fresh")}</Button></div>
    </section> : null}
    {result && session && file && !stage && view === "review" ? <section className="mx-auto max-w-[1120px] space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-card p-3 shadow-sm">
        <div className="min-w-0"><p className="font-semibold">{t(result.aiStatus === "applied" ? "cleaner.ready" : "cleaner.partial")}</p><p className="truncate text-xs text-muted-foreground" dir="auto">{cleanedFilename(file.name)}</p></div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">{([["cleaner.detected", counts.found], ["cleaner.fixed", counts.fixed], ["cleaner.unresolved", counts.review]] as const).map(([key, count]) => <span key={key}><strong className="me-1 tabular-nums">{count.toLocaleString(locale)}</strong>{t(key)}</span>)}</div>
        <Button size="sm" onClick={download}><Download className="me-1 size-4" />{t("cleaner.download")}</Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-xl font-semibold">{t("cleaner.review")}</h1><Button variant="outline" onClick={() => setView("result")}>{t("cleaner.back")}</Button></div>
      <div className="grid gap-2">{groups.map((items, index) => <ReviewGroup key={`${items[0]?.kind}:${items[0]?.column}:${index}`} items={items} result={result} onDecision={(id, decision, value) => void decide(id, decision, value)} onBulk={(ids, decision) => void decideMany(ids, decision)} />)}</div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {history.length ? <Button variant="ghost" size="sm" onClick={() => void undo()}><RotateCcw className="me-2 size-4" />{t("cleaner.undo")}</Button> : null}
    </section> : null}
  </PageContainer>;
}

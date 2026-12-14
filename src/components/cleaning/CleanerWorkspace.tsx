import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Download, FileSpreadsheet, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FileDropzone } from "@/components/upload/FileDropzone";
import { PageContainer } from "@/components/layout/PageContainer";
import { validateDataFile } from "@/data/file-validation";
import { DataParseError } from "@/data/sheet-validation";
import { ingestFile } from "@/data/cleaning/ingest";
import { applyManualDecision, cleanTable, hasVerifiedTotalRule, hasVerifiedUniqueRule, issueCounts } from "@/data/cleaning/engine";
import { cleanedFilename, exportCleanedXlsx } from "@/data/cleaning/export";
import { applyCleaningPlan, buildCleaningEvidence, resolvePlannedCandidate } from "@/data/cleaning/plan";
import type { CleaningResult, CleaningSession, TableCandidate, QualityIssue } from "@/data/cleaning/types";
import type { Cell } from "@/data/parse-file";
import { planCleaning } from "@/services/ai/cleaning.functions";
import { useLanguage } from "@/i18n/LanguageProvider";
import type { TranslationKey } from "@/i18n/translations";

const stages = ["cleaner.checking", "cleaner.detecting", "cleaner.repairing", "cleaner.verifying", "cleaner.preparing"] as const;
type Stage = (typeof stages)[number];
const PRIVACY_KEY = "the-analyst.cleaning-privacy-v1";
const yieldPaint = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
const issueMessage = (message: string, t: (key: TranslationKey) => string) => message.startsWith("cleaner.issue") ? t(message as TranslationKey) : message;
const displayValue = (value: Cell | undefined, locale: string) => value instanceof Date
  ? new Intl.DateTimeFormat(locale, { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" }).format(value)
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

function ReviewIssue({ item, result, onDecision }: { item: QualityIssue; result: CleaningResult; onDecision: (id: string, decision: "approve" | "preserve" | "value", value?: string) => void }) {
  const { t, locale } = useLanguage();
  const [value, setValue] = useState("");
  const columnName = item.column === undefined ? t("cleaner.row") : result.headers[item.column];
  return <div className="rounded-md border border-border bg-muted/30 p-3 text-sm">
    <p className="font-medium">{issueMessage(item.message, t)}</p>
    <p className="mt-1 text-xs text-muted-foreground">{item.source.sheet} · {t("cleaner.row")} {item.source.row} · <span dir="auto">{columnName}</span></p>
    <p className="mt-1 text-xs" dir="auto">{t("cleaner.original")}: {displayValue(item.value, locale)}{item.proposed !== undefined ? <> · {t("cleaner.suggestion")}: <strong>{displayValue(item.proposed, locale)}</strong></> : null}</p>
    {item.kept ? <p className="mt-2 text-xs text-muted-foreground">{t("cleaner.kept")}</p> : null}
    <div className="mt-2 flex flex-wrap gap-2">
      {item.proposed !== undefined ? <Button size="sm" onClick={() => onDecision(item.id, "approve")}>{t("cleaner.approve")}</Button> : null}
      {item.column !== undefined ? <><input aria-label={`${t("cleaner.verifiedValue")} ${item.source.row}`} value={value} onChange={e => setValue(e.target.value)} placeholder={t("cleaner.verifiedValue")} className="h-8 min-w-32 flex-1 rounded border border-input bg-background px-2 text-xs" /><Button size="sm" variant="outline" onClick={() => onDecision(item.id, "value", value)}>{t("cleaner.applyValue")}</Button></> : null}
      <Button size="sm" variant="ghost" disabled={item.kept} onClick={() => onDecision(item.id, "preserve")}>{t("cleaner.preserve")}</Button>
    </div>
  </div>;
}

export function CleanerWorkspace() {
  const { t, language, locale } = useLanguage();
  const [file, setFile] = useState<File | null>(null);
  const [context, setContext] = useState("");
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [stage, setStage] = useState<Stage | null>(null);
  const [session, setSession] = useState<CleaningSession | null>(null);
  const [candidateId, setCandidateId] = useState("");
  const [choosing, setChoosing] = useState(false);
  const [result, setResult] = useState<CleaningResult | null>(null);
  const [history, setHistory] = useState<CleaningResult[]>([]);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryable, setRetryable] = useState(false);
  const [visibleReviews, setVisibleReviews] = useState(30);
  const runId = useRef(0);
  const active = (id: number) => id === runId.current;
  useEffect(() => { try { setPrivacyAccepted(localStorage.getItem(PRIVACY_KEY) === "accepted"); } catch { /* session only */ } }, []);
  useEffect(() => () => { runId.current++; }, []);
  const reset = () => { runId.current++; setFile(null); setSession(null); setResult(null); setBlob(null); setHistory([]); setStage(null); setChoosing(false); setCandidateId(""); setError(null); setRetryable(false); setContext(""); setVisibleReviews(30); };
  const fileError = (code: string) => {
    const keys: Record<string, TranslationKey> = { "unsupported-format": "error.unsupportedFormat", "empty-file": "error.emptyFile", "file-too-large": "error.fileTooLarge", malformed: "error.parseMalformed", empty: "error.parseEmpty", headers: "error.parseHeaders", limits: "error.parseLimits", unsupported: "error.parseUnsupported", NO_TABULAR_DATA: "cleaner.noTable" };
    return t(keys[code] ?? "cleaner.error");
  };
  const onFile = (next: File) => { reset(); const valid = validateDataFile(next); if (valid.ok) setFile(next); else setError(fileError(valid.reason)); };
  const process = async (selected?: TableCandidate, existing?: CleaningSession, skipAi = false) => {
    if (!file || stage) return;
    const id = ++runId.current;
    setError(null); setResult(null); setChoosing(false);
    try {
      setStage("cleaner.checking"); await yieldPaint();
      const currentSession = existing ?? await ingestFile(file); if (!active(id)) return;
      setSession(currentSession);
      const top = selected ?? currentSession.candidates[0];
      if (!top) throw new Error("NO_TABULAR_DATA");
      setStage("cleaner.detecting"); await yieldPaint();
      const options = { verifiedTotalRule: hasVerifiedTotalRule(context) };
      let cleaned = cleanTable(currentSession.workbook, top, options); if (!active(id)) return;
      setStage("cleaner.repairing"); await yieldPaint();
      if (!skipAi) {
        let response: Awaited<ReturnType<typeof planCleaning>>;
        try { response = await planCleaning({ data: { language, evidence: buildCleaningEvidence(currentSession, cleaned, context) } }); }
        catch { response = { ok: false, code: "request_unavailable" }; }
        if (!active(id)) return;
        if (response.ok) {
          try {
            const chosen = resolvePlannedCandidate(currentSession, response.plan);
            const uniqueColumn = response.plan.uniqueness.verified && hasVerifiedUniqueRule(context, response.plan.uniqueness.column) ? response.plan.uniqueness.column : undefined;
            cleaned = cleanTable(currentSession.workbook, chosen, { ...options, ...(uniqueColumn ? { verifiedUniqueColumn: uniqueColumn } : {}) });
            cleaned = applyCleaningPlan(cleaned, response.plan, currentSession).result;
            setRetryable(false);
          } catch {
            console.warn("cleaner_plan_rejected");
            cleaned = { ...cleaned, aiStatus: "unavailable" };
            setRetryable(false);
          }
        } else { console.warn("cleaner_plan_status", response.code); cleaned = { ...cleaned, aiStatus: "unavailable" }; setRetryable(["rate_limited", "network_error", "timeout", "provider_error", "invalid_response", "request_unavailable"].includes(response.code)); }
      } else cleaned = { ...cleaned, aiStatus: "unavailable" };
      const plausible = currentSession.candidates.filter(c => c.score >= (currentSession.candidates[0]?.score ?? Infinity) * 0.9);
      if (cleaned.aiStatus === "unavailable" && !selected && plausible.length > 1) {
        setCandidateId(top.id); setChoosing(true); setStage(null); return;
      }
      setStage("cleaner.verifying"); await yieldPaint();
      if (!cleaned.rows.length || cleaned.headers.length !== cleaned.columns.length || cleaned.rows.some(r => r.values.length !== cleaned.headers.length)) throw new Error("INVALID_CLEANED_DATA");
      setStage("cleaner.preparing"); await yieldPaint();
      const nextBlob = await exportCleanedXlsx(cleaned); if (!active(id)) return;
      setResult(cleaned); setBlob(nextBlob); setHistory([]); setStage(null);
    } catch (cause) { if (active(id)) { setStage(null); setError(fileError(cause instanceof DataParseError ? cause.code : cause instanceof Error ? cause.message : "")); } }
  };
  const start = () => { if (!file) return; if (!privacyAccepted) { setPrivacyOpen(true); return; } void process(); };
  const approvePrivacy = () => { try { localStorage.setItem(PRIVACY_KEY, "accepted"); } catch { /* session only */ } setPrivacyAccepted(true); setPrivacyOpen(false); void process(); };
  const download = () => { if (!blob || !file) return; const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url; link.download = cleanedFilename(file.name); link.click(); setTimeout(() => URL.revokeObjectURL(url), 60_000); };
  const decide = async (id: string, kind: "approve" | "preserve" | "value", value?: string) => {
    if (!result) return;
    try { const next = applyManualDecision(result, id, kind, value); const nextBlob = await exportCleanedXlsx(next); setHistory(h => [...h, result]); setResult(next); setBlob(nextBlob); setError(null); }
    catch { setError(t("cleaner.reviewError")); }
  };
  const undo = async () => { const previous = history.at(-1); if (!previous) return; setResult(previous); setBlob(await exportCleanedXlsx(previous)); setHistory(h => h.slice(0, -1)); };
  const remaining = result?.issues.filter(item => item.policy !== "automatic") ?? [];
  const counts = result ? issueCounts(result) : { found: 0, fixed: 0, review: 0 };

  return <PageContainer width="workspace" className="py-6 sm:py-10">
    {!result && !stage && !choosing ? <section className="mx-auto max-w-[900px] space-y-5">
      <div><h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t("cleaner.title")}</h1><p className="mt-2 text-sm text-muted-foreground">{t("cleaner.description")}</p></div>
      <div className="space-y-4 rounded-md border border-border bg-card p-4 sm:p-6">
        <FileDropzone file={file} onFileSelected={onFile} onFileRemoved={reset} errorMessage={error} />
        <div><label htmlFor="cleaner-context" className="mb-1 block text-sm font-medium">{t("cleaner.context")}</label><textarea id="cleaner-context" maxLength={600} value={context} onChange={e => setContext(e.target.value)} placeholder={t("cleaner.contextHint")} className="min-h-20 w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring" /></div>
        <Button type="button" onClick={start} disabled={!file} className="h-11 w-full sm:w-auto">{t("cleaner.action")}</Button>
      </div>
    </section> : null}
    {privacyOpen ? <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"><div role="dialog" aria-modal="true" aria-labelledby="privacy-title" className="w-full max-w-md space-y-4 rounded-lg bg-card p-5 shadow-xl"><h2 id="privacy-title" className="text-lg font-semibold">{t("cleaner.privacyTitle")}</h2><p className="text-sm leading-6 text-muted-foreground">{t("cleaner.privacyBody")}</p><div className="flex flex-wrap gap-2"><Button onClick={approvePrivacy}>{t("cleaner.privacyContinue")}</Button><Button variant="outline" onClick={() => setPrivacyOpen(false)}>{t("cleaner.privacyCancel")}</Button></div></div></div> : null}
    {choosing && session && !stage ? <section className="space-y-4"><h1 className="text-xl font-semibold">{t("cleaner.chooseTable")}</h1><div className="space-y-2">{session.candidates.filter(c => c.score >= (session.candidates[0]?.score ?? Infinity) * 0.9).map(c => <label key={c.id} className="block cursor-pointer rounded-md border border-border bg-card p-3 text-sm"><span className="flex items-center gap-2"><input type="radio" name="candidate" checked={candidateId === c.id} onChange={() => setCandidateId(c.id)} className="accent-primary" /><strong dir="auto">{c.sheet}</strong><span className="text-muted-foreground">· {c.lastDataRow - c.firstDataRow + 1} {t("cleaner.rows")}</span></span><span className="mt-1 block truncate ps-6 text-xs text-muted-foreground" dir="auto">{c.preview[0]?.join(" · ")}</span></label>)}</div><Button onClick={() => { const chosen = session.candidates.find(c => c.id === candidateId); if (chosen) void process(chosen, session, true); }}>{t("cleaner.continue")}</Button></section> : null}
    {stage ? <section className="mx-auto max-w-xl rounded-md border border-border bg-card p-6" aria-live="polite"><div className="mb-4 flex items-center gap-2"><FileSpreadsheet className="size-5 text-primary" /><h1 className="text-lg font-semibold">{t("cleaner.action")}</h1></div><ol className="space-y-2">{stages.map((step, i) => <li key={step} className={`flex items-center gap-2 text-sm ${stages.indexOf(stage) === i ? "font-semibold text-primary" : stages.indexOf(stage) > i ? "text-foreground" : "text-muted-foreground"}`}><span className="flex size-5 items-center justify-center rounded-full border border-current text-xs">{stages.indexOf(stage) > i ? "✓" : i + 1}</span>{t(step)}</li>)}</ol></section> : null}
    {result && session && file && !stage ? <section className="mx-auto max-w-[900px] space-y-4">
      <div className="text-center"><CheckCircle2 className={`mx-auto size-8 ${result.aiStatus === "applied" ? "text-primary" : "text-muted-foreground"}`} /><h1 className="mt-2 text-xl font-semibold sm:text-2xl">{t(result.aiStatus === "applied" ? "cleaner.ready" : "cleaner.partial")}</h1><p className="mt-1 break-all text-sm text-muted-foreground" dir="auto">{cleanedFilename(file.name)}</p>{result.aiStatus !== "applied" && retryable ? <Button variant="link" size="sm" onClick={() => void process(result.candidate, session)}>{t("cleaner.retry")}</Button> : null}</div>
      <div className="grid grid-cols-3 gap-2">{([["cleaner.detected", counts.found], ["cleaner.fixed", counts.fixed], ["cleaner.unresolved", counts.review]] as const).map(([key, count]) => <div key={key} className="rounded-md border border-border bg-card p-3 text-center"><div className="text-xl font-semibold tabular-nums">{count.toLocaleString(locale)}</div><div className="text-xs text-muted-foreground">{t(key)}</div></div>)}</div>
      <div className="text-center"><Button onClick={download} className="h-11 w-full sm:w-auto"><Download className="me-2 size-4" />{t("cleaner.download")}</Button><p className="mt-2 text-xs text-muted-foreground">{t("cleaner.scope")}</p></div>
      <Preview result={result} session={session} />
      {remaining.length ? <details className="rounded-md border border-border bg-card p-4"><summary className="cursor-pointer text-sm font-medium">{t("cleaner.review")} ({remaining.length})</summary><div className="mt-3 space-y-2">{remaining.slice(0, visibleReviews).map(item => <ReviewIssue key={item.id} item={item} result={result} onDecision={(id, decision, value) => void decide(id, decision, value)} />)}{remaining.length > visibleReviews ? <Button size="sm" variant="outline" onClick={() => setVisibleReviews(n => n + 30)}>{t("cleaner.showMore")}</Button> : null}</div></details> : null}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {history.length ? <Button variant="ghost" size="sm" onClick={() => void undo()}><RotateCcw className="me-2 size-4" />{t("cleaner.undo")}</Button> : null}
      <div className="border-t border-border pt-3 text-center"><Button variant="outline" onClick={reset}>{t("cleaner.another")}</Button></div>
    </section> : null}
  </PageContainer>;
}

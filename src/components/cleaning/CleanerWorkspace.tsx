import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Download, FileSpreadsheet, RotateCcw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FileDropzone } from "@/components/upload/FileDropzone";
import { PageContainer } from "@/components/layout/PageContainer";
import { validateDataFile } from "@/data/file-validation";
import { DataParseError } from "@/data/sheet-validation";
import { ingestFile } from "@/data/cleaning/ingest";
import { applyManualDecision, cleanTable } from "@/data/cleaning/engine";
import { cleanedFilename, exportCleanedXlsx } from "@/data/cleaning/export";
import { applyCleaningPlan, buildCleaningEvidence } from "@/data/cleaning/plan";
import type { CleaningResult, CleaningSession, TableCandidate } from "@/data/cleaning/types";
import { planCleaning } from "@/services/ai/cleaning.functions";
import { useLanguage } from "@/i18n/LanguageProvider";
import type { TranslationKey } from "@/i18n/translations";

const stages = ["cleaner.reading", "cleaner.structure", "cleaner.detecting", "cleaner.repairing", "cleaner.verifying", "cleaner.preparing"] as const;
type Stage = (typeof stages)[number];
const yieldPaint = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

function Preview({ result }: { result: CleaningResult }) {
  const { t, locale } = useLanguage();
  return <details className="rounded-md border border-border bg-card p-4">
    <summary className="cursor-pointer text-sm font-medium">{t("cleaner.preview")}</summary>
    <div className="mt-3 overflow-x-auto rounded border border-border">
      <table className="w-full min-w-max text-start text-xs">
        <thead className="bg-muted"><tr>{result.headers.map((h, i) => <th key={i} className="border-b border-border px-3 py-2 text-start font-semibold" dir="auto">{h}</th>)}</tr></thead>
        <tbody>{result.rows.slice(0, 8).map(row => <tr key={row.sourceRow} className="border-b border-border last:border-0">{row.values.map((value, i) => <td key={i} className="px-3 py-2" dir="auto">{value instanceof Date ? new Intl.DateTimeFormat(locale).format(value) : String(value ?? "—")}</td>)}</tr>)}</tbody>
      </table>
    </div>
  </details>;
}

export function CleanerWorkspace() {
  const { t, language, locale } = useLanguage();
  const [file, setFile] = useState<File | null>(null);
  const [context, setContext] = useState("");
  const [aiConsent, setAiConsent] = useState(true);
  const [stage, setStage] = useState<Stage | null>(null);
  const [session, setSession] = useState<CleaningSession | null>(null);
  const [candidateId, setCandidateId] = useState("");
  const [choosing, setChoosing] = useState(false);
  const [result, setResult] = useState<CleaningResult | null>(null);
  const [baseline, setBaseline] = useState<CleaningResult | null>(null);
  const [history, setHistory] = useState<CleaningResult[]>([]);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reviewValue, setReviewValue] = useState<Record<string, string>>({});
  const [visibleReviews, setVisibleReviews] = useState(30);
  const runId = useRef(0);
  const active = (id: number) => id === runId.current;
  const reset = () => { runId.current++; setFile(null); setSession(null); setResult(null); setBaseline(null); setBlob(null); setHistory([]); setStage(null); setChoosing(false); setCandidateId(""); setError(null); setContext(""); setReviewValue({}); setVisibleReviews(30); };
  const fileError = (code: string) => {
    const keys: Record<string, TranslationKey> = { "unsupported-format": "error.unsupportedFormat", "empty-file": "error.emptyFile", "file-too-large": "error.fileTooLarge", malformed: "error.parseMalformed", empty: "error.parseEmpty", headers: "error.parseHeaders", limits: "error.parseLimits", unsupported: "error.parseUnsupported", NO_TABULAR_DATA: "cleaner.noTable" };
    return t(keys[code] ?? "cleaner.error");
  };
  const issueText = (message: string) => message.startsWith("cleaner.issue") ? t(message as TranslationKey) : message;
  const onFile = (next: File) => { reset(); const valid = validateDataFile(next); if (valid.ok) setFile(next); else setError(fileError(valid.reason)); };
  const process = async (selected?: TableCandidate, existing?: CleaningSession) => {
    if (!file || stage) return;
    const id = ++runId.current;
    setError(null);
    try {
      let currentSession = existing;
      if (!currentSession) {
        setStage("cleaner.reading"); await yieldPaint();
        currentSession = await ingestFile(file); if (!active(id)) return;
        setSession(currentSession);
        setStage("cleaner.structure"); await yieldPaint();
        const top = currentSession.candidates[0];
        if (!top) throw new Error("NO_TABULAR_DATA");
        const plausible = currentSession.candidates.filter(c => c.score >= top.score * 0.72);
        if (plausible.length > 1) { setCandidateId(top.id); setChoosing(true); setStage(null); return; }
      }
      const chosen = selected ?? currentSession.candidates[0];
      if (!chosen) throw new Error("NO_TABULAR_DATA");
      setChoosing(false); setStage("cleaner.detecting"); await yieldPaint();
      let cleaned = cleanTable(currentSession.workbook, chosen); if (!active(id)) return;
      setStage("cleaner.repairing"); await yieldPaint();
      if (aiConsent) {
        try {
          const evidence = buildCleaningEvidence(currentSession, cleaned, context);
          const plan = await planCleaning({ data: { language, evidence } });
          if (!active(id)) return;
          cleaned = applyCleaningPlan(cleaned, plan, currentSession).result;
        } catch { if (!active(id)) return; cleaned = { ...cleaned, aiStatus: "unavailable" }; }
      }
      setStage("cleaner.verifying"); await yieldPaint();
      if (!cleaned.rows.length || cleaned.headers.length !== cleaned.columns.length || cleaned.rows.some(r => r.values.length !== cleaned.headers.length)) throw new Error("INVALID_CLEANED_DATA");
      setStage("cleaner.preparing"); await yieldPaint();
      const nextBlob = await exportCleanedXlsx(cleaned); if (!active(id)) return;
      setBaseline(cleaned); setResult(cleaned); setBlob(nextBlob); setHistory([]); setStage(null);
    } catch (cause) { if (active(id)) { setStage(null); setError(fileError(cause instanceof DataParseError ? cause.code : cause instanceof Error ? cause.message : "")); } }
  };
  const download = () => { if (!blob || !file) return; const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url; link.download = cleanedFilename(file.name); link.click(); setTimeout(() => URL.revokeObjectURL(url), 60_000); };
  const decide = async (id: string, kind: "approve" | "preserve" | "value") => {
    if (!result) return;
    try { const next = applyManualDecision(result, id, kind, reviewValue[id]); const nextBlob = await exportCleanedXlsx(next); setHistory(h => [...h, result]); setResult(next); setBlob(nextBlob); setError(null); }
    catch { setError(t("cleaner.error")); }
  };
  const undo = async (next: CleaningResult) => { setResult(next); setBlob(await exportCleanedXlsx(next)); setHistory(h => h.slice(0,-1)); };
  const resetReviews = async () => { if (!baseline) return; setResult(baseline); setBlob(await exportCleanedXlsx(baseline)); setHistory([]); };
  const unresolved = result?.issues.filter(i => i.policy !== "automatic") ?? [];
  const review = result?.issues.filter(i => i.policy === "review") ?? [];
  const fixed = result ? result.changes.length + result.exclusions.filter(x => x.reason !== "non_table_cells").length : 0;
  const detected = fixed + unresolved.length;
  useEffect(() => () => { runId.current++; }, []);

  return <PageContainer width={result ? "dashboard" : "workspace"} className="py-6 sm:py-8">
    {!result && !stage && !choosing ? <section className="mx-auto max-w-[900px] space-y-5">
      <div><h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">{t("cleaner.title")}</h1><p className="mt-2 text-sm text-muted-foreground">{t("cleaner.description")}</p></div>
      <div className="space-y-4 rounded-md border border-border bg-card p-4 sm:p-6">
        <FileDropzone file={file} onFileSelected={onFile} onFileRemoved={reset} errorMessage={error} />
        <div><label htmlFor="cleaner-context" className="mb-1 block text-sm font-medium">{t("cleaner.context")}</label><textarea id="cleaner-context" maxLength={600} value={context} onChange={e => setContext(e.target.value)} placeholder={t("cleaner.contextHint")} className="min-h-20 w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring" /></div>
        <label className="flex items-start gap-2 rounded-md bg-muted/60 p-3 text-xs leading-5 text-muted-foreground"><input type="checkbox" checked={aiConsent} onChange={e => setAiConsent(e.target.checked)} className="mt-1 accent-primary" /><span>{t("cleaner.consent")}</span></label>
        <Button type="button" onClick={() => void process()} disabled={!file} className="h-11 w-full sm:w-auto"><Sparkles className="me-2 size-4" />{t("cleaner.action")}</Button>
      </div>
    </section> : null}
    {choosing && session && !stage ? <section className="mx-auto max-w-[900px] space-y-4"><div><h1 className="text-xl font-semibold">{t("cleaner.chooseTable")}</h1><p className="mt-1 text-sm text-muted-foreground">{t("cleaner.chooseHint")}</p></div><div className="space-y-2">{session.candidates.filter(c => c.score >= (session.candidates[0]?.score ?? Infinity) * 0.72).map(c => <label key={c.id} className="block cursor-pointer rounded-md border border-border bg-card p-3 text-sm"><span className="flex items-center gap-2"><input type="radio" name="candidate" checked={candidateId === c.id} onChange={() => setCandidateId(c.id)} className="accent-primary" /><strong dir="auto">{c.sheet}</strong><span className="text-muted-foreground">· {c.headerRow === null ? t("cleaner.headerless") : `${t("cleaner.source")} ${c.headerRow}`} · {c.lastDataRow-c.firstDataRow+1} {t("cleaner.rows")}</span></span><span className="mt-2 block truncate ps-6 text-xs text-muted-foreground" dir="auto">{c.preview[0]?.join(" · ")}</span></label>)}</div><Button onClick={() => { const chosen = session.candidates.find(c => c.id === candidateId); if (chosen) void process(chosen, session); }}>{t("cleaner.continue")}</Button><Button variant="ghost" onClick={reset}>{t("cleaner.another")}</Button></section> : null}
    {stage ? <section className="mx-auto max-w-[900px] space-y-4 rounded-md border border-border bg-card p-6" aria-live="polite"><div className="flex items-center gap-3"><FileSpreadsheet className="size-6 text-primary" /><h1 className="text-lg font-semibold">{t("cleaner.action")}</h1></div><ol className="space-y-2">{stages.map((s, i) => <li key={s} className={`flex items-center gap-2 text-sm ${stages.indexOf(stage) === i ? "font-semibold text-primary" : stages.indexOf(stage) > i ? "text-foreground" : "text-muted-foreground"}`}><span className="flex size-5 items-center justify-center rounded-full border border-current text-xs">{stages.indexOf(stage) > i ? "✓" : i+1}</span>{t(s)}</li>)}</ol></section> : null}
    {result && file && !stage ? <section className="space-y-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex items-center gap-2 text-primary"><CheckCircle2 className="size-5" /><h1 className="text-xl font-semibold text-foreground">{t("cleaner.ready")}</h1></div><p className="mt-1 text-sm text-muted-foreground" dir="auto">{cleanedFilename(file.name)} · {result.rows.length.toLocaleString(locale)} {t("cleaner.rows")} · {result.headers.length} {t("cleaner.columns")} · {result.candidate.sheet}</p></div><Button variant="outline" onClick={reset}>{t("cleaner.another")}</Button></div>
      <div className="rounded-md border border-border bg-card p-4"><Button onClick={download} className="h-11 w-full sm:w-auto"><Download className="me-2 size-4" />{t("cleaner.download")}</Button><p className="mt-2 text-xs text-muted-foreground">{t("cleaner.exportNote")}</p>{result.aiStatus !== "applied" ? <p className="mt-2 text-xs text-muted-foreground">{t(result.aiStatus === "unavailable" ? "cleaner.aiUnavailable" : "cleaner.aiSkipped")}</p> : null}</div>
      <div className="grid grid-cols-3 gap-2">{([["cleaner.detected",detected],["cleaner.fixed",fixed],["cleaner.unresolved",unresolved.length]] as const).map(([key,count]) => <div key={key} className="rounded-md border border-border bg-card p-3"><div className="text-xl font-semibold tabular-nums">{count.toLocaleString(locale)}</div><div className="text-xs text-muted-foreground">{t(key)}</div></div>)}</div><p className="text-xs text-muted-foreground">{t("cleaner.countHint")}</p>
      {review.length ? <details className="rounded-md border border-border bg-card p-4" open><summary className="cursor-pointer text-sm font-semibold">{t("cleaner.review")} ({review.length})</summary><div className="mt-3 space-y-3">{review.slice(0,visibleReviews).map(item => <div key={item.id} className="rounded border border-border bg-muted/30 p-3 text-sm"><p className="font-medium">{issueText(item.message)}</p><p className="mt-1 text-xs text-muted-foreground">{t("cleaner.source")}: {item.source.sheet} · {item.source.row} · {result.headers[item.column ?? -1] ?? item.source.column}</p>{item.proposed !== undefined ? <p className="mt-1 text-xs">{String(item.value ?? "—")} → <strong>{String(item.proposed)}</strong></p> : null}<div className="mt-2 flex flex-wrap gap-2">{item.proposed !== undefined ? <Button size="sm" onClick={() => void decide(item.id,"approve")}>{t("cleaner.approve")}</Button> : null}{item.column !== undefined ? <><input aria-label={t("cleaner.verifiedValue")} value={reviewValue[item.id] ?? ""} onChange={e => setReviewValue(v => ({...v,[item.id]:e.target.value}))} placeholder={t("cleaner.verifiedValue")} className="h-8 min-w-32 flex-1 rounded border border-input bg-background px-2 text-xs" /><Button size="sm" variant="outline" onClick={() => void decide(item.id,"value")}>{t("cleaner.applyValue")}</Button></> : null}<Button size="sm" variant="ghost" onClick={() => void decide(item.id,"preserve")}>{t("cleaner.preserve")}</Button></div></div>)}{review.length > visibleReviews ? <Button variant="outline" size="sm" onClick={() => setVisibleReviews(n => n + 30)}>{t("cleaner.showMore")}</Button> : null}</div></details> : null}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <div className="flex flex-wrap gap-2">{history.length ? <Button variant="outline" size="sm" onClick={() => void undo(history.at(-1)!)}><RotateCcw className="me-2 size-4" />{t("cleaner.undo")}</Button> : null}{history.length && baseline ? <Button variant="ghost" size="sm" onClick={() => void resetReviews()}>{t("cleaner.reset")}</Button> : null}</div>
      <Preview result={result} />
      <details className="rounded-md border border-border bg-card p-4"><summary className="cursor-pointer text-sm font-medium">{t("cleaner.details")}</summary><div className="mt-3 grid gap-2 text-xs text-muted-foreground"><p>{result.changes.length} {t("cleaner.fixed")} · {result.exclusions.length} {t("cleaner.unresolved")}</p>{result.issues.filter(i => i.policy === "unresolved").slice(0,30).map(i => <p key={i.id}>{i.source.sheet} · {i.source.row} · {i.source.column}: {issueText(i.message)}</p>)}</div></details>
    </section> : null}
  </PageContainer>;
}

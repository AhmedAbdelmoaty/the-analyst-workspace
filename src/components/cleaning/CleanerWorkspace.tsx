import { useEffect, useRef, useState } from "react";
import { FileSpreadsheet, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FileDropzone } from "@/components/upload/FileDropzone";
import { PageContainer } from "@/components/layout/PageContainer";
import { validateDataFile } from "@/data/file-validation";
import { DataParseError } from "@/data/sheet-validation";
import { ingestFile } from "@/data/cleaning/ingest";
import { applyManualDecision, applyReviewGroup, cleanTable, hasVerifiedTotalRule, outcomeCounts, prepareRecordReview, type ReviewDecision } from "@/data/cleaning/engine";
import { cleanedFilename, exportCleanedXlsx, exportEstimateRecord } from "@/data/cleaning/export";
import { runCleaningAgent } from "@/data/cleaning/workflow";
import type { CleaningPlan } from "@/data/cleaning/plan";
import { verifyCleaning } from "@/data/cleaning/tools";
import type { CleaningResult, CleaningSession, TableCandidate } from "@/data/cleaning/types";
import { planCleaning } from "@/services/ai/cleaning.functions";
import { useLanguage } from "@/i18n/LanguageProvider";
import type { TranslationKey } from "@/i18n/translations";
import { CleanerResults, type ResultView } from "./CleanerResults";
import { CleanerStepper, CleaningProgress, type Stage } from "./CleanerStages";

const PRIVACY_KEY = "the-analyst.cleaning-privacy-v1";
const POLICY_VERSION = "cleaner-v3:openai/gpt-oss-120b:medium";
const fixtures = new Set([
  "64e8e7795bd9c2999c6a6083009d0bcbdc5fbb2b3d9063fbf9e5fdffe41dbea9",
  "da158ba60a5726b0a5064bf2430bf4ae3d40cc23e6027da2cca4ab6313549bd9",
]);
const syntheticContexts = new Set([
  "",
  "Synthetic equipment inspections for analysis. A completion date is expected for completed inspections only. A single asset may have multiple inspections.",
  "Maintenance service tickets. Ticket Code is unique and identifies one ticket. Closed On is expected only for closed tickets.",
]);
const retryCodes = new Set(["rate_limited", "network_error", "timeout", "provider_error", "invalid_response", "request_unavailable"]);
const yieldPaint = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
const allowSyntheticMode = () => import.meta.env.DEV && import.meta.env["VITE_CLEANER_SYNTHETIC_TEST"] === "1" &&
  ["127.0.0.1", "localhost", "[::1]"].includes(window.location.hostname);

async function digest(bytes: ArrayBuffer | Uint8Array<ArrayBuffer>) {
  if (!crypto.subtle) return null;
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, byte => byte.toString(16).padStart(2, "0")).join("");
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function CleanerWorkspace() {
  const { t } = useLanguage();
  const [file, setFile] = useState<File | null>(null);
  const [context, setContext] = useState("");
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [privacyReady, setPrivacyReady] = useState(false);
  const [syntheticMode, setSyntheticMode] = useState(false);
  const [showConsent, setShowConsent] = useState(false);
  const [stage, setStage] = useState<Stage | null>(null);
  const [session, setSession] = useState<CleaningSession | null>(null);
  const [candidateId, setCandidateId] = useState("");
  const [choosing, setChoosing] = useState(false);
  const [result, setResult] = useState<CleaningResult | null>(null);
  const [history, setHistory] = useState<CleaningResult[]>([]);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryable, setRetryable] = useState(false);
  const [view, setView] = useState<ResultView>("result");
  const [busy, setBusy] = useState(false);
  const runId = useRef(0);
  const processing = useRef(false);
  const editing = useRef(false);
  const operationId = useRef("");
  const acceptedPlans = useRef(new Map<string, CleaningPlan>());
  const externalCalls = useRef(0);
  const completedPlans = useRef(new Map<string, Map<string, CleaningPlan>>()).current;
  const selection = useRef<TableCandidate | undefined>(undefined);
  const completedKey = useRef<string | null>(null);
  const active = (id: number) => id === runId.current;

  useEffect(() => {
    setSyntheticMode(allowSyntheticMode());
    try { setPrivacyAccepted(localStorage.getItem(PRIVACY_KEY) === "accepted"); } catch { /* Session only. */ }
    setPrivacyReady(true);
  }, []);
  useEffect(() => () => { runId.current++; }, []);

  function newOperation() {
    operationId.current = crypto.randomUUID();
    acceptedPlans.current.clear();
    externalCalls.current = 0;
  }

  function reset() {
    runId.current++;
    processing.current = false;
    editing.current = false;
    newOperation();
    completedKey.current = null;
    selection.current = undefined;
    setFile(null);
    setSession(null);
    setResult(null);
    setBlob(null);
    setHistory([]);
    setStage(null);
    setChoosing(false);
    setCandidateId("");
    setError(null);
    setRetryable(false);
    setView("result");
    setContext("");
    setShowConsent(false);
    setBusy(false);
  }

  function fileError(code: string) {
    const keys: Record<string, TranslationKey> = {
      "unsupported-format": "error.unsupportedFormat", "empty-file": "error.emptyFile",
      "file-too-large": "error.fileTooLarge", malformed: "error.parseMalformed", empty: "error.parseEmpty",
      headers: "error.parseHeaders", limits: "error.parseLimits", unsupported: "error.parseUnsupported",
      NO_TABULAR_DATA: "cleaner.noTable",
    };
    return t(keys[code] ?? "cleaner.error");
  }

  function onFile(next: File) {
    reset();
    const valid = validateDataFile(next);
    if (valid.ok) setFile(next);
    else setError(fileError(valid.reason));
  }

  async function process(selected?: TableCandidate, existing?: CleaningSession, skipAi = false) {
    if (!file || stage || processing.current || editing.current) return;
    processing.current = true;
    const id = ++runId.current;
    if (!operationId.current) newOperation();
    const currentOperationId = operationId.current;
    setError(null);
    setChoosing(false);
    try {
      const bytes = await file.arrayBuffer();
      if (!active(id)) return;
      let isAllowedFixture = false;
      if (syntheticMode && !privacyAccepted && file.name.toLowerCase().endsWith(".csv")) {
        const normalized = new TextDecoder().decode(bytes).replaceAll("\r\n", "\n");
        const fingerprint = await digest(new TextEncoder().encode(normalized));
        isAllowedFixture = fingerprint !== null && fixtures.has(fingerprint) && syntheticContexts.has(context.trim());
      }
      if (!active(id)) return;
      if (!privacyAccepted && !isAllowedFixture && !skipAi) {
        setShowConsent(true);
        return;
      }
      setStage("cleaner.checking");
      await yieldPaint();
      const currentSession = existing ?? await ingestFile(file);
      if (!active(id)) return;
      setSession(currentSession);
      const top = selected ?? currentSession.candidates[0];
      if (!top) throw new Error("NO_TABULAR_DATA");
      selection.current = selected;
      const hash = await digest(bytes);
      if (!active(id)) return;
      const cacheKey = hash ? JSON.stringify([POLICY_VERSION, hash, context, top.id, top.headerRow, top.firstDataRow, top.lastDataRow, top.columns]) : null;
      completedKey.current = cacheKey;
      let cleaned: CleaningResult;
      if (skipAi) {
        setStage("cleaner.detecting");
        await yieldPaint();
        cleaned = { ...prepareRecordReview(cleanTable(currentSession.workbook, top, { verifiedTotalRule: hasVerifiedTotalRule(context) })), aiStatus: "unavailable" };
      } else {
        const operation = await runCleaningAgent(currentSession, context, async evidence => {
          if (!active(id)) return { ok: false, code: "CANCELLED" };
          await yieldPaint();
          const key = JSON.stringify(evidence);
          const accepted = acceptedPlans.current.get(key) ?? (cacheKey ? completedPlans.get(cacheKey)?.get(key) : undefined);
          if (accepted) return { ok: true, plan: accepted };
          if (!active(id) || externalCalls.current >= 3) return { ok: false, code: "AI_BUDGET_EXHAUSTED" };
          externalCalls.current++;
          return planCleaning({ data: { language: "en", evidence, operationId: currentOperationId } });
        }, selected, async next => {
          if (active(id)) {
            setStage(`cleaner.${next}`);
            await yieldPaint();
          }
        }, (evidence, plan) => {
          if (active(id)) acceptedPlans.current.set(JSON.stringify(evidence), plan);
        });
        if (!active(id)) return;
        cleaned = operation.result;
        if (import.meta.env.DEV) {
          console.info("cleaner_agent_result", currentOperationId, externalCalls.current, cleaned.aiStatus,
            JSON.stringify(outcomeCounts(cleaned)), cleaned.rows.length, cleaned.changes.length, cleaned.validBlanks?.length ?? 0,
            JSON.stringify(cleaned.planAudit ?? null));
          if (operation.failureCode) console.warn("cleaner_plan_status", currentOperationId, operation.failureCode);
        }
        setRetryable(externalCalls.current < 3 && retryCodes.has(operation.failureCode ?? ""));
      }
      const plausible = currentSession.candidates.filter(candidate => candidate.score >= currentSession.candidates[0]!.score * .9);
      if (cleaned.aiStatus === "unavailable" && !selected && plausible.length > 1) {
        setCandidateId(top.id);
        setChoosing(true);
        return;
      }
      setStage("cleaner.verifying");
      await yieldPaint();
      if (!cleaned.rows.length || !verifyCleaning(currentSession, cleaned).ok) throw new Error("INVALID_CLEANED_DATA");
      setStage("cleaner.preparing");
      await yieldPaint();
      const nextBlob = await exportCleanedXlsx(cleaned);
      if (!active(id)) return;
      if (cacheKey && cleaned.aiStatus === "applied" && acceptedPlans.current.size) {
        completedPlans.set(cacheKey, new Map(acceptedPlans.current));
        if (completedPlans.size > 4) completedPlans.delete(completedPlans.keys().next().value!);
      }
      setResult(cleaned);
      setBlob(nextBlob);
      setHistory([]);
      setView("result");
    } catch (cause) {
      if (active(id)) setError(fileError(cause instanceof DataParseError ? cause.code : cause instanceof Error ? cause.message : ""));
    } finally {
      if (active(id)) {
        setStage(null);
        processing.current = false;
      }
    }
  }

  function approvePrivacy() {
    try { localStorage.setItem(PRIVACY_KEY, "accepted"); } catch { /* Session only. */ }
    setPrivacyAccepted(true);
    setShowConsent(false);
  }

  function fresh() {
    if (!file || processing.current || editing.current) return;
    if (completedKey.current) completedPlans.delete(completedKey.current);
    newOperation();
    void process(selection.current, session ?? undefined);
  }

  async function updateResult(transform: (base: CleaningResult) => CleaningResult, undo = false) {
    if (!result || !session || processing.current || editing.current) return;
    const id = runId.current;
    editing.current = true;
    setBusy(true);
    try {
      const next = transform(result);
      if (!verifyCleaning(session, next).ok) throw new Error("REVIEW_VERIFICATION_FAILED");
      const nextBlob = await exportCleanedXlsx(next);
      if (!active(id)) return;
      setHistory(previous => undo ? previous.slice(0, -1) : [...previous, result]);
      setResult(next);
      setBlob(nextBlob);
      setError(null);
    } catch {
      if (active(id)) setError(t("cleaner.reviewError"));
    } finally {
      if (active(id)) { editing.current = false; setBusy(false); }
    }
  }

  const showUpload = privacyReady && (privacyAccepted || syntheticMode) && !showConsent && !result && !stage && !choosing;
  const filename = file ? cleanedFilename(file.name) : "";
  return <main className="cleaner-stage-shell">
    <PageContainer width={result && !stage ? "dashboard" : "workspace"} className="pb-10 pt-5 sm:pt-8">
      <CleanerStepper step={stage || choosing ? 1 : result ? 2 : 0} />
      {privacyReady && (!privacyAccepted && !syntheticMode || showConsent) ? <section className="cleaner-panel mx-auto max-w-lg space-y-4 p-6">
        <h1 className="text-xl font-bold">{t("cleaner.privacyTitle")}</h1>
        <p className="text-sm leading-7">{t("cleaner.privacyBody")}</p>
        <div className="flex gap-2"><Button onClick={approvePrivacy}>{t("cleaner.privacyContinue")}</Button>
          {showConsent ? <Button variant="outline" onClick={reset}>{t("cleaner.privacyCancel")}</Button> : null}</div>
      </section> : null}
      {showUpload ? <section className="mx-auto max-w-3xl">
        <div className="mb-6 text-center">
          <h1 className="text-3xl font-extrabold tracking-tight sm:text-5xl">{t("cleaner.title")}</h1>
          <p className="mt-3 text-base text-muted-foreground sm:text-lg">{t("cleaner.description")}</p>
        </div>
        <div className="cleaner-panel cleaner-upload-accent space-y-5 p-4 sm:p-7">
          <FileDropzone file={file} onFileSelected={onFile} onFileRemoved={reset} errorMessage={error} />
          <div>
            <label htmlFor="cleaner-context" className="mb-2 block text-sm font-semibold">{t("cleaner.context")}</label>
            <textarea id="cleaner-context" dir="auto" maxLength={600} value={context} onChange={event => setContext(event.target.value)}
              placeholder={t("cleaner.contextHint")} className="min-h-20 w-full resize-y rounded-lg border border-input bg-card px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-ring" />
          </div>
          <Button type="button" onClick={() => void process()} disabled={!file} className="min-h-12 w-full justify-center text-base">
            <Sparkles aria-hidden />{t("cleaner.action")}
          </Button>
        </div>
      </section> : null}
      {choosing && session && !stage ? <section className="cleaner-panel mx-auto max-w-2xl space-y-4 p-6">
        <h1 className="text-xl font-bold">{t("cleaner.chooseTable")}</h1>
        <div className="space-y-2">{session.candidates.filter(candidate => candidate.score >= session.candidates[0]!.score * .9).map(candidate =>
          <label key={candidate.id} className="block cursor-pointer rounded-lg bg-muted p-3 text-sm">
            <span className="flex flex-wrap items-center gap-2"><input type="radio" name="candidate" checked={candidateId === candidate.id} onChange={() => setCandidateId(candidate.id)} className="accent-primary" />
              <FileSpreadsheet className="size-4" aria-hidden /><bdi className="font-semibold">{candidate.sheet}</bdi><span>{candidate.lastDataRow - candidate.firstDataRow + 1} {t("cleaner.rows")}</span></span>
            <bdi className="mt-1 block truncate ps-6 text-muted-foreground">{candidate.preview[0]?.join(" · ")}</bdi>
          </label>)}</div>
        <Button onClick={() => {
          const chosen = session.candidates.find(candidate => candidate.id === candidateId);
          if (chosen) void process(chosen, session, true);
        }}>{t("cleaner.continue")}</Button>
      </section> : null}
      {stage && file ? <CleaningProgress stage={stage} name={file.name} /> : null}
      {result && session && file && !stage && !choosing ? <CleanerResults
        result={result} session={session} filename={filename} view={view} onView={setView}
        onDownload={() => { if (blob && !editing.current) downloadBlob(blob, filename); }}
        onEstimateRecord={() => downloadBlob(exportEstimateRecord(result, [
          t("cleaner.row"), t("cleaner.excelRow"), t("cleaner.field"), t("cleaner.estimatedValue"),
        ]), filename.replace(/\.xlsx$/, "_estimates.csv"))}
        onReset={reset} onFresh={fresh}
        {...(retryable && !history.length ? { onRetry: () => void process(selection.current, session) } : {})}
        busy={busy} error={error} canUndo={history.length > 0}
        onUndo={() => { const last = history.at(-1); if (last) void updateResult(() => last, true); }}
        onDecision={(id, decision, value) => void updateResult(base => applyManualDecision(base, id, decision, value))}
        onBulk={(ids, decision) => void updateResult(base => applyReviewGroup(base, ids, decision))}
      /> : null}
    </PageContainer>
  </main>;
}

import { cleanTable, hasVerifiedTotalRule, hasVerifiedUniqueRule, issueOutcome, prepareRecordReview } from "./engine";
import { conditionKey } from "./evidence";
import { applyCleaningPlan, buildCleaningEvidence, resolvePlannedCandidate, type CleaningPlan } from "./plan";
import { inspectCleaningTools, verifyCleaning } from "./tools";
import type { CleaningResult, CleaningSession, TableCandidate } from "./types";

type PlannerResponse = { ok: true; plan: CleaningPlan } | { ok: false; code: string };
export type CleaningPlanner = (evidence: Record<string, unknown>) => Promise<PlannerResponse>;

function applyVerifiedKey(
  base: CleaningResult, session: CleaningSession, context: string,
  options: Parameters<typeof cleanTable>[2], proposedKey?: string,
) {
  const verified = base.columns.filter(column => column.type === "identifier" && hasVerifiedUniqueRule(context, column.name));
  const key = verified.length === 1 ? verified[0] : verified.find(column => column.name === proposedKey);
  return key ? cleanTable(session.workbook, base.candidate, { ...options, verifiedUniqueColumn: key.name }) : base;
}

function mergePlans(first: CleaningPlan, next: CleaningPlan): CleaningPlan {
  if (first.selectedTableId !== next.selectedTableId || first.headerRow !== next.headerRow) return next;
  const merge = <T>(a: T[], b: T[], key: (item: T) => string) => [...new Map([...a, ...b].map(item => [key(item), item])).values()];
  return {
    ...next,
    columnMeanings: merge(first.columnMeanings, next.columnMeanings, item => item.column),
    categoryMappings: merge(first.categoryMappings, next.categoryMappings, item => `${item.column}:${item.from}`),
    missingTreatments: merge(first.missingTreatments, next.missingTreatments, item => item.column),
    missingRules: merge(first.missingRules ?? [], next.missingRules ?? [], item => `${item.column}:${item.conditionColumn}:${item.conditionValue}`),
    consistencyChecks: merge(first.consistencyChecks ?? [], next.consistencyChecks ?? [], item => `${item.leftColumn}:${item.rightColumn}:${item.relation}`),
    formatDecisions: merge(first.formatDecisions ?? [], next.formatDecisions ?? [], item => item.column),
  };
}

function hasUsefulInvestigation(
  result: CleaningResult,
  plan: CleaningPlan,
  tools: NonNullable<CleaningPlan["investigations"]>,
  results: ReturnType<typeof inspectCleaningTools>,
  initialEvidence: ReturnType<typeof buildCleaningEvidence>,
): boolean {
  const unresolved = result.issues.filter(issue => issueOutcome(issue) === "unresolved" && !issue.kept);
  const suppliedConditions = new Set(initialEvidence.conditionalMissingness.map(item => `${item.column}:${item.conditionColumn}`));
  const rowsBySource = new Map(result.rows.map(row => [row.sourceRow, row]));
  return tools.some((tool, index) => {
    const outcome = results[index];
    if (outcome?.status !== "ok") return false;
    const subjectIssues = unresolved.filter(issue => result.headers[issue.column ?? -1] === tool.column);
    if (tool.tool === "duplicate_keys") return plan.uniqueness.verified && subjectIssues.some(issue => issue.kind === "duplicate");
    if (tool.tool === "cross_column_relationship") return (plan.consistencyChecks ?? []).length > 0 && subjectIssues.some(issue => issue.kind === "invalid");

    if (!("groups" in outcome) || !outcome.groups) return false;
    const conditionColumn = result.headers.indexOf(tool.conditionColumn);
    const unresolvedGroups = new Set(subjectIssues.filter(issue => issue.kind === "missing" || issue.kind === "ambiguous" || issue.kind === "anomaly")
      .map(issue => conditionKey(rowsBySource.get(issue.source.row)?.values[conditionColumn])));
    if (tool.tool === "subgroup_profile") {
      return outcome.groups.some(group => "label" in group && unresolvedGroups.has(conditionKey(group.label)));
    }
    if (tool.tool === "conditional_missingness" && !suppliedConditions.has(`${tool.column}:${tool.conditionColumn}`)) {
      return outcome.groups.some(group => "value" in group && group.count >= 2 && group.missing / group.count >= 0.95 &&
        unresolvedGroups.has(conditionKey(group.value)) &&
        outcome.groups!.some(other => "value" in other && other !== group && other.count >= 5 && other.missing / other.count <= 0.1));
    }
    return false;
  });
}

export async function runCleaningAgent(
  session: CleaningSession,
  context: string,
  planner: CleaningPlanner,
  selected?: TableCandidate,
  onStage?: (stage: "detecting" | "repairing" | "verifying") => void | Promise<void>,
  onPlanAccepted?: (evidence: Record<string, unknown>, plan: CleaningPlan) => void,
): Promise<{ result: CleaningResult; planningCalls: number; failureCode?: string }> {
  const initial = selected ?? session.candidates[0];
  if (!initial) throw new Error("NO_TABULAR_DATA");
  const options = { verifiedTotalRule: hasVerifiedTotalRule(context) };
  await onStage?.("detecting");
  const profiled = cleanTable(session.workbook, initial, options);
  const fallback = applyVerifiedKey(profiled, session, context, options);
  const initialEvidence = buildCleaningEvidence(session, fallback, context);
  let activeEvidence = initialEvidence;
  let current = prepareRecordReview(fallback);
  let currentCandidate = initial;
  let currentPlan: CleaningPlan | undefined;
  let planningCalls = 0;
  const usedTools = new Set<string>();
  let evidence: Record<string, unknown> = initialEvidence;
  let failureCode: string | undefined;
  let askedAboutExpectedBlanks = false;

  for (let round = 0; round < 3; round++) {
    planningCalls++;
    const response = await planner(evidence).catch(() => ({ ok: false as const, code: "request_unavailable" }));
    if (!response.ok) {
      if (round === 0 && ["invalid_response", "INVALID_PLAN_SELECTION", "plan_invalid"].includes(response.code)) {
        evidence = { ...initialEvidence, priorFailure: "invalid_plan_or_response" };
        continue;
      }
      failureCode = response.code; break;
    }
    try {
      let plan = currentPlan ? mergePlans(currentPlan, response.plan) : response.plan;
      const candidate = resolvePlannedCandidate(session, plan);
      if (selected && (selected.id !== candidate.id || selected.headerRow !== candidate.headerRow)) throw new Error("USER_TABLE_SELECTION_REQUIRED");
      const selectionChanged = candidate.id !== currentCandidate.id || candidate.headerRow !== currentCandidate.headerRow;
      if (selectionChanged) {
        if (round === 2) throw new Error("UNPROFILED_STRUCTURE");
        plan = {
          ...plan, columnMeanings: [], categoryMappings: [], missingTreatments: [], missingRules: [],
          investigations: [], formatDecisions: [], consistencyChecks: [],
          uniqueness: { column: "", verified: false, reason: "" },
        };
      }
      await onStage?.("repairing");
      const base = selectionChanged || candidate.id !== initial.id || candidate.headerRow !== initial.headerRow
        ? applyVerifiedKey(cleanTable(session.workbook, candidate, options), session, context, options,
          plan.uniqueness.verified ? plan.uniqueness.column : undefined)
        : applyVerifiedKey(profiled, session, context, options, plan.uniqueness.verified ? plan.uniqueness.column : undefined);
      const applied = prepareRecordReview(applyCleaningPlan(base, plan, session).result);
      await onStage?.("verifying");
      const verification = verifyCleaning(session, applied);
      if (!verification.ok) throw new Error("VERIFICATION_FAILED");
      current = applied; currentPlan = plan;
      onPlanAccepted?.(evidence, response.plan);
      if (selectionChanged) {
        activeEvidence = buildCleaningEvidence(session, base, context);
        usedTools.clear();
        askedAboutExpectedBlanks = false;
      }
      const pending = (plan.investigations ?? []).filter(tool => {
        const key = `${tool.tool}:${tool.column}:${tool.conditionColumn}`;
        if (usedTools.has(key)) return false;
        usedTools.add(key);
        return true;
      });
      const toolResults = inspectCleaningTools(applied, pending);
      currentCandidate = candidate;
      const focus = (selectionChanged ? [] : activeEvidence.conditionalMissingness).filter(item => {
        const addressed = new Set((plan.missingRules ?? []).filter(rule =>
          rule.column === item.column && rule.conditionColumn === item.conditionColumn).map(rule => rule.conditionValue.toLowerCase()));
        return item.expectedBlankCandidates.some(value => !addressed.has(value.toLowerCase()));
      }).slice(0, 2);
      const needsBlankReview = !askedAboutExpectedBlanks && focus.length > 0 &&
        focus.some(item => applied.issues.filter(issue => issue.kind === "missing" && issue.column === applied.headers.indexOf(item.column)).length >= 4);
      if (needsBlankReview) askedAboutExpectedBlanks = true;
      const useful = selectionChanged || needsBlankReview || hasUsefulInvestigation(applied, plan, pending, toolResults, activeEvidence);
      if (!useful || round === 2) break;
      // A third call is useful only when a second, distinct investigation
      // can affect unresolved issues or rejected operations.
      if (round === 1 && verification.unresolved === 0) break;
      evidence = {
        ...activeEvidence,
        previousPlan: { selectedTableId: plan.selectedTableId, headerRow: plan.headerRow, columnMeanings: plan.columnMeanings, categoryMappings: plan.categoryMappings, missingRules: plan.missingRules, missingTreatments: plan.missingTreatments, consistencyChecks: plan.consistencyChecks, formatDecisions: plan.formatDecisions },
        toolResults,
        verification,
        ...(needsBlankReview ? { reviewExpectedBlanks: focus } : {}),
      };
      if (new TextEncoder().encode(JSON.stringify(evidence)).length > 18_000) {
        evidence = { ...activeEvidence, toolResults: toolResults.slice(0, 2), verification,
          ...(needsBlankReview ? { reviewExpectedBlanks: focus } : {}) };
      }
    } catch (error) {
      if (import.meta.env?.DEV) console.info("cleaner_operation_rejected", round + 1,
        error instanceof Error && /^[A-Z_]{3,50}$/.test(error.message) ? error.message : "PLAN_VALIDATION");
      if (round === 0) { evidence = { ...initialEvidence, priorFailure: "rejected_operation" }; continue; }
      failureCode = "plan_rejected"; break;
    }
  }
  if (failureCode || !currentPlan) current = { ...current, aiStatus: "unavailable" };
  return { result: current, planningCalls, ...(failureCode ? { failureCode } : {}) };
}

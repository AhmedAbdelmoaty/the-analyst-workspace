import { cleanTable, hasVerifiedTotalRule, hasVerifiedUniqueRule } from "./engine";
import { applyCleaningPlan, buildCleaningEvidence, resolvePlannedCandidate, type CleaningPlan } from "./plan";
import { inspectCleaningTools, verifyCleaning } from "./tools";
import type { CleaningResult, CleaningSession, TableCandidate } from "./types";

type PlannerResponse = { ok: true; plan: CleaningPlan } | { ok: false; code: string };
export type CleaningPlanner = (evidence: Record<string, unknown>) => Promise<PlannerResponse>;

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

function hasUsefulInvestigation(result: CleaningResult, plan: CleaningPlan, tools: NonNullable<CleaningPlan["investigations"]>, initialEvidence: Record<string, unknown>): boolean {
  const unresolved = result.issues.filter(issue => issue.policy !== "automatic");
  const suppliedConditions = new Set(((initialEvidence["conditionalMissingness"] ?? []) as { column: string; conditionColumn: string }[]).map(item => `${item.column}:${item.conditionColumn}`));
  return tools.some(tool => {
    const column = result.columns.find(item => item.name === tool.column);
    if (!column) return false;
    if (tool.tool === "conditional_missingness") return !suppliedConditions.has(`${tool.column}:${tool.conditionColumn}`) && unresolved.some(issue => issue.kind === "missing" && issue.column !== undefined && result.headers[issue.column] === tool.column);
    if (tool.tool === "duplicate_keys") return plan.uniqueness.verified && unresolved.some(issue => issue.kind === "duplicate");
    if (tool.tool === "cross_column_relationship") return (plan.consistencyChecks ?? []).length > 0 && unresolved.some(issue => issue.kind === "invalid");
    return false;
  });
}

export async function runCleaningAgent(
  session: CleaningSession,
  context: string,
  planner: CleaningPlanner,
  selected?: TableCandidate,
  onStage?: (stage: "detecting" | "repairing" | "verifying") => void,
  onPlanAccepted?: (evidence: Record<string, unknown>, plan: CleaningPlan) => void,
): Promise<{ result: CleaningResult; planningCalls: number; failureCode?: string }> {
  const initial = selected ?? session.candidates[0];
  if (!initial) throw new Error("NO_TABULAR_DATA");
  const options = { verifiedTotalRule: hasVerifiedTotalRule(context) };
  onStage?.("detecting");
  const fallback = cleanTable(session.workbook, initial, options);
  const initialEvidence = buildCleaningEvidence(session, fallback, context);
  let current = fallback;
  let currentPlan: CleaningPlan | undefined;
  let planningCalls = 0;
  const usedTools = new Set<string>();
  let evidence: Record<string, unknown> = initialEvidence;
  let failureCode: string | undefined;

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
      const plan = currentPlan ? mergePlans(currentPlan, response.plan) : response.plan;
      const candidate = resolvePlannedCandidate(session, plan);
      const uniqueColumn = plan.uniqueness.verified && hasVerifiedUniqueRule(context, plan.uniqueness.column) ? plan.uniqueness.column : undefined;
      onStage?.("repairing");
      const base = cleanTable(session.workbook, candidate, { ...options, ...(uniqueColumn ? { verifiedUniqueColumn: uniqueColumn } : {}) });
      const applied = applyCleaningPlan(base, plan, session).result;
      onStage?.("verifying");
      const verification = verifyCleaning(session, applied);
      if (!verification.ok) throw new Error("VERIFICATION_FAILED");
      current = applied; currentPlan = plan;
      onPlanAccepted?.(evidence, response.plan);
      const pending = (response.plan.investigations ?? []).filter(tool => {
        const key = `${tool.tool}:${tool.column}:${tool.conditionColumn}`;
        if (usedTools.has(key)) return false;
        usedTools.add(key);
        return true;
      });
      const toolResults = inspectCleaningTools(applied, pending);
      const selectionChanged = candidate.id !== initial.id || candidate.headerRow !== initial.headerRow;
      const useful = selectionChanged || toolResults.some(item => item.status === "ok") && hasUsefulInvestigation(applied, plan, pending, initialEvidence);
      if (!useful || round === 2) break;
      // A third call is useful only when a second, distinct investigation
      // can affect unresolved issues or rejected operations.
      if (round === 1 && verification.unresolved === 0) break;
      evidence = {
        ...(selectionChanged ? buildCleaningEvidence(session, applied, context) : initialEvidence),
        previousPlan: { selectedTableId: plan.selectedTableId, headerRow: plan.headerRow, columnMeanings: plan.columnMeanings, categoryMappings: plan.categoryMappings, missingRules: plan.missingRules, missingTreatments: plan.missingTreatments, consistencyChecks: plan.consistencyChecks, formatDecisions: plan.formatDecisions },
        toolResults,
        verification,
      };
      if (JSON.stringify(evidence).length > 19_000) {
        evidence = { ...initialEvidence, toolResults: toolResults.slice(0, 3), verification };
      }
    } catch {
      if (round === 0) { evidence = { ...initialEvidence, priorFailure: "rejected_operation" }; continue; }
      failureCode = "plan_rejected"; break;
    }
  }
  if (failureCode || !currentPlan) current = { ...current, aiStatus: "unavailable" };
  return { result: current, planningCalls, ...(failureCode ? { failureCode } : {}) };
}

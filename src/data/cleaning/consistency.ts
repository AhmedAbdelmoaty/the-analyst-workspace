import type { CleaningResult, CleanRow, QualityIssue } from "./types";

export type ConsistencyConstraint = {
  left: number;
  right: number;
  relation: "on_or_after" | "less_or_equal" | "equal";
};

export function observedRelation(result: CleaningResult, constraint: ConsistencyConstraint) {
  const { left, right, relation } = constraint;
  const type = result.columns[left]?.type;
  if (!type || type !== result.columns[right]?.type || left === right) return [];
  if (relation === "on_or_after" && type !== "date" || relation === "less_or_equal" && type !== "number" ||
      relation === "equal" && ["identifier", "text", "mixed"].includes(type)) return [];
  const observations: { row: CleanRow; valid: boolean }[] = [];
  for (const row of result.rows) {
    const a = row.values[left], b = row.values[right];
    if (a == null || b == null || a === "" || b === "") continue;
    if (type === "date" && (!(a instanceof Date) || !(b instanceof Date))) continue;
    if (["number", "percentage"].includes(type) && (typeof a !== "number" || typeof b !== "number")) continue;
    const valid = a instanceof Date && b instanceof Date
      ? relation === "on_or_after" ? a.getTime() >= b.getTime() : a.getTime() === b.getTime()
      : typeof a === "number" && typeof b === "number" && relation === "less_or_equal" ? a <= b : a === b;
    observations.push({ row, valid });
  }
  return observations;
}

export function refreshConsistency(result: CleaningResult) {
  if (!result.constraints?.length) return result;
  const older = new Map(result.issues.filter(item => item.id.startsWith("consistency:")).map(item => [item.id, item]));
  const issues = result.issues.filter(item => !item.id.startsWith("consistency:") || item.policy === "automatic");
  const occupied = new Set(issues.filter(item => item.kind === "invalid" && item.policy !== "automatic").map(item => `${item.source.row}:${item.column}`));
  for (const constraint of result.constraints) {
    const { left, right, relation } = constraint;
    const column = result.columns[left]!;
    const observed = observedRelation(result, constraint);
    for (const { row, valid } of observed) {
      const key = `${row.sourceRow}:${left}`;
      if (valid || occupied.has(key)) continue;
      const id = `consistency:${relation}:${left}:${right}:${row.sourceRow}`;
      const previous = older.get(id);
      const finding: QualityIssue = {
        id, kind: "invalid", policy: "unresolved", message: "cleaner.issueConsistency",
        source: { sheet: result.candidate.sheet, row: row.sourceRow, column: column.sourceColumn },
        column: left, value: row.values[left] ?? null, group: `consistency:${left}:${right}`,
        ...(previous?.kept ? { kept: true } : {}),
      };
      if (previous?.policy === "automatic") {
        const previousIndex = issues.findIndex(item => item.id === id);
        if (previousIndex >= 0) issues.splice(previousIndex, 1);
      }
      issues.push(finding);
      occupied.add(key);
    }
  }
  return { ...result, issues };
}

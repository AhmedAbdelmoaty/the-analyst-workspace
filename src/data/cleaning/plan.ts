import { z } from "zod";
import { digits, parseSafeDate, parseSafeNumber } from "./engine";
import { inspectCleaningTools } from "./tools";
import { observedRelation, refreshConsistency } from "./consistency";
import { conditionalGroups, conditionKey, numericDistribution, rankConditionalEvidence, safeCategoryValue, sensitiveField } from "./evidence";
import type { CleaningResult, CleaningSession, QualityIssue, TableCandidate } from "./types";

export const cleaningPlanSchema = z.object({
  domain: z.string().max(120),
  recordGrain: z.string().max(160),
  selectedTableId: z.string().max(40),
  headerRow: z.number().int().min(1).max(1000).nullable(),
  tableReason: z.string().max(240),
  columnMeanings: z.array(z.object({ column: z.string().max(120), meaning: z.string().max(120) })).max(50),
  categoryMappings: z.array(z.object({ column: z.string().max(120), from: z.string().max(100), to: z.string().max(100), reason: z.string().max(240), risk: z.enum(["low", "review"]) })).max(30),
  missingTreatments: z.array(z.object({ column: z.string().max(120), method: z.enum(["preserve", "mean", "median", "mode", "fill_down", "fill_up", "constant"]), constant: z.string().max(100), reason: z.string().max(240), groupBy: z.string().max(120).optional() })).max(25),
  uniqueness: z.object({ column: z.string().max(120), verified: z.boolean(), reason: z.string().max(240) }),
  validationRules: z.array(z.string().max(240)).max(10).optional(),
  clarifications: z.array(z.string().max(240)).max(5).optional(),
  investigations: z.array(z.object({
    tool: z.enum(["column_profile", "conditional_missingness", "category_similarity", "duplicate_keys", "date_number_patterns", "cross_column_relationship", "subgroup_profile"]),
    column: z.string().max(120), conditionColumn: z.string().max(120),
  }).strict()).max(6).optional(),
  missingRules: z.array(z.object({
    column: z.string().max(120), kind: z.enum(["expected_when", "optional", "required"]),
    conditionColumn: z.string().max(120), conditionValue: z.string().max(100),
  }).strict()).max(20).optional(),
  consistencyChecks: z.array(z.object({
    leftColumn: z.string().max(120), rightColumn: z.string().max(120),
    relation: z.enum(["on_or_after", "less_or_equal", "equal"]),
  }).strict()).max(8).optional(),
  formatDecisions: z.array(z.object({
    column: z.string().max(120), kind: z.enum(["date_order", "number_separator"]),
    interpretation: z.enum(["dmy", "mdy", "grouping", "decimal"]), risk: z.enum(["low", "review"]),
    reason: z.string().max(240),
  }).strict()).max(12).optional(),
}).strict();
export type CleaningPlan = z.infer<typeof cleaningPlanSchema>;

export function resolvePlannedCandidate(session: CleaningSession, plan: CleaningPlan): TableCandidate {
  const candidate = session.candidates.find(c => c.id === plan.selectedTableId);
  if (!candidate) throw new Error("INVALID_TABLE_REFERENCE");
  if (plan.headerRow === candidate.headerRow) return candidate;
  if (plan.headerRow === null || !candidate.headerOptions.includes(plan.headerRow) || plan.headerRow > candidate.firstDataRow) throw new Error("INVALID_HEADER_REFERENCE");
  return { ...candidate, headerRow: plan.headerRow, firstDataRow: plan.headerRow + 1 };
}

export const cleaningPlanJsonSchema = {
  type: "object", additionalProperties: false,
  properties: {
    domain: { type: "string" }, recordGrain: { type: "string" }, selectedTableId: { type: "string" }, headerRow: { type: ["integer", "null"] }, tableReason: { type: "string" },
    columnMeanings: { type: "array", items: { type: "object", additionalProperties: false, properties: { column: { type: "string" }, meaning: { type: "string" } }, required: ["column", "meaning"] } },
    categoryMappings: { type: "array", items: { type: "object", additionalProperties: false, properties: { column: { type: "string" }, from: { type: "string" }, to: { type: "string" }, reason: { type: "string" }, risk: { type: "string", enum: ["low", "review"] } }, required: ["column", "from", "to", "reason", "risk"] } },
    missingTreatments: { type: "array", items: { type: "object", additionalProperties: false, properties: { column: { type: "string" }, method: { type: "string", enum: ["preserve", "mean", "median", "mode", "fill_down", "fill_up", "constant"] }, constant: { type: "string" }, reason: { type: "string" }, groupBy: { type: "string" } }, required: ["column", "method", "constant", "reason", "groupBy"] } },
    uniqueness: { type: "object", additionalProperties: false, properties: { column: { type: "string" }, verified: { type: "boolean" }, reason: { type: "string" } }, required: ["column", "verified", "reason"] },
    investigations: { type: "array", items: { type: "object", additionalProperties: false, properties: { tool: { type: "string", enum: ["column_profile", "conditional_missingness", "category_similarity", "duplicate_keys", "date_number_patterns", "cross_column_relationship", "subgroup_profile"] }, column: { type: "string" }, conditionColumn: { type: "string" } }, required: ["tool", "column", "conditionColumn"] } },
    missingRules: { type: "array", items: { type: "object", additionalProperties: false, properties: { column: { type: "string" }, kind: { type: "string", enum: ["expected_when", "optional", "required"] }, conditionColumn: { type: "string" }, conditionValue: { type: "string" } }, required: ["column", "kind", "conditionColumn", "conditionValue"] } },
    consistencyChecks: { type: "array", items: { type: "object", additionalProperties: false, properties: { leftColumn: { type: "string" }, rightColumn: { type: "string" }, relation: { type: "string", enum: ["on_or_after", "less_or_equal", "equal"] } }, required: ["leftColumn", "rightColumn", "relation"] } },
    formatDecisions: { type: "array", items: { type: "object", additionalProperties: false, properties: { column: { type: "string" }, kind: { type: "string", enum: ["date_order", "number_separator"] }, interpretation: { type: "string", enum: ["dmy", "mdy", "grouping", "decimal"] }, risk: { type: "string", enum: ["low", "review"] }, reason: { type: "string" } }, required: ["column", "kind", "interpretation", "risk", "reason"] } },
  },
  required: ["domain", "recordGrain", "selectedTableId", "headerRow", "tableReason", "columnMeanings", "categoryMappings", "missingTreatments", "uniqueness", "investigations", "missingRules", "consistencyChecks", "formatDecisions"],
} as const;

export function distance(a: string, b: string): number {
  const x = a.toLocaleLowerCase(), y = b.toLocaleLowerCase();
  let previous = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) {
    const current = [i];
    for (let j = 1; j <= y.length; j++) current[j] = Math.min(current[j-1]!+1, previous[j]!+1, previous[j-1]!+(x[i-1] === y[j-1] ? 0 : 1));
    previous = current;
  }
  return previous[y.length]!;
}
function interpretSeparator(value: unknown, interpretation: "grouping" | "decimal"): number | null {
  if (typeof value !== "string") return null;
  const normalized = digits(value.trim());
  const match = normalized.match(/^([+-]?\d+)([,.])(\d{3})$/);
  if (!match) return null;
  const parsed = Number(interpretation === "grouping" ? `${match[1]}${match[3]}` : `${match[1]}.${match[3]}`);
  return Number.isFinite(parsed) ? parsed : null;
}
const sensitiveCategory = /name|person|employee|customer|client|patient|company|product|address|email|phone|mobile|id|code|sku|اسم|موظف|عميل|مريض|شركة|منتج|عنوان|هاتف|رقم|كود/i;
const safeCategory = (name: string) => !sensitiveCategory.test(name);

export function buildCleaningEvidence(session: CleaningSession, result: CleaningResult, context: string) {
  const sensitive = /salary|wage|income|compensation|medical|health|diagnos|patient|customer|employee|person|email|phone|address|راتب|أجر|دخل|صحة|مريض|عميل|موظف|هاتف|عنوان/i;
  const candidates = session.candidates.slice(0, 8).map(c => ({
    id: c.id, sheet: c.sheet, headerRow: c.headerRow, headerOptions: c.headerOptions, firstDataRow: c.firstDataRow, lastDataRow: c.lastDataRow,
    score: c.score, headers: c.headerRow === null ? [] : c.columns.map(i => String(session.workbook.sheets[c.sheetIndex]?.rows[c.headerRow! - 1]?.[i] ?? "").slice(0, 80)),
    // No raw row previews leave the browser.
  }));
  const columns = result.columns.map(c => ({
    name: c.name, type: c.type, semantic: c.semantic, missing: c.missing, distinct: c.distinct, ambiguous: c.ambiguous,
    leadingZero: c.leadingZero, patterns: c.patterns, validCount: result.rows.length - c.missing,
    numeric: ["number", "percentage"].includes(c.type) && !sensitive.test(c.name) && !sensitiveField.test(c.name)
      ? numericDistribution(result.rows.map(row => row.values[result.headers.indexOf(c.name)]))
      : undefined,
    frequencies: c.type === "category" && !sensitiveField.test(c.name) && c.distinct <= 30 ? c.frequencies.filter(f => safeCategoryValue(f.value)).slice(0, 12) : [],
  }));
  const similarityCandidates = result.columns.filter(c => c.type === "category" && !sensitiveField.test(c.name) && c.distinct <= 30).flatMap(c => {
    const values = c.frequencies.slice(0, 20);
    return values.flatMap((a, i) => safeCategoryValue(a.value) ? values.slice(i+1).filter(b => safeCategoryValue(b.value) && distance(a.value, b.value) <= 2 && a.value !== b.value).map(b => ({ column: c.name, first: a, second: b })) : []);
  }).sort((a,b) => b.first.count / b.second.count - a.first.count / a.second.count).slice(0, 20);
  const duplicate = result.issues.filter(x => x.kind === "duplicate").length;
  const conditionalMissingness = rankConditionalEvidence(result).slice(0, 8);
  const candidateKeys = inspectCleaningTools(result, result.columns.filter(c => c.type === "identifier")
    .sort((a, b) => b.distinct - a.distinct).slice(0, 4)
    .map(c => ({ tool: "duplicate_keys", column: c.name, conditionColumn: "" })));
  const safeContext = context.slice(0, 600).replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, "[redacted]").replace(/\+?\d[\d\s().-]{8,}\d/g, "[redacted]");
  const evidence = { context: safeContext, candidates, activeTableId: result.candidate.id,
    rowCount: result.rows.length, columns, similarityCandidates,
    missingPatterns: result.columns.filter(c => c.missing).map(c => ({ column: c.name, count: c.missing })),
    duplicateRowsOrKeys: duplicate, candidateKeys, excludedRows: result.exclusions.length, unusualValues: result.issues.filter(item => item.kind === "anomaly").length, conditionalMissingness,
    verifiedRelationships: result.changes.filter(x => x.method === "verified_quantity_times_unit_price").length ? ["quantity × unit price = total, checked on at least five complete rows"] : [],
    ambiguousDatesOrNumbers: result.issues.filter(x => x.kind === "ambiguous").length,
  };
  if (new TextEncoder().encode(JSON.stringify(evidence)).length <= 15_000) return evidence;
  const compact = {
    ...evidence,
    candidates: candidates.slice(0, 4),
    columns: columns.map(({ name, type, semantic, missing, distinct, ambiguous, numeric }) => ({
      name, type, semantic, missing, distinct, ambiguous, numeric,
    })),
    similarityCandidates: similarityCandidates.slice(0, 8),
    conditionalMissingness: conditionalMissingness.slice(0, 5),
  };
  for (const candidate of compact.candidates) candidate.headers = candidate.headers.slice(0, 12);
  while (new TextEncoder().encode(JSON.stringify(compact)).length > 15_000 && compact.columns.length > 1) compact.columns.pop();
  return compact;
}

function autoCategoryAllowed(result: CleaningResult, columnIndex: number, from: string, to: string): boolean {
  const col = result.columns[columnIndex];
  if (!col || !safeCategory(col.name) || col.type !== "category" || col.distinct > 30 || from.length > 60 || to.length > 60) return false;
  const frequency = (v: string) => result.rows.filter(r => r.values[columnIndex] === v).length;
  if (frequency(from) < 1 || frequency(to) < 2 || frequency(from) > frequency(to)) return false;
  if (from.toLocaleLowerCase() === to.toLocaleLowerCase()) return true;
  if ((from.toLocaleLowerCase().includes(to.toLocaleLowerCase()) || to.toLocaleLowerCase().includes(from.toLocaleLowerCase())) && (/[\s_-]/.test(from) || /[\s_-]/.test(to))) return false;
  const initials = to.split(/[\s_-]+/).map(part => part[0] ?? "").join("").toLocaleLowerCase();
  return distance(from, to) <= (to.length >= 5 ? 2 : 1) || (from.length >= 2 && from.toLocaleLowerCase() === initials && frequency(to) >= 3);
}

export function applyCleaningPlan(base: CleaningResult, raw: unknown, session: CleaningSession): { result: CleaningResult; plan: CleaningPlan } {
  const plan = cleaningPlanSchema.parse(raw);
  if (plan.selectedTableId !== base.candidate.id) throw new Error("INVALID_TABLE_REFERENCE");
  if (plan.headerRow !== base.candidate.headerRow) throw new Error("INVALID_HEADER_REFERENCE");
  if (plan.columnMeanings.some(x => !base.headers.includes(x.column))) throw new Error("INVALID_COLUMN_REFERENCE");
  if (plan.categoryMappings.some(x => !base.headers.includes(x.column)) || plan.missingTreatments.some(x => !base.headers.includes(x.column)) || (plan.missingRules ?? []).some(x => !base.headers.includes(x.column) || x.conditionColumn && !base.headers.includes(x.conditionColumn)) || (plan.consistencyChecks ?? []).some(x => !base.headers.includes(x.leftColumn) || !base.headers.includes(x.rightColumn)) || (plan.formatDecisions ?? []).some(x => !base.headers.includes(x.column))) throw new Error("INVALID_COLUMN_REFERENCE");
  const result: CleaningResult = { ...base, rows: base.rows.map(r => ({ ...r, values: [...r.values] })), columns: base.columns.map(c => ({ ...c })), issues: base.issues.map(i => ({ ...i })), changes: [...base.changes], validBlanks: [], aiStatus: "applied" };
  const audit = { applied: 0, proposed: 0, preserved: 0, rejected: 0 };
  for (const meaning of plan.columnMeanings) {
    const column = result.headers.indexOf(meaning.column);
    const profile = result.columns[column]!;
    if (/(^|\b)(city|governorate)(\b|$)|مدينة|محافظة/i.test(meaning.meaning) && ["category", "text"].includes(profile.type) && profile.distinct <= Math.max(30, result.rows.length / 2)) { profile.semantic = "city"; profile.type = "category"; }
    if (/(^|\b)(department|dept)(\b|$)|قسم|إدارة/i.test(meaning.meaning) && ["category", "text"].includes(profile.type) && profile.distinct <= Math.max(30, result.rows.length / 2)) { profile.semantic = "department"; profile.type = "category"; }
    if (/identifier|(^|\b)id(\b|$)|معرف|هوية|كود/i.test(meaning.meaning) && profile.type === "identifier") profile.semantic = "identifier";
    if (/category|status|region|segment|class|type|فئة|حالة|منطقة|تصنيف|نوع/i.test(meaning.meaning) && profile.type === "category") profile.semantic = "category";
  }
  for (const rule of plan.missingRules ?? []) {
    const target = result.headers.indexOf(rule.column);
    if (rule.kind === "required") { audit.preserved++; continue; }
    let matches: typeof result.rows = [];
    if (rule.kind === "optional" && !rule.conditionColumn && /note|comment|remark|description|optional|ملاحظ|تعليق|وصف|اختياري/i.test(rule.column)) matches = result.rows;
    if (["expected_when", "optional"].includes(rule.kind) && rule.conditionColumn && rule.conditionValue) {
      const condition = result.headers.indexOf(rule.conditionColumn);
      if (condition >= 0 && ["category", "boolean"].includes(result.columns[condition]!.type)) {
        const key = conditionKey(rule.conditionValue);
        const groups = conditionalGroups(result, target, condition);
        const group = groups.find(item => conditionKey(item.value) === key);
        const observedComparator = groups.some(item => conditionKey(item.value) !== key && item.count >= 5 && item.missing / item.count <= 0.1);
        if (group && group.count >= 2 && group.missing / group.count >= 0.95 && observedComparator)
          matches = result.rows.filter(row => conditionKey(row.values[condition]) === key);
      }
    }
    const sources = new Set(matches.map(row => row.sourceRow));
    if (sources.size) audit.preserved++;
    else audit.rejected++;
    result.issues = result.issues.filter(item => {
      const expected = item.kind === "missing" && item.policy !== "automatic" && item.column === target && sources.has(item.source.row);
      if (expected) result.validBlanks!.push(item.source);
      return !expected;
    });
  }
  for (const mapping of plan.categoryMappings) {
    const column = result.headers.indexOf(mapping.column);
    if (!safeCategory(mapping.column) || sensitiveField.test(mapping.column) || result.columns[column]?.type !== "category" ||
      !safeCategoryValue(mapping.from) || !safeCategoryValue(mapping.to) || mapping.from === mapping.to ||
      !base.rows.some(row => row.values[column] === mapping.to)) { audit.rejected++; continue; }
    const automatic = mapping.risk === "low" && autoCategoryAllowed(result, column, mapping.from, mapping.to);
    const count = result.issues.length;
    if (automatic) result.rows.forEach(row => {
      if (row.values[column] !== mapping.from) return;
      const source = { sheet: result.candidate.sheet, row: row.sourceRow, column: result.columns[column]!.sourceColumn };
      result.changes.push({ source, before: mapping.from, after: mapping.to, method: "ai_supported_category", basis: "observed" });
      result.issues.push({ id: `category:${row.sourceRow}:${column}`, kind: "category", policy: "automatic", message: "cleaner.issueCategory", source, column, value: mapping.from, proposed: mapping.to });
      row.values[column] = mapping.to;
    });
    else result.rows.filter(row => row.values[column] === mapping.from).forEach(row => {
      const review: QualityIssue = { id: `category:${row.sourceRow}:${column}`, kind: "category", policy: "review", message: "cleaner.issueCategoryReview",
        source: { sheet: result.candidate.sheet, row: row.sourceRow, column: result.columns[column]!.sourceColumn }, column,
        value: mapping.from, proposed: mapping.to, group: `category:${column}:${mapping.from}`, reason: mapping.reason };
      if (!result.issues.some(item => item.id === review.id)) result.issues.push(review);
    });
    if (result.issues.length > count) audit[automatic ? "applied" : "proposed"]++;
    else audit.preserved++;
  }
  const missingPerRow = new Map<number, number>();
  for (const item of result.issues) {
    if (item.kind === "missing" && item.policy !== "automatic") missingPerRow.set(item.source.row, (missingPerRow.get(item.source.row) ?? 0) + 1);
  }
  for (const treatment of plan.missingTreatments) {
    if (treatment.method === "preserve") { audit.preserved++; continue; }
    const column = result.headers.indexOf(treatment.column);
    const kind = result.columns[column]!.type;
    const factualField = /date|time|amount|price|total|revenue|cost|freight|salary|status|state|city|location|warehouse|تاريخ|وقت|سعر|تكلفة|إجمالي|راتب|حالة|مدينة|موقع|مخزن/i;
    if (["identifier", "date", "boolean", "mixed"].includes(kind) || factualField.test(treatment.column) || sensitiveField.test(treatment.column)) {
      audit.rejected++;
      continue;
    }
    const groupIndex = treatment.groupBy ? result.headers.indexOf(treatment.groupBy) : -1;
    if (treatment.groupBy && (groupIndex < 0 || groupIndex === column || !["mean", "median", "mode"].includes(treatment.method) ||
      !["category", "boolean"].includes(result.columns[groupIndex]!.type) || sensitiveField.test(treatment.groupBy))) { audit.rejected++; continue; }
    const observations = new Map<string, NonNullable<QualityIssue["value"]>[]>();
    for (const row of result.rows) {
      const value = row.values[column];
      const key = groupIndex < 0 ? "" : conditionKey(row.values[groupIndex]);
      if (value == null || value === "" || groupIndex >= 0 && !key) continue;
      const values = observations.get(key) ?? [];
      values.push(value);
      observations.set(key, values);
    }
    const profiles = new Map([...observations].map(([key, values]) => {
      const stats = numericDistribution(values);
      const frequencies = new Map<string, { value: typeof values[number]; count: number }>();
      for (const value of values) {
        const label = JSON.stringify(value);
        const item = frequencies.get(label) ?? { value, count: 0 };
        item.count++;
        frequencies.set(label, item);
      }
      const [first, second] = [...frequencies.values()].sort((a,b) => b.count - a.count);
      const mode = first && first.count > (second?.count ?? 1) ? first.value : undefined;
      return [key, { values, stats, mode }] as const;
    }));
    let proposed = false;
    result.issues.filter(i => i.kind === "missing" && i.column === column && i.policy !== "automatic").forEach(i => {
      if ((missingPerRow.get(i.source.row) ?? 0) >= Math.max(2, Math.ceil(result.columns.length * .65))) return;
      const rowIndex = result.rows.findIndex(r => r.sourceRow === i.source.row);
      const key = groupIndex < 0 ? "" : conditionKey(result.rows[rowIndex]?.values[groupIndex]);
      const profile = profiles.get(key);
      if (!profile || profile.values.length < (groupIndex < 0 ? 3 : 5)) return;
      const { values, stats, mode } = profile;
      if (treatment.method === "mean" && kind === "number" && stats && stats.count >= 3) i.proposed = stats.mean;
      if (treatment.method === "median" && kind === "number" && stats && stats.count >= 3) i.proposed = stats.median;
      if (treatment.method === "mode" && mode !== undefined) i.proposed = mode;
      if (["fill_down", "fill_up"].includes(treatment.method) && kind === "category") {
        const before = result.rows[rowIndex - 1]?.values[column], after = result.rows[rowIndex + 1]?.values[column];
        if (typeof before === "string" && before.trim() && before === after) i.proposed = before;
      }
      if (treatment.method === "constant" && ["category", "text"].includes(kind)) {
        const existingUnknown = values.find(value => typeof value === "string" && /^(unknown|غير معروف|غير محدد)$/i.test(value.trim()));
        if (existingUnknown !== undefined && existingUnknown === treatment.constant.trim()) i.proposed = existingUnknown;
      }
      if (kind === "number" && stats?.integers && typeof i.proposed === "number" && !Number.isInteger(i.proposed)) delete i.proposed;
      if (i.proposed === undefined || i.proposed === null) return;
      proposed = true;
      i.policy = "review"; i.message = "cleaner.issueMissingReview"; i.group = `missing:${column}:${groupIndex}`;
      i.suggestedMethod = `approved_${treatment.method}`;
      i.reason = treatment.reason;
      if (groupIndex >= 0) i.groupBy = result.headers[groupIndex]!;
      if (stats) i.evidence = { sample: stats.count, mean: stats.mean, median: stats.median, mode: stats.mode, q1: stats.q1, q3: stats.q3 };
      else i.evidence = { sample: values.length };
    });
    audit[proposed ? "proposed" : "rejected"]++;
  }
  const decidedFormats = new Set<string>();
  for (const decision of plan.formatDecisions ?? []) {
    let proposed = false, applied = false;
    if (decidedFormats.has(decision.column)) throw new Error("CONFLICTING_FORMAT_DECISIONS");
    decidedFormats.add(decision.column);
    const column = result.headers.indexOf(decision.column);
    const profile = result.columns[column]!;
    const dateDecision = decision.kind === "date_order" && profile.type === "date" && ["dmy", "mdy"].includes(decision.interpretation);
    const numberDecision = decision.kind === "number_separator" && ["number", "percentage"].includes(profile.type) && ["grouping", "decimal"].includes(decision.interpretation);
    if (!dateDecision && !numberDecision) throw new Error("INVALID_FORMAT_DECISION");
    const sourceValues = session.workbook.sheets[result.candidate.sheetIndex]?.rows.slice(result.candidate.firstDataRow - 1, result.candidate.lastDataRow).map(row => row[profile.sourceColumn - 1]);
    const strings = (sourceValues ?? []).filter((value): value is string => typeof value === "string");
    let strongEvidence = false;
    if (dateDecision) {
      const dmy = strings.filter(value => /^([1-3]\d)[-/](0?\d|1[0-2])[-/]\d{4}$/.test(value.trim()) && parseSafeDate(value).value).length;
      const mdy = strings.filter(value => /^(0?\d|1[0-2])[-/]([1-3]\d)[-/]\d{4}$/.test(value.trim()) && parseSafeDate(value).value).length;
      strongEvidence = decision.interpretation === "dmy" ? dmy >= 2 && !mdy : mdy >= 2 && !dmy;
    } else {
      const commaDecimal = strings.filter(value => /^[+-]?\d+,\d{1,2}$/.test(value.trim())).length;
      const dotDecimal = strings.filter(value => /^[+-]?\d+\.\d{1,2}$/.test(value.trim())).length;
      const commaGrouping = strings.filter(value => /^[+-]?\d{1,3}(?:,\d{3})+\.\d{1,2}$/.test(value.trim())).length;
      const dotGrouping = strings.filter(value => /^[+-]?\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(value.trim())).length;
      strongEvidence = decision.interpretation === "decimal" ? commaDecimal >= 2 && !dotDecimal && !commaGrouping : commaGrouping >= 2 && !dotGrouping;
    }
    const automatic = decision.risk === "low" && strongEvidence;
    result.issues.filter(issue => issue.kind === "ambiguous" && issue.column === column).forEach(issue => {
      const parsed = dateDecision ? parseSafeDate(issue.value, decision.interpretation as "dmy" | "mdy").value : interpretSeparator(issue.value, decision.interpretation as "grouping" | "decimal");
      if (parsed === null) return;
      issue.proposed = parsed;
      issue.group = `format:${column}:${decision.interpretation}`;
      issue.reason = decision.reason;
      if (!automatic || numberDecision && typeof issue.value === "string" && /^[-+]?\d+\./.test(issue.value.trim())) { proposed = true; return; }
      const row = result.rows.find(item => item.sourceRow === issue.source.row);
      if (!row || row.values[column] !== issue.value) return;
      row.values[column] = parsed;
      applied = true;
      issue.policy = "automatic";
      result.changes.push({ source: issue.source, before: issue.value ?? null, after: parsed, method: "ai_supported_format", basis: "observed", issueId: issue.id });
    });
    audit[applied ? "applied" : proposed ? "proposed" : "rejected"]++;
  }
  result.constraints = (plan.consistencyChecks ?? []).flatMap(check => {
    const constraint = {
      left: result.headers.indexOf(check.leftColumn),
      right: result.headers.indexOf(check.rightColumn),
      relation: check.relation,
    };
    const observed = observedRelation(result, constraint);
    const supported = observed.length >= 5 && observed.filter(item => item.valid).length / observed.length >= .9;
    audit[supported ? "preserved" : "rejected"]++;
    return supported ? [constraint] : [];
  });
  result.planAudit = audit;
  return { result: refreshConsistency(result), plan };
}

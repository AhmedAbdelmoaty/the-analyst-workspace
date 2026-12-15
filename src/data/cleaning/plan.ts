import { z } from "zod";
import { digits, parseSafeDate, parseSafeNumber } from "./engine";
import { inspectCleaningTools } from "./tools";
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
  missingTreatments: z.array(z.object({ column: z.string().max(120), method: z.enum(["preserve", "mean", "median", "mode", "fill_down", "fill_up", "constant"]), constant: z.string().max(100), reason: z.string().max(240) })).max(25),
  uniqueness: z.object({ column: z.string().max(120), verified: z.boolean(), reason: z.string().max(240) }),
  validationRules: z.array(z.string().max(240)).max(10).optional(),
  clarifications: z.array(z.string().max(240)).max(5).optional(),
  investigations: z.array(z.object({
    tool: z.enum(["column_profile", "conditional_missingness", "category_similarity", "duplicate_keys", "date_number_patterns", "cross_column_relationship"]),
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
    missingTreatments: { type: "array", items: { type: "object", additionalProperties: false, properties: { column: { type: "string" }, method: { type: "string", enum: ["preserve", "mean", "median", "mode", "fill_down", "fill_up", "constant"] }, constant: { type: "string" }, reason: { type: "string" } }, required: ["column", "method", "constant", "reason"] } },
    uniqueness: { type: "object", additionalProperties: false, properties: { column: { type: "string" }, verified: { type: "boolean" }, reason: { type: "string" } }, required: ["column", "verified", "reason"] },
    investigations: { type: "array", items: { type: "object", additionalProperties: false, properties: { tool: { type: "string", enum: ["column_profile", "conditional_missingness", "category_similarity", "duplicate_keys", "date_number_patterns", "cross_column_relationship"] }, column: { type: "string" }, conditionColumn: { type: "string" } }, required: ["tool", "column", "conditionColumn"] } },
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
    if (rule.kind === "required") continue;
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
      !base.rows.some(row => row.values[column] === mapping.to)) continue;
    const automatic = mapping.risk === "low" && autoCategoryAllowed(result, column, mapping.from, mapping.to);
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
  }
  const missingPerRow = new Map<number, number>();
  for (const item of result.issues) {
    if (item.kind === "missing" && item.policy !== "automatic") missingPerRow.set(item.source.row, (missingPerRow.get(item.source.row) ?? 0) + 1);
  }
  for (const treatment of plan.missingTreatments) {
    if (treatment.method === "preserve") continue;
    const column = result.headers.indexOf(treatment.column);
    const kind = result.columns[column]!.type;
    const factualField = /date|time|amount|price|total|revenue|cost|freight|salary|status|state|city|location|warehouse|تاريخ|وقت|سعر|تكلفة|إجمالي|راتب|حالة|مدينة|موقع|مخزن/i;
    if (["identifier", "date", "boolean", "mixed"].includes(kind) || factualField.test(treatment.column) || sensitiveField.test(treatment.column)) continue;
    const values = result.rows.map(r => r.values[column]).filter((v): v is Exclude<typeof v, null | undefined> => v !== null && v !== undefined && v !== "");
    const numeric = values.filter((v): v is number => typeof v === "number").sort((a,b)=>a-b);
    const sorted = [...values].sort((a,b) => String(a).localeCompare(String(b)));
    const frequency = new Map<string, number>();
    values.forEach(v => frequency.set(String(v), (frequency.get(String(v)) ?? 0)+1));
    const modes = [...frequency].sort((a,b)=>b[1]-a[1]);
    const stats = numericDistribution(numeric);
    result.issues.filter(i => i.kind === "missing" && i.column === column && i.policy !== "automatic").forEach(i => {
      if ((missingPerRow.get(i.source.row) ?? 0) >= Math.max(2, Math.ceil(result.columns.length * .65))) return;
      if (values.length < 3) return;
      const rowIndex = result.rows.findIndex(r => r.sourceRow === i.source.row);
      if (treatment.method === "mean" && kind === "number" && numeric.length >= 3) i.proposed = numeric.reduce((a,b)=>a+b,0)/numeric.length;
      if (treatment.method === "median" && kind === "number" && numeric.length >= 3) i.proposed = numeric.length % 2 ? numeric[(numeric.length-1)/2]! : (numeric[numeric.length/2-1]! + numeric[numeric.length/2]!)/2;
      if (treatment.method === "mode" && kind !== "date" && modes.length && (modes.length === 1 || modes[0]![1] > modes[1]![1])) i.proposed = sorted.find(v => String(v) === modes[0]![0]) ?? null;
      if (["fill_down", "fill_up"].includes(treatment.method) && kind === "category") {
        const before = result.rows[rowIndex - 1]?.values[column], after = result.rows[rowIndex + 1]?.values[column];
        if (typeof before === "string" && before.trim() && before === after) i.proposed = before;
      }
      if (treatment.method === "constant" && ["category", "text"].includes(kind)) {
        const existingUnknown = values.find(value => typeof value === "string" && /^(unknown|غير معروف|غير محدد)$/i.test(value.trim()));
        if (existingUnknown !== undefined && existingUnknown === treatment.constant.trim()) i.proposed = existingUnknown;
      }
      if (kind === "number" && numeric.length >= 3 && numeric.every(Number.isInteger) && typeof i.proposed === "number" && !Number.isInteger(i.proposed)) delete i.proposed;
      if (i.proposed === undefined || i.proposed === null) return;
      i.policy = "review"; i.message = "cleaner.issueMissingReview"; i.group = `missing:${column}`;
      i.suggestedMethod = `approved_${treatment.method}`;
      i.reason = treatment.reason;
      if (stats) i.evidence = { sample: stats.count, mean: stats.mean, median: stats.median, mode: stats.mode, q1: stats.q1, q3: stats.q3 };
      else i.evidence = { sample: values.length };
    });
  }
  const decidedFormats = new Set<string>();
  for (const decision of plan.formatDecisions ?? []) {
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
      if (!automatic || numberDecision && typeof issue.value === "string" && /^[-+]?\d+\./.test(issue.value.trim())) return;
      const row = result.rows.find(item => item.sourceRow === issue.source.row);
      if (!row || row.values[column] !== issue.value) return;
      row.values[column] = parsed;
      issue.policy = "automatic";
      result.changes.push({ source: issue.source, before: issue.value ?? null, after: parsed, method: "ai_supported_format", basis: "observed", issueId: issue.id });
    });
  }
  for (const check of plan.consistencyChecks ?? []) {
    const left = result.headers.indexOf(check.leftColumn), right = result.headers.indexOf(check.rightColumn);
    const supported = check.relation === "on_or_after"
      ? result.columns[left]!.type === "date" && result.columns[right]!.type === "date"
      : check.relation === "less_or_equal"
        ? result.columns[left]!.type === "number" && result.columns[right]!.type === "number"
        : result.columns[left]!.type === result.columns[right]!.type && !["identifier", "text", "mixed"].includes(result.columns[left]!.type);
    if (!supported || left === right) continue;
    const observed = result.rows.filter(row => {
      const a = row.values[left], b = row.values[right];
      if (result.columns[left]!.type === "date") return a instanceof Date && b instanceof Date;
      if (["number", "percentage"].includes(result.columns[left]!.type)) return typeof a === "number" && typeof b === "number";
      return a != null && b != null && a !== "" && b !== "";
    });
    if (observed.length < 5) continue;
    const valid = (row: typeof result.rows[number]) => {
      const a = row.values[left], b = row.values[right];
      if (check.relation === "on_or_after") return a instanceof Date && b instanceof Date && a.getTime() >= b.getTime();
      if (check.relation === "less_or_equal") return typeof a === "number" && typeof b === "number" && a <= b;
      return a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : a === b;
    };
    if (observed.filter(valid).length / observed.length < 0.9) continue;
    observed.filter(row => !valid(row) && !result.issues.some(item => item.source.row === row.sourceRow && item.column === left && item.kind === "invalid")).forEach(row => result.issues.push({
      id: `consistency:${check.relation}:${left}:${right}:${row.sourceRow}`,
      kind: "invalid", policy: "review", message: "cleaner.issueConsistency",
      source: { sheet: result.candidate.sheet, row: row.sourceRow, column: result.columns[left]!.sourceColumn },
      column: left, value: row.values[left] ?? null, group: `consistency:${left}:${right}`,
    }));
  }
  return { result, plan };
}

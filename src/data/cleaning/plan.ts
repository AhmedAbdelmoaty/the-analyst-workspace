import { z } from "zod";
import { parseSafeDate, parseSafeNumber } from "./engine";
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
  validationRules: z.array(z.string().max(240)).max(10),
  clarifications: z.array(z.string().max(240)).max(5),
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
    validationRules: { type: "array", items: { type: "string" } }, clarifications: { type: "array", items: { type: "string" } },
  },
  required: ["domain", "recordGrain", "selectedTableId", "headerRow", "tableReason", "columnMeanings", "categoryMappings", "missingTreatments", "uniqueness", "validationRules", "clarifications"],
} as const;

function distance(a: string, b: string): number {
  const x = a.toLocaleLowerCase(), y = b.toLocaleLowerCase();
  let previous = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) {
    const current = [i];
    for (let j = 1; j <= y.length; j++) current[j] = Math.min(current[j-1]!+1, previous[j]!+1, previous[j-1]!+(x[i-1] === y[j-1] ? 0 : 1));
    previous = current;
  }
  return previous[y.length]!;
}

export function buildCleaningEvidence(session: CleaningSession, result: CleaningResult, context: string) {
  const sensitive = /salary|wage|income|compensation|medical|health|diagnos|patient|customer|employee|person|email|phone|address|راتب|أجر|دخل|صحة|مريض|عميل|موظف|هاتف|عنوان/i;
  const candidates = session.candidates.slice(0, 8).map(c => ({
    id: c.id, sheet: c.sheet, headerRow: c.headerRow, headerOptions: c.headerOptions, firstDataRow: c.firstDataRow, lastDataRow: c.lastDataRow,
    score: c.score, headers: c.headerRow === null ? [] : c.columns.map(i => String(session.workbook.sheets[c.sheetIndex]?.rows[c.headerRow! - 1]?.[i] ?? "").slice(0, 80)),
    // No raw row previews leave the browser.
  }));
  const columns = result.columns.map(c => ({
    name: c.name, type: c.type, semantic: c.semantic, missing: c.missing, distinct: c.distinct, ambiguous: c.ambiguous,
    leadingZero: c.leadingZero, patterns: c.patterns, ...(!sensitive.test(c.name) ? { numeric: c.numeric } : {}),
    frequencies: ["city", "department"].includes(c.semantic) ? c.frequencies.slice(0, 15) : [],
  }));
  const similarityCandidates = result.columns.filter(c => ["city", "department"].includes(c.semantic)).flatMap(c => {
    const values = c.frequencies.slice(0, 20);
    return values.flatMap((a, i) => values.slice(i+1).filter(b => distance(a.value, b.value) <= 2 && a.value !== b.value).map(b => ({ column: c.name, first: a, second: b })));
  }).slice(0, 30);
  const duplicate = result.issues.filter(x => x.kind === "duplicate").length;
  const safeContext = context.slice(0, 600).replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, "[redacted]").replace(/\+?\d[\d\s().-]{8,}\d/g, "[redacted]");
  const evidence = { context: safeContext, candidates, activeTableId: result.candidate.id,
    rowCount: result.rows.length, columns, similarityCandidates,
    missingPatterns: result.columns.filter(c => c.missing).map(c => ({ column: c.name, count: c.missing })),
    duplicateRowsOrKeys: duplicate, excludedRows: result.exclusions.length,
    verifiedRelationships: result.changes.filter(x => x.method === "verified_quantity_times_unit_price").length ? ["quantity × unit price = total, checked on at least five complete rows"] : [],
    ambiguousDatesOrNumbers: result.issues.filter(x => x.kind === "ambiguous").length,
  };
  return evidence;
}

function autoCategoryAllowed(result: CleaningResult, columnIndex: number, from: string, to: string): boolean {
  const col = result.columns[columnIndex];
  if (!col || !["city", "department"].includes(col.semantic) || col.type !== "category") return false;
  const frequency = (v: string) => result.rows.filter(r => r.values[columnIndex] === v).length;
  if (frequency(from) < 1 || frequency(to) < 2 || frequency(from) > frequency(to)) return false;
  if (from.toLocaleLowerCase() === to.toLocaleLowerCase()) return true;
  if (from.toLocaleLowerCase().includes(to.toLocaleLowerCase()) || to.toLocaleLowerCase().includes(from.toLocaleLowerCase())) return false;
  return distance(from, to) <= (to.length >= 5 ? 2 : 1);
}

export function applyCleaningPlan(base: CleaningResult, raw: unknown, session: CleaningSession): { result: CleaningResult; plan: CleaningPlan } {
  const plan = cleaningPlanSchema.parse(raw);
  if (plan.selectedTableId !== base.candidate.id) throw new Error("INVALID_TABLE_REFERENCE");
  if (plan.headerRow !== base.candidate.headerRow) throw new Error("INVALID_HEADER_REFERENCE");
  if (plan.columnMeanings.some(x => !base.headers.includes(x.column))) throw new Error("INVALID_COLUMN_REFERENCE");
  if (plan.categoryMappings.some(x => !base.headers.includes(x.column)) || plan.missingTreatments.some(x => !base.headers.includes(x.column))) throw new Error("INVALID_COLUMN_REFERENCE");
  const result: CleaningResult = { ...base, rows: base.rows.map(r => ({ ...r, values: [...r.values] })), columns: base.columns.map(c => ({ ...c })), issues: base.issues.map(i => ({ ...i })), changes: [...base.changes], aiStatus: "applied" };
  for (const meaning of plan.columnMeanings) {
    const column = result.headers.indexOf(meaning.column);
    const profile = result.columns[column]!;
    if (/(^|\b)(city|governorate)(\b|$)|مدينة|محافظة/i.test(meaning.meaning) && ["category", "text"].includes(profile.type) && profile.distinct <= Math.max(30, result.rows.length / 2)) { profile.semantic = "city"; profile.type = "category"; }
    if (/(^|\b)(department|dept)(\b|$)|قسم|إدارة/i.test(meaning.meaning) && ["category", "text"].includes(profile.type) && profile.distinct <= Math.max(30, result.rows.length / 2)) { profile.semantic = "department"; profile.type = "category"; }
    if (/identifier|(^|\b)id(\b|$)|معرف|هوية|كود/i.test(meaning.meaning) && profile.type === "identifier") profile.semantic = "identifier";
  }
  for (const mapping of plan.categoryMappings) {
    const column = result.headers.indexOf(mapping.column);
    const automatic = mapping.risk === "low" && autoCategoryAllowed(result, column, mapping.from, mapping.to);
    if (automatic) result.rows.forEach(row => {
      if (row.values[column] !== mapping.from) return;
      const source = { sheet: result.candidate.sheet, row: row.sourceRow, column: result.columns[column]!.sourceColumn };
      result.changes.push({ source, before: mapping.from, after: mapping.to, method: "ai_supported_category", basis: "observed" });
      result.issues.push({ id: `category:${row.sourceRow}:${column}`, kind: "category", policy: "automatic", message: "cleaner.issueCategory", source, column, value: mapping.from, proposed: mapping.to });
      row.values[column] = mapping.to;
    });
    else if (result.rows.some(r => r.values[column] === mapping.from)) {
      const row = result.rows.find(r => r.values[column] === mapping.from)!;
      const review: QualityIssue = { id: `category:${column}:${mapping.from}`, kind: "category", policy: "review", message: "cleaner.issueCategoryReview",
        source: { sheet: result.candidate.sheet, row: row.sourceRow, column: result.columns[column]!.sourceColumn }, column,
        value: mapping.from, proposed: mapping.to, group: `category:${column}:${mapping.from}` };
      result.issues.push(review);
    }
  }
  for (const treatment of plan.missingTreatments) {
    if (treatment.method === "preserve") continue;
    const column = result.headers.indexOf(treatment.column);
    const kind = result.columns[column]!.type;
    const values = result.rows.map(r => r.values[column]).filter((v): v is Exclude<typeof v, null | undefined> => v !== null && v !== undefined && v !== "");
    const numeric = values.filter((v): v is number => typeof v === "number").sort((a,b)=>a-b);
    const sorted = [...values].sort((a,b) => String(a).localeCompare(String(b)));
    const frequency = new Map<string, number>();
    values.forEach(v => frequency.set(String(v), (frequency.get(String(v)) ?? 0)+1));
    const modes = [...frequency].sort((a,b)=>b[1]-a[1]);
    result.issues.filter(i => i.kind === "missing" && i.column === column && i.policy !== "automatic").forEach(i => {
      i.policy = "review"; i.message = "cleaner.issueMissingReview"; i.group = `missing:${column}`;
      i.suggestedMethod = `approved_${treatment.method}`;
      const rowIndex = result.rows.findIndex(r => r.sourceRow === i.source.row);
      if (treatment.method === "mean" && kind === "number" && numeric.length >= 3) i.proposed = numeric.reduce((a,b)=>a+b,0)/numeric.length;
      if (treatment.method === "median" && kind === "number" && numeric.length >= 3) i.proposed = numeric.length % 2 ? numeric[(numeric.length-1)/2]! : (numeric[numeric.length/2-1]! + numeric[numeric.length/2]!)/2;
      if (treatment.method === "mode" && modes.length && (modes.length === 1 || modes[0]![1] > modes[1]![1])) i.proposed = sorted.find(v => String(v) === modes[0]![0]) ?? null;
      if (treatment.method === "fill_down" && rowIndex > 0) { const value = result.rows[rowIndex-1]?.values[column]; if (value != null) i.proposed = value; }
      if (treatment.method === "fill_up" && rowIndex >= 0) { const value = result.rows[rowIndex+1]?.values[column]; if (value != null) i.proposed = value; }
      if (treatment.method === "constant" && treatment.constant.trim()) {
        const parsed = kind === "number" || kind === "percentage" ? parseSafeNumber(treatment.constant) : null;
        const date = kind === "date" ? parseSafeDate(treatment.constant) : null;
        if (parsed?.value !== null && parsed?.value !== undefined && !parsed.ambiguous && !parsed.unit) i.proposed = parsed.value;
        else if (date?.value && !date.ambiguous) i.proposed = date.value;
        else if (["category", "text"].includes(kind)) i.proposed = treatment.constant.trim();
      }
    });
  }
  return { result, plan };
}

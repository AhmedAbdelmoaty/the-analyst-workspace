import { z } from "zod";
import {
  analyzeSheet,
  safeNumber,
  type AnalysisResult,
  type ColumnKind,
  type MeasureSemantics,
} from "./engine";
import type { DataSheet } from "@/data/parse-file";

export const planSchema = z.strictObject({
  domain: z.string().max(100),
  rowGrain: z.string().min(1).max(100),
  measure: z.string().nullable(),
  dimension: z.string().nullable(),
  aggregation: z.enum(["count", "sum", "average"]),
  semantics: z
    .enum(["additive", "nonadditive", "unit_price", "percentage", "ratio", "count"])
    .nullable(),
  derived: z
    .strictObject({
      name: z.string(),
      level: z.enum(["row", "aggregate"]),
      scale: z.enum(["none", "percent"]),
      operation: z.enum(["multiply", "divide", "add", "subtract"]),
      left: z.string(),
      right: z.string(),
    })
    .nullable(),
  indicators: z.array(z.strictObject({
    measure: z.string(),
    aggregation: z.enum(["sum", "average", "count"]),
  })).max(3),
  visualizations: z.array(z.enum(["category", "trend", "distribution", "correlation"])).max(3),
  questions: z.array(z.string().max(180)).max(3),
  clarification: z.string().nullable(),
});
export type AnalyticalPlan = z.infer<typeof planSchema>;
const quantityLabel = /(^|[\s_-])(quantity|qty|كمية)([\s_-]|$)/i;
const unitPriceLabel = /(unit[\s_-]*price|price[\s_-]*per[\s_-]*unit|سعر[\s_-]*الوحدة|سعر[\s_-]*للوحدة)/i;

function safeRowPricePair(profile: AnalysisResult, quantity: string, price: string): boolean {
  return quantityLabel.test(quantity) && unitPriceLabel.test(price) &&
    profile.columns.some((column) => column.dimension) &&
    !profile.quality.findings.includes("summary_rows");
}

/** Conservative local plan when the controlled AI demo is unavailable. */
export function fallbackPlan(profile: AnalysisResult): AnalyticalPlan {
  const numeric = profile.columns.filter((c) => c.kind === "numeric");
  const additive = numeric.find((c) => c.semantics === "additive");
  const quantity = numeric.find((c) => c.semantics === "count" && quantityLabel.test(c.name));
  const unitPrice = numeric.find((c) => c.semantics === "unit_price" && unitPriceLabel.test(c.name));
  const derivedName = quantity && unitPrice ? `${quantity.name} × ${unitPrice.name}` : "";
  const derived = !additive && quantity && unitPrice &&
    safeRowPricePair(profile, quantity.name, unitPrice.name) && derivedName.length <= 60 &&
    !profile.columns.some((c) => c.name === derivedName)
    ? { name: derivedName, level: "row" as const, scale: "none" as const,
        operation: "multiply" as const, left: quantity.name, right: unitPrice.name }
    : null;
  const primary = additive ?? (derived ? null : numeric[0] ?? null);
  const aggregation = additive || derived ? "sum" as const : primary ? "average" as const : "count" as const;
  const dimension = profile.columns.find((c) => c.kind === "categorical")?.name ?? null;
  const indicators = numeric.filter((c) => c.name !== primary?.name).slice(0, 2).map((c) => ({
    measure: c.name, aggregation: c.semantics === "additive" ? "sum" as const : "average" as const,
  }));
  return {
    domain: "General",
    rowGrain: "one source row",
    measure: primary?.name ?? null,
    dimension,
    aggregation,
    semantics: primary?.semantics ?? null,
    derived,
    indicators,
    visualizations: [
      ...(dimension ? ["category" as const] : []),
      ...(profile.columns.some((c) => c.kind === "date") && (aggregation === "sum" || !!primary) ? ["trend" as const] : []),
      ...(primary || derived ? ["distribution" as const] : []),
    ],
    questions: [],
    clarification: null,
  };
}

export const planJsonSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    domain: { type: "string" },
    rowGrain: { type: "string" },
    measure: { type: ["string", "null"] },
    dimension: { type: ["string", "null"] },
    aggregation: { type: "string", enum: ["count", "sum", "average"] },
    semantics: {
      type: ["string", "null"],
      enum: ["additive", "nonadditive", "unit_price", "percentage", "ratio", "count", null],
    },
    derived: {
      anyOf: [
        {
          type: "object",
          additionalProperties: false,
          properties: {
            name: { type: "string" },
            level: { type: "string", enum: ["row", "aggregate"] },
            scale: { type: "string", enum: ["none", "percent"] },
            operation: { type: "string", enum: ["multiply", "divide", "add", "subtract"] },
            left: { type: "string" },
            right: { type: "string" },
          },
          required: ["name", "level", "scale", "operation", "left", "right"],
        },
        { type: "null" },
      ],
    },
    indicators: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          measure: { type: "string" },
          aggregation: { type: "string", enum: ["sum", "average", "count"] },
        },
        required: ["measure", "aggregation"],
      },
    },
    visualizations: {
      type: "array",
      items: { type: "string", enum: ["category", "trend", "distribution", "correlation"] },
    },
    questions: { type: "array", items: { type: "string" } },
    clarification: { type: ["string", "null"] },
  },
  required: [
    "domain",
    "rowGrain",
    "measure",
    "dimension",
    "aggregation",
    "semantics",
    "derived",
    "indicators",
    "visualizations",
    "questions",
    "clarification",
  ],
} as const;

export function validatePlan(raw: unknown, profile: AnalysisResult): AnalyticalPlan {
  const proposed = planSchema.parse(raw);
  const seenIndicators = new Set<string>();
  const plan = {
    ...proposed,
    indicators: proposed.indicators.filter((item) => {
      if (item.measure === proposed.measure || item.measure === proposed.derived?.name || seenIndicators.has(item.measure))
        return false;
      seenIndicators.add(item.measure);
      return true;
    }),
    visualizations: [...new Set(proposed.visualizations)],
  };
  const byName = new Map(profile.columns.map((column) => [column.name, column]));
  if (plan.measure && byName.get(plan.measure)?.kind !== "numeric")
    throw new Error("Unknown measure");
  if (plan.dimension && !["categorical", "date"].includes(byName.get(plan.dimension)?.kind ?? ""))
    throw new Error("Unknown dimension");
  if (plan.aggregation !== "count" && !plan.measure && !plan.derived)
    throw new Error("Measure required");
  if (plan.aggregation === "sum" && plan.semantics !== "additive" && !plan.derived)
    throw new Error("Sum requires additive semantics");
  if (plan.measure && plan.semantics === "additive" && byName.get(plan.measure)?.semantics !== "additive")
    throw new Error("Unconfirmed additive measure");
  if (
    plan.aggregation === "sum" &&
    !plan.derived &&
    plan.measure &&
    byName.get(plan.measure)?.semantics !== "additive"
  )
    throw new Error("Unconfirmed additive measure");
  if (
    plan.measure &&
    plan.semantics === "additive" &&
    profile.columns.find((c) => c.name === plan.measure)?.semantics === "unit_price"
  )
    throw new Error("Unit price cannot be summed");
  if (plan.derived) {
    const { name, left, right, operation, level, scale } = plan.derived;
    if (
      !name ||
      name.length > 60 ||
      byName.has(name) ||
      left === right ||
      byName.get(left)?.kind !== "numeric" ||
      byName.get(right)?.kind !== "numeric"
    )
      throw new Error("Invalid derived columns");
    const leftSemantic = byName.get(left)?.semantics;
    const rightSemantic = byName.get(right)?.semantics;
    const validMultiply =
      operation === "multiply" &&
      ((leftSemantic === "count" && rightSemantic === "unit_price" && safeRowPricePair(profile, left, right)) ||
        (rightSemantic === "count" && leftSemantic === "unit_price" && safeRowPricePair(profile, right, left)));
    const validDivide =
      operation === "divide" && leftSemantic === "additive" && rightSemantic === "count";
    const unit = (name: string) =>
      name.match(/\b(USD|EUR|EGP|GBP|kg|hours)\b/i)?.[1]?.toLowerCase();
    const validSameUnit =
      (operation === "add" || operation === "subtract") &&
      leftSemantic === "additive" &&
      rightSemantic === "additive" &&
      !!unit(left) &&
      unit(left) === unit(right);
    if (level === "row") {
      if (!validMultiply && !validDivide && !validSameUnit)
        throw new Error("Incompatible derived metric");
      if (operation === "divide" && plan.aggregation === "sum")
        throw new Error("Row-level ratios cannot be summed");
      if (scale !== "none") throw new Error("Row-level scaling is unsupported");
    } else {
      const compatibleTotals = [leftSemantic, rightSemantic].every((s) => s === "additive" || s === "count");
      const leftUnit = unit(left), rightUnit = unit(right);
      const sameUnits = !!leftUnit && leftUnit === rightUnit;
      const compatibleRatio = operation === "divide" && compatibleTotals &&
        (leftSemantic === "count" && rightSemantic === "count" ||
          leftSemantic === "additive" && rightSemantic === "count" && scale === "none" ||
          leftSemantic === "additive" && rightSemantic === "additive" && sameUnits);
      const compatibleDifference = (operation === "add" || operation === "subtract") &&
        leftSemantic === "additive" && rightSemantic === "additive" && sameUnits && scale === "none";
      if (!compatibleRatio && !compatibleDifference) throw new Error("Incompatible aggregate metric");
      if (plan.visualizations.length && !plan.measure)
        throw new Error("Aggregate KPI has no validated chart series");
    }
  }
  for (const indicator of plan.indicators) {
    const column = byName.get(indicator.measure);
    if (column?.kind !== "numeric" || (indicator.aggregation === "sum" && column.semantics !== "additive"))
      throw new Error("Unsupported indicator");
  }
  if (plan.visualizations.includes("category") && byName.get(plan.dimension ?? "")?.kind !== "categorical")
    throw new Error("Category visualization needs a dimension");
  if (plan.visualizations.includes("trend") &&
    (!profile.columns.some((c) => c.kind === "date") ||
      (plan.aggregation !== "sum" && plan.aggregation !== "average") ||
      (!plan.measure && !plan.derived)))
    throw new Error("Trend visualization needs dates and a suitable measure");
  if (plan.visualizations.includes("correlation") && profile.columns.filter((c) => c.kind === "numeric").length < 2)
    throw new Error("Correlation visualization needs two numeric columns");
  return plan;
}

export function executePlan(
  sheet: DataSheet,
  plan: AnalyticalPlan,
  profile: AnalysisResult,
  context = "",
  objective = "",
): { sheet: DataSheet; result: AnalysisResult } {
  const validated = validatePlan(plan, profile);
  let target = sheet;
  const semantics: Record<string, MeasureSemantics> = {};
  if (validated.measure && validated.semantics) semantics[validated.measure] = validated.semantics;
  for (const indicator of validated.indicators) {
    const column = profile.columns.find((item) => item.name === indicator.measure);
    if (column?.semantics) semantics[indicator.measure] = column.semantics;
  }
  let measure = validated.measure ?? undefined;
  if (validated.derived?.level === "row") {
    const { name, left, right, operation } = validated.derived;
    const headers = (sheet.rows[0] ?? []).map((value) => String(value ?? "").trim());
    const leftIndex = headers.indexOf(left),
      rightIndex = headers.indexOf(right);
    target = {
      name: sheet.name,
      rows: [
        headers.concat(name),
        ...sheet.rows.slice(1).map((row) => {
          const a = safeNumber(row[leftIndex] ?? null),
            b = safeNumber(row[rightIndex] ?? null);
          if (a === null || b === null || (operation === "divide" && b === 0))
            return [...row, null];
          const value =
            operation === "multiply"
              ? a * b
              : operation === "divide"
                ? a / b
                : operation === "add"
                  ? a + b
                  : a - b;
          return [...row, Number.isFinite(value) && Math.abs(value) <= 1e12 ? value : null];
        }),
      ],
    };
    measure = name;
    semantics[name] =
      operation === "divide"
        ? "ratio"
        : validated.aggregation === "sum"
          ? "additive"
          : "nonadditive";
  }
  const result = analyzeSheet(
    target,
    {},
    {
      semantics,
      ...(measure ? { measure } : {}),
      ...(validated.dimension ? { dimension: validated.dimension } : {}),
      aggregation: validated.aggregation,
      ...(validated.derived?.level === "aggregate" ? { aggregateDerived: {
        ...validated.derived,
        level: "aggregate" as const,
        operation: validated.derived.operation as "divide" | "add" | "subtract",
      } } : {}),
      ...(context ? { context: context.slice(0, 500) } : {}),
      ...(objective ? { objective: objective.slice(0, 500) } : {}),
    },
  );
  return { sheet: target, result };
}

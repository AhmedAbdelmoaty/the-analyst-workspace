import { z } from "zod";
import {
  analyzeSheet,
  safeNumber,
  type AnalysisResult,
  type ColumnKind,
  type MeasureSemantics,
} from "./engine";
import type { DataSheet } from "@/data/parse-file";

export const planSchema = z.object({
  domain: z.string().max(100),
  measure: z.string().nullable(),
  dimension: z.string().nullable(),
  aggregation: z.enum(["count", "sum", "average"]),
  semantics: z
    .enum(["additive", "nonadditive", "unit_price", "percentage", "ratio", "count"])
    .nullable(),
  derived: z
    .object({
      name: z.string(),
      operation: z.enum(["multiply", "divide", "add", "subtract"]),
      left: z.string(),
      right: z.string(),
    })
    .nullable(),
  questions: z.array(z.string().max(180)).max(3),
  clarification: z.string().nullable(),
});
export type AnalyticalPlan = z.infer<typeof planSchema>;

export const planJsonSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    domain: { type: "string" },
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
            operation: { type: "string", enum: ["multiply", "divide", "add", "subtract"] },
            left: { type: "string" },
            right: { type: "string" },
          },
          required: ["name", "operation", "left", "right"],
        },
        { type: "null" },
      ],
    },
    questions: { type: "array", items: { type: "string" } },
    clarification: { type: ["string", "null"] },
  },
  required: [
    "domain",
    "measure",
    "dimension",
    "aggregation",
    "semantics",
    "derived",
    "questions",
    "clarification",
  ],
} as const;

export function validatePlan(raw: unknown, profile: AnalysisResult): AnalyticalPlan {
  const plan = planSchema.parse(raw);
  const byName = new Map(profile.columns.map((column) => [column.name, column]));
  if (plan.measure && byName.get(plan.measure)?.kind !== "numeric")
    throw new Error("Unknown measure");
  if (plan.dimension && !["categorical", "date"].includes(byName.get(plan.dimension)?.kind ?? ""))
    throw new Error("Unknown dimension");
  if (plan.aggregation !== "count" && !plan.measure && !plan.derived)
    throw new Error("Measure required");
  if (plan.aggregation === "sum" && plan.semantics !== "additive" && !plan.derived)
    throw new Error("Sum requires additive semantics");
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
    const { name, left, right, operation } = plan.derived;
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
      ((leftSemantic === "count" && rightSemantic === "unit_price") ||
        (rightSemantic === "count" && leftSemantic === "unit_price"));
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
    if (!validMultiply && !validDivide && !validSameUnit)
      throw new Error("Incompatible derived metric");
    if (operation === "divide" && plan.aggregation === "sum")
      throw new Error("Row-level ratios cannot be summed");
  }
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
  let measure = validated.measure ?? undefined;
  if (validated.derived) {
    const { name, left, right, operation } = validated.derived;
    const headers = sheet.rows[0] ?? [];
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
      ...(context ? { context: context.slice(0, 500) } : {}),
      ...(objective ? { objective: objective.slice(0, 500) } : {}),
    },
  );
  return { sheet: target, result };
}

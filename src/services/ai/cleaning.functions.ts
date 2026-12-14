import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requestCleaningPlan } from "./cleaning.server";
import { AiServiceError } from "./errors";

export const planCleaning = createServerFn({ method: "POST" })
  .inputValidator(z.object({ language: z.enum(["en", "ar"]), evidence: z.record(z.string(), z.unknown()), operationId: z.string().uuid() }))
  .handler(async ({ data }) => {
    try {
      if (JSON.stringify(data.evidence).length > 20_000) throw new Error("EVIDENCE_TOO_LARGE");
      return { ok: true as const, plan: await requestCleaningPlan(data.language, data.evidence, data.operationId) };
    } catch (error) {
      const code = error instanceof AiServiceError ? error.code : error instanceof Error && ["LOCAL_ACCESS_RESTRICTED", "EVIDENCE_TOO_LARGE", "INVALID_PLAN_SELECTION", "AI_BUDGET_EXHAUSTED"].includes(error.message) ? error.message : "plan_invalid";
      console.warn("cleaner_plan_unavailable", data.operationId, code);
      return { ok: false as const, code };
    }
  });

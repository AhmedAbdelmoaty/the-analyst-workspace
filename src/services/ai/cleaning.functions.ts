import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requestCleaningPlan } from "./cleaning.server";
import { AiServiceError } from "./errors";

export const planCleaning = createServerFn({ method: "POST" })
  .inputValidator(z.object({ language: z.enum(["en", "ar"]), evidence: z.record(z.string(), z.unknown()) }))
  .handler(async ({ data }) => {
    if (JSON.stringify(data.evidence).length > 20_000) throw new Error("INVALID_CLEANING_EVIDENCE");
    try {
      return { ok: true as const, plan: await requestCleaningPlan(data.language, data.evidence) };
    } catch (error) {
      const code = error instanceof AiServiceError ? error.code : error instanceof Error && ["AI_DEMO_UNAVAILABLE", "INVALID_PLAN_SELECTION"].includes(error.message) ? error.message : "plan_invalid";
      console.warn("cleaner_plan_unavailable", code);
      return { ok: false as const, code };
    }
  });

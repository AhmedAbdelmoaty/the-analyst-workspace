import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requestCleaningPlan } from "./cleaning.server";

export const planCleaning = createServerFn({ method: "POST" })
  .inputValidator(z.object({ language: z.enum(["en", "ar"]), evidence: z.record(z.string(), z.unknown()) }))
  .handler(async ({ data }) => {
    if (JSON.stringify(data.evidence).length > 20_000) throw new Error("INVALID_CLEANING_EVIDENCE");
    return requestCleaningPlan(data.language, data.evidence);
  });

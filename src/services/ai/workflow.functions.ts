import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requestPlan, requestInterpretation } from "./workflow.server";

const common = { token: z.string().max(128), language: z.enum(["en", "ar"]) };
export const planAnalysis = createServerFn({ method: "POST" })
  .inputValidator(z.object({ ...common, profile: z.record(z.string(), z.unknown()) }))
  .handler(async ({ data }) => {
    if (JSON.stringify(data.profile).length > 12_000) throw new Error("INVALID_PROFILE");
    return requestPlan(data.token, data.language, data.profile);
  });

export const interpretAnalysis = createServerFn({ method: "POST" })
  .inputValidator(z.object({ ...common, evidence: z.record(z.string(), z.unknown()) }))
  .handler(async ({ data }) => {
    if (JSON.stringify(data.evidence).length > 32_768) throw new Error("INVALID_EVIDENCE");
    return requestInterpretation(data.token, data.language, data.evidence);
  });

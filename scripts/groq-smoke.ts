import { GroqInsightProvider } from "../src/services/ai/groq.server";
import { AiServiceError } from "../src/services/ai/errors";

// Local operator-only check. No server route or browser callable proxy is created.
try {
  const provider = new GroqInsightProvider<Record<string, never>, { status: string }>();
  const result = await provider.generateInsights({
    language: "en",
    results: {},
    instructions: 'Connectivity check. Reply with JSON containing only {"status":"ok"}.',
    schemaName: "connection_check",
    jsonSchema: {
      type: "object",
      properties: { status: { type: "string", enum: ["ok"] } },
      required: ["status"],
      additionalProperties: false,
    },
    validate(value) {
      if (
        typeof value !== "object" ||
        value === null ||
        (value as { status?: unknown }).status !== "ok"
      )
        throw new Error("Invalid response");
      return { status: "ok" };
    },
    reasoningEffort: "low",
  });
  if (result.status !== "ok") throw new Error("Invalid response");
  console.log("Groq connection succeeded.");
} catch (error) {
  console.error(
    `Groq connection failed: ${error instanceof AiServiceError ? error.code : "unexpected_error"}`,
  );
  process.exitCode = 1;
}

import { toJSONAsync } from "seroval";

const base = process.argv.find((argument) => argument.startsWith("http://localhost:")) ?? "http://localhost:8081";
const sourceResponse = await fetch(`${base}/src/services/ai/workflow.functions.ts`);
if (!sourceResponse.ok) throw new Error(`Cannot load transformed server functions: ${sourceResponse.status}`);
const source = await sourceResponse.text();
const ids = [...source.matchAll(/createClientRpc\("([^"]+)"\)/g)].map((match) => match[1]);
if (!ids.length) throw new Error("No development server function ID found");
const body = JSON.stringify(await toJSONAsync({ data: {
  token: "invalid", language: "en", profile: {},
} }));
const response = await fetch(`${base}/_serverFn/${ids[0]}`, {
  method: "POST",
  headers: { "content-type": "application/json", "x-tsr-serverFn": "true", origin: base },
  body,
});
const text = await response.text();
console.log(JSON.stringify({ status: response.status, guarded: text.includes("AI_DEMO_UNAVAILABLE"), contentType: response.headers.get("content-type") }));
if (!text.includes("AI_DEMO_UNAVAILABLE")) process.exitCode = 1;

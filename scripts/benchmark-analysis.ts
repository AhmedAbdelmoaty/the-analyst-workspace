import { analyzeSheet } from "../src/analysis/engine";

const headers = ["Revenue USD", "Cost USD", "Region", "Date",
  ...Array.from({ length: 46 }, (_, index) => `Code ${index + 1}`)];
const rows = Array.from({ length: 10_000 }, (_, index) => [
  index % 100, index % 40, index % 2 ? "North" : "South",
  `2026-${String(index % 12 + 1).padStart(2, "0")}-01`,
  ...Array.from({ length: 46 }, (_, column) => `C${column}-${index}`),
]);
const start = performance.now();
const result = analyzeSheet({ name: "Synthetic limit case", rows: [headers, ...rows] }, {}, {
  measure: "Revenue USD", dimension: "Region", aggregation: "sum",
});
const elapsedMs = Math.round(performance.now() - start);
if (result.profile.rowCount !== 10_000 || result.profile.columnCount !== 50)
  throw new Error("Benchmark result shape was incorrect");
console.log(JSON.stringify({ rows: result.profile.rowCount, columns: result.profile.columnCount,
  elapsedMs, evidenceCount: result.evidence.length }));

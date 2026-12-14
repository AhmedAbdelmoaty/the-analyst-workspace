// Local-only diagnostic. Never transmits workbook content or prints cell values.
import readXlsxFile from "read-excel-file/node";
import { createHash } from "node:crypto";
import { findTables } from "../src/data/cleaning/ingest";
import { cleanTable, issueCounts } from "../src/data/cleaning/engine";
import { buildCleaningEvidence } from "../src/data/cleaning/plan";
import { verifyCleaning } from "../src/data/cleaning/tools";
import type { DataWorkbook } from "../src/data/parse-file";

const path = process.argv[2];
if (!path) throw new Error("Usage: bun scripts/cleaner-baseline.ts <local.xlsx>");
const details = process.argv.includes("--details");
const parsed = await readXlsxFile(path);
const workbook: DataWorkbook = { sheets: parsed.map(sheet => ({ name: sheet.sheet, rows: sheet.data })) };
const candidates = findTables(workbook);
const session = { workbook, candidates };
const summaries = candidates.slice(0, 6).map(candidate => {
  const result = cleanTable(workbook, candidate);
  const counts = issueCounts(result);
  const evidence = buildCleaningEvidence(session, result, "");
  const byKind = Object.fromEntries(["missing", "ambiguous", "duplicate", "category", "subtotal", "invalid", "structure"].map(kind => [kind, result.issues.filter(issue => issue.kind === kind).length]));
  const fingerprint = createHash("sha256").update(JSON.stringify({ rows: result.rows, issues: result.issues, exclusions: result.exclusions })).digest("hex").slice(0, 16);
  return { sheet: candidate.sheet, headerRow: candidate.headerRow, firstDataRow: candidate.firstDataRow, lastDataRow: candidate.lastDataRow, score: candidate.score, rows: result.rows.length, columns: result.headers.length, counts, byKind, exclusions: result.exclusions.length, evidenceBytes: JSON.stringify(evidence).length, verification: verifyCleaning(session, result).ok, fingerprint,
    ...(details ? { profiles: result.columns.map(column => ({ name: column.name, type: column.type, semantic: column.semantic, missing: column.missing, distinct: column.distinct, ambiguous: column.ambiguous, patterns: column.patterns })),
      conditional: evidence.conditionalMissingness.filter(item => /date|تاريخ/i.test(item.column) && /status|state|phase|حالة/i.test(item.conditionColumn)).slice(0, 8) } : {}) };
});
console.log(JSON.stringify({ sheets: workbook.sheets.map(sheet => ({ name: sheet.name, rows: sheet.rows.length })), candidateCount: candidates.length, candidates: summaries }));

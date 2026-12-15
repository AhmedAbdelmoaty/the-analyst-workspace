import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import Papa from "papaparse";
import readXlsxFile from "read-excel-file/node";
import { cleanTable, outcomeCounts, prepareRecordReview } from "../src/data/cleaning/engine";
import { findTables } from "../src/data/cleaning/ingest";
import type { Cell } from "../src/data/parse-file";

const fixture = "scripts/fixtures/equipment-inspections.csv";
const input = readFileSync(fixture);
const sourceHash = createHash("sha256").update(input).digest("hex");
const parsed = Papa.parse<Cell[]>(input.toString("utf8"), { skipEmptyLines: true });
const workbook = { sheets: [{ name: "Equipment inspections", rows: parsed.data }] };
const candidate = findTables(workbook)[0]!;
const baseline = prepareRecordReview(cleanTable(workbook, candidate));
const summarize = (rows: Cell[][]) => {
  const matching = (id: string) => rows.filter(row => row[0] === id);
  return {
    typoCorrected: matching("0007")[0]?.[7] === "Optical",
    caseCorrected: matching("0010")[0]?.[7] === "Optical",
    distinctZonePreserved: matching("0008")[0]?.[1] === "North Annex",
    invalidDatePreserved: matching("0009")[0]?.[3] === "31/02/2025",
    requiredBlankPreserved: matching("0010")[0]?.[3] == null || matching("0010")[0]?.[3] === "",
    optionalBlanksPreserved: rows.filter(row => ["Queued", "Waived"].includes(String(row[2]))).every(row => row[3] == null || row[3] === ""),
    ambiguousNumbersPreserved: matching("0010")[0]?.[6] === "1,250" && matching("0011")[0]?.[6] === "2,500",
    sparseSourcePreserved: matching("0022").length === 1,
    conflictingSourcePreserved: matching("0019").length === 2,
    signedNumbersPreserved: matching("0001")[0]?.[6] === -3 && matching("0002")[0]?.[6] === 0 && matching("0009")[0]?.[6] === 99,
    datesAndIdentifiersTyped: matching("0001")[0]?.[3] instanceof Date && matching("0001")[0]?.[0] === "0001",
    exactDuplicateCount: matching("0002").length,
  };
};

const result = { sourceHash, baseline: { ...outcomeCounts(baseline), rows: baseline.rows.length, checks: summarize(baseline.rows.map(row => row.values)) } };
const path = process.argv[2];
if (!path) {
  console.log(JSON.stringify(result));
} else {
  const sheets = await readXlsxFile(path);
  const headers = sheets[0]?.data[0];
  const rows = sheets[0]?.data.slice(1) ?? [];
  console.log(JSON.stringify({ ...result, export: {
    sheets: sheets.length, rows: rows.length, headersMatch: JSON.stringify(headers) === JSON.stringify(baseline.headers),
    checks: summarize(rows), reuploadHeader: findTables({ sheets: sheets.map(sheet => ({ name: sheet.sheet, rows: sheet.data })) })[0]?.headerRow,
  } }));
}

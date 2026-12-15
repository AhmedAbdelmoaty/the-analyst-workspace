// Synthetic, locally generated fixture. Prints aggregate outcomes only.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import Papa from "papaparse";
import readXlsxFile from "read-excel-file/node";
import { findTables } from "../src/data/cleaning/ingest";
import { cleanTable, issueCounts } from "../src/data/cleaning/engine";
import type { DataWorkbook } from "../src/data/parse-file";

const sourcePath = "scripts/fixtures/maintenance-tickets.csv";
const source = readFileSync(sourcePath);
const sourceHash = createHash("sha256").update(source).digest("hex");
const parsed = Papa.parse<string[]>(source.toString("utf8"), { skipEmptyLines: false });
if (parsed.errors.length) throw new Error("Malformed synthetic fixture");
const workbook: DataWorkbook = { sheets: [{ name: "Maintenance tickets", rows: parsed.data }] };
const candidate = findTables(workbook)[0];
if (!candidate) throw new Error("Synthetic table not detected");
const deterministic = cleanTable(workbook, candidate);
const baseline = { rows: deterministic.rows.length, columns: deterministic.headers.length, issues: issueCounts(deterministic), sourcePreserved: sourceHash === createHash("sha256").update(readFileSync(sourcePath)).digest("hex") };
const exportPath = process.argv[2];
if (!exportPath) { console.log(JSON.stringify({ baseline })); process.exit(0); }
const sheets = await readXlsxFile(exportPath);
const exported = sheets[0]?.data ?? [];
const header = exported[0] ?? [];
const index = (name: string) => header.indexOf(name);
const rows = exported.slice(1);
const byId = (id: string) => rows.filter(row => row[index("Ticket Code")] === id);
const iso = (value: unknown) => value instanceof Date ? value.toISOString().slice(0, 10) : value;
const checks = {
  oneBusinessSheet: sheets.length === 1 && sheets[0]?.sheet === "Cleaned data",
  businessHeaders: ["Ticket Code", "Zone", "State", "Closed On", "Hours", "Priority"].every((name, i) => header[i] === name),
  correctRowCount: rows.length === 22,
  removedExactDuplicate: byId("T002").length === 1,
  retainedConflictingDuplicate: byId("T003").length === 2,
  correctedZone: byId("T006")[0]?.[index("Zone")] === "East",
  preservedDistinctZone: byId("T007")[0]?.[index("Zone")] === "New East",
  normalizedCase: byId("T011")[0]?.[index("Priority")] === "High",
  preservedInvalidDate: byId("T010")[0]?.[index("Closed On")] === "31/02/2025",
  preservedGenuineMissing: byId("T011")[0]?.[index("Closed On")] === null,
  preservedExpectedOpenBlank: byId("T012")[0]?.[index("Closed On")] === null,
  preservedIdentifierType: rows.every(row => typeof row[index("Ticket Code")] === "string"),
  preservedNumberType: rows.every(row => typeof row[index("Hours")] === "number"),
  parsedValidDate: iso(byId("T001")[0]?.[index("Closed On")]) === "2025-09-01" && byId("T001")[0]?.[index("Closed On")] instanceof Date,
  sourcePreserved: sourceHash === createHash("sha256").update(readFileSync(sourcePath)).digest("hex"),
};
console.log(JSON.stringify({ baseline, export: { sheets: sheets.length, rows: rows.length, columns: header.length, correct: Object.values(checks).filter(Boolean).length, total: Object.keys(checks).length, checks } }));

import type { Cell, DataWorkbook } from "../parse-file";
import type { ConsistencyConstraint } from "./consistency";

export type CleaningValue = Cell;
export type ColumnType = "identifier" | "number" | "percentage" | "date" | "boolean" | "category" | "text" | "mixed";
export interface SourceRef { sheet: string; row: number; column: number }
export interface TableCandidate {
  id: string;
  sheetIndex: number;
  sheet: string;
  headerRow: number | null;
  firstDataRow: number;
  lastDataRow: number;
  columns: number[];
  score: number;
  preview: string[][];
  warning?: string;
  headerOptions: number[];
}
export interface ColumnProfile {
  name: string;
  sourceColumn: number;
  type: ColumnType;
  semantic: string;
  missing: number;
  distinct: number;
  frequencies: { value: string; count: number }[];
  numeric?: { min: number; max: number; mean: number };
  ambiguous: number;
  leadingZero: boolean;
  patterns: { decimalComma: number; decimalDot: number; separatorAmbiguous: number; negative: number; isoDate: number; localDate: number };
}
export interface QualityIssue {
  id: string;
  kind: "missing" | "incomplete" | "ambiguous" | "duplicate" | "category" | "subtotal" | "invalid" | "structure" | "anomaly";
  policy: "automatic" | "review" | "unresolved";
  message: string;
  source: SourceRef;
  column?: number;
  value?: CleaningValue;
  proposed?: CleaningValue;
  group?: string;
  suggestedMethod?: string;
  reason?: string;
  groupBy?: string;
  kept?: boolean;
  operation?: "exclude";
  relatedRow?: number;
  missingColumns?: number[];
  evidence?: { sample: number; mean?: number; median?: number; mode?: number | null; q1?: number; q3?: number };
}
export interface Change { source: SourceRef; before: CleaningValue; after: CleaningValue; method: string; basis: "observed" | "reconstructed" | "estimated"; issueId?: string }
export interface CleanRow { sourceRow: number; values: CleaningValue[] }
export interface CleaningResult {
  candidate: TableCandidate;
  headers: string[];
  columns: ColumnProfile[];
  rows: CleanRow[];
  issues: QualityIssue[];
  changes: Change[];
  exclusions: { source: SourceRef; reason: string; values: CleaningValue[] }[];
  aiStatus: "not_requested" | "applied" | "unavailable";
  validBlanks?: SourceRef[];
  constraints?: ConsistencyConstraint[];
  planAudit?: { applied: number; proposed: number; preserved: number; rejected: number };
}
export interface CleaningSession { workbook: DataWorkbook; candidates: TableCandidate[] }

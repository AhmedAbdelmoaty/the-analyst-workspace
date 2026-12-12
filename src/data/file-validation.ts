/** Formats the upload step accepts. Add a format here and the UI follows. */
export const SUPPORTED_FORMATS = [
  { extension: "xlsx", label: "XLSX" },
  { extension: "csv", label: "CSV" },
] as const;

export type SupportedExtension = (typeof SUPPORTED_FORMATS)[number]["extension"];

/** Value for the native file input's `accept` attribute. */
export const FILE_INPUT_ACCEPT = SUPPORTED_FORMATS.map((f) => `.${f.extension}`).join(",");

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_ROWS = 10_000;
export const MAX_COLUMNS = 50;

export type FileRejectionReason = "unsupported-format" | "empty-file" | "file-too-large";

export type FileValidationResult =
  { ok: true; extension: SupportedExtension } | { ok: false; reason: FileRejectionReason };

export function getFileExtension(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  if (dot <= 0 || dot === fileName.length - 1) return "";
  return fileName.slice(dot + 1).toLowerCase();
}

export function validateDataFile(file: { name: string; size: number }): FileValidationResult {
  const extension = getFileExtension(file.name);
  const match = SUPPORTED_FORMATS.find((f) => f.extension === extension);
  if (!match) return { ok: false, reason: "unsupported-format" };
  if (file.size === 0) return { ok: false, reason: "empty-file" };
  if (file.size > MAX_FILE_BYTES) return { ok: false, reason: "file-too-large" };
  return { ok: true, extension: match.extension };
}

const SIZE_UNITS = ["byte", "kilobyte", "megabyte", "gigabyte"] as const;

export function formatFileSize(bytes: number, locale: string): string {
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < SIZE_UNITS.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const unit = SIZE_UNITS[unitIndex] ?? "byte";
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit,
    unitDisplay: unitIndex === 0 ? "long" : "short",
    maximumFractionDigits: unitIndex === 0 ? 0 : 1,
  }).format(value);
}

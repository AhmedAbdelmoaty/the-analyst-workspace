import { describe, expect, it } from "vitest";

import { validateDataFile } from "@/data/file-validation";

describe("validateDataFile", () => {
  it("accepts XLSX files", () => {
    expect(validateDataFile({ name: "Sales 2026.XLSX", size: 2048 })).toEqual({
      ok: true,
      extension: "xlsx",
    });
  });

  it("accepts CSV files", () => {
    expect(validateDataFile({ name: "orders.csv", size: 10 })).toEqual({
      ok: true,
      extension: "csv",
    });
  });

  it("rejects other formats", () => {
    for (const name of ["report.pdf", "legacy.xls", "notes.txt", "csv", ".csv"]) {
      expect(validateDataFile({ name, size: 10 })).toEqual({
        ok: false,
        reason: "unsupported-format",
      });
    }
  });

  it("rejects empty files", () => {
    expect(validateDataFile({ name: "empty.csv", size: 0 })).toEqual({
      ok: false,
      reason: "empty-file",
    });
  });
});

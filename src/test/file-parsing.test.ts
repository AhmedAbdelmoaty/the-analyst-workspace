// @vitest-environment node
import { File } from "node:buffer";
import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { parseDataFile } from "@/data/parse-file";
import { validateSheet } from "@/data/sheet-validation";

it("reads a UTF-8 Arabic CSV and reports its blank row", async () => {
  const bytes = await readFile("src/test/fixtures/sales.csv");
  const file = {
    name: "sales.csv",
    size: bytes.length,
    arrayBuffer: async () =>
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  } as unknown as globalThis.File;
  const workbook = await parseDataFile(file);
  const validated = validateSheet(workbook.sheets[0]!);
  expect(validated.headers).toEqual(["الكمية", "سعر الوحدة", "الفئة"]);
  expect(validated.rows).toHaveLength(2);
  expect(validated.blankRows).toBeGreaterThanOrEqual(1);
});

it("reads both sheets of a real XLSX workbook", async () => {
  const bytes = await readFile("src/test/fixtures/two-sheets.xlsx");
  const file = new File([new Uint8Array(bytes)], "two-sheets.xlsx", {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const workbook = await parseDataFile(file as unknown as globalThis.File);
  expect(workbook.sheets.map((sheet) => sheet.name)).toEqual(["Sales", "HR"]);
  expect(validateSheet(workbook.sheets[0]!).rows[1]).toEqual([3, 7]);
  expect(validateSheet(workbook.sheets[1]!).rows[0]).toEqual(["Ops", 4]);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { ImportFileError } from "../domain/import-parser.ts";
import { readUploadedFile } from "./import-file.ts";

const maxUpload = 2 * 1024 * 1024;

/** Swaps the sheet of a real Excel file for hostile content. */
async function hostileFile(sheetContent: string, extra?: Buffer): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet("A").addRow(["Date"]);
  const zip = await JSZip.loadAsync(await workbook.xlsx.writeBuffer());
  const namespace = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  zip.file("xl/worksheets/sheet1.xml", `<worksheet xmlns="${namespace}">${sheetContent}</worksheet>`);
  if (extra) zip.file("xl/media/image1.png", extra);
  const file = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 9 },
  });
  assert.ok(file.length < maxUpload, `the test file must fit the upload limit, has ${file.length}`);
  return file;
}

const goodCsv = Buffer.from("Date,Vendor,Amount,Category\n2026-01-02,Shop,5.00,Office\n");
const rows = (count: number, cells: (row: number) => string) =>
  `<sheetData>${Array.from({ length: count }, (_, i) => `<row r="${i + 1}">${cells(i + 1)}</row>`).join("")}</sheetData>`;

const attacks: [string, () => Promise<Buffer>][] = [
  ["very many rows", () => hostileFile(rows(130_000, (r) => `<c r="A${r}"><v>1</v></c><c r="B${r}"><v>1</v></c>`))],
  ["cells in the last column", () => hostileFile(rows(60_000, (r) => `<c r="XFD${r}"><v>1</v></c>`))],
  ["one merged area over the whole sheet", () =>
    hostileFile(`${rows(1, () => "")}<mergeCells count="1"><mergeCell ref="A1:XFD1048576"/></mergeCells>`)],
  ["60 MB of zeros", () => hostileFile(rows(1, () => ""), Buffer.alloc(60 * 1024 * 1024))],
];

// How much memory a file needs differs between computers. A file that just fits is
// read and then refused for its content, which is safe too.
function refusedAfterReading(error: unknown) {
  assert.ok(error instanceof ImportFileError);
  assert.doesNotMatch(error.message, /could not be read/);
  return true;
}

for (const [name, build] of attacks) {
  test(`the server survives a file with ${name}`, async () => {
    const file = await build();
    await assert.rejects(readUploadedFile(file, "xlsx"), refusedAfterReading);
    assert.equal((await readUploadedFile(goodCsv, "csv")).length, 1);
  });
}

test("the server keeps answering while a file is read", async () => {
  const file = await hostileFile(rows(130_000, (r) => `<c r="A${r}"><v>1</v></c><c r="B${r}"><v>1</v></c>`));
  let longestPause = 0;
  let last = performance.now();
  const timer = setInterval(() => {
    longestPause = Math.max(longestPause, performance.now() - last);
    last = performance.now();
  }, 10);
  await assert.rejects(readUploadedFile(file, "xlsx"), refusedAfterReading);
  clearInterval(timer);
  assert.ok(longestPause < 500, `blocked for ${Math.round(longestPause)} ms`);
});

test("an ordinary full-size file still works", async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Expenses");
  sheet.addRow(["Date", "Vendor", "Amount", "Category", "Description"]).font = { bold: true };
  for (let i = 1; i <= 500; i += 1) {
    const row = sheet.addRow([new Date("2026-03-05"), `Shop ${i}`, i + 0.5, "Office", "x".repeat(500)]);
    row.getCell(3).numFmt = "$#,##0.00";
    row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEEEEEE" } };
  }
  const read = await readUploadedFile(Buffer.from(await workbook.xlsx.writeBuffer()), "xlsx");
  assert.equal(read.length, 500);
  assert.deepEqual([read[499]?.date, read[499]?.amount], ["2026-03-05", "500.50"]);
});

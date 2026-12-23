import assert from "node:assert/strict";
import { describe, test } from "node:test";
import ExcelJS from "exceljs";
import { checkImportRows, ImportFileError, MAX_IMPORT_ROWS, readImportFile } from "./import-parser.ts";
import type { ImportContext, RawRow } from "./import-parser.ts";

const HEADER = "Date,Vendor,Amount,Category,Description";

const context: ImportContext = {
  categories: [
    { id: "c1", name: "Travel" },
    { id: "c2", name: "Office Supplies" },
  ],
  existing: [{ date: "2026-03-01", vendor: "Acme  Corp", amountCents: 1250 }],
  today: "2026-12-23",
};

const readCsv = (text: string) => readImportFile(Buffer.from(text, "utf8"), "csv");

async function readSheet(rows: unknown[][], prepare?: (sheet: ExcelJS.Worksheet) => void): Promise<RawRow[]> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Expenses");
  rows.forEach((row, index) => {
    sheet.getRow(index + 1).values = row as ExcelJS.CellValue[];
  });
  prepare?.(sheet);
  return readImportFile(Buffer.from(await workbook.xlsx.writeBuffer()), "xlsx");
}

const XLSX_HEADER = ["Date", "Vendor", "Amount", "Category", "Description"];

function rawRow(overrides: Partial<RawRow> = {}): RawRow {
  return { line: 2, date: "2026-03-05", vendor: "Shop", amount: "10", category: "Travel", description: "", ...overrides };
}

function check(overrides: Partial<RawRow>) {
  const [row] = checkImportRows([rawRow(overrides)], context);
  assert.ok(row);
  return row;
}

function fileError(message: RegExp) {
  return (error: unknown) => error instanceof ImportFileError && message.test(error.message);
}

describe("header", () => {
  test("any order, any case, trimmed, unknown columns ignored, description optional", async () => {
    const rows = await readCsv(" CATEGORY ,Notes,amount,VENDOR,date,Notes\nTravel,x,5,Shop,2026-01-02,y");
    assert.deepEqual(rows, [
      { line: 2, date: "2026-01-02", vendor: "Shop", amount: "5", category: "Travel", description: "" },
    ]);
  });

  test("names every missing column", async () => {
    await assert.rejects(readCsv("Date,Vendor\n1,2"), fileError(/^Missing required columns: Amount, Category$/));
    await assert.rejects(readSheet([["Vendor"], ["x"]]), fileError(/Date, Amount, Category/));
  });

  test("rejects a repeated column", async () => {
    await assert.rejects(readCsv(`${HEADER},date\n1,2,3,4,5,6`), fileError(/^Column appears twice: Date$/));
  });
});

describe("csv", () => {
  test("BOM and semicolon delimiter", async () => {
    const rows = await readCsv("\uFEFFDate;Vendor;Amount;Category\r\n2026-01-02;Shop, Inc;1,50;Travel\r\n");
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.date, "2026-01-02");
    assert.equal(rows[0]?.vendor, "Shop, Inc");
    assert.equal(rows[0]?.amount, "1,50");
  });

  test("quoted fields with newlines, delimiters and quotes", async () => {
    const rows = await readCsv(`${HEADER}\n2026-01-02,"A, ""B""",5,Travel,"one\ntwo"\n2026-01-03,C,6,Travel,`);
    assert.equal(rows[0]?.vendor, 'A, "B"');
    assert.equal(rows[0]?.description, "one\ntwo");
    assert.deepEqual(rows.map((row) => row.line), [2, 3]);
  });

  test("empty rows are skipped but counted", async () => {
    const rows = await readCsv(`${HEADER}\n\n2026-01-02,A,5,Travel\n,,,,\n   \n2026-01-03,B,6,Travel\n`);
    assert.deepEqual(rows.map((row) => row.line), [3, 6]);
  });

  test("short rows are padded, trailing empty cells ignored", async () => {
    const rows = await readCsv(`${HEADER}\n2026-01-02,A\n2026-01-02,A,5,Travel,d,,`);
    assert.equal(rows[0]?.amount, "");
    assert.equal(rows[1]?.description, "d");
  });

  test("extra values are not silently dropped", async () => {
    await assert.rejects(readCsv("Date,Vendor,Category,Amount\n2026-01-02,A,Travel,12,50"), fileError(/^Row 2 has more/));
  });

  test("malformed or non UTF-8 files", async () => {
    await assert.rejects(readCsv(`${HEADER}\n2026-01-02,"A,5,Travel`), fileError(/malformed/));
    await assert.rejects(readCsv(`${HEADER}\n2026-01-02,"A"b,5,Travel`), fileError(/malformed/));
    await assert.rejects(readImportFile(Buffer.from([0x44, 0xff, 0xfe]), "csv"), fileError(/UTF-8/));
  });

  test("empty file and header only", async () => {
    await assert.rejects(readCsv(""), fileError(/empty/));
    await assert.rejects(readCsv(`${HEADER}\n,,,,\n`), fileError(/no data rows/));
  });

  test("row limit", async () => {
    const line = "2026-01-02,A,5,Travel\n";
    const rows = await readCsv(`${HEADER}\n${line.repeat(MAX_IMPORT_ROWS)}\n\n`);
    assert.equal(rows.length, MAX_IMPORT_ROWS);
    await assert.rejects(readCsv(`${HEADER}\n${line.repeat(MAX_IMPORT_ROWS + 1)}`), fileError(/limit is 500/));
  });
});

describe("xlsx", () => {
  test("strings, numbers and dates, with real row numbers", async () => {
    const rows = await readSheet([
      XLSX_HEADER,
      [],
      [new Date(Date.UTC(2026, 0, 2)), "Shop", 12.5, "Travel", "note"],
      ["", "", "", "", ""],
      ["03.01.2026", 123, "1 000,00", "Travel"],
    ]);
    assert.deepEqual(rows, [
      { line: 3, date: "2026-01-02", vendor: "Shop", amount: "12.50", category: "Travel", description: "note" },
      { line: 5, date: "03.01.2026", vendor: "123", amount: "1 000,00", category: "Travel", description: "" },
    ]);
  });

  test("float noise is removed but real decimals are kept", async () => {
    const amounts = [0.1 + 0.2, 1234, 1.1 * 3, 1.234, 1.005, 0, -5];
    const rows = await readSheet([XLSX_HEADER, ...amounts.map((amount) => ["2026-01-02", "A", amount, "Travel"])]);
    assert.deepEqual(
      rows.map((row) => row.amount),
      ["0.30", "1234.00", "3.30", "1.234", "1.005", "0.00", "-5.00"],
    );
  });

  test("formulas use their result, including falsy and date results", async () => {
    const rows = await readSheet(
      [XLSX_HEADER, ["", "", "", "Travel", ""]],
      (sheet) => {
        sheet.getCell("A2").value = { formula: "DATE(2026,1,2)", result: new Date(Date.UTC(2026, 0, 2)) };
        sheet.getCell("A2").numFmt = "yyyy-mm-dd";
        sheet.getCell("B2").value = { formula: '"Sh"&"op"', result: "Shop" };
        sheet.getCell("C2").value = { formula: "1-1", result: 0 };
      },
    );
    assert.equal(rows[0]?.date, "2026-01-02");
    assert.equal(rows[0]?.vendor, "Shop");
    assert.equal(rows[0]?.amount, "0.00");
  });

  test("rich text, hyperlinks, errors and null", async () => {
    const rows = await readSheet([
      [{ richText: [{ text: "Da" }, { font: { bold: true }, text: "te" }] }, "Vendor", "Amount", "Category", "Description"],
      [
        { error: "#N/A" },
        { richText: [{ text: "Ac" }, { text: "me" }] },
        null,
        { text: "Travel", hyperlink: "https://example.com" },
        { formula: "1/0", result: { error: "#DIV/0!" } },
      ],
    ]);
    assert.deepEqual(rows, [{ line: 2, date: "", vendor: "Acme", amount: "", category: "Travel", description: "" }]);
  });

  test("only the first worksheet is read", async () => {
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet("One").addRows([XLSX_HEADER, ["2026-01-02", "First", 1, "Travel"]]);
    workbook.addWorksheet("Two").addRows([XLSX_HEADER, ["2026-01-02", "Second", 1, "Travel"]]);
    const rows = await readImportFile(Buffer.from(await workbook.xlsx.writeBuffer()), "xlsx");
    assert.deepEqual(rows.map((row) => row.vendor), ["First"]);
  });

  test("unreadable, sheetless, empty and too large files", async () => {
    await assert.rejects(readImportFile(Buffer.from("not a zip"), "xlsx"), fileError(/could not be read/));
    const sheetless = Buffer.from(await new ExcelJS.Workbook().xlsx.writeBuffer());
    await assert.rejects(readImportFile(sheetless, "xlsx"), ImportFileError);
    await assert.rejects(readSheet([]), fileError(/empty/));
    await assert.rejects(readSheet([XLSX_HEADER]), fileError(/no data rows/));
    const row = ["2026-01-02", "A", 5, "Travel"];
    await assert.rejects(readSheet([XLSX_HEADER, ...Array(MAX_IMPORT_ROWS + 1).fill(row)]), fileError(/limit is 500/));
  });
});

describe("dates", () => {
  test("accepted formats", () => {
    for (const date of ["2026-03-05", "05.03.2026", "05/03/2026", "5.3.2026"]) {
      assert.equal(check({ date }).date, "2026-03-05");
    }
    assert.equal(check({ date: "2024-02-29" }).date, "2024-02-29");
    assert.equal(check({ date: "2000-01-01" }).date, "2000-01-01");
    assert.equal(check({ date: context.today }).date, context.today);
  });

  test("rejected values", () => {
    const cases: [string, string][] = [
      ["", "Date is required"],
      ["2026-02-30", "Invalid date: 2026-02-30"],
      ["2026-13-01", "Invalid date: 2026-13-01"],
      ["05.03/2026", "Invalid date: 05.03/2026"],
      ["32.3.2026", "Invalid date: 32.3.2026"],
      ["March 5", "Invalid date: March 5"],
      ["1999-12-31", "Date is before 2000: 1999-12-31"],
      ["2026-12-24", "Date is in the future: 2026-12-24"],
    ];
    for (const [date, error] of cases) {
      const row = check({ date });
      assert.equal(row.date, null);
      assert.deepEqual(row.errors, [error]);
    }
  });
});

describe("amounts", () => {
  test("accepted values", () => {
    const cases: [string, number][] = [
      ["1234", 123400],
      ["1234.5", 123450],
      ["1234,56", 123456],
      ["1,234.56", 123456],
      ["1.234,56", 123456],
      ["1 234,56", 123456],
      ["1\u00a0234\u00a0567.8", 123456780],
      ["1\u202f234", 123400],
      ["1.234.567,89", 123456789],
      ["$10", 1000],
      ["€ 10,50", 1050],
      ["10.50 €", 1050],
      ["10$", 1000],
      ["0.01", 1],
    ];
    for (const [amount, cents] of cases) {
      const row = check({ amount });
      assert.deepEqual([amount, row.amountCents, row.errors], [amount, cents, []]);
    }
  });

  test("rejected values with specific messages", () => {
    const cases: [string, RegExp][] = [
      ["", /^Amount is required$/],
      ["1,234", /^Amount is ambiguous: 1,234$/],
      ["1.234", /^Amount is ambiguous: 1\.234$/],
      ["$1234,567", /^Amount is ambiguous/],
      ["1.2345", /^Amount has more than 2 decimals/],
      ["1,234.567", /^Amount has more than 2 decimals/],
      ["0", /^Amount must be greater than 0/],
      ["-5", /^Amount must be greater than 0/],
      ["-$5.00", /^Amount must be greater than 0/],
      ["12345678901", /^Amount is too large/],
      ["abc", /^Invalid amount: abc$/],
      ["$5€", /^Invalid amount/],
      ["12 34", /^Invalid amount/],
      ["12,34.56", /^Invalid amount/],
      ["1,234,567", /^Invalid amount/],
      ["1 234.567,00", /^Invalid amount/],
      ["1,234.5.6", /^Invalid amount/],
      ["5.", /^Invalid amount/],
      [".5", /^Invalid amount/],
      ["1e3", /^Invalid amount/],
    ];
    for (const [amount, message] of cases) {
      const row = check({ amount });
      assert.equal(row.amountCents, null, amount);
      assert.equal(row.errors.length, 1, amount);
      assert.match(row.errors[0] ?? "", message);
    }
  });
});

describe("other fields", () => {
  test("vendor and description limits", () => {
    assert.deepEqual(check({ vendor: "  " }).errors, ["Vendor is required"]);
    assert.deepEqual(check({ vendor: "v".repeat(200), description: "d".repeat(1000) }).errors, []);
    assert.deepEqual(check({ vendor: "v".repeat(201), description: "d".repeat(1001) }).errors, [
      "Vendor is longer than 200 characters",
      "Description is longer than 1000 characters",
    ]);
  });

  test("category is matched by name, ignoring case and outer spaces", () => {
    const row = check({ category: "  office supplies " });
    assert.equal(row.categoryId, "c2");
    assert.equal(row.categoryName, "Office Supplies");
    const unknown = check({ category: "Food" });
    assert.equal(unknown.categoryId, null);
    assert.equal(unknown.categoryName, "Food");
    assert.deepEqual(unknown.errors, ["Unknown category: Food"]);
    assert.deepEqual(check({ category: "" }).errors, ["Category is required"]);
  });

  test("all errors of a row are collected", () => {
    const row = check({ date: "x", vendor: "", amount: "y", category: "z" });
    assert.deepEqual(row.errors, ["Invalid date: x", "Vendor is required", "Invalid amount: y", "Unknown category: z"]);
  });
});

describe("duplicates", () => {
  const duplicates = (rows: Partial<RawRow>[]) =>
    checkImportRows(rows.map((row) => rawRow(row)), context).map((row) => row.duplicate);

  test("against the database, ignoring case and spacing", () => {
    const saved = { date: "01.03.2026", vendor: " acme \t CORP ", amount: "12,50" };
    assert.deepEqual(duplicates([saved, saved]), ["database", "database"]);
  });

  test("within the file, marking the second and later rows", () => {
    assert.deepEqual(duplicates([{ vendor: "A  B" }, { vendor: "a b", amount: "10.00" }, { vendor: "A B" }]), [
      null,
      "file",
      "file",
    ]);
  });

  test("different date, vendor or amount is not a duplicate", () => {
    assert.deepEqual(duplicates([{}, { date: "2026-03-06" }, { vendor: "Other" }, { amount: "11" }]), [
      null,
      null,
      null,
      null,
    ]);
  });

  test("rows without a valid date and amount are never duplicates", () => {
    assert.deepEqual(duplicates([{ date: "bad" }, { date: "bad" }, { amount: "bad" }, { amount: "bad" }]), [
      null,
      null,
      null,
      null,
    ]);
  });
});

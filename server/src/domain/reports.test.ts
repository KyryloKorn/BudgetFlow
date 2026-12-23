import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { inflateSync } from "node:zlib";
import ExcelJS from "exceljs";
import { buildExpensesWorkbook, buildSummaryPdf } from "./reports.ts";
import type { ReportExpense, SummaryBudget, SummaryReport } from "./reports.ts";

function expense(overrides: Partial<ReportExpense> = {}): ReportExpense {
  return {
    date: "2026-03-05",
    department: "Marketing",
    category: "Software",
    vendor: "Acme",
    description: "Licences",
    amountCents: 123450,
    status: "approved",
    author: "Anna",
    decidedBy: "Boris",
    rejectionReason: null,
    ...overrides,
  };
}

function budget(overrides: Partial<SummaryBudget> = {}): SummaryBudget {
  return {
    department: "Marketing",
    category: null,
    month: null,
    amountCents: 100000,
    spentCents: 50000,
    pendingCents: 0,
    percent: 50,
    level: "ok",
    ...overrides,
  };
}

function report(overrides: Partial<SummaryReport> = {}): SummaryReport {
  return {
    year: 2026,
    scope: "All departments",
    generatedOn: "2026-12-23",
    spentCents: 123450,
    pendingCents: -500,
    budgetCents: 5000000,
    byDepartment: [{ name: "Marketing", cents: 123450 }],
    byCategory: [{ name: "Software", cents: 123450 }],
    byMonth: Array.from({ length: 12 }, (_, index) => ({ month: index + 1, cents: index === 2 ? 123450 : 0 })),
    budgets: [],
    ...overrides,
  };
}

async function readSheet(expenses: ReportExpense[]): Promise<ExcelJS.Worksheet> {
  const buffer = await buildExpensesWorkbook(expenses);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  assert.equal(workbook.worksheets.length, 1);
  const sheet = workbook.getWorksheet("Expenses");
  assert.ok(sheet);
  return sheet;
}

function decodeWinAnsi(bytes: Buffer): string {
  return bytes.toString("latin1").replaceAll("\x85", "…").replaceAll("\x8a", "Š");
}

function pageTexts(pdf: Buffer): string[][] {
  const raw = pdf.toString("latin1");
  const streams = [...raw.matchAll(/stream\n([\s\S]*?)\nendstream/g)];
  return streams.map((stream) => {
    const content = inflateSync(Buffer.from(stream[1] ?? "", "latin1")).toString("latin1");
    return [...content.matchAll(/\[([^\]]*)\] TJ/g)].map((operator) => {
      const hex = [...(operator[1] ?? "").matchAll(/<([0-9a-f]*)>/g)].map((part) => part[1]).join("");
      return decodeWinAnsi(Buffer.from(hex, "hex"));
    });
  });
}

function pageCount(pdf: Buffer): number {
  return pdf.toString("latin1").match(/\/Type \/Page\b/g)?.length ?? 0;
}

describe("buildExpensesWorkbook", () => {
  test("writes a bold, frozen, filterable header", async () => {
    const sheet = await readSheet([expense(), expense()]);
    assert.deepEqual((sheet.getRow(1).values as string[]).slice(1), [
      "Date", "Department", "Category", "Vendor", "Description",
      "Amount", "Status", "Author", "Decided by", "Rejection reason",
    ]);
    assert.equal(sheet.getCell("A1").font.bold, true);
    assert.equal(sheet.getCell("J1").font.bold, true);
    assert.equal(sheet.views[0]?.state, "frozen");
    assert.equal((sheet.views[0] as { ySplit?: number }).ySplit, 1);
    assert.equal(sheet.autoFilter, "A1:J3");
    assert.ok((sheet.getColumn(5).width ?? 0) > 30);
  });

  test("stores dates and amounts as real values with formats", async () => {
    const sheet = await readSheet([expense()]);
    const date = sheet.getCell("A2");
    assert.equal(date.type, ExcelJS.ValueType.Date);
    assert.equal((date.value as Date).toISOString(), "2026-03-05T00:00:00.000Z");
    assert.equal(date.numFmt, "yyyy-mm-dd");
    const amount = sheet.getCell("F2");
    assert.equal(amount.type, ExcelJS.ValueType.Number);
    assert.equal(amount.value, 1234.5);
    assert.equal(amount.numFmt, "#,##0.00");
    assert.equal(sheet.getCell("G2").value, "approved");
    assert.equal(sheet.getCell("I2").value, "Boris");
    assert.equal(sheet.getCell("J2").value, null);
  });

  test("ends with a bold total that has a formula and a cached result", async () => {
    const sheet = await readSheet([expense({ amountCents: 10 }), expense({ amountCents: 20 })]);
    assert.equal(sheet.rowCount, 4);
    assert.equal(sheet.getCell("A4").value, "Total");
    assert.deepEqual(sheet.getCell("F4").value, { formula: "SUM(F2:F3)", result: 0.3 });
    assert.equal(sheet.getCell("F4").numFmt, "#,##0.00");
    assert.equal(sheet.getCell("F4").font.bold, true);
  });

  test("gives a header-only file for an empty list", async () => {
    const sheet = await readSheet([]);
    assert.equal(sheet.rowCount, 1);
    assert.equal(sheet.getCell("A1").value, "Date");
    assert.equal(sheet.autoFilter, "A1:J1");
  });

  test("keeps formula-like user text as plain text", async () => {
    const texts = ['=HYPERLINK("http://x","y")', "+1+1", "-2+3", "@SUM(A1)"];
    const sheet = await readSheet(
      texts.map((text) => expense({ vendor: text, description: text, author: text, rejectionReason: text })),
    );
    texts.forEach((text, index) => {
      for (const column of ["D", "E", "H", "J"]) {
        const cell = sheet.getCell(`${column}${index + 2}`);
        assert.equal(cell.type, ExcelJS.ValueType.String);
        assert.equal(cell.value, text);
        assert.equal(cell.formula, undefined);
      }
    });
  });

  test("stays readable with control characters and broken surrogates", async () => {
    const sheet = await readSheet([expense({ vendor: "A\u0000B\u0008C", description: "x\ud800y" })]);
    assert.equal(sheet.getCell("F2").value, 1234.5);
  });
});

describe("buildSummaryPdf", () => {
  const budgets = (count: number) =>
    Array.from({ length: count }, (_, index) => budget({ department: `Department ${index + 1}` }));

  for (const [count, pages] of [[0, 1], [5, 1], [120, 4]] as const) {
    test(`makes ${pages} page(s) with numbered footers for ${count} budgets`, async () => {
      const pdf = await buildSummaryPdf(report({ budgets: budgets(count) }));
      assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
      assert.equal(pageCount(pdf), pages);
      const texts = pageTexts(pdf);
      assert.equal(texts.length, pages);
      texts.forEach((page, index) => assert.ok(page.includes(`Page ${index + 1} of ${pages}`)));
    });
  }

  test("repeats the table header and keeps every row exactly once", async () => {
    const texts = pageTexts(await buildSummaryPdf(report({ budgets: budgets(120) })));
    for (const page of texts.slice(1)) assert.ok(page.includes("Used %") && page.includes("State"));
    const names = texts.flat().filter((text) => /^Department \d+$/.test(text));
    assert.deepEqual(names, budgets(120).map((entry) => entry.department));
  });

  test("shows headings, figures and money", async () => {
    const [page] = pageTexts(await buildSummaryPdf(report()));
    for (const text of [
      "Budget summary 2026", "All departments", "Generated 2026-12-23", "Approved spend",
      "Waiting for approval", "Yearly budget", "$1,234.50", "-$5.00", "$50,000.00", "Mar", "Dec",
    ]) {
      assert.ok(page?.includes(text), text);
    }
  });

  test("names the state, category and period of each budget", async () => {
    const [page] = pageTexts(
      await buildSummaryPdf(
        report({
          budgets: [
            budget(),
            budget({ month: 9, level: "warning", percent: 99.6 }),
            budget({ level: "limit", spentCents: 100000, percent: 100 }),
            budget({ level: "limit", spentCents: 100001, percent: null }),
          ],
        }),
      ),
    );
    for (const text of ["OK", "Near limit", "Limit reached", "Over limit", "All", "Full year", "September", "99%", "-"]) {
      assert.ok(page?.includes(text), text);
    }
  });

  test("says there is no data for empty lists", async () => {
    const byMonth = Array.from({ length: 12 }, (_, index) => ({ month: index + 1, cents: 0 }));
    const [page] = pageTexts(await buildSummaryPdf(report({ byDepartment: [], byCategory: [], byMonth })));
    assert.equal(page?.filter((text) => text === "No data yet").length, 4);
  });

  test("replaces unprintable characters and cuts long names", async () => {
    const names = ["Čeněk Řehoř", "Отдел продаж", "Party 🎉", "Zoë Šárka", "line\nbreak\ttab", "W".repeat(400), ""];
    const [first] = pageTexts(
      await buildSummaryPdf(
        report({
          scope: "Маркетинг".repeat(40),
          byDepartment: names.map((name) => ({ name, cents: 1 })),
          budgets: [budget({ department: "W".repeat(400), category: "Ě".repeat(400) })],
        }),
      ),
    );
    for (const text of ["Cenek Rehor", "????? ??????", "Party ?", "Zoë Šárka", "line break tab"]) {
      assert.ok(first?.includes(text), text);
    }
    assert.ok(first?.some((text) => /^W+…$/.test(text)));
    assert.ok(first?.some((text) => /^E+…$/.test(text)));
  });
});

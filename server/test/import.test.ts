import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import ExcelJS from "exceljs";
import { startTestApp, type TestApp } from "./test-app.ts";

let app: TestApp;
before(async () => {
  app = await startTestApp();
});
after(() => app.close());

const upload = (content: string | ArrayBuffer, name = "expenses.csv") => {
  const form = new FormData();
  form.set("file", new Blob([content]), name);
  return app.manager.post("/import/preview", form);
};
const toRow = (row: any) => ({
  categoryId: row.categoryId,
  vendor: row.vendor,
  description: row.description,
  amountCents: row.amountCents,
  expenseDate: row.date,
});

test("a file is previewed, imported and then recognised as a duplicate", async () => {
  const csv = "Date;Vendor;Amount;Category;Description\n5.3.2026;Café Praha;1 234,50;software;Tea\n2026-03-06;X;abc;Nope;\n";
  const preview = await upload(csv);
  assert.equal(preview.status, 200);
  const [good, bad] = preview.body;
  assert.deepEqual([good.date, good.amountCents, good.errors, good.duplicate], ["2026-03-05", 123450, [], null]);
  assert.equal(bad.errors.length, 2);
  assert.equal(await app.db.expense.count(), 0);

  const saved = await app.manager.post("/import", { submit: true, rows: [toRow(good)] });
  assert.deepEqual([saved.status, saved.body.count], [201, 1]);
  const [expense] = (await app.finance.get("/expenses")).body.items;
  assert.deepEqual([expense.vendor, expense.status, expense.departmentName], ["Café Praha", "submitted", "IT"]);
  assert.equal((await upload(csv)).body[0].duplicate, "database");
});

test("an Excel file works too", async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Any name");
  sheet.addRow(["Vendor", "Date", "Category", "Amount"]);
  sheet.addRow(["Train", new Date("2026-04-01T00:00:00Z"), "Travel", 19.9]);
  const preview = await upload((await workbook.xlsx.writeBuffer()) as ArrayBuffer, "Expenses.XLSX");
  assert.deepEqual([preview.body[0].date, preview.body[0].amountCents], ["2026-04-01", 1990]);
});

test("one wrong row stops the whole import", async () => {
  const before = await app.db.expense.count();
  const row = toRow((await upload("Date,Vendor,Amount,Category\n2026-01-01,A,5,Travel")).body[0]);
  const wrong = { ...row, amountCents: -5 };
  assert.equal((await app.manager.post("/import", { submit: false, rows: [row, wrong] })).status, 400);
  const unknown = { ...row, categoryId: "00000000-0000-4000-8000-000000000000" };
  assert.equal((await app.manager.post("/import", { submit: false, rows: [row, unknown] })).status, 409);
  assert.equal((await app.manager.post("/import", { submit: false, rows: [] })).status, 400);
  assert.equal(await app.db.expense.count(), before);
});

test("wrong files and wrong people are refused", async () => {
  assert.equal((await upload("x", "notes.txt")).status, 400);
  assert.equal((await upload("not a zip", "broken.xlsx")).status, 400);
  assert.match((await upload("Date,Vendor\n1,2")).body.error, /Amount, Category/);
  assert.equal((await app.finance.post("/import", { submit: false, rows: [] })).status, 403);
  assert.equal((await app.finance.post("/import/preview", new FormData())).status, 403);
});

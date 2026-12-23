import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import ExcelJS from "exceljs";
import { seedDemo } from "../scripts/seed-demo.ts";
import { startTestApp, type Person, type TestApp } from "./test-app.ts";

let app: TestApp;
let finance: Person;
let manager: Person;
before(async () => {
  app = await startTestApp({ DEMO_MODE: "true" });
  await seedDemo(app.context, "2026-12-23");
  finance = await app.addPerson("reader", "finance");
  const marketing = await app.db.department.findUniqueOrThrow({ where: { name: "Marketing" } });
  manager = await app.addPerson("second", "manager", marketing.id);
});
after(() => app.close());

async function readSheet(person: Person, query = "") {
  const response = await person.get(`/reports/expenses.xlsx${query}`);
  assert.equal(response.status, 200);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(response.body);
  return workbook.getWorksheet("Expenses")!;
}

test("the Excel report matches the list and its filters", async () => {
  const list = (await finance.get("/expenses?status=approved")).body;
  const sheet = await readSheet(finance, "?status=approved");
  assert.equal(sheet.rowCount, list.total + 2);
  assert.equal(sheet.getCell(`F${sheet.rowCount}`).result, list.totalCents / 100);
});

test("a manager only exports their department and never others' drafts", async () => {
  const sheet = await readSheet(manager);
  for (let line = 2; line < sheet.rowCount; line += 1) {
    assert.equal(sheet.getCell(`B${line}`).value, "Marketing");
    assert.notEqual(sheet.getCell(`G${line}`).value, "draft");
  }
});

test("the PDF is created for the company, a department and an empty year", async () => {
  for (const [person, year] of [[finance, 2026], [manager, 2026], [finance, 2020]] as const) {
    const response = await person.get(`/reports/summary.pdf?year=${year}`);
    assert.equal(response.status, 200);
    assert.equal(response.body.subarray(0, 5).toString(), "%PDF-");
  }
  assert.equal((await finance.get("/reports/summary.pdf?year=abc")).status, 400);
});

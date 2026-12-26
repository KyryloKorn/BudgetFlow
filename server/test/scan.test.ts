import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import express from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { loadConfig } from "../src/config.ts";
import { startTestApp, type TestApp } from "./test-app.ts";

let app: TestApp;
let demo: TestApp;
let gemini: Server;
let requests: any[] = [];
let overloadedTimes = 0;
let answer: { httpStatus: number; status: string; content: object };

const receipt = {
  isReceipt: true,
  vendor: " Café Praha ",
  total: "1234.50",
  currency: "USD",
  date: "2026-03-05",
  category: "travel",
  description: "Lunch",
};

before(async () => {
  const fake = express();
  fake.post("/*path", express.json({ limit: "20mb" }), (req, res) => {
    requests.push({ path: req.path, key: req.headers["x-goog-api-key"], ...req.body });
    if (overloadedTimes > 0) {
      overloadedTimes -= 1;
      res.status(503).set("Retry-After", "30").json({ error: { code: 503, message: "x" } });
      return;
    }
    if (answer.httpStatus !== 200) {
      res.status(answer.httpStatus).json({ error: { code: answer.httpStatus, message: "x" } });
      return;
    }
    res.json({
      id: "test",
      model: req.body.model,
      status: answer.status,
      steps: [
        { type: "model_output", content: [{ type: "text", text: JSON.stringify(answer.content) }] },
      ],
    });
  });
  gemini = fake.listen(0);
  await new Promise((resolve) => gemini.once("listening", resolve));
  process.env["GOOGLE_GEMINI_BASE_URL"] = `http://localhost:${(gemini.address() as AddressInfo).port}`;
  app = await startTestApp({ GEMINI_API_KEY: "test-key", AI_DAILY_LIMIT: "12" });
  demo = await startTestApp({ DEMO_MODE: "true" });
});
after(async () => {
  gemini.closeAllConnections();
  gemini.close();
  await Promise.all([app.close(), demo.close()]);
});
beforeEach(() => {
  requests = [];
  answer = { httpStatus: 200, status: "completed", content: receipt };
});

const upload = (content = "%PDF-1.7", hasConsent = true) => {
  const form = new FormData();
  if (hasConsent) form.set("consent", "yes");
  form.set("file", new Blob([content]), "receipt.pdf");
  return form;
};

test("a receipt fills in the form and nothing is saved", async () => {
  const { status, body } = await app.manager.post("/receipt-scan", upload());
  assert.equal(status, 200);
  assert.deepEqual(body, {
    isSample: false,
    vendor: "Café Praha",
    amountCents: 123450,
    expenseDate: "2026-03-05",
    categoryId: app.categories.travel.id,
    description: "Lunch",
    warnings: [],
  });
  const [request] = requests;
  assert.deepEqual([request.model, request.key, request.store], ["gemini-helium", "test-key", false]);
  assert.match(request.path, /interactions$/);
  assert.deepEqual(request.input[0], {
    type: "document",
    mime_type: "application/pdf",
    data: Buffer.from("%PDF-1.7").toString("base64"),
  });
  assert.equal(request.response_format.schema.properties.vendor.type[1], "null");
  assert.equal(await app.db.expense.count(), 0);
});

test("values that cannot be trusted stay empty", async () => {
  answer.content = { ...receipt, total: "12,5 or so", date: "2999-01-01", category: "Nope" };
  const odd = (await app.manager.post("/receipt-scan", upload())).body;
  assert.deepEqual([odd.amountCents, odd.expenseDate, odd.categoryId], [null, null, null]);
  assert.equal(odd.warnings.length, 2);

  answer.content = { ...receipt, currency: "CZK" };
  const foreign = (await app.manager.post("/receipt-scan", upload())).body;
  assert.equal(foreign.amountCents, null);
  assert.match(foreign.warnings[0], /1234.50 CZK/);
});

test("refusals, broken answers and outages give a clear message", async () => {
  answer.content = { ...receipt, isReceipt: false };
  assert.equal((await app.manager.post("/receipt-scan", upload())).status, 422);
  answer = { httpStatus: 200, status: "incomplete", content: receipt };
  assert.equal((await app.manager.post("/receipt-scan", upload())).status, 502);
  answer = { httpStatus: 200, status: "completed", content: { vendor: 5 } };
  assert.equal((await app.manager.post("/receipt-scan", upload())).status, 502);
  answer = { httpStatus: 429, status: "", content: {} };
  assert.equal((await app.manager.post("/receipt-scan", upload())).status, 429);
  answer = { httpStatus: 400, status: "", content: {} };
  const failed = await app.manager.post("/receipt-scan", upload());
  assert.equal(failed.status, 502);
  assert.match(failed.body.error, /fill in the fields yourself/);
});

test("an overloaded service is tried once more without a long wait", async () => {
  overloadedTimes = 1;
  const start = Date.now();
  assert.equal((await app.manager.post("/receipt-scan", upload())).status, 200);
  assert.equal(requests.length, 2);
  assert.ok(Date.now() - start < 5000);

  overloadedTimes = 2;
  assert.equal((await app.manager.post("/receipt-scan", upload())).status, 502);
  assert.equal(requests.length, 4);
});

test("wrong files and wrong people never reach the paid service", async () => {
  assert.equal((await app.manager.post("/receipt-scan", upload("<html>"))).status, 400);
  assert.equal((await app.finance.post("/receipt-scan", upload())).status, 403);
  assert.equal(requests.length, 0);
});

test("the daily limit stops further paid calls", async () => {
  let last = 200;
  for (let index = 0; index < 5; index += 1) {
    last = (await app.manager.post("/receipt-scan", upload())).status;
  }
  assert.equal(last, 429);
  assert.ok(requests.length < 5);
});

test("another Gemini model can be chosen in the settings", () => {
  const model = (value?: string) =>
    loadConfig({
      DATABASE_URL: "x",
      SUPABASE_URL: "http://localhost",
      SUPABASE_PUBLISHABLE_KEY: "x",
      SUPABASE_SECRET_KEY: "x",
      ...(value === undefined ? {} : { GEMINI_MODEL: value }),
    }).GEMINI_MODEL;
  assert.deepEqual([model(), model(" "), model("gemini-other")], ["gemini-helium", "gemini-helium", "gemini-other"]);
});

test("without a key the demo returns a marked sample", async () => {
  const { body } = await demo.manager.post("/receipt-scan", upload());
  assert.equal(body.isSample, true);
  assert.equal(body.amountCents, 4875);
  assert.equal(requests.length, 0);
});

test("the free AI service needs consent for every receipt, a paid project does not", async () => {
  const refused = await app.manager.post("/receipt-scan", upload(undefined, false));
  assert.equal(refused.status, 400);
  assert.match(refused.body.error, /Confirm/);
  assert.equal(requests.length, 0);

  const paid = await startTestApp({ GEMINI_API_KEY: "test-key", GEMINI_PAID_PROJECT: "true" });
  try {
    assert.equal((await paid.manager.post("/receipt-scan", upload(undefined, false))).status, 200);
  } finally {
    await paid.close();
  }
});

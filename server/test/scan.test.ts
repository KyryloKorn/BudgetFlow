import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import express from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { startTestApp, type TestApp } from "./test-app.ts";

let app: TestApp;
let demo: TestApp;
let claude: Server;
let requests: any[] = [];
let answer: { status: number; stopReason: string; content: object };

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
  fake.post("/v1/messages", express.json({ limit: "20mb" }), (req, res) => {
    requests.push(req.body);
    if (answer.status !== 200) {
      res.status(answer.status).json({ type: "error", error: { type: "api_error", message: "x" } });
      return;
    }
    res.json({
      id: "msg_1",
      type: "message",
      role: "assistant",
      model: req.body.model,
      content: [
        { type: "thinking", thinking: "", signature: "x" },
        { type: "text", text: JSON.stringify(answer.content) },
      ],
      stop_reason: answer.stopReason,
      stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1 },
    });
  });
  claude = fake.listen(0);
  await new Promise((resolve) => claude.once("listening", resolve));
  process.env["ANTHROPIC_BASE_URL"] = `http://localhost:${(claude.address() as AddressInfo).port}`;
  app = await startTestApp({ ANTHROPIC_API_KEY: "test-key", AI_DAILY_LIMIT: "8" });
  demo = await startTestApp({ DEMO_MODE: "true" });
});
after(async () => {
  claude.closeAllConnections();
  claude.close();
  await Promise.all([app.close(), demo.close()]);
});
beforeEach(() => {
  requests = [];
  answer = { status: 200, stopReason: "end_turn", content: receipt };
});

const upload = (content = "%PDF-1.7") => {
  const form = new FormData();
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
  assert.equal(requests[0].model, "claude-haiku-5-5");
  assert.equal(requests[0].messages[0].content[0].type, "document");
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
  answer = { status: 200, stopReason: "refusal", content: receipt };
  assert.equal((await app.manager.post("/receipt-scan", upload())).status, 502);
  answer = { status: 400, stopReason: "", content: {} };
  const failed = await app.manager.post("/receipt-scan", upload());
  assert.equal(failed.status, 502);
  assert.match(failed.body.error, /fill in the fields yourself/);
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

test("without a key the demo returns a marked sample", async () => {
  const { body } = await demo.manager.post("/receipt-scan", upload());
  assert.equal(body.isSample, true);
  assert.equal(body.amountCents, 4875);
  assert.equal(requests.length, 0);
});

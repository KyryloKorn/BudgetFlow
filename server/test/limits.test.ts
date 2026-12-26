import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startTestApp, type TestApp } from "./test-app.ts";

const apps: TestApp[] = [];
const start = async (...options: Parameters<typeof startTestApp>) => {
  const app = await startTestApp(...options);
  apps.push(app);
  return app;
};
let people: TestApp;
let visitors: TestApp;
let proxied: TestApp;

before(async () => {
  [people, visitors, proxied] = await Promise.all([
    start({}, { heavyWork: 3 }),
    start({ DEMO_MODE: "true" }, { perAddress: 5, demoLogin: 2 }),
    start({ TRUST_PROXY_HOPS: "1" }, { perAddress: 2 }),
  ]);
});
after(() => Promise.all(apps.map((app) => app.close())));

const statuses = async (count: number, request: () => Promise<{ status: number }>) => {
  const result: number[] = [];
  for (let i = 0; i < count; i += 1) result.push((await request()).status);
  return result;
};

test("reports, imports and uploads share one limit per person", async () => {
  assert.equal((await people.manager.get("/reports/summary.pdf")).status, 200);
  assert.equal((await people.manager.get("/reports/expenses.xlsx")).status, 200);
  assert.equal((await people.manager.post("/import/preview")).status, 400);
  assert.equal((await people.manager.post(`/expenses/${crypto.randomUUID()}/receipts`)).status, 429);
  const refused = await people.manager.post("/receipt-scan");
  assert.equal(refused.status, 429);
  assert.match(refused.body.error, /wait a minute/);
  assert.equal((await people.manager.get("/expenses")).status, 200);
  assert.equal((await people.finance.get("/reports/summary.pdf")).status, 200);
});

test("visitors are limited before they sign in", async () => {
  const login = () => fetch(`${visitors.url}/demo-login`, { method: "POST" });
  assert.deepEqual(await statuses(3, login), [400, 400, 429]);
  assert.deepEqual(await statuses(3, () => fetch(`${visitors.url}/config`)), [200, 200, 429]);
});

test("behind a proxy every visitor has an own limit that cannot be faked", async () => {
  const from = (address: string) => () =>
    fetch(`${proxied.url}/health`, { headers: { "X-Forwarded-For": address } });
  assert.deepEqual(await statuses(3, from("203.0.113.1")), [200, 200, 429]);
  assert.deepEqual(await statuses(1, from("203.0.113.2")), [200]);
  assert.deepEqual(await statuses(1, from("198.51.100.9, 203.0.113.1")), [429]);
});

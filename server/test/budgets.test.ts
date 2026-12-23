import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startTestApp, type TestApp } from "./test-app.ts";

let app: TestApp;
before(async () => {
  app = await startTestApp({ DEMO_MODE: "true" });
});
after(() => app.close());

async function submit(amountCents: number, over: object = {}): Promise<string> {
  const { body } = await app.manager.post("/expenses", {
    categoryId: app.categories.software.id,
    vendor: "Vendor",
    amountCents,
    expenseDate: "2026-03-31",
    ...over,
  });
  await app.manager.post(`/expenses/${body.id}/submit`);
  return body.id;
}

test("budgets, warnings and dashboard follow approvals", async () => {
  const scope = { departmentId: app.departments.it.id, categoryId: null, year: 2026, month: null };
  const yearly = await app.finance.put("/budgets", { ...scope, amountCents: 100_00 });
  assert.equal(yearly.status, 200);
  const again = await app.admin.put("/budgets", { ...scope, amountCents: 1000_00 });
  assert.equal(again.body.id, yearly.body.id);
  await app.finance.put("/budgets", {
    ...scope,
    categoryId: app.categories.software.id,
    month: 3,
    amountCents: 100_00,
  });

  const first = await submit(79_99);
  assert.deepEqual((await app.finance.post(`/expenses/${first}/approve`)).body.alerts, []);
  const second = await submit(1);
  const warned = await app.finance.post(`/expenses/${second}/approve`);
  assert.deepEqual(warned.body.alerts.map((alert: any) => alert.usage.level), ["warning"]);
  const travel = await submit(500_00, { categoryId: app.categories.travel.id });
  assert.deepEqual((await app.finance.post(`/expenses/${travel}/approve`)).body.alerts, []);
  await submit(15_00);

  const { body: dashboard } = await app.manager.get("/dashboard?year=2026");
  assert.equal(dashboard.spentCents, 580_00);
  assert.equal(dashboard.pendingCents, 15_00);
  assert.equal(dashboard.pendingCount, 1);
  assert.equal(dashboard.budgetCents, 1000_00);
  assert.equal(dashboard.byMonth[2].cents, 580_00);
  assert.deepEqual(dashboard.byCategory, [
    { name: "Travel", cents: 500_00 },
    { name: "Software", cents: 80_00 },
  ]);
  assert.equal(dashboard.alerts.length, 1);

  const other = (await app.outsider.get("/dashboard?year=2026")).body;
  assert.deepEqual([other.spentCents, other.pendingCount, other.budgetCents], [0, 0, 0]);
  assert.deepEqual((await app.outsider.get("/budgets?year=2026")).body, []);
  assert.equal((await app.finance.get("/dashboard?year=2025")).body.spentCents, 0);
});

test("managers see budgets but cannot change them", async () => {
  const [budget] = (await app.manager.get("/budgets?year=2026")).body;
  assert.equal((await app.manager.delete(`/budgets/${budget.id}`)).status, 403);
  assert.equal((await app.manager.put("/budgets", {})).status, 403);
  assert.equal((await app.finance.delete(`/budgets/${budget.id}`)).status, 204);
  assert.equal((await app.finance.delete(`/budgets/${budget.id}`)).status, 404);
});

test("demo login gives a one-time token, demo accounts are protected", async () => {
  const user = app.supabase.addUser("finance@budgetflow.demo", "unknown");
  await app.db.profile.create({
    data: { id: user.id, email: user.email, fullName: "Demo", role: "finance" },
  });
  const login = await fetch(`${app.url}/demo-login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ role: "finance" }),
  });
  const { tokenHash } = (await login.json()) as { tokenHash: string };
  assert.ok(tokenHash);
  assert.equal((await app.admin.post("/users", {})).status, 403);
  assert.equal((await app.admin.put(`/users/${app.finance.id}`, {})).status, 403);
});

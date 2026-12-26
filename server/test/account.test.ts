import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startTestApp, type TestApp } from "./test-app.ts";

let app: TestApp;
before(async () => {
  app = await startTestApp();
});
after(() => app.close());

type TokenOptions = Parameters<TestApp["supabase"]["issueToken"]>[1];

async function meWith(userId: string, options?: TokenOptions) {
  const token = await app.supabase.issueToken(userId, options);
  const response = await fetch(`${app.url}/me`, { headers: { Authorization: `Bearer ${token}` } });
  return { status: response.status, body: (await response.json()) as any };
}
const hoursAgo = (hours: number) => Math.floor(Date.now() / 1000 - hours * 3600);

test("a session ends 12 hours after the sign-in, however often it is renewed", async () => {
  assert.equal((await meWith(app.finance.id, { signedInAt: hoursAgo(11.9) })).status, 200);
  const old = await meWith(app.finance.id, { signedInAt: hoursAgo(12.1) });
  assert.equal(old.status, 401);
  assert.match(old.body.error, /expired/);
});

test("people change their own password and older sessions end", async () => {
  const person = await app.addPerson("changer", "finance");
  const change = (currentPassword: string, newPassword: string) =>
    person.post("/me/password", { currentPassword, newPassword });
  assert.equal((await change("wrong", "a-new-long-password")).status, 400);
  assert.equal((await change("password", "too-short")).status, 400);
  assert.equal(app.supabase.users.get(person.id)?.password, "password");

  assert.equal((await change("password", "a-new-long-password")).status, 204);
  assert.equal(app.supabase.users.get(person.id)?.password, "a-new-long-password");
  assert.equal((await meWith(person.id, { signedInAt: hoursAgo(1) })).status, 401);
  assert.equal((await meWith(person.id)).status, 200);
});

test("a password from the administrator must be replaced before anything else", async () => {
  const created = await app.admin.post("/users", {
    email: "fresh@test.local",
    password: "given-by-the-admin",
    fullName: "Fresh",
    role: "finance",
    departmentId: null,
  });
  const token = await app.supabase.issueToken(created.body.id);
  const call = (path: string, body?: object) =>
    fetch(app.url + path, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  assert.equal(((await (await call("/me")).json()) as any).mustChangePassword, true);
  for (const path of ["/expenses", "/budgets", "/dashboard", "/reports/summary.pdf"]) {
    assert.equal((await call(path)).status, 403, path);
  }
  const body = { currentPassword: "given-by-the-admin", newPassword: "chosen-by-myself" };
  assert.equal((await call("/me/password", body)).status, 204);
  assert.equal((await call("/expenses")).status, 200);
});

test("a reset by the administrator ends sessions and is logged only when it worked", async () => {
  const person = await app.addPerson("forgetful", "finance");
  const data = { fullName: "forgetful", role: "finance", departmentId: null, isActive: true };
  assert.equal((await app.admin.put(`/users/${person.id}`, { ...data, password: "short" })).status, 400);
  assert.equal((await app.admin.put(`/users/${person.id}`, { ...data, password: "a-reset-password" })).status, 200);
  assert.equal((await meWith(person.id, { signedInAt: hoursAgo(1) })).status, 401);
  assert.equal((await meWith(person.id)).body.mustChangePassword, true);
  const { items } = (await app.admin.get("/activity")).body;
  assert.equal(items[0].action, "password reset");
  assert.equal(JSON.stringify(items).includes("a-reset-password"), false);

  const self = { ...data, fullName: "admin", role: "admin", password: "another-password" };
  assert.equal((await app.admin.put(`/users/${app.admin.id}`, self)).status, 400);
});

test("once the second step is on, the password alone is not enough", async () => {
  const person = await app.addPerson("careful", "finance");
  const user = app.supabase.users.get(person.id)!;
  user.factors = [{ id: crypto.randomUUID(), factor_type: "totp", status: "verified" }];
  assert.equal((await meWith(person.id, { aal: "aal2" })).body.hasSecondStep, true);
  const refused = await meWith(person.id);
  assert.equal(refused.status, 401);
  assert.match(refused.body.error, /code from your app/);
  assert.equal((await person.delete("/me/second-step")).status, 401);
  assert.equal(user.factors.length, 1);

  assert.equal((await app.manager.delete(`/users/${person.id}/second-step`)).status, 403);
  assert.equal((await app.admin.delete(`/users/${person.id}/second-step`)).status, 204);
  assert.equal(user.factors.length, 0);
  assert.equal((await meWith(person.id)).body.hasSecondStep, false);
});

test("a device removed in Supabase does not lock the person out", async () => {
  const person = await app.addPerson("lost-phone", "admin");
  await app.db.profile.update({ where: { id: person.id }, data: { hasSecondStep: true } });
  assert.equal((await meWith(person.id)).status, 200);
});

test("accounts stay as they are in demo mode", async () => {
  const demo = await startTestApp({ DEMO_MODE: "true" });
  try {
    const body = { currentPassword: "password", newPassword: "a-new-long-password" };
    assert.equal((await demo.admin.post("/me/password", body)).status, 403);
    assert.equal((await demo.admin.delete("/me/second-step")).status, 403);
    const token = await demo.supabase.issueToken(demo.admin.id, { method: "otp", aal: "aal2" });
    await fetch(`${demo.url}/me`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal((await demo.admin.get("/me")).status, 200);
  } finally {
    await demo.close();
  }
});

import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startTestApp, type TestApp } from "./test-app.ts";

let app: TestApp;
before(async () => {
  app = await startTestApp();
});
after(() => app.close());

const getMe = (token?: string) =>
  fetch(`${app.url}/me`, token ? { headers: { Authorization: `Bearer ${token}` } } : {});

test("requests without a valid token are refused", async () => {
  assert.equal((await getMe()).status, 401);
  assert.equal((await getMe("nonsense")).status, 401);
  assert.equal((await getMe(await app.supabase.issueToken(app.admin.id, { lifetimeSeconds: -60 }))).status, 401);

  const [header, , signature] = (await app.supabase.issueToken(app.manager.id)).split(".");
  const payload = { sub: app.admin.id, exp: Math.floor(Date.now() / 1000) + 3600 };
  const forged = Buffer.from(JSON.stringify(payload)).toString("base64url");
  assert.equal((await getMe(`${header}.${forged}.${signature}`)).status, 401);
});

test("a login without a profile or with a disabled one has no access", async () => {
  const stranger = app.supabase.addUser("stranger@test.local", "password");
  assert.equal((await getMe(await app.supabase.issueToken(stranger.id))).status, 403);

  const leaver = await app.addPerson("leaver", "finance");
  assert.equal((await leaver.get("/me")).status, 200);
  await app.db.profile.update({ where: { id: leaver.id }, data: { isActive: false } });
  assert.equal((await leaver.get("/me")).status, 403);
});

test("only admin manages people, departments and categories", async () => {
  for (const person of [app.finance, app.manager]) {
    assert.equal((await person.get("/users")).status, 403);
    assert.equal((await person.post("/users", {})).status, 403);
    assert.equal((await person.put(`/users/${person.id}`, {})).status, 403);
    assert.equal((await person.post("/departments", { name: "X" })).status, 403);
    assert.equal((await person.post("/categories", { name: "X" })).status, 403);
    assert.equal((await person.patch(`/departments/${app.departments.it.id}`, {})).status, 403);
    assert.equal((await person.patch(`/categories/${app.categories.travel.id}`, {})).status, 403);
    assert.equal((await person.get("/activity")).status, 403);
  }
});

test("admin adds and renames a department, names stay unique", async () => {
  const created = await app.admin.post("/departments", { name: "  Legal " });
  assert.equal(created.status, 201);
  assert.equal(created.body.name, "Legal");
  assert.equal((await app.admin.post("/departments", { name: "Legal" })).status, 409);
  assert.equal((await app.admin.post("/departments", { name: " " })).status, 400);
  const renamed = await app.admin.patch(`/departments/${created.body.id}`, { isActive: false });
  assert.deepEqual([renamed.body.name, renamed.body.isActive], ["Legal", false]);
});

test("admin creates a manager who can sign in with the given password", async () => {
  const person = {
    email: "New.Manager@test.local",
    password: "long-password",
    fullName: "New Manager",
    role: "manager",
    departmentId: app.departments.it.id,
  };
  const created = await app.admin.post("/users", person);
  assert.equal(created.status, 201);
  assert.equal(created.body.email, "new.manager@test.local");
  assert.equal("password" in created.body, false);
  const login = await fetch(`${app.supabase.url}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: created.body.email, password: person.password }),
  });
  const { access_token: token } = (await login.json()) as { access_token: string };
  assert.equal((await getMe(token)).status, 200);

  assert.equal((await app.admin.post("/users", person)).status, 409);
  const log = await app.admin.get("/activity");
  assert.equal(log.body.items[0].entityId, created.body.id);
  assert.equal(JSON.stringify(log.body).includes(person.password), false);
});

test("a failed profile does not leave a login behind", async () => {
  const count = app.supabase.users.size;
  const response = await app.admin.post("/users", {
    email: "ghost@test.local",
    password: "long-password",
    fullName: "Ghost",
    role: "manager",
    departmentId: "00000000-0000-4000-8000-000000000000",
  });
  assert.equal(response.status, 409);
  assert.equal(app.supabase.users.size, count);
});

test("managers need a department, others must not have one", async () => {
  const base = { email: "x@test.local", password: "long-password", fullName: "X" };
  const { id } = app.departments.it;
  assert.equal((await app.admin.post("/users", { ...base, role: "manager", departmentId: null })).status, 400);
  assert.equal((await app.admin.post("/users", { ...base, role: "finance", departmentId: id })).status, 400);
});

test("admin cannot lock themselves out", async () => {
  const self = { fullName: "admin", role: "admin", departmentId: null, isActive: true };
  assert.equal((await app.admin.put(`/users/${app.admin.id}`, { ...self, isActive: false })).status, 400);
  assert.equal((await app.admin.put(`/users/${app.admin.id}`, { ...self, role: "finance" })).status, 400);
  assert.equal((await app.admin.put(`/users/${app.admin.id}`, { ...self, fullName: "Boss" })).status, 200);
});

test("demo login is off unless enabled", async () => {
  const response = await fetch(`${app.url}/demo-login`, { method: "POST" });
  assert.equal(response.status, 404);
});

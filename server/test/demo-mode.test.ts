import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { requireDemoAccountsOnly } from "../src/services/demo-mode.ts";
import { startTestApp, type TestApp } from "./test-app.ts";

let normal: TestApp;
let demo: TestApp;

before(async () => {
  [normal, demo] = await Promise.all([startTestApp(), startTestApp({ DEMO_MODE: "true" })]);
});
after(() => Promise.all([normal.close(), demo.close()]));

const getMe = (app: TestApp, token: string) =>
  fetch(`${app.url}/me`, { headers: { Authorization: `Bearer ${token}` } });

test("a demo sign-in stops working when demo mode is off", async () => {
  const demoToken = await demo.supabase.issueToken(demo.admin.id, { method: "otp" });
  assert.equal((await getMe(demo, demoToken)).status, 200);
  const oldToken = await normal.supabase.issueToken(normal.admin.id, { method: "otp" });
  assert.equal((await getMe(normal, oldToken)).status, 401);
  assert.equal((await normal.admin.get("/me")).status, 200);
});

test("demo mode does not start on a database with real accounts", async () => {
  await assert.rejects(requireDemoAccountsOnly(demo.db), /4 real account/);
  await demo.db.$executeRaw`UPDATE profiles SET email = split_part(email, '@', 1) || '@budgetflow.demo'`;
  await requireDemoAccountsOnly(demo.db);
});

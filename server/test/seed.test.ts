import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { seedDemo } from "../scripts/seed-demo.ts";
import { startTestApp, type TestApp } from "./test-app.ts";

let app: TestApp;
before(async () => {
  app = await startTestApp({ DEMO_MODE: "true" });
});
after(() => app.close());

test("demo data loads twice in a row and all three demo logins work", async () => {
  await seedDemo(app.context);
  await seedDemo(app.context);
  assert.equal(await app.db.profile.count(), 6);
  assert.equal(await app.db.expense.count(), 160);

  for (const role of ["admin", "manager", "finance"]) {
    const login = await fetch(`${app.url}/demo-login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role }),
    });
    const { tokenHash } = (await login.json()) as { tokenHash: string };
    const verified = await fetch(`${app.supabase.url}/auth/v1/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token_hash: tokenHash, type: "magiclink" }),
    });
    const { access_token: token } = (await verified.json()) as { access_token: string };
    const me = await fetch(`${app.url}/me`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(((await me.json()) as { role: string }).role, role);
  }
});

test("seeding refuses to touch a database outside demo mode", async () => {
  const context = { ...app.context, config: { ...app.context.config, DEMO_MODE: false } };
  await assert.rejects(seedDemo(context), /DEMO_MODE/);
  assert.equal(await app.db.expense.count(), 160);
});

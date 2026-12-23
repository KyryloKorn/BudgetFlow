import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createFirstAdmin } from "../scripts/first-admin.ts";
import { startTestApp, type TestApp } from "./test-app.ts";

let app: TestApp;
before(async () => {
  app = await startTestApp();
});
after(() => app.close());

test("the first administrator can be created only once", async () => {
  await assert.rejects(createFirstAdmin(app.context, "x@test.local", "X"), /already an administrator/);
  await app.db.profile.update({ where: { id: app.admin.id }, data: { isActive: false } });

  const password = await createFirstAdmin(app.context, "Boss@test.local", "Boss");
  assert.ok(password.length >= 12);
  const boss = await app.db.profile.findUniqueOrThrow({ where: { email: "boss@test.local" } });
  assert.equal(boss.role, "admin");
  assert.equal(app.supabase.users.get(boss.id)?.password, password);
  await assert.rejects(createFirstAdmin(app.context, "two@test.local", "Two"), /already/);
});

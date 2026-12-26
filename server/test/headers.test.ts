import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startTestApp, type TestApp } from "./test-app.ts";

let app: TestApp;
before(async () => {
  app = await startTestApp({ TRUST_PROXY_HOPS: "1" });
});
after(() => app.close());

test("every answer limits what the browser may load and where it may send data", async () => {
  const { headers } = await fetch(`${app.url}/health`);
  const policy = headers.get("content-security-policy") ?? "";
  assert.match(policy, /script-src 'self';/);
  assert.match(policy, /frame-ancestors 'none'/);
  assert.ok(policy.includes(`connect-src 'self' ${app.supabase.url};`));
  assert.doesNotMatch(policy, /unsafe|\*/);
});

test("HTTPS is only demanded when the visitor already uses it", async () => {
  const header = async (protocol: string) =>
    (await fetch(`${app.url}/health`, { headers: { "X-Forwarded-Proto": protocol } })).headers.get(
      "strict-transport-security",
    );
  assert.equal(await header("https"), "max-age=31536000");
  assert.equal(await header("http"), null);
});

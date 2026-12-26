import assert from "node:assert/strict";
import { test } from "node:test";
import { migrationAddress, serverConnection } from "./database-url.ts";

const remote = "postgresql://user:pass@db.example.supabase.co:5432/postgres";

test("a remote database is always encrypted and its certificate is checked", () => {
  for (const suffix of ["", "?sslmode=disable", "?ssl=false", "?sslmode=no-verify", "?ssl=0&sslrootcert=x"]) {
    const { ssl, connectionString } = serverConnection(remote + suffix);
    assert.ok(typeof ssl === "object");
    assert.equal(ssl.rejectUnauthorized, true);
    assert.ok(ssl.ca.at(-1)?.includes("BEGIN CERTIFICATE"));
    assert.equal(connectionString, remote);
  }
});

test("other settings in the address are kept", () => {
  const { connectionString } = serverConnection(`${remote}?pgbouncer=true&sslmode=disable`);
  assert.equal(connectionString, `${remote}?pgbouncer=true`);
});

test("only a local database may be unencrypted", () => {
  for (const host of ["localhost", "127.0.0.1", "[::1]", "db"]) {
    assert.equal(serverConnection(`postgresql://u:p@${host}:5432/x`).ssl, false, host);
  }
  for (const host of ["10.0.0.5", "localhost.example.com", "[2001:db8::1]"]) {
    assert.notEqual(serverConnection(`postgresql://u:p@${host}:5432/x`).ssl, false, host);
  }
});

test("migrations follow the same rule", () => {
  const { searchParams } = new URL(migrationAddress(`${remote}?sslmode=disable`));
  assert.equal(searchParams.get("sslmode"), "require");
  assert.equal(searchParams.get("sslaccept"), "strict");
  assert.match(searchParams.get("sslcert") ?? "", /supabase-root-2021\.crt$/);
  assert.equal(migrationAddress("postgresql://u:p@localhost:5432/x"), "postgresql://u:p@localhost:5432/x");
  assert.equal(migrationAddress(undefined), "");
});

test("a broken address is reported without showing it", () => {
  assert.throws(() => serverConnection("secret-password"), (error: Error) => !error.message.includes("secret-password"));
});

import { randomBytes } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import pg from "pg";
import { createApp } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";
import { createContext } from "../src/context.ts";
import type { Role } from "../src/domain/types.ts";
import { startFakeSupabase } from "./fake-supabase.ts";

const baseUrl = process.env["TEST_DATABASE_URL"];
const migrations = new URL("../prisma/migrations/", import.meta.url);

async function runSql(connectionString: string, sql: string) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

async function readMigrations(): Promise<string> {
  const folders = (await readdir(migrations, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const files = folders.map((name) => readFile(new URL(`${name}/migration.sql`, migrations), "utf8"));
  return (await Promise.all(files)).join("\n");
}

/**
 * Starts the whole server on a fresh database of its own, so test files can run
 * at the same time. The database is dropped again by close().
 */
export async function startTestApp(env: Record<string, string> = {}) {
  if (!baseUrl) throw new Error("Set TEST_DATABASE_URL to a Postgres server used only for tests");
  const name = `budgetflow_test_${randomBytes(6).toString("hex")}`;
  const databaseUrl = new URL(baseUrl);
  databaseUrl.pathname = `/${name}`;
  await runSql(baseUrl, `CREATE DATABASE ${name}`);
  await runSql(databaseUrl.href, await readMigrations());

  const supabase = await startFakeSupabase();
  const context = createContext(
    loadConfig({
      DATABASE_URL: databaseUrl.href,
      SUPABASE_URL: supabase.url,
      SUPABASE_PUBLISHABLE_KEY: "public",
      SUPABASE_SECRET_KEY: "secret",
      ...env,
    }),
  );
  const { db } = context;
  const server = createApp(context).listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const url = `http://localhost:${(server.address() as AddressInfo).port}/api`;

  const it = await db.department.create({ data: { name: "IT" } });
  const sales = await db.department.create({ data: { name: "Sales" } });
  const software = await db.category.create({ data: { name: "Software" } });
  const travel = await db.category.create({ data: { name: "Travel" } });

  async function addPerson(name: string, role: Role, departmentId: string | null = null) {
    const { id, email } = supabase.addUser(`${name}@test.local`, "password");
    await db.profile.create({ data: { id, email, fullName: name, role, departmentId } });
    const token = await supabase.issueToken(id);

    async function call(method: string, path: string, body?: unknown) {
      const isForm = body instanceof FormData;
      const response = await fetch(url + path, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body && !isForm ? { "Content-Type": "application/json" } : {}),
        },
        ...(body ? { body: isForm ? body : JSON.stringify(body) } : {}),
      });
      const isJson = response.headers.get("content-type")?.includes("json");
      const data = isJson ? await response.json() : Buffer.from(await response.arrayBuffer());
      return { status: response.status, body: data as any };
    }

    return {
      id,
      get: (path: string) => call("GET", path),
      post: (path: string, body?: unknown) => call("POST", path, body),
      put: (path: string, body?: unknown) => call("PUT", path, body),
      patch: (path: string, body?: unknown) => call("PATCH", path, body),
      delete: (path: string) => call("DELETE", path),
    };
  }

  return {
    url,
    context,
    db,
    supabase,
    addPerson,
    departments: { it, sales },
    categories: { software, travel },
    admin: await addPerson("admin", "admin"),
    finance: await addPerson("finance", "finance"),
    manager: await addPerson("manager", "manager", it.id),
    outsider: await addPerson("outsider", "manager", sales.id),
    close: async () => {
      server.closeAllConnections();
      server.close();
      supabase.close();
      await db.$disconnect();
      await runSql(baseUrl, `DROP DATABASE ${name} WITH (FORCE)`);
    },
  };
}

export type TestApp = Awaited<ReturnType<typeof startTestApp>>;
export type Person = TestApp["admin"];

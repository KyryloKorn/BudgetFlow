import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import { createApp } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";
import { createContext } from "../src/context.ts";
import type { Role } from "../src/domain/types.ts";
import type { Limits } from "../src/limits.ts";
import { createDatabase } from "./database.ts";
import { startFakeSupabase } from "./fake-supabase.ts";

const noLimits: Limits = { perAddress: 100_000, demoLogin: 100_000, heavyWork: 100_000, accountChange: 100_000 };

/**
 * Starts the whole server on a fresh database of its own, so test files can run
 * at the same time. The database is dropped again by close().
 */
export async function startTestApp(env: Record<string, string> = {}, limits: Partial<Limits> = {}) {
  const database = await createDatabase(`budgetflow_test_${randomBytes(6).toString("hex")}`);
  const supabase = await startFakeSupabase();
  const context = createContext(
    loadConfig({
      DATABASE_URL: database.url,
      SUPABASE_URL: supabase.url,
      SUPABASE_PUBLISHABLE_KEY: "public",
      SUPABASE_SECRET_KEY: "secret",
      ...env,
    }),
  );
  const { db } = context;
  const server = createApp(context, { ...noLimits, ...limits }).listen(0);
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
      await database.drop();
    },
  };
}

export type TestApp = Awaited<ReturnType<typeof startTestApp>>;
export type Person = TestApp["admin"];

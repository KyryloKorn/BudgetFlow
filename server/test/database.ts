import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

const migrations = new URL("../prisma/migrations/", import.meta.url);

export async function runSql(connectionString: string, sql: string) {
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

export async function createDatabase(name: string) {
  const serverUrl = process.env["TEST_DATABASE_URL"];
  if (!serverUrl) {
    throw new Error("Set TEST_DATABASE_URL to a Postgres server used only for tests");
  }
  const url = new URL(serverUrl);
  url.pathname = `/${name}`;
  const drop = () => runSql(serverUrl, `DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await drop();
  await runSql(serverUrl, `CREATE DATABASE ${name}`);
  await runSql(url.href, await readMigrations());
  return { url: url.href, drop };
}

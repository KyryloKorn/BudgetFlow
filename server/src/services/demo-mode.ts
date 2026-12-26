import type { Db } from "../context.ts";

const demoDomain = "@budgetflow.demo";

/**
 * In demo mode every visitor can become administrator with one click, so the
 * server must not start like that on a database with real accounts.
 */
export async function requireDemoAccountsOnly(db: Db) {
  const realAccounts = await db.profile.count({ where: { email: { not: { endsWith: demoDomain } } } });
  if (realAccounts > 0) {
    throw new Error(
      `DEMO_MODE=true would open this database to everyone, but it has ${realAccounts} real ` +
        "account(s). Set DEMO_MODE=false, or use a separate Supabase project for the demo.",
    );
  }
}

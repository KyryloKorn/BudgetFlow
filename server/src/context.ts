import { PrismaPg } from "@prisma/adapter-pg";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Config } from "./config.ts";
import { serverConnection } from "./database-url.ts";
import { PrismaClient, type Prisma } from "./generated/prisma/client.ts";

export type Db = PrismaClient;
export type DbOrTx = PrismaClient | Prisma.TransactionClient;

export interface AppContext {
  config: Config;
  db: Db;
  supabase: SupabaseClient;
}

export function createContext(config: Config): AppContext {
  return {
    config,
    db: new PrismaClient({
      adapter: new PrismaPg(serverConnection(config.DATABASE_URL)),
    }),
    supabase: createClient(config.SUPABASE_URL, config.SUPABASE_SECRET_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    }),
  };
}

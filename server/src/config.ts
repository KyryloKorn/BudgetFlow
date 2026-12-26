import { z } from "zod";

const optional = z.string().trim().transform((value) => value || undefined).optional();

const schema = z.object({
  PORT: z.coerce.number().int().default(4000),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  DATABASE_URL: z.string().min(1),
  SUPABASE_URL: z.url(),
  SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
  SUPABASE_SECRET_KEY: z.string().min(1),
  DEMO_MODE: z.stringbool().default(false),
  GEMINI_API_KEY: optional,
  GEMINI_MODEL: optional.transform((value) => value ?? "gemini-helium"),
  GEMINI_PAID_PROJECT: z.stringbool().default(false),
  AI_DAILY_LIMIT: z.coerce.number().int().min(0).default(50),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const result = schema.safeParse(env);
  if (!result.success) {
    throw new Error(`Check your .env file:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}

import { createApp } from "../src/app.ts";
import { loadConfig } from "../src/config.ts";
import { createContext } from "../src/context.ts";
import { createDatabase } from "../test/database.ts";
import { startFakeSupabase } from "../test/fake-supabase.ts";
import { seedDemo } from "./seed-demo.ts";

const database = await createDatabase("budgetflow_local_demo");
const supabase = await startFakeSupabase(4001);
const config = loadConfig({
  ...process.env,
  DATABASE_URL: database.url,
  SUPABASE_URL: supabase.url,
  SUPABASE_PUBLISHABLE_KEY: "public",
  SUPABASE_SECRET_KEY: "secret",
  DEMO_MODE: "true",
});
const context = createContext(config);
await seedDemo(context);
createApp(context).listen(config.PORT, () => {
  console.log(`Local demo is running on http://localhost:${config.PORT}`);
});

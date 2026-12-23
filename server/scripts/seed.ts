import { loadConfig } from "../src/config.ts";
import { createContext } from "../src/context.ts";
import { seedDemo } from "./seed-demo.ts";

const context = createContext(loadConfig(process.env));
const existing = await context.db.profile.count();
if (existing > 0 && !process.argv.includes("--reset")) {
  console.error("The database is not empty. Add --reset to delete everything and start over.");
  process.exitCode = 1;
} else {
  await seedDemo(context);
  console.log("Demo data is ready");
}
await context.db.$disconnect();

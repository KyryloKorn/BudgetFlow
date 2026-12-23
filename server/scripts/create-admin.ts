import { loadConfig } from "../src/config.ts";
import { createContext } from "../src/context.ts";
import { createFirstAdmin } from "./first-admin.ts";

const [email, fullName] = process.argv.slice(2);
if (!email || !fullName) {
  console.error('Usage: npm run create-admin -- you@example.com "Your Name"');
  process.exit(1);
}
const context = createContext(loadConfig(process.env));
try {
  const password = await createFirstAdmin(context, email, fullName);
  console.log(`Administrator created. Password, shown only once: ${password}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
await context.db.$disconnect();

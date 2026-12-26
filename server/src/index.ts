import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { createContext } from "./context.ts";
import { requireDemoAccountsOnly } from "./services/demo-mode.ts";

const config = loadConfig(process.env);
const context = createContext(config);
if (config.DEMO_MODE) await requireDemoAccountsOnly(context.db);
const server = createApp(context).listen(config.PORT, () => {
  console.log(`BudgetFlow is running on http://localhost:${config.PORT}`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    server.close(() => void context.db.$disconnect());
  });
}

import express, { Router, type Express } from "express";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { requireOwnPassword, requireUser } from "./auth.ts";
import type { AppContext } from "./context.ts";
import { protectionHeaders } from "./headers.ts";
import { handleErrors, notFound } from "./http.ts";
import { createLimiters, defaultLimits } from "./limits.ts";
import { accountRoutes } from "./routes/account.ts";
import { budgetRoutes } from "./routes/budgets.ts";
import { companyRoutes } from "./routes/company.ts";
import { expenseRoutes } from "./routes/expenses.ts";
import { importRoutes } from "./routes/import.ts";
import { reportRoutes } from "./routes/reports.ts";
import { scanRoutes } from "./routes/scan.ts";
import { sessionRoutes } from "./routes/session.ts";

const webDist = fileURLToPath(new URL("../../web/dist", import.meta.url));

export function createApp(context: AppContext, limits = defaultLimits): Express {
  const app = express();
  const limiters = createLimiters(limits);
  app.disable("x-powered-by");
  app.set("trust proxy", context.config.TRUST_PROXY_HOPS);
  app.use(protectionHeaders(context.config.SUPABASE_URL));

  const api = Router();
  api.use(limiters.perAddress);
  api.use(express.json({ limit: "2mb" }));
  api.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  api.get("/health", (_req, res) => {
    res.json({ ok: true });
  });
  api.use("/demo-login", limiters.demoLogin);
  api.use(sessionRoutes(context));
  api.use(requireUser(context));
  api.use("/me", limiters.accountChange, accountRoutes(context));
  api.use(requireOwnPassword);
  api.use(["/import", "/receipt-scan", "/reports"], limiters.heavyWork);
  api.post("/expenses/:id/receipts", limiters.heavyWork);
  api.use(companyRoutes(context));
  api.use(expenseRoutes(context));
  api.use(budgetRoutes(context));
  api.use(importRoutes(context));
  api.use(reportRoutes(context));
  api.use(scanRoutes(context));
  api.use(() => {
    throw notFound("Page");
  });
  app.use("/api", api);

  if (existsSync(webDist)) {
    app.use(express.static(webDist, { index: false }));
    app.get("/{*path}", (_req, res) => {
      res.sendFile("index.html", { root: webDist });
    });
  }
  app.use(handleErrors);
  return app;
}

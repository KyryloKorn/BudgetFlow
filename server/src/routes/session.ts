import { Router } from "express";
import { z } from "zod";
import type { AppContext } from "../context.ts";
import { actorOf, HttpError, parse } from "../http.ts";
import { requireUser } from "../auth.ts";
import { needsConsent, scanMode } from "../services/receipt-scan.ts";

export const demoEmails = {
  admin: "admin@budgetflow.demo",
  manager: "manager@budgetflow.demo",
  finance: "finance@budgetflow.demo",
} as const;

export function sessionRoutes(context: AppContext): Router {
  const { config, db, supabase } = context;
  const router = Router();

  router.get("/config", (_req, res) => {
    res.json({
      supabaseUrl: config.SUPABASE_URL,
      supabaseKey: config.SUPABASE_PUBLISHABLE_KEY,
      demoMode: config.DEMO_MODE,
      receiptScan: scanMode(config),
      receiptScanNeedsConsent: needsConsent(config),
    });
  });

  router.post("/demo-login", async (req, res) => {
    if (!config.DEMO_MODE) throw new HttpError(404, "Not found");
    const { role } = parse(z.object({ role: z.enum(["admin", "manager", "finance"]) }), req.body);
    const { data, error } = await supabase.auth.admin.generateLink({
      type: "magiclink",
      email: demoEmails[role],
    });
    if (error) throw error;
    res.json({ tokenHash: data.properties.hashed_token });
  });

  router.get("/me", requireUser(context), async (_req, res) => {
    const profile = await db.profile.findUniqueOrThrow({
      where: { id: actorOf(res).id },
      include: { department: true },
    });
    res.json({
      id: profile.id,
      email: profile.email,
      fullName: profile.fullName,
      role: profile.role,
      departmentId: profile.departmentId,
      departmentName: profile.department?.name ?? null,
      mustChangePassword: profile.mustChangePassword,
      hasSecondStep: profile.hasSecondStep,
    });
  });

  return router;
}

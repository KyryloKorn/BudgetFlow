import { Router } from "express";
import { z } from "zod";
import type { AppContext } from "../context.ts";
import { canManageBudgets } from "../domain/permissions.ts";
import type { Actor } from "../domain/types.ts";
import { actorOf, idParam, parse, requireAccess } from "../http.ts";
import { logActivity } from "../services/activity.ts";
import { toDecimal } from "../services/amounts.ts";
import { budgetsWithUsage } from "../services/budget-usage.ts";
import { buildDashboard } from "../services/dashboard.ts";

const year = z.coerce.number().int().min(2000).max(2100);
export const yearQuery = z.object({ year: year.default(() => new Date().getUTCFullYear()) });
const budgetSchema = z.object({
  departmentId: z.uuid("Choose a department"),
  categoryId: z.uuid().nullable(),
  year,
  month: z.int().min(1).max(12).nullable(),
  amountCents: z.int().min(0).max(999_999_999_999),
});

export const ownDepartment = (actor: Actor) => (actor.role === "manager" ? actor.departmentId : null);

export function budgetRoutes({ db }: AppContext): Router {
  const router = Router();

  router.get("/budgets", async (req, res) => {
    const query = parse(yearQuery, req.query);
    res.json(await budgetsWithUsage(db, query.year, ownDepartment(actorOf(res))));
  });

  router.put("/budgets", async (req, res) => {
    const actor = actorOf(res);
    requireAccess(canManageBudgets(actor));
    const { amountCents, ...scope } = parse(budgetSchema, req.body);
    const amount = toDecimal(amountCents);
    const id = await db.$transaction(async (tx) => {
      const existing = await tx.budget.findFirst({ where: scope });
      const budget = existing
        ? await tx.budget.update({ where: { id: existing.id }, data: { amount } })
        : await tx.budget.create({ data: { ...scope, amount } });
      await logActivity(tx, actor, existing ? "updated" : "created", "budget", budget.id, {
        ...scope,
        amountCents,
      });
      return budget.id;
    });
    res.json({ id });
  });

  router.delete("/budgets/:id", async (req, res) => {
    const actor = actorOf(res);
    requireAccess(canManageBudgets(actor));
    const id = idParam(req);
    await db.$transaction(async (tx) => {
      const { departmentId, categoryId, year, month } = await tx.budget.delete({ where: { id } });
      await logActivity(tx, actor, "deleted", "budget", id, {
        departmentId,
        categoryId,
        year,
        month,
      });
    });
    res.status(204).end();
  });

  router.get("/dashboard", async (req, res) => {
    const query = parse(yearQuery, req.query);
    res.json(await buildDashboard(db, query.year, ownDepartment(actorOf(res))));
  });

  return router;
}

import { Router } from "express";
import { z } from "zod";
import type { AppContext } from "../context.ts";
import { canManageBudgets } from "../domain/permissions.ts";
import type { Actor } from "../domain/types.ts";
import { actorOf, idParam, parse, requireAccess } from "../http.ts";
import { logActivity } from "../services/activity.ts";
import { toDecimal } from "../services/amounts.ts";
import { budgetsWithUsage, yearTotals } from "../services/budget-usage.ts";

const year = z.coerce.number().int().min(2000).max(2100);
const yearQuery = z.object({ year: year.default(() => new Date().getUTCFullYear()) });
const budgetSchema = z.object({
  departmentId: z.uuid("Choose a department"),
  categoryId: z.uuid().nullable(),
  year,
  month: z.int().min(1).max(12).nullable(),
  amountCents: z.int().min(0).max(999_999_999_999),
});

const ownDepartment = (actor: Actor) => (actor.role === "manager" ? actor.departmentId : null);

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
    const departmentId = ownDepartment(actorOf(res));
    const totals = await yearTotals(db, query.year, departmentId);
    const [budgets, departments, categories, pendingCount] = await Promise.all([
      budgetsWithUsage(db, query.year, departmentId, totals),
      db.department.findMany(),
      db.category.findMany(),
      db.expense.count({
        where: { status: "submitted", ...(departmentId ? { departmentId } : {}) },
      }),
    ]);

    const approved = totals.filter((total) => total.status === "approved");
    const sum = (rows: typeof totals) => rows.reduce((cents, row) => cents + row.amountCents, 0);
    const groupByName = (
      list: { id: string; name: string }[],
      key: "departmentId" | "categoryId",
    ) =>
      list
        .map(({ id, name }) => ({ name, cents: sum(approved.filter((row) => row[key] === id)) }))
        .filter((group) => group.cents > 0)
        .sort((a, b) => b.cents - a.cents);

    res.json({
      year: query.year,
      spentCents: sum(approved),
      pendingCents: sum(totals.filter((total) => total.status === "submitted")),
      pendingCount,
      budgetCents: budgets
        .filter((budget) => budget.categoryId === null && budget.month === null)
        .reduce((cents, budget) => cents + budget.amountCents, 0),
      byMonth: Array.from({ length: 12 }, (_, index) => ({
        month: index + 1,
        cents: sum(approved.filter((row) => Number(row.date.slice(5, 7)) === index + 1)),
      })),
      byDepartment: groupByName(departments, "departmentId"),
      byCategory: groupByName(categories, "categoryId"),
      alerts: budgets.filter((budget) => budget.usage.level !== "ok"),
    });
  });

  return router;
}

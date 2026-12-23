import type { Db } from "../context.ts";
import type { BudgetExpense } from "../domain/budget.ts";
import { budgetsWithUsage, yearTotals } from "./budget-usage.ts";

const sum = (rows: BudgetExpense[]) => rows.reduce((cents, row) => cents + row.amountCents, 0);

function spendingBy(
  key: "departmentId" | "categoryId",
  names: { id: string; name: string }[],
  approved: BudgetExpense[],
) {
  return names
    .map(({ id, name }) => ({ name, cents: sum(approved.filter((row) => row[key] === id)) }))
    .filter((group) => group.cents > 0)
    .sort((a, b) => b.cents - a.cents);
}

/** All figures of one year for the dashboard and the PDF, so both always agree. */
export async function buildDashboard(db: Db, year: number, departmentId: string | null) {
  const totals = await yearTotals(db, year, departmentId);
  const [budgets, departments, categories, pendingCount] = await Promise.all([
    budgetsWithUsage(db, year, departmentId, totals),
    db.department.findMany(),
    db.category.findMany(),
    db.expense.count({ where: { status: "submitted", ...(departmentId ? { departmentId } : {}) } }),
  ]);
  const approved = totals.filter((total) => total.status === "approved");

  return {
    year,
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
    byDepartment: spendingBy("departmentId", departments, approved),
    byCategory: spendingBy("categoryId", categories, approved),
    budgets,
    alerts: budgets.filter((budget) => budget.usage.level !== "ok"),
  };
}

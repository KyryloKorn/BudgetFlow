import type { DbOrTx } from "../context.ts";
import { budgetUsage, type BudgetExpense, type BudgetUsage } from "../domain/budget.ts";
import { Prisma } from "../generated/prisma/client.ts";
import { toCents } from "./amounts.ts";

export interface BudgetWithUsage {
  id: string;
  departmentId: string;
  departmentName: string;
  categoryId: string | null;
  categoryName: string | null;
  year: number;
  month: number | null;
  amountCents: number;
  usage: BudgetUsage;
}

/**
 * Adds up a year's approved and submitted expenses in the database. Each result
 * row stands for all expenses of one department, category, month and status, so
 * the budget calculation works on a few rows instead of the whole history.
 */
export async function yearTotals(
  db: DbOrTx,
  year: number,
  departmentId: string | null,
): Promise<BudgetExpense[]> {
  const byDepartment = departmentId
    ? Prisma.sql`AND department_id = ${departmentId}::uuid`
    : Prisma.empty;
  const rows = await db.$queryRaw<(Omit<BudgetExpense, "amountCents"> & { cents: bigint })[]>`
    SELECT department_id AS "departmentId",
           category_id AS "categoryId",
           to_char(expense_date, 'YYYY-MM') || '-01' AS "date",
           status::text AS "status",
           (sum(amount) * 100)::bigint AS "cents"
    FROM expenses
    WHERE expense_date >= make_date(${year}::int, 1, 1)
      AND expense_date < make_date(${year}::int + 1, 1, 1)
      AND status IN ('approved', 'submitted')
      ${byDepartment}
    GROUP BY 1, 2, 3, 4`;
  return rows.map(({ cents, ...row }) => ({ ...row, amountCents: Number(cents) }));
}

export async function budgetsWithUsage(
  db: DbOrTx,
  year: number,
  departmentId: string | null,
  totals?: BudgetExpense[],
): Promise<BudgetWithUsage[]> {
  const [budgets, expenses] = await Promise.all([
    db.budget.findMany({
      where: { year, ...(departmentId ? { departmentId } : {}) },
      include: { department: true, category: true },
      orderBy: [
        { department: { name: "asc" } },
        { month: { sort: "asc", nulls: "first" } },
        { category: { name: "asc" } },
      ],
    }),
    totals ?? yearTotals(db, year, departmentId),
  ]);
  return budgets.map((budget) => {
    const { id, categoryId, month } = budget;
    const amountCents = toCents(budget.amount);
    const scope = { departmentId: budget.departmentId, categoryId, year, month, amountCents };
    return {
      id,
      ...scope,
      departmentName: budget.department.name,
      categoryName: budget.category?.name ?? null,
      usage: budgetUsage(scope, expenses),
    };
  });
}

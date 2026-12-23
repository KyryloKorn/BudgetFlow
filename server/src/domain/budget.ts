import type { ExpenseStatus } from "./types.ts";

export interface BudgetScope {
  departmentId: string;
  categoryId: string | null;
  year: number;
  month: number | null;
  amountCents: number;
}

export interface BudgetExpense {
  departmentId: string;
  categoryId: string;
  date: string;
  status: ExpenseStatus;
  amountCents: number;
}

export type BudgetLevel = "ok" | "warning" | "limit";

export interface BudgetUsage {
  spentCents: number;
  pendingCents: number;
  remainingCents: number;
  percent: number | null;
  level: BudgetLevel;
}

const WARNING_PERCENT = 80;

function isInScope(budget: BudgetScope, expense: BudgetExpense): boolean {
  return (
    expense.departmentId === budget.departmentId &&
    (budget.categoryId === null || expense.categoryId === budget.categoryId) &&
    Number(expense.date.slice(0, 4)) === budget.year &&
    (budget.month === null || Number(expense.date.slice(5, 7)) === budget.month)
  );
}

export function budgetLevel(amountCents: number, spentCents: number): BudgetLevel {
  if (spentCents <= 0) return "ok";
  if (spentCents >= amountCents) return "limit";
  return spentCents * 100 >= amountCents * WARNING_PERCENT ? "warning" : "ok";
}

/**
 * Compares a budget with the expenses that fall into its department, category and
 * period. Only approved expenses are spent, submitted ones are shown as pending.
 */
export function budgetUsage(
  budget: BudgetScope,
  expenses: readonly BudgetExpense[],
): BudgetUsage {
  let spentCents = 0;
  let pendingCents = 0;
  for (const expense of expenses) {
    if (!isInScope(budget, expense)) continue;
    if (expense.status === "approved") spentCents += expense.amountCents;
    if (expense.status === "submitted") pendingCents += expense.amountCents;
  }
  const { amountCents } = budget;
  return {
    spentCents,
    pendingCents,
    remainingCents: amountCents - spentCents,
    percent: amountCents === 0 ? null : Math.floor((spentCents * 100) / amountCents),
    level: budgetLevel(amountCents, spentCents),
  };
}

import assert from "node:assert/strict";
import { test } from "node:test";
import { budgetLevel, budgetUsage, type BudgetExpense, type BudgetScope } from "./budget.ts";

const expense = (over: Partial<BudgetExpense> = {}): BudgetExpense => ({
  departmentId: "it",
  categoryId: "software",
  date: "2026-12-15",
  status: "approved",
  amountCents: 10_00,
  ...over,
});
const budget = (over: Partial<BudgetScope> = {}): BudgetScope => ({
  departmentId: "it",
  categoryId: "software",
  year: 2026,
  month: 12,
  amountCents: 100_00,
  ...over,
});

test("only approved expenses are spent, submitted ones are pending", () => {
  const usage = budgetUsage(budget(), [
    expense({ amountCents: 30_00 }),
    expense({ amountCents: 20_00, status: "submitted" }),
    expense({ amountCents: 7_00, status: "draft" }),
    expense({ amountCents: 9_00, status: "rejected" }),
  ]);
  assert.deepEqual(usage, {
    spentCents: 30_00,
    pendingCents: 20_00,
    remainingCents: 70_00,
    percent: 30,
    level: "ok",
  });
});

test("each budget counts only its own department, category and period", () => {
  const expenses = [
    expense(),
    expense({ categoryId: "travel" }),
    expense({ date: "2026-11-30" }),
    expense({ date: "2025-12-15" }),
    expense({ departmentId: "sales" }),
  ];
  const spent = (over: Partial<BudgetScope>) => budgetUsage(budget(over), expenses).spentCents;
  assert.equal(spent({}), 10_00);
  assert.equal(spent({ categoryId: null }), 20_00);
  assert.equal(spent({ month: null }), 20_00);
  assert.equal(spent({ categoryId: null, month: null }), 30_00);
});

test("warning starts at exactly 80%, limit at exactly 100%", () => {
  assert.equal(budgetLevel(100_00, 79_99), "ok");
  assert.equal(budgetLevel(100_00, 80_00), "warning");
  assert.equal(budgetLevel(100_00, 99_99), "warning");
  assert.equal(budgetLevel(100_00, 100_00), "limit");
});

test("overspending and a zero budget", () => {
  const over = budgetUsage(budget(), [expense({ amountCents: 150_00 })]);
  assert.equal(over.remainingCents, -50_00);
  assert.equal(over.percent, 150);
  assert.equal(over.level, "limit");

  const zero = budget({ amountCents: 0 });
  assert.equal(budgetUsage(zero, []).level, "ok");
  assert.equal(budgetUsage(zero, [expense()]).level, "limit");
  assert.equal(budgetUsage(zero, [expense()]).percent, null);
});

test("99.99% is not shown as 100%", () => {
  assert.equal(budgetUsage(budget(), [expense({ amountCents: 99_99 })]).percent, 99);
});

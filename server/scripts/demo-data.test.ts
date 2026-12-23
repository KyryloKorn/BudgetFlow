import assert from "node:assert/strict";
import { test } from "node:test";
import { buildDemoData } from "./demo-data.ts";
import type { DemoBudget, DemoData, DemoExpense } from "./demo-data.ts";

const TODAYS = ["2026-12-23", "2026-01-02", "2028-02-29", "2026-07-31"];
const STATE_TODAYS = ["2026-12-23", "2028-02-29", "2026-07-31"];
const DEPARTMENTS = ["Engineering", "Marketing", "Sales", "Operations"];
const CATEGORIES = ["Software", "Travel", "Equipment", "Advertising", "Office", "Training"];
const AMOUNT_RANGES_DOLLARS: Record<string, [number, number]> = {
  Software: [20, 900],
  Travel: [60, 1800],
  Equipment: [80, 2500],
  Advertising: [150, 3000],
  Office: [15, 400],
  Training: [100, 1500],
};
const REJECTION_STATUS = "rejected";
const DAY_MS = 86_400_000;
const RECENT_WINDOW_DAYS = 21;
const BUDGET_STEP_CENTS = 10_000;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function shiftDate(isoDate: string, days: number): string {
  const year = Number(isoDate.slice(0, 4));
  const month = Number(isoDate.slice(5, 7));
  const day = Number(isoDate.slice(8, 10));
  return new Date(Date.UTC(year, month - 1, day) + days * DAY_MS).toISOString().slice(0, 10);
}

function startYearOf(today: string): number {
  const year = Number(today.slice(0, 4));
  return Number(today.slice(5, 7)) < 3 ? year - 1 : year;
}

function yearOfDate(isoDate: string): number {
  return Number(isoDate.slice(0, 4));
}

function isRecent(expense: DemoExpense, today: string): boolean {
  return expense.date >= shiftDate(today, -RECENT_WINDOW_DAYS);
}

function approvedSpend(data: DemoData, department: string, year: number): number {
  return data.expenses
    .filter((expense) => expense.status === "approved" && expense.department === department && yearOfDate(expense.date) === year)
    .reduce((total, expense) => total + expense.amountCents, 0);
}

function yearlyDepartmentBudgets(data: DemoData, year: number): DemoBudget[] {
  return data.budgets.filter((budget) => budget.category === null && budget.month === null && budget.year === year);
}

function usageState(spent: number, budget: number): "over" | "near" | "low" {
  const usage = spent / budget;
  if (usage >= 1) {
    return "over";
  }
  return usage >= 0.8 ? "near" : "low";
}

function budgetKey(budget: DemoBudget): string {
  return [budget.department, budget.category ?? "*", budget.year, budget.month ?? "*"].join("|");
}

for (const today of TODAYS) {
  test(`departments and categories are fixed for ${today}`, () => {
    const data = buildDemoData(today);
    assert.deepEqual(data.departments, DEPARTMENTS);
    assert.deepEqual(data.categories, CATEGORIES);
  });

  test(`generates about 160 expenses for ${today}`, () => {
    const data = buildDemoData(today);
    assert.equal(data.expenses.length, 160);
  });

  test(`expense dates are valid, start at the right year and never exceed ${today}`, () => {
    const data = buildDemoData(today);
    const firstAllowed = `${startYearOf(today)}-01-01`;
    for (const expense of data.expenses) {
      assert.match(expense.date, DATE_PATTERN);
      assert.ok(expense.date >= firstAllowed, `${expense.date} before ${firstAllowed}`);
      assert.ok(expense.date <= today, `${expense.date} after ${today}`);
    }
    const earliest = data.expenses.reduce((min, expense) => (expense.date < min ? expense.date : min), today);
    assert.equal(yearOfDate(earliest), startYearOf(today));
  });

  test(`expenses use only known departments, categories and vendors for ${today}`, () => {
    const data = buildDemoData(today);
    for (const expense of data.expenses) {
      assert.ok(DEPARTMENTS.includes(expense.department));
      assert.ok(CATEGORIES.includes(expense.category));
      assert.notEqual(expense.vendor.trim(), "");
      assert.notEqual(expense.description.trim(), "");
    }
  });

  test(`amounts are integer cents within category ranges for ${today}`, () => {
    const data = buildDemoData(today);
    for (const expense of data.expenses) {
      const [minDollars, maxDollars] = AMOUNT_RANGES_DOLLARS[expense.category] ?? [0, 0];
      assert.ok(Number.isInteger(expense.amountCents));
      assert.ok(expense.amountCents >= minDollars * 100, `${expense.category} ${expense.amountCents}`);
      assert.ok(expense.amountCents <= maxDollars * 100, `${expense.category} ${expense.amountCents}`);
    }
  });

  test(`amounts are not mostly round numbers for ${today}`, () => {
    const data = buildDemoData(today);
    const nonRound = data.expenses.filter((expense) => expense.amountCents % 100 !== 0);
    assert.ok(nonRound.length >= data.expenses.length * 0.9);
  });

  test(`each category has at least five distinct vendors for ${today}`, () => {
    const data = buildDemoData(today);
    for (const category of CATEGORIES) {
      const vendors = new Set(data.expenses.filter((expense) => expense.category === category).map((expense) => expense.vendor));
      assert.ok(vendors.size >= 5, `${category} has ${vendors.size} vendors`);
    }
  });

  test(`older expenses are approved or rejected, about 8% rejected, for ${today}`, () => {
    const data = buildDemoData(today);
    const older = data.expenses.filter((expense) => !isRecent(expense, today));
    const rejected = older.filter((expense) => expense.status === REJECTION_STATUS);
    assert.ok(older.every((expense) => expense.status === "approved" || expense.status === REJECTION_STATUS));
    const share = rejected.length / older.length;
    assert.ok(share >= 0.03 && share <= 0.13, `rejected share ${share}`);
  });

  test(`recent expenses mix all four statuses and at least six are submitted for ${today}`, () => {
    const data = buildDemoData(today);
    const recent = data.expenses.filter((expense) => isRecent(expense, today));
    const statuses = new Set(recent.map((expense) => expense.status));
    assert.deepEqual([...statuses].sort(), ["approved", "draft", "rejected", "submitted"]);
    const submittedTotal = data.expenses.filter((expense) => expense.status === "submitted").length;
    assert.ok(submittedTotal >= 6, `submitted total ${submittedTotal}`);
  });

  test(`rejection reasons are set only for rejected expenses and include five or more kinds for ${today}`, () => {
    const data = buildDemoData(today);
    for (const expense of data.expenses) {
      if (expense.status === REJECTION_STATUS) {
        assert.ok(expense.rejectionReason !== null && expense.rejectionReason.trim() !== "");
      } else {
        assert.equal(expense.rejectionReason, null);
      }
    }
    const reasons = new Set(data.expenses.map((expense) => expense.rejectionReason));
    assert.ok(reasons.size >= 5, `distinct reasons ${reasons.size}`);
  });

  test(`budgets have the expected shape and no duplicates for ${today}`, () => {
    const data = buildDemoData(today);
    const year = yearOfDate(today);
    const month = Number(today.slice(5, 7));
    assert.equal(data.budgets.length, 12);
    assert.equal(data.budgets.filter((budget) => budget.category === null && budget.month === null).length, 4);
    assert.equal(data.budgets.filter((budget) => budget.category === null && budget.month === month).length, 4);
    assert.equal(data.budgets.filter((budget) => budget.category !== null && budget.month === null).length, 4);
    assert.ok(data.budgets.every((budget) => budget.year === year));
    const keys = new Set(data.budgets.map(budgetKey));
    assert.equal(keys.size, data.budgets.length);
    const pairs = new Set(data.budgets.filter((budget) => budget.category !== null).map((budget) => `${budget.department}|${budget.category}`));
    assert.equal(pairs.size, 4);
  });

  test(`budgets are positive whole hundreds of dollars for ${today}`, () => {
    const data = buildDemoData(today);
    for (const budget of data.budgets) {
      assert.ok(budget.amountCents > 0);
      assert.equal(budget.amountCents % BUDGET_STEP_CENTS, 0);
    }
  });

  test(`calling buildDemoData twice gives deep-equal results for ${today}`, () => {
    assert.deepEqual(buildDemoData(today), buildDemoData(today));
  });
}

for (const today of STATE_TODAYS) {
  test(`yearly department budgets show one over, one near and two low states for ${today}`, () => {
    const data = buildDemoData(today);
    const year = yearOfDate(today);
    const states = yearlyDepartmentBudgets(data, year).map((budget) =>
      usageState(approvedSpend(data, budget.department, year), budget.amountCents),
    );
    assert.equal(states.filter((state) => state === "over").length, 1);
    assert.equal(states.filter((state) => state === "near").length, 1);
    assert.equal(states.filter((state) => state === "low").length, 2);
  });
}

test("budgets stay positive with little data for 2026-01-02", () => {
  const data = buildDemoData("2026-01-02");
  assert.equal(data.budgets.length, 12);
  for (const budget of data.budgets) {
    assert.ok(budget.amountCents > 0);
  }
});

test("for 2026-01-02 expenses include 2025 data while budgets target 2026", () => {
  const data = buildDemoData("2026-01-02");
  assert.ok(data.expenses.some((expense) => expense.date.startsWith("2025-")));
  assert.ok(data.budgets.every((budget) => budget.year === 2026));
});

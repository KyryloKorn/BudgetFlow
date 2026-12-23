export interface DemoExpense {
  department: string;
  category: string;
  vendor: string;
  description: string;
  amountCents: number;
  date: string;
  status: "draft" | "submitted" | "approved" | "rejected";
  rejectionReason: string | null;
}

export interface DemoBudget {
  department: string;
  category: string | null;
  year: number;
  month: number | null;
  amountCents: number;
}

export interface DemoData {
  departments: string[];
  categories: string[];
  budgets: DemoBudget[];
  expenses: DemoExpense[];
}

type ExpenseStatus = DemoExpense["status"];
type BudgetScope = Omit<DemoBudget, "amountCents">;

interface VendorSpec {
  vendor: string;
  description: string;
}

interface CategorySpec {
  category: string;
  minDollars: number;
  maxDollars: number;
  vendors: VendorSpec[];
}

interface DepartmentBudgetTarget {
  department: string;
  ratio: number;
}

interface CategoryBudgetTarget {
  department: string;
  category: string;
  ratio: number;
}

const DAY_MS = 86_400_000;
const DEMO_SEED = 20261223;
const EXPENSE_COUNT = 160;
const RECENT_WINDOW_DAYS = 21;
const OLDER_REJECTION_RATE = 0.08;
const BUDGET_STEP_CENTS = 10_000;
const MONTHLY_BUDGET_RATIO = 0.7;
const MIN_MONTHLY_BUDGET_CENTS = 300_000;

const DEPARTMENTS: string[] = ["Engineering", "Marketing", "Sales", "Operations"];

const REJECTION_REASONS: string[] = [
  "Receipt is missing",
  "Amount does not match receipt",
  "Missing business purpose",
  "Duplicate submission",
  "Over the policy limit",
  "Vendor not on the approved list",
  "Submitted after the deadline",
];

const RECENT_STATUSES: ExpenseStatus[] = [
  "submitted", "approved", "draft", "submitted",
  "rejected", "approved", "submitted", "draft",
  "approved", "submitted", "rejected", "draft",
  "submitted", "approved", "submitted", "draft",
];

const CATEGORIES: CategorySpec[] = [
  {
    category: "Software",
    minDollars: 20,
    maxDollars: 900,
    vendors: [
      { vendor: "Kestrel Dev Tools", description: "Developer IDE licenses" },
      { vendor: "Lumen Notes Pro", description: "Team note-taking workspace" },
      { vendor: "Harbor Analytics Suite", description: "Product analytics seats" },
      { vendor: "Quillfeather Docs", description: "Document editing subscription" },
      { vendor: "Tidewater CI Cloud", description: "Build minutes overage" },
      { vendor: "Bramble Design Kit", description: "UI design tool seat" },
    ],
  },
  {
    category: "Travel",
    minDollars: 60,
    maxDollars: 1800,
    vendors: [
      { vendor: "Skyline Air Booking", description: "Client visit flight" },
      { vendor: "Aurora Rail Passes", description: "Intercity train ticket" },
      { vendor: "Meridian Hotel Group", description: "Business trip lodging" },
      { vendor: "Cobalt Car Share", description: "Rental car for site visit" },
      { vendor: "Juniper Taxi Co", description: "Airport transfer" },
      { vendor: "Ember Conference Lodge", description: "Conference accommodation" },
    ],
  },
  {
    category: "Equipment",
    minDollars: 80,
    maxDollars: 2500,
    vendors: [
      { vendor: "Granite Peak Hardware", description: "Replacement laptop" },
      { vendor: "Vellum Monitor Supply", description: "27-inch display" },
      { vendor: "Orchid Ergonomic Chairs", description: "Standing desk chair" },
      { vendor: "Pinecrest Office Tech", description: "Docking station" },
      { vendor: "Sablewood Keyboard Co", description: "Mechanical keyboard" },
      { vendor: "Driftline Headset Store", description: "Noise-cancelling headset" },
    ],
  },
  {
    category: "Advertising",
    minDollars: 150,
    maxDollars: 3000,
    vendors: [
      { vendor: "Beacon Ad Network", description: "Display campaign spend" },
      { vendor: "Saffron Social Campaigns", description: "Paid social promotion" },
      { vendor: "Fernhill Print Media", description: "Trade magazine ad" },
      { vendor: "Moonlight Outdoor Billboards", description: "Billboard rental" },
      { vendor: "Copperleaf Podcast Sponsorship", description: "Podcast sponsorship slot" },
      { vendor: "Quartz Search Ads", description: "Search keyword campaign" },
    ],
  },
  {
    category: "Office",
    minDollars: 15,
    maxDollars: 400,
    vendors: [
      { vendor: "Maple Stationery Supply", description: "Notebooks and pens" },
      { vendor: "Cedar Coffee Roasters", description: "Office coffee beans" },
      { vendor: "Brightwater Cleaning Services", description: "Extra office cleaning" },
      { vendor: "Ironbark Snacks Market", description: "Pantry restock" },
      { vendor: "Willow Print Shop", description: "Printed client packets" },
      { vendor: "Sparrow Courier Express", description: "Document courier" },
    ],
  },
  {
    category: "Training",
    minDollars: 100,
    maxDollars: 1500,
    vendors: [
      { vendor: "Evergreen Learning Academy", description: "Online course seat" },
      { vendor: "Summit Bootcamp Online", description: "Weekend bootcamp enrollment" },
      { vendor: "Oakridge Certification Center", description: "Certification exam fee" },
      { vendor: "Parallax Workshop Series", description: "One-day workshop" },
      { vendor: "Redwood Conference Pass", description: "Industry conference ticket" },
      { vendor: "Atlas Coaching Studio", description: "Leadership coaching session" },
    ],
  },
];

const DEPARTMENT_BUDGET_TARGETS: DepartmentBudgetTarget[] = [
  { department: "Engineering", ratio: 1.12 },
  { department: "Marketing", ratio: 0.9 },
  { department: "Sales", ratio: 0.5 },
  { department: "Operations", ratio: 0.45 },
];

const CATEGORY_BUDGET_TARGETS: CategoryBudgetTarget[] = [
  { department: "Engineering", category: "Software", ratio: 0.5 },
  { department: "Marketing", category: "Advertising", ratio: 0.5 },
  { department: "Sales", category: "Travel", ratio: 0.5 },
  { department: "Operations", category: "Office", ratio: 0.5 },
];

/** Builds deterministic demo expenses and budgets for a fictional company, ending on `today` (YYYY-MM-DD). */
export function buildDemoData(today: string): DemoData {
  const todayDay = toDayNumber(today);
  const startDay = toDayNumber(`${firstYearOf(today)}-01-01`);
  const random = createRandom(DEMO_SEED);
  const expenses = buildExpenses(todayDay, startDay, random);
  return {
    departments: [...DEPARTMENTS],
    categories: CATEGORIES.map((spec) => spec.category),
    budgets: buildBudgets(today, expenses),
    expenses,
  };
}

function firstYearOf(today: string): number {
  return monthOf(today) < 3 ? yearOf(today) - 1 : yearOf(today);
}

function yearOf(isoDate: string): number {
  return Number(isoDate.slice(0, 4));
}

function monthOf(isoDate: string): number {
  return Number(isoDate.slice(5, 7));
}

function toDayNumber(isoDate: string): number {
  const year = yearOf(isoDate);
  const month = monthOf(isoDate);
  const day = Number(isoDate.slice(8, 10));
  return Date.UTC(year, month - 1, day) / DAY_MS;
}

function toIsoDate(dayNumber: number): string {
  return new Date(dayNumber * DAY_MS).toISOString().slice(0, 10);
}

function createRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function randomInt(random: () => number, min: number, max: number): number {
  return min + Math.floor(random() * (max - min + 1));
}

function pick<T>(items: readonly T[], random: () => number): T {
  const item = items[Math.floor(random() * items.length)];
  if (item === undefined) {
    throw new Error("pick() requires a non-empty list");
  }
  return item;
}

function buildExpenses(todayDay: number, startDay: number, random: () => number): DemoExpense[] {
  const olderEndDay = todayDay - RECENT_WINDOW_DAYS - 1;
  const olderCount = EXPENSE_COUNT - RECENT_STATUSES.length;
  const olderExpenses = Array.from({ length: olderCount }, () => {
    const day = randomInt(random, startDay, olderEndDay);
    const status: ExpenseStatus = random() < OLDER_REJECTION_RATE ? "rejected" : "approved";
    return buildExpense(day, status, random);
  });
  const recentExpenses = RECENT_STATUSES.map((status) => {
    const day = randomInt(random, todayDay - RECENT_WINDOW_DAYS, todayDay);
    return buildExpense(day, status, random);
  });
  return [...olderExpenses, ...recentExpenses].sort(compareByDate);
}

function buildExpense(dayNumber: number, status: ExpenseStatus, random: () => number): DemoExpense {
  const spec = pick(CATEGORIES, random);
  const vendor = pick(spec.vendors, random);
  return {
    department: pick(DEPARTMENTS, random),
    category: spec.category,
    vendor: vendor.vendor,
    description: vendor.description,
    amountCents: randomInt(random, spec.minDollars * 100, spec.maxDollars * 100),
    date: toIsoDate(dayNumber),
    status,
    rejectionReason: status === "rejected" ? pick(REJECTION_REASONS, random) : null,
  };
}

function compareByDate(first: DemoExpense, second: DemoExpense): number {
  if (first.date < second.date) {
    return -1;
  }
  return first.date > second.date ? 1 : 0;
}

function buildBudgets(today: string, expenses: DemoExpense[]): DemoBudget[] {
  const year = yearOf(today);
  const month = monthOf(today);
  const yearlyDepartment = DEPARTMENT_BUDGET_TARGETS.map((target) =>
    makeBudget(expenses, { department: target.department, category: null, year, month: null }, target.ratio),
  );
  const monthlyDepartment = DEPARTMENTS.map((department) =>
    makeBudget(expenses, { department, category: null, year, month }, MONTHLY_BUDGET_RATIO),
  );
  const yearlyCategory = CATEGORY_BUDGET_TARGETS.map((target) =>
    makeBudget(expenses, { department: target.department, category: target.category, year, month: null }, target.ratio),
  );
  return [...yearlyDepartment, ...monthlyDepartment, ...yearlyCategory];
}

function makeBudget(expenses: DemoExpense[], scope: BudgetScope, ratio: number): DemoBudget {
  const spent = approvedSpendInScope(expenses, scope);
  const minimum = scope.month === null ? BUDGET_STEP_CENTS : MIN_MONTHLY_BUDGET_CENTS;
  return { ...scope, amountCents: Math.max(minimum, budgetAmount(spent, ratio)) };
}

function approvedSpendInScope(expenses: DemoExpense[], scope: BudgetScope): number {
  return expenses
    .filter((expense) => expense.status === "approved" && isInScope(expense, scope))
    .reduce((total, expense) => total + expense.amountCents, 0);
}

function isInScope(expense: DemoExpense, scope: BudgetScope): boolean {
  return (
    expense.department === scope.department &&
    (scope.category === null || expense.category === scope.category) &&
    yearOf(expense.date) === scope.year &&
    (scope.month === null || monthOf(expense.date) === scope.month)
  );
}

function budgetAmount(spentCents: number, ratio: number): number {
  return Math.round(spentCents / ratio / BUDGET_STEP_CENTS) * BUDGET_STEP_CENTS;
}

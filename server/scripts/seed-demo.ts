import { randomBytes } from "node:crypto";
import type { AppContext } from "../src/context.ts";
import type { Role } from "../src/domain/types.ts";
import { demoEmails } from "../src/routes/session.ts";
import { toDate, toDateText, toDecimal } from "../src/services/amounts.ts";
import { maxReceiptBytes, receiptBucket } from "../src/services/receipts.ts";
import { buildDemoData } from "./demo-data.ts";

interface DemoPerson {
  email: string;
  fullName: string;
  role: Role;
  department: string | null;
}

const people: DemoPerson[] = [
  { email: demoEmails.admin, fullName: "Alex Morgan", role: "admin", department: null },
  { email: demoEmails.finance, fullName: "Dana Whitfield", role: "finance", department: null },
  { email: demoEmails.manager, fullName: "Sam Carter", role: "manager", department: "Marketing" },
  { email: "engineering@budgetflow.demo", fullName: "Robin Hale", role: "manager", department: "Engineering" },
  { email: "sales@budgetflow.demo", fullName: "Jamie Brooks", role: "manager", department: "Sales" },
  { email: "operations@budgetflow.demo", fullName: "Taylor Quinn", role: "manager", department: "Operations" },
];

async function ensureLogins({ supabase }: AppContext): Promise<Map<string, string>> {
  const { data, error } = await supabase.auth.admin.listUsers({ perPage: 1000 });
  if (error) throw error;
  const ids = new Map(data.users.map((user) => [user.email ?? "", user.id]));
  for (const { email } of people) {
    if (ids.has(email)) continue;
    const created = await supabase.auth.admin.createUser({
      email,
      password: randomBytes(24).toString("base64url"),
      email_confirm: true,
    });
    if (created.error) throw created.error;
    ids.set(email, created.data.user.id);
  }
  return ids;
}

export async function ensureBucket({ supabase }: AppContext) {
  const { error } = await supabase.storage.createBucket(receiptBucket, {
    public: false,
    fileSizeLimit: maxReceiptBytes,
  });
  if (error && !/already exists/i.test(error.message)) throw error;
}

/**
 * Replaces everything in the database with the demo company: people, budgets and
 * a year of expenses with a matching history. Refuses to run outside demo mode,
 * because it deletes all existing data first.
 */
export async function seedDemo(context: AppContext, today = toDateText(new Date())) {
  if (!context.config.DEMO_MODE) throw new Error("Demo data needs DEMO_MODE=true");
  const { db } = context;
  const demo = buildDemoData(today);
  const logins = await ensureLogins(context);
  await ensureBucket(context);

  await db.$transaction(async (tx) => {
    await tx.$executeRaw`
      TRUNCATE departments, categories, profiles, budgets, expenses, receipts, activity_log
      RESTART IDENTITY`;

    const departments = await tx.department.createManyAndReturn({
      data: demo.departments.map((name) => ({ name })),
    });
    const categories = await tx.category.createManyAndReturn({
      data: demo.categories.map((name) => ({ name })),
    });
    const departmentId = (name: string) => departments.find((item) => item.name === name)!.id;
    const categoryId = (name: string) => categories.find((item) => item.name === name)!.id;
    const personId = (email: string) => logins.get(email)!;
    const authorOf = (department: string) =>
      personId(people.find((person) => person.department === department)!.email);
    const financeId = personId(demoEmails.finance);

    await tx.profile.createMany({
      data: people.map(({ department, ...person }) => ({
        ...person,
        id: personId(person.email),
        departmentId: department && departmentId(department),
      })),
    });
    await tx.budget.createMany({
      data: demo.budgets.map((budget) => ({
        departmentId: departmentId(budget.department),
        categoryId: budget.category && categoryId(budget.category),
        year: budget.year,
        month: budget.month,
        amount: toDecimal(budget.amountCents),
      })),
    });

    const at = (date: string, hour: number) => new Date(`${date}T${String(hour).padStart(2, "0")}:00:00Z`);
    const expenses = await tx.expense.createManyAndReturn({
      data: demo.expenses.map((expense) => {
        const isDecided = expense.status === "approved" || expense.status === "rejected";
        return {
          departmentId: departmentId(expense.department),
          categoryId: categoryId(expense.category),
          authorId: authorOf(expense.department),
          vendor: expense.vendor,
          description: expense.description,
          amount: toDecimal(expense.amountCents),
          expenseDate: toDate(expense.date),
          status: expense.status,
          createdAt: at(expense.date, 9),
          submittedAt: expense.status === "draft" ? null : at(expense.date, 10),
          decidedById: isDecided ? financeId : null,
          decidedAt: isDecided ? at(expense.date, 14) : null,
          rejectionReason: expense.rejectionReason,
        };
      }),
    });

    const history = expenses.flatMap((expense) => {
      const entry = (action: string, actorId: string, createdAt: Date) => ({
        action,
        actorId,
        createdAt,
        entityType: "expense",
        entityId: expense.id,
        details: { vendor: expense.vendor, amountCents: expense.amount.mul(100).toNumber() },
      });
      return [
        ...(expense.submittedAt ? [entry("submitted", expense.authorId, expense.submittedAt)] : []),
        ...(expense.decidedAt ? [entry(expense.status, financeId, expense.decidedAt)] : []),
      ];
    });
    history.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    await tx.activityLog.createMany({ data: history });
  });
}

import { z } from "zod";
import type { Actor } from "../domain/types.ts";
import { Prisma } from "../generated/prisma/client.ts";
import { toCents, toDate, toDateText } from "./amounts.ts";

export const dateText = z.iso.date("Enter a valid date");

export const latestDate = (extraDays = 1) =>
  toDateText(new Date(Date.now() + extraDays * 24 * 60 * 60 * 1000));

export const expenseSchema = z.object({
  categoryId: z.uuid("Choose a category"),
  vendor: z.string().trim().min(1, "Enter a vendor").max(200),
  description: z.string().trim().max(1000).default(""),
  amountCents: z.int().min(1, "Enter an amount above zero").max(999_999_999_999),
  expenseDate: dateText
    .refine((date) => date >= "2000-01-01", "The date is too old")
    .refine((date) => date <= latestDate(), "The date is in the future"),
});

export const expenseFilterSchema = z.object({
  status: z.enum(["draft", "submitted", "approved", "rejected"]).optional(),
  departmentId: z.uuid().optional(),
  categoryId: z.uuid().optional(),
  from: dateText.optional(),
  to: dateText.optional(),
  search: z.string().trim().max(200).optional(),
});
export type ExpenseFilter = z.infer<typeof expenseFilterSchema>;

export const expenseInclude = {
  department: true,
  category: true,
  author: true,
  decidedBy: true,
  receipts: { orderBy: { createdAt: "asc" } },
} satisfies Prisma.ExpenseInclude;

type FullExpense = Prisma.ExpenseGetPayload<{ include: typeof expenseInclude }>;

/**
 * Combines the filter from the screen with what this person may see at all, in
 * line with canViewExpense: managers only see their department, and drafts are
 * only shown to their author.
 */
export function visibleExpenses(actor: Actor, filter: ExpenseFilter): Prisma.ExpenseWhereInput {
  const conditions: Prisma.ExpenseWhereInput[] = [
    { OR: [{ status: { not: "draft" } }, { authorId: actor.id }] },
  ];
  if (actor.role === "manager") conditions.push({ departmentId: actor.departmentId ?? "" });
  if (filter.status) conditions.push({ status: filter.status });
  if (filter.departmentId) conditions.push({ departmentId: filter.departmentId });
  if (filter.categoryId) conditions.push({ categoryId: filter.categoryId });
  if (filter.from) conditions.push({ expenseDate: { gte: toDate(filter.from) } });
  if (filter.to) conditions.push({ expenseDate: { lte: toDate(filter.to) } });
  if (filter.search) {
    const contains = { contains: filter.search, mode: "insensitive" } as const;
    conditions.push({ OR: [{ vendor: contains }, { description: contains }] });
  }
  return { AND: conditions };
}

export const toExpenseDto = (expense: FullExpense) => ({
  id: expense.id,
  departmentId: expense.departmentId,
  departmentName: expense.department.name,
  categoryId: expense.categoryId,
  categoryName: expense.category.name,
  authorId: expense.authorId,
  authorName: expense.author.fullName,
  vendor: expense.vendor,
  description: expense.description,
  amountCents: toCents(expense.amount),
  expenseDate: toDateText(expense.expenseDate),
  status: expense.status,
  submittedAt: expense.submittedAt,
  decidedAt: expense.decidedAt,
  decidedByName: expense.decidedBy?.fullName ?? null,
  rejectionReason: expense.rejectionReason,
  receipts: expense.receipts.map(({ id, fileName, mimeType, sizeBytes }) => ({
    id,
    fileName,
    mimeType,
    sizeBytes,
  })),
});

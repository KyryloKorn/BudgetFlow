import { Router } from "express";
import { z } from "zod";
import type { AppContext, DbOrTx } from "../context.ts";
import {
  canCreateExpense,
  canDecideExpense,
  canDeleteExpense,
  canEditExpense,
  canViewExpense,
} from "../domain/permissions.ts";
import type { Actor } from "../domain/types.ts";
import type { Prisma } from "../generated/prisma/client.ts";
import {
  actorOf,
  fileOf,
  HttpError,
  idParam,
  notFound,
  parse,
  requireAccess,
  uploadOne,
} from "../http.ts";
import { logActivity } from "../services/activity.ts";
import { toCents, toDate, toDateText, toDecimal } from "../services/amounts.ts";
import { budgetsWithUsage } from "../services/budget-usage.ts";
import {
  expenseFilterSchema,
  expenseInclude,
  expenseSchema,
  toExpenseDto,
  visibleExpenses,
} from "../services/expenses.ts";
import {
  checkReceiptFile,
  maxReceiptBytes,
  maxReceiptsPerExpense,
  receiptLink,
  removeStoredReceipts,
  storeReceipt,
} from "../services/receipts.ts";

const listSchema = expenseFilterSchema.extend({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  sort: z.enum(["expenseDate", "amount", "vendor", "status"]).default("expenseDate"),
  order: z.enum(["asc", "desc"]).default("desc"),
});

const changedMeanwhile = () =>
  new HttpError(409, "This expense was changed by someone else. Reload the page.");

async function findExpense(db: DbOrTx, actor: Actor, id: string) {
  const expense = await db.expense.findUnique({ where: { id }, include: expenseInclude });
  if (!expense || !canViewExpense(actor, expense)) throw notFound("Expense");
  return expense;
}

async function requireActiveCategory(db: DbOrTx, id: string) {
  const category = await db.category.findUnique({ where: { id } });
  if (!category?.isActive) throw new HttpError(400, "Choose another category");
}

export function expenseRoutes(context: AppContext): Router {
  const { db } = context;
  const router = Router();

  router.get("/expenses", async (req, res) => {
    const { page, pageSize, sort, order, ...filter } = parse(listSchema, req.query);
    const where = visibleExpenses(actorOf(res), filter);
    const [items, summary] = await Promise.all([
      db.expense.findMany({
        where,
        include: expenseInclude,
        orderBy: [{ [sort]: order }, { createdAt: "desc" }, { id: "asc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      db.expense.aggregate({ where, _count: true, _sum: { amount: true } }),
    ]);
    res.json({
      items: items.map(toExpenseDto),
      total: summary._count,
      totalCents: summary._sum.amount ? toCents(summary._sum.amount) : 0,
      pageSize,
    });
  });

  router.get("/expenses/:id", async (req, res) => {
    res.json(toExpenseDto(await findExpense(db, actorOf(res), idParam(req))));
  });

  router.post("/expenses", async (req, res) => {
    const actor = actorOf(res);
    const { departmentId } = actor;
    if (!departmentId) throw new HttpError(403, "Only department managers create expenses");
    requireAccess(canCreateExpense(actor, departmentId));
    const { amountCents, expenseDate, ...data } = parse(expenseSchema, req.body);
    await requireActiveCategory(db, data.categoryId);
    const expense = await db.$transaction(async (tx) => {
      const created = await tx.expense.create({
        data: {
          ...data,
          departmentId,
          authorId: actor.id,
          amount: toDecimal(amountCents),
          expenseDate: toDate(expenseDate),
        },
        include: expenseInclude,
      });
      await logActivity(tx, actor, "created", "expense", created.id, {
        vendor: data.vendor,
        amountCents,
      });
      return created;
    });
    res.status(201).json(toExpenseDto(expense));
  });

  router.put("/expenses/:id", async (req, res) => {
    const actor = actorOf(res);
    const id = idParam(req);
    const { amountCents, expenseDate, ...data } = parse(expenseSchema, req.body);
    const before = await findExpense(db, actor, id);
    requireAccess(canEditExpense(actor, before));
    if (data.categoryId !== before.categoryId) await requireActiveCategory(db, data.categoryId);
    const expense = await db.$transaction(async (tx) => {
      const { count } = await tx.expense.updateMany({
        where: { id, status: before.status },
        data: { ...data, amount: toDecimal(amountCents), expenseDate: toDate(expenseDate) },
      });
      if (count === 0) throw changedMeanwhile();
      await logActivity(tx, actor, "updated", "expense", id, { vendor: data.vendor, amountCents });
      return findExpense(tx, actor, id);
    });
    res.json(toExpenseDto(expense));
  });

  router.delete("/expenses/:id", async (req, res) => {
    const actor = actorOf(res);
    const id = idParam(req);
    const expense = await findExpense(db, actor, id);
    requireAccess(canDeleteExpense(actor, expense));
    await db.$transaction(async (tx) => {
      const { count } = await tx.expense.deleteMany({ where: { id, status: "draft" } });
      if (count === 0) throw changedMeanwhile();
      await logActivity(tx, actor, "deleted", "expense", id, { vendor: expense.vendor });
    });
    await removeStoredReceipts(context, expense.receipts.map((receipt) => receipt.storagePath));
    res.status(204).end();
  });

  /**
   * Moves an expense to its next status. The update only matches while the
   * status is still the one the person saw, so two people clicking at the same
   * time cannot both decide, and the loser gets a clear message.
   */
  async function changeStatus(
    actor: Actor,
    id: string,
    isAllowed: typeof canDecideExpense,
    action: "submitted" | "approved" | "rejected",
    data: Prisma.ExpenseUncheckedUpdateManyInput,
  ) {
    return db.$transaction(async (tx) => {
      const before = await findExpense(tx, actor, id);
      requireAccess(isAllowed(actor, before));
      const { count } = await tx.expense.updateMany({
        where: { id, status: before.status },
        data: { ...data, status: action },
      });
      if (count === 0) throw changedMeanwhile();
      await logActivity(tx, actor, action, "expense", id, {
        vendor: before.vendor,
        amountCents: toCents(before.amount),
        ...(data.rejectionReason ? { reason: String(data.rejectionReason) } : {}),
      });
      return findExpense(tx, actor, id);
    });
  }

  router.post("/expenses/:id/submit", async (req, res) => {
    const expense = await changeStatus(actorOf(res), idParam(req), canEditExpense, "submitted", {
      submittedAt: new Date(),
      decidedById: null,
      decidedAt: null,
      rejectionReason: null,
    });
    res.json(toExpenseDto(expense));
  });

  router.post("/expenses/:id/approve", async (req, res) => {
    const actor = actorOf(res);
    const expense = await changeStatus(actor, idParam(req), canDecideExpense, "approved", {
      decidedById: actor.id,
      decidedAt: new Date(),
    });
    const [year, month] = toDateText(expense.expenseDate).split("-").map(Number);
    const budgets = await budgetsWithUsage(db, year!, expense.departmentId);
    res.json({
      expense: toExpenseDto(expense),
      alerts: budgets.filter(
        (budget) =>
          budget.usage.level !== "ok" &&
          (budget.month === null || budget.month === month) &&
          (budget.categoryId === null || budget.categoryId === expense.categoryId),
      ),
    });
  });

  router.post("/expenses/:id/reject", async (req, res) => {
    const actor = actorOf(res);
    const { reason } = parse(
      z.object({ reason: z.string().trim().min(1, "Write a reason").max(500) }),
      req.body,
    );
    const expense = await changeStatus(actor, idParam(req), canDecideExpense, "rejected", {
      decidedById: actor.id,
      decidedAt: new Date(),
      rejectionReason: reason,
    });
    res.json(toExpenseDto(expense));
  });

  router.post("/expenses/:id/receipts", uploadOne(maxReceiptBytes), async (req, res) => {
    const actor = actorOf(res);
    const id = idParam(req);
    const expense = await findExpense(db, actor, id);
    requireAccess(canEditExpense(actor, expense));
    if (expense.receipts.length >= maxReceiptsPerExpense) {
      throw new HttpError(400, `An expense can have at most ${maxReceiptsPerExpense} receipts`);
    }
    const file = fileOf(req);
    const mimeType = checkReceiptFile(file.buffer);
    const storagePath = await storeReceipt(context, id, file.buffer, mimeType);
    try {
      await db.receipt.create({
        data: {
          expenseId: id,
          storagePath,
          fileName: file.originalname.slice(0, 200),
          mimeType,
          sizeBytes: file.size,
        },
      });
    } catch (error) {
      await removeStoredReceipts(context, [storagePath]);
      throw error;
    }
    res.status(201).json(toExpenseDto(await findExpense(db, actor, id)));
  });

  router.get("/receipts/:id", async (req, res) => {
    const receipt = await db.receipt.findUnique({
      where: { id: idParam(req) },
      include: { expense: true },
    });
    if (!receipt || !canViewExpense(actorOf(res), receipt.expense)) throw notFound("Receipt");
    res.json({ url: await receiptLink(context, receipt.storagePath) });
  });

  router.delete("/receipts/:id", async (req, res) => {
    const actor = actorOf(res);
    const receipt = await db.receipt.findUnique({
      where: { id: idParam(req) },
      include: { expense: true },
    });
    if (!receipt || !canViewExpense(actor, receipt.expense)) throw notFound("Receipt");
    requireAccess(canEditExpense(actor, receipt.expense));
    await db.receipt.delete({ where: { id: receipt.id } });
    await removeStoredReceipts(context, [receipt.storagePath]);
    res.status(204).end();
  });

  return router;
}

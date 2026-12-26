import { Router } from "express";
import { z } from "zod";
import type { AppContext } from "../context.ts";
import {
  checkImportRows,
  ImportFileError,
  MAX_IMPORT_ROWS,
} from "../domain/import-parser.ts";
import { canCreateExpense } from "../domain/permissions.ts";
import type { Actor } from "../domain/types.ts";
import { actorOf, fileOf, forbidden, HttpError, parse, uploadOne } from "../http.ts";
import { logActivity } from "../services/activity.ts";
import { toCents, toDate, toDateText, toDecimal } from "../services/amounts.ts";
import { readUploadedFile, type FileKind } from "../services/import-file.ts";
import { expenseSchema, latestDate, visibleExpenses } from "../services/expenses.ts";

const maxImportBytes = 2 * 1024 * 1024;

const importSchema = z.object({
  submit: z.boolean(),
  rows: z.array(expenseSchema).min(1, "Choose at least one row").max(MAX_IMPORT_ROWS),
});

function departmentOf(actor: Actor): string {
  if (!actor.departmentId || !canCreateExpense(actor, actor.departmentId)) throw forbidden();
  return actor.departmentId;
}

function fileKind(name: string): FileKind {
  const extension = /\.(csv|xlsx)$/i.exec(name)?.[1]?.toLowerCase();
  if (!extension) throw new HttpError(400, "Choose a .csv or .xlsx file");
  return extension as FileKind;
}

export function importRoutes({ db }: AppContext): Router {
  const router = Router();

  router.post("/import/preview", uploadOne(maxImportBytes), async (req, res) => {
    const actor = actorOf(res);
    departmentOf(actor);
    const file = fileOf(req);
    const kind = fileKind(file.originalname);
    try {
      const rows = await readUploadedFile(file.buffer, kind);
      const [categories, existing] = await Promise.all([
        db.category.findMany({ where: { isActive: true } }),
        db.expense.findMany({
          where: visibleExpenses(actor, {}),
          select: { expenseDate: true, vendor: true, amount: true },
        }),
      ]);
      res.json(
        checkImportRows(rows, {
          categories,
          today: latestDate(),
          existing: existing.map((expense) => ({
            date: toDateText(expense.expenseDate),
            vendor: expense.vendor,
            amountCents: toCents(expense.amount),
          })),
        }),
      );
    } catch (error) {
      if (error instanceof ImportFileError) throw new HttpError(400, error.message);
      throw error;
    }
  });

  /**
   * Stores the rows the person confirmed in the preview. They come back from the
   * browser, so they are checked again in full, and either all are saved or none.
   */
  router.post("/import", async (req, res) => {
    const actor = actorOf(res);
    const departmentId = departmentOf(actor);
    const { rows, submit } = parse(importSchema, req.body);
    const categoryIds = [...new Set(rows.map((row) => row.categoryId))];
    const submittedAt = submit ? new Date() : null;

    await db.$transaction(async (tx) => {
      const known = await tx.category.count({ where: { id: { in: categoryIds }, isActive: true } });
      if (known !== categoryIds.length) {
        throw new HttpError(409, "A category was changed meanwhile. Upload the file again.");
      }
      await tx.expense.createMany({
        data: rows.map(({ amountCents, expenseDate, ...row }) => ({
          ...row,
          departmentId,
          authorId: actor.id,
          amount: toDecimal(amountCents),
          expenseDate: toDate(expenseDate),
          status: submit ? ("submitted" as const) : ("draft" as const),
          submittedAt,
        })),
      });
      await logActivity(tx, actor, submit ? "imported and submitted" : "imported", "expense", null, {
        count: rows.length,
        amountCents: rows.reduce((sum, row) => sum + row.amountCents, 0),
      });
    });
    res.status(201).json({ count: rows.length });
  });

  return router;
}

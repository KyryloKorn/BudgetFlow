import { Router } from "express";
import type { AppContext } from "../context.ts";
import { canCreateExpense } from "../domain/permissions.ts";
import { actorOf, fileOf, HttpError, notFound, requireAccess, uploadOne } from "../http.ts";
import { logActivity } from "../services/activity.ts";
import { toDate, toDateText } from "../services/amounts.ts";
import { maxScanBytes, needsConsent, scanMode, scanReceipt } from "../services/receipt-scan.ts";
import { checkReceiptFile } from "../services/receipts.ts";

export function scanRoutes({ config, db }: AppContext): Router {
  const router = Router();

  /**
   * Reads a receipt and returns suggested form values; nothing is saved. Every
   * attempt is logged before the paid call, so the daily limit also counts
   * failures and cannot be skipped by clicking quickly.
   */
  router.post("/receipt-scan", uploadOne(maxScanBytes), async (req, res) => {
    const actor = actorOf(res);
    requireAccess(actor.departmentId !== null && canCreateExpense(actor, actor.departmentId));
    if (scanMode(config) === "off") throw notFound("Receipt reading");
    if (needsConsent(config) && req.body?.consent !== "yes") {
      throw new HttpError(400, "Confirm that the receipt may be sent to Google's free AI service");
    }
    const file = fileOf(req);
    const mimeType = checkReceiptFile(file.buffer);

    await logActivity(db, actor, "receipt read", "expense", null);
    const usedToday = await db.activityLog.count({
      where: { action: "receipt read", createdAt: { gte: toDate(toDateText(new Date())) } },
    });
    if (usedToday > config.AI_DAILY_LIMIT) {
      throw new HttpError(429, "The daily limit for reading receipts is reached. Try again tomorrow.");
    }
    const categories = await db.category.findMany({
      where: { isActive: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    });
    res.json(await scanReceipt(config, file.buffer, mimeType, categories));
  });

  return router;
}

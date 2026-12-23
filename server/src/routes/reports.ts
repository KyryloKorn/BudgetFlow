import { Router, type Response } from "express";
import type { AppContext } from "../context.ts";
import { buildExpensesWorkbook, buildSummaryPdf } from "../domain/reports.ts";
import { actorOf, HttpError, parse } from "../http.ts";
import { toDateText } from "../services/amounts.ts";
import { buildDashboard } from "../services/dashboard.ts";
import {
  expenseFilterSchema,
  expenseInclude,
  toExpenseDto,
  visibleExpenses,
} from "../services/expenses.ts";
import { ownDepartment, yearQuery } from "./budgets.ts";

const maxReportRows = 10_000;
const xlsxType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function sendFile(res: Response, name: string, type: string, data: Buffer) {
  res.attachment(name).type(type).send(data);
}

export function reportRoutes({ db }: AppContext): Router {
  const router = Router();

  router.get("/reports/expenses.xlsx", async (req, res) => {
    const where = visibleExpenses(actorOf(res), parse(expenseFilterSchema, req.query));
    if ((await db.expense.count({ where })) > maxReportRows) {
      throw new HttpError(400, `The report is limited to ${maxReportRows} rows. Narrow the filters.`);
    }
    const expenses = await db.expense.findMany({
      where,
      include: expenseInclude,
      orderBy: [{ expenseDate: "asc" }, { createdAt: "asc" }],
    });
    const rows = expenses.map(toExpenseDto).map((expense) => ({
      date: expense.expenseDate,
      department: expense.departmentName,
      category: expense.categoryName,
      vendor: expense.vendor,
      description: expense.description,
      amountCents: expense.amountCents,
      status: expense.status,
      author: expense.authorName,
      decidedBy: expense.decidedByName,
      rejectionReason: expense.rejectionReason,
    }));
    sendFile(res, "expenses.xlsx", xlsxType, await buildExpensesWorkbook(rows));
  });

  router.get("/reports/summary.pdf", async (req, res) => {
    const { year } = parse(yearQuery, req.query);
    const departmentId = ownDepartment(actorOf(res));
    const [figures, department] = await Promise.all([
      buildDashboard(db, year, departmentId),
      departmentId ? db.department.findUnique({ where: { id: departmentId } }) : null,
    ]);
    const pdf = await buildSummaryPdf({
      ...figures,
      scope: department?.name ?? "All departments",
      generatedOn: toDateText(new Date()),
      budgets: figures.budgets.map(({ usage, ...budget }) => ({
        department: budget.departmentName,
        category: budget.categoryName,
        month: budget.month,
        amountCents: budget.amountCents,
        ...usage,
      })),
    });
    sendFile(res, `budget-summary-${year}.pdf`, "application/pdf", pdf);
  });

  return router;
}

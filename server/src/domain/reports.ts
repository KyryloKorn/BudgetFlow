import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";

export interface ReportExpense {
  date: string;
  department: string;
  category: string;
  vendor: string;
  description: string;
  amountCents: number;
  status: "draft" | "submitted" | "approved" | "rejected";
  author: string;
  decidedBy: string | null;
  rejectionReason: string | null;
}

export interface SummaryBudget {
  department: string;
  category: string | null;
  month: number | null;
  amountCents: number;
  spentCents: number;
  pendingCents: number;
  percent: number | null;
  level: "ok" | "warning" | "limit";
}

export interface SummaryReport {
  year: number;
  scope: string;
  generatedOn: string;
  spentCents: number;
  pendingCents: number;
  budgetCents: number;
  byDepartment: { name: string; cents: number }[];
  byCategory: { name: string; cents: number }[];
  byMonth: { month: number; cents: number }[];
  budgets: SummaryBudget[];
}

const EXPENSE_COLUMNS = [
  { header: "Date", key: "date", width: 12, style: { numFmt: "yyyy-mm-dd" } },
  { header: "Department", key: "department", width: 18 },
  { header: "Category", key: "category", width: 18 },
  { header: "Vendor", key: "vendor", width: 24 },
  { header: "Description", key: "description", width: 44 },
  { header: "Amount", key: "amount", width: 15, style: { numFmt: "#,##0.00" } },
  { header: "Status", key: "status", width: 12 },
  { header: "Author", key: "author", width: 20 },
  { header: "Decided by", key: "decidedBy", width: 20 },
  { header: "Rejection reason", key: "rejectionReason", width: 34 },
];

export async function buildExpensesWorkbook(expenses: ReportExpense[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Expenses", { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.columns = EXPENSE_COLUMNS;
  sheet.getRow(1).font = { bold: true };

  for (const { amountCents, date, ...texts } of expenses) {
    sheet.addRow({ ...texts, date: new Date(`${date}T00:00:00Z`), amount: amountCents / 100 });
  }

  const lastDataRow = expenses.length + 1;
  sheet.autoFilter = `A1:J${lastDataRow}`;
  if (expenses.length > 0) addTotalRow(sheet, expenses, lastDataRow);

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

function addTotalRow(sheet: ExcelJS.Worksheet, expenses: ReportExpense[], lastDataRow: number): void {
  const totalCents = expenses.reduce((sum, expense) => sum + expense.amountCents, 0);
  const row = sheet.addRow({ date: "Total" });
  row.getCell("amount").value = { formula: `SUM(F2:F${lastDataRow})`, result: totalCents / 100 };
  row.font = { bold: true };
}

const PAGE_MARGIN = 48;
const CONTENT_WIDTH = 595.28 - 2 * PAGE_MARGIN;
const CONTENT_BOTTOM = 841.89 - 60;
const ROW_HEIGHT = 18;
const CELL_PADDING = 4;
const SECTION_TITLE_HEIGHT = 22;
const SECTION_GAP = 18;
const CHART_HEIGHT = 140;

const REGULAR = "Helvetica";
const BOLD = "Helvetica-Bold";
const INK = "#1f2933";
const MUTED = "#616e7c";
const RULE = "#d9dee4";
const ACCENT = "#1d7f95";
const AMBER = "#8a5a00";
const RED = "#a61b1b";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const WIN_ANSI = /^[\x20-\x7e\xa0-\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]*$/;

type Doc = PDFKit.PDFDocument;

interface Column {
  header: string;
  width: number;
  align: "left" | "right";
}

interface Cell {
  text: string;
  color?: string;
}

function toPrintable(text: string): string {
  const characters = Array.from(text.normalize("NFC").replace(/\s+/g, " "));
  return characters
    .map((character) => {
      if (WIN_ANSI.test(character)) return character;
      const stripped = character.normalize("NFD").replace(/\p{M}/gu, "");
      return WIN_ANSI.test(stripped) ? stripped : "?";
    })
    .join("");
}

function formatMoney(cents: number): string {
  const amount = (Math.abs(cents) / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${cents < 0 ? "-" : ""}$${amount}`;
}

function truncate(doc: Doc, text: string, width: number): string {
  if (doc.widthOfString(text) <= width) return text;
  const characters = Array.from(text);
  while (characters.length > 0 && doc.widthOfString(`${characters.join("")}…`) > width) {
    characters.pop();
  }
  return `${characters.join("").trimEnd()}…`;
}

function shrinkToFit(doc: Doc, text: string, width: number, size: number): void {
  doc.fontSize(size);
  const natural = doc.widthOfString(text);
  if (natural > width) doc.fontSize((size * width) / natural);
}

function write(doc: Doc, text: string, x: number, y: number): void {
  doc.text(text, x, y, { lineBreak: false });
}

function writeCentered(doc: Doc, text: string, center: number, y: number): void {
  write(doc, text, center - doc.widthOfString(text) / 2, y);
}

function drawRule(doc: Doc, y: number, color: string): void {
  doc.moveTo(PAGE_MARGIN, y).lineTo(PAGE_MARGIN + CONTENT_WIDTH, y).lineWidth(0.5).stroke(color);
}

function drawHeading(doc: Doc, report: SummaryReport): number {
  doc.font(BOLD).fontSize(22).fillColor(INK);
  write(doc, `Budget summary ${report.year}`, PAGE_MARGIN, PAGE_MARGIN);
  doc.font(REGULAR).fontSize(10).fillColor(MUTED);
  write(doc, truncate(doc, toPrintable(report.scope), CONTENT_WIDTH), PAGE_MARGIN, PAGE_MARGIN + 30);
  write(doc, `Generated ${toPrintable(report.generatedOn)}`, PAGE_MARGIN, PAGE_MARGIN + 45);
  return PAGE_MARGIN + 70;
}

function drawFigures(doc: Doc, report: SummaryReport, y: number): number {
  const figures = [
    { label: "Approved spend", cents: report.spentCents },
    { label: "Waiting for approval", cents: report.pendingCents },
    { label: "Yearly budget", cents: report.budgetCents },
  ];
  const gap = 12;
  const width = (CONTENT_WIDTH - gap * 2) / figures.length;
  figures.forEach(({ label, cents }, index) => {
    const x = PAGE_MARGIN + index * (width + gap);
    doc.roundedRect(x, y, width, 54, 4).lineWidth(0.75).stroke(RULE);
    doc.font(REGULAR).fontSize(9).fillColor(MUTED);
    write(doc, label, x + 10, y + 10);
    const money = formatMoney(cents);
    doc.font(BOLD).fillColor(INK);
    shrinkToFit(doc, money, width - 20, 17);
    write(doc, money, x + 10, y + 27);
  });
  return y + 54 + SECTION_GAP;
}

function drawSectionTitle(doc: Doc, title: string, y: number): number {
  doc.font(BOLD).fontSize(12).fillColor(INK);
  write(doc, title, PAGE_MARGIN, y);
  return y + SECTION_TITLE_HEIGHT;
}

function drawMonthChart(doc: Doc, months: SummaryReport["byMonth"], y: number): number {
  const top = drawSectionTitle(doc, "Spending by month", y);
  const highest = Math.max(0, ...months.map((entry) => entry.cents));
  if (months.every((entry) => entry.cents === 0)) return drawNoData(doc, top) + SECTION_GAP;

  const baseline = top + CHART_HEIGHT - 16;
  const tallestBar = CHART_HEIGHT - 32;
  const slot = CONTENT_WIDTH / 12;
  months.forEach(({ month, cents }, index) => {
    const center = PAGE_MARGIN + slot * index + slot / 2;
    const height = cents > 0 ? (cents / highest) * tallestBar : 0;
    if (height > 0) doc.rect(center - slot * 0.3, baseline - height, slot * 0.6, height).fill(ACCENT);
    if (cents !== 0) {
      const money = formatMoney(cents);
      doc.font(REGULAR).fillColor(INK);
      shrinkToFit(doc, money, slot - 2, 7.5);
      writeCentered(doc, money, center, baseline - height - 11);
    }
    doc.font(REGULAR).fontSize(8).fillColor(MUTED);
    writeCentered(doc, MONTHS[month - 1]?.slice(0, 3) ?? "", center, baseline + 6);
  });
  drawRule(doc, baseline, MUTED);
  return top + CHART_HEIGHT + SECTION_GAP;
}

function drawNoData(doc: Doc, y: number): number {
  doc.font(REGULAR).fontSize(9).fillColor(MUTED);
  write(doc, "No data yet", PAGE_MARGIN + CELL_PADDING, y + 2);
  return y + ROW_HEIGHT;
}

function drawRow(doc: Doc, columns: Column[], cells: Cell[], font: string, y: number): void {
  let x = PAGE_MARGIN;
  columns.forEach((column, index) => {
    const cell = cells[index] ?? { text: "" };
    const space = column.width - CELL_PADDING * 2;
    doc.font(font).fontSize(9).fillColor(cell.color ?? INK);
    if (column.align === "right") {
      shrinkToFit(doc, cell.text, space, 9);
      write(doc, cell.text, x + column.width - CELL_PADDING - doc.widthOfString(cell.text), y + 5);
    } else {
      write(doc, truncate(doc, cell.text, space), x + CELL_PADDING, y + 5);
    }
    x += column.width;
  });
}

function drawTableHeader(doc: Doc, columns: Column[], y: number): number {
  const cells = columns.map((column) => ({ text: column.header, color: MUTED }));
  drawRow(doc, columns, cells, BOLD, y);
  drawRule(doc, y + ROW_HEIGHT, MUTED);
  return y + ROW_HEIGHT;
}

/**
 * Draws a titled table from y, moving to new pages as needed and repeating the header there.
 * The title is never left at the bottom of a page without a row under it.
 * Returns the y position for whatever comes next.
 */
function drawTable(doc: Doc, title: string, columns: Column[], rows: Cell[][], y: number): number {
  if (y + SECTION_TITLE_HEIGHT + ROW_HEIGHT * 2 > CONTENT_BOTTOM) {
    doc.addPage();
    y = PAGE_MARGIN;
  }
  y = drawSectionTitle(doc, title, y);
  if (rows.length === 0) return drawNoData(doc, y) + SECTION_GAP;

  y = drawTableHeader(doc, columns, y);
  for (const cells of rows) {
    if (y + ROW_HEIGHT > CONTENT_BOTTOM) {
      doc.addPage();
      y = drawTableHeader(doc, columns, PAGE_MARGIN);
    }
    drawRow(doc, columns, cells, REGULAR, y);
    y += ROW_HEIGHT;
    drawRule(doc, y, RULE);
  }
  return y + SECTION_GAP;
}

function drawTotals(doc: Doc, label: string, totals: SummaryReport["byDepartment"], y: number): number {
  const columns: Column[] = [
    { header: label, width: CONTENT_WIDTH - 120, align: "left" },
    { header: "Amount", width: 120, align: "right" },
  ];
  const rows = totals.map(({ name, cents }) => [{ text: toPrintable(name) }, { text: formatMoney(cents) }]);
  return drawTable(doc, `By ${label.toLowerCase()}`, columns, rows, y);
}

function budgetState(budget: SummaryBudget): Cell {
  if (budget.level === "ok") return { text: "OK" };
  if (budget.level === "warning") return { text: "Near limit", color: AMBER };
  const over = budget.spentCents > budget.amountCents;
  return { text: over ? "Over limit" : "Limit reached", color: RED };
}

function drawBudgets(doc: Doc, budgets: SummaryBudget[], y: number): number {
  const columns: Column[] = [
    { header: "Department", width: 95, align: "left" },
    { header: "Category", width: 92, align: "left" },
    { header: "Period", width: 58, align: "left" },
    { header: "Budget", width: 74, align: "right" },
    { header: "Approved", width: 74, align: "right" },
    { header: "Used %", width: 40, align: "right" },
    { header: "State", width: CONTENT_WIDTH - 433, align: "left" },
  ];
  const rows = budgets.map((budget) => [
    { text: toPrintable(budget.department) },
    { text: toPrintable(budget.category ?? "All") },
    { text: budget.month === null ? "Full year" : (MONTHS[budget.month - 1] ?? "") },
    { text: formatMoney(budget.amountCents) },
    { text: formatMoney(budget.spentCents) },
    { text: budget.percent === null ? "-" : `${Math.floor(budget.percent + 1e-9)}%` },
    budgetState(budget),
  ]);
  return drawTable(doc, "Budgets", columns, rows, y);
}

function drawPageNumbers(doc: Doc): void {
  const { start, count } = doc.bufferedPageRange();
  for (let index = 0; index < count; index++) {
    doc.switchToPage(start + index);
    doc.page.margins.bottom = 0;
    doc.font(REGULAR).fontSize(8).fillColor(MUTED);
    writeCentered(doc, `Page ${index + 1} of ${count}`, doc.page.width / 2, doc.page.height - 34);
  }
}

export function buildSummaryPdf(report: SummaryReport): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margin: PAGE_MARGIN,
      bufferPages: true,
      info: { Title: `Budget summary ${report.year}` },
    });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    let y = drawHeading(doc, report);
    y = drawFigures(doc, report, y);
    y = drawMonthChart(doc, report.byMonth, y);
    y = drawTotals(doc, "Department", report.byDepartment, y);
    y = drawTotals(doc, "Category", report.byCategory, y);
    drawBudgets(doc, report.budgets, y);
    drawPageNumbers(doc);
    doc.end();
  });
}

import { parse } from "csv-parse/sync";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { parseCents } from "./money.ts";

export interface RawRow {
  line: number;
  date: string;
  vendor: string;
  amount: string;
  category: string;
  description: string;
}

export class ImportFileError extends Error {}

export const MAX_IMPORT_ROWS = 500;
const MAX_UNPACKED_BYTES = 20 * 1024 * 1024;

export interface ImportContext {
  categories: { id: string; name: string }[];
  existing: { date: string; vendor: string; amountCents: number }[];
  today: string;
}

export interface ImportRow {
  line: number;
  date: string | null;
  vendor: string;
  amountCents: number | null;
  categoryId: string | null;
  categoryName: string;
  description: string;
  errors: string[];
  duplicate: "database" | "file" | null;
}

type Column = "date" | "vendor" | "amount" | "category" | "description";

interface SheetRow {
  line: number;
  cells: unknown[];
}

type Parsed<T> = { value: T; error: null } | { value: null; error: string };

const REQUIRED_COLUMNS: Column[] = ["date", "vendor", "amount", "category"];
const ALL_COLUMNS: Column[] = [...REQUIRED_COLUMNS, "description"];
const MAX_VENDOR_LENGTH = 200;
const MAX_DESCRIPTION_LENGTH = 1000;

export async function readImportFile(data: Buffer, kind: "csv" | "xlsx"): Promise<RawRow[]> {
  const sheetRows = kind === "csv" ? readCsv(data) : await readXlsx(data);
  return toRawRows(sheetRows);
}

function readCsv(data: Buffer): SheetRow[] {
  const text = decodeUtf8(data);
  try {
    const records: string[][] = parse(text, {
      delimiter: detectDelimiter(text),
      record_delimiter: ["\r\n", "\n", "\r"],
      relax_column_count: true,
    });
    return records.map((cells, index) => ({ line: index + 1, cells }));
  } catch {
    throw new ImportFileError("The CSV file is malformed. Check for unmatched or misplaced quotes.");
  }
}

function decodeUtf8(data: Buffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    throw new ImportFileError("The CSV file is not UTF-8. Save it as \"CSV UTF-8\" and try again.");
  }
}

function detectDelimiter(text: string): "," | ";" {
  const header = text.split(/[\r\n]/).find((line) => /[^\s,;]/.test(line)) ?? "";
  const unquoted = header.replace(/"[^"]*"/g, "");
  return unquoted.split(";").length > unquoted.split(",").length ? ";" : ",";
}

/** Unpacks piece by piece and stops early, because sizes written in the file can lie. */
async function checkUnpackedSize(data: Buffer) {
  let total = 0;
  for (const entry of Object.values((await JSZip.loadAsync(data)).files)) {
    const counter = new Writable({
      write(chunk: Buffer, _encoding, done) {
        total += chunk.length;
        const isTooLarge = total > MAX_UNPACKED_BYTES;
        done(isTooLarge ? new ImportFileError("The file is too large when unpacked. Import fewer rows.") : null);
      },
    });
    await pipeline(entry.nodeStream(), counter);
  }
}

async function readXlsx(data: Buffer): Promise<SheetRow[]> {
  const workbook = new ExcelJS.Workbook();
  try {
    await checkUnpackedSize(data);
    await workbook.xlsx.load(data as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  } catch (error) {
    if (error instanceof ImportFileError) throw error;
    throw new ImportFileError("The file could not be read. Make sure it is a valid XLSX file.");
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new ImportFileError("The file has no worksheets.");

  const rows: SheetRow[] = [];
  sheet.eachRow((row, line) => {
    const cells = Array.from({ length: row.cellCount }, (_, index) => {
      const cell = row.getCell(index + 1);
      return cell.type === ExcelJS.ValueType.Formula ? cell.result : cell.value;
    });
    rows.push({ line, cells });
  });
  return rows;
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? "" : value.toISOString().slice(0, 10);
  }
  if (typeof value !== "object") return String(value);
  if ("richText" in value && Array.isArray(value.richText)) {
    return value.richText.map((part: { text: string }) => part.text).join("");
  }
  if ("text" in value) return cellText(value.text);
  if ("result" in value) return cellText(value.result);
  return "";
}

function amountCellText(value: unknown): string {
  if (typeof value !== "number") return cellText(value);
  const denoised = Number(value.toPrecision(15));
  const fixed = denoised.toFixed(2);
  return Number(fixed) === denoised ? fixed : String(denoised);
}

/**
 * Turns sheet rows into expense rows: the first non-empty row is the header,
 * empty rows are dropped (line numbers are kept) and file-level limits apply.
 */
function toRawRows(sheetRows: SheetRow[]): RawRow[] {
  const [header, ...dataRows] = sheetRows.filter((row) => row.cells.some((cell) => cellText(cell).trim() !== ""));
  if (!header) throw new ImportFileError("The file is empty.");

  const columns = findColumns(header.cells);
  if (dataRows.length === 0) throw new ImportFileError("The file has no data rows.");
  if (dataRows.length > MAX_IMPORT_ROWS) {
    throw new ImportFileError(`The file has ${dataRows.length} rows. The limit is ${MAX_IMPORT_ROWS}.`);
  }

  return dataRows.map(({ line, cells }) => {
    if (cells.slice(header.cells.length).some((cell) => cellText(cell).trim() !== "")) {
      throw new ImportFileError(`Row ${line} has more values than the header. Check for unquoted delimiters.`);
    }
    const read = (column: Column, toText = cellText): string => {
      const index = columns.get(column);
      return index === undefined ? "" : toText(cells[index]).trim();
    };
    return {
      line,
      date: read("date"),
      vendor: read("vendor"),
      amount: read("amount", amountCellText),
      category: read("category"),
      description: read("description"),
    };
  });
}

function findColumns(headerCells: unknown[]): Map<Column, number> {
  const columns = new Map<Column, number>();
  headerCells.forEach((cell, index) => {
    const name = cellText(cell).trim().toLowerCase();
    const column = ALL_COLUMNS.find((known) => known === name);
    if (!column) return;
    if (columns.has(column)) throw new ImportFileError(`Column appears twice: ${titleCase(column)}`);
    columns.set(column, index);
  });

  const missing = REQUIRED_COLUMNS.filter((column) => !columns.has(column));
  if (missing.length > 0) {
    throw new ImportFileError(`Missing required columns: ${missing.map(titleCase).join(", ")}`);
  }
  return columns;
}

function titleCase(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/**
 * Validates every row against the context, collecting all errors per row,
 * and marks duplicates of saved expenses or of earlier rows in the same file.
 */
export function checkImportRows(rows: RawRow[], ctx: ImportContext): ImportRow[] {
  const categories = new Map(ctx.categories.map((category) => [category.name.trim().toLowerCase(), category]));
  const savedKeys = new Set(ctx.existing.map((e) => duplicateKey(e.date, e.vendor, e.amountCents)));
  const fileKeys = new Set<string>();

  return rows.map((row) => {
    const date = parseDate(row.date.trim(), ctx.today);
    const amount = parseAmount(row.amount.trim());
    const vendor = row.vendor.trim();
    const description = row.description.trim();
    const categoryText = row.category.trim();
    const category = categories.get(categoryText.toLowerCase());

    const errors: string[] = [];
    if (date.error !== null) errors.push(date.error);
    if (vendor === "") errors.push("Vendor is required");
    if (vendor.length > MAX_VENDOR_LENGTH) errors.push(`Vendor is longer than ${MAX_VENDOR_LENGTH} characters`);
    if (amount.error !== null) errors.push(amount.error);
    if (categoryText === "") errors.push("Category is required");
    else if (!category) errors.push(`Unknown category: ${categoryText}`);
    if (description.length > MAX_DESCRIPTION_LENGTH) {
      errors.push(`Description is longer than ${MAX_DESCRIPTION_LENGTH} characters`);
    }

    let duplicate: ImportRow["duplicate"] = null;
    if (date.value !== null && amount.value !== null) {
      const key = duplicateKey(date.value, vendor, amount.value);
      if (savedKeys.has(key)) duplicate = "database";
      else if (fileKeys.has(key)) duplicate = "file";
      fileKeys.add(key);
    }

    return {
      line: row.line,
      date: date.value,
      vendor,
      amountCents: amount.value,
      categoryId: category?.id ?? null,
      categoryName: category?.name ?? categoryText,
      description,
      errors,
      duplicate,
    };
  });
}

function duplicateKey(date: string, vendor: string, amountCents: number): string {
  return JSON.stringify([date, vendor.trim().replace(/\s+/g, " ").toLowerCase(), amountCents]);
}

function ok<T>(value: T): Parsed<T> {
  return { value, error: null };
}

function fail(error: string): Parsed<never> {
  return { value: null, error };
}

function parseDate(text: string, today: string): Parsed<string> {
  if (text === "") return fail("Date is required");

  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const dayFirst = /^(\d{1,2})([./])(\d{1,2})\2(\d{4})$/.exec(text);
  const [year, month = "", day = ""] = iso ? iso.slice(1) : [dayFirst?.[4], dayFirst?.[3], dayFirst?.[1]];
  const date = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;

  if (!isCalendarDate(date)) return fail(`Invalid date: ${text}`);
  if (date < "2000-01-01") return fail(`Date is before 2000: ${text}`);
  if (date > today) return fail(`Date is in the future: ${text}`);
  return ok(date);
}

function isCalendarDate(date: string): boolean {
  const time = Date.parse(`${date}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(date);
}

/**
 * Reads an amount written with either decimal comma or point into cents.
 * Anything that could mean two different numbers is rejected.
 */
function parseAmount(text: string): Parsed<number> {
  if (text === "") return fail("Amount is required");
  const invalid = fail(`Invalid amount: ${text}`);

  let number = text.replace(/\s/g, " ");
  const negative = /^[$€]? *[-−]/.test(number);
  if (negative) number = number.replace(/[-−] */, "");
  const unsigned = number.replace(/^[$€] */, "");
  number = unsigned === number ? number.replace(/ *[$€]$/, "") : unsigned;

  if (/^\d+[.,]\d{3}$/.test(number)) return fail(`Amount is ambiguous: ${text}`);

  const decimalAt = Math.max(number.lastIndexOf(","), number.lastIndexOf("."));
  const whole = decimalAt < 0 ? number : number.slice(0, decimalAt);
  const fraction = decimalAt < 0 ? "" : number.slice(decimalAt + 1);
  const decimalSign = number[decimalAt];

  const grouped = /^[1-9]\d{0,2}([ .,])\d{3}(?:\1\d{3})*$/.exec(whole);
  if (!/^\d+$/.test(whole) && (!grouped || grouped[1] === decimalSign)) return invalid;
  if (decimalAt >= 0 && !/^\d+$/.test(fraction)) return invalid;
  if (fraction.length > 2) return fail(`Amount has more than 2 decimals: ${text}`);

  const digits = whole.replace(/\D/g, "");
  const cents = parseCents(fraction === "" ? digits : `${digits}.${fraction}`);
  if (cents === null) return fail(`Amount is too large: ${text}`);
  if (negative || cents === 0) return fail(`Amount must be greater than 0: ${text}`);
  return ok(cents);
}

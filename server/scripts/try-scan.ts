import { readFile } from "node:fs/promises";
import PDFDocument from "pdfkit";
import { scanReceipt } from "../src/services/receipt-scan.ts";
import { checkReceiptFile } from "../src/services/receipts.ts";

function sampleReceipt(): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: [260, 300], margin: 24 });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.fontSize(14).text("Maple Stationery Supply").fontSize(10).moveDown();
    doc.text("Date: 14 March 2026").moveDown();
    doc.text("Notebooks x5    $32.50").text("Pens x10    $12.00").text("Tax    $4.25").moveDown();
    doc.fontSize(12).text("TOTAL    USD 48.75");
    doc.end();
  });
}

const apiKey = process.env["GEMINI_API_KEY"]?.trim();
if (!apiKey) {
  console.error("GEMINI_API_KEY is missing in .env");
  process.exit(1);
}
const model = process.env["GEMINI_MODEL"]?.trim() || "gemini-helium";
console.log(`Model: ${model}`);
const categories = ["Office", "Software", "Travel"].map((name) => ({ id: name, name }));
try {
  const path = process.argv[2];
  const receipt = path ? await readFile(path) : await sampleReceipt();
  const type = checkReceiptFile(receipt);
  const result = await scanReceipt({ GEMINI_API_KEY: apiKey, GEMINI_MODEL: model }, receipt, type, categories);
  if (!path) console.log("Expected: Maple Stationery Supply, 4875 cents, 2026-03-14, Office");
  console.log(result);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}

import { randomUUID } from "node:crypto";
import type { AppContext } from "../context.ts";
import { detectReceiptType, type ReceiptMime } from "../domain/file-type.ts";
import { HttpError } from "../http.ts";

export const receiptBucket = "receipts";
export const maxReceiptBytes = 10 * 1024 * 1024;
export const maxReceiptsPerExpense = 5;

const extensions: Record<ReceiptMime, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

export function checkReceiptFile(data: Buffer): ReceiptMime {
  const type = detectReceiptType(data);
  if (!type) throw new HttpError(400, "Only JPG, PNG, WebP and PDF files are accepted");
  return type;
}

export async function storeReceipt(
  { supabase }: AppContext,
  expenseId: string,
  data: Buffer,
  mimeType: ReceiptMime,
): Promise<string> {
  const path = `${expenseId}/${randomUUID()}.${extensions[mimeType]}`;
  const { error } = await supabase.storage
    .from(receiptBucket)
    .upload(path, data, { contentType: mimeType });
  if (error) throw error;
  return path;
}

export async function removeStoredReceipts({ supabase }: AppContext, paths: string[]) {
  if (paths.length === 0) return;
  const { error } = await supabase.storage.from(receiptBucket).remove(paths);
  if (error) console.error("Could not remove receipt files", paths, error);
}

export async function receiptLink({ supabase }: AppContext, path: string): Promise<string> {
  const { data, error } = await supabase.storage.from(receiptBucket).createSignedUrl(path, 60);
  if (error) throw error;
  return data.signedUrl;
}

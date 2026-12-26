import { useState } from "react";
import { Button, Dialog, ErrorNote, Field, useNotify } from "../components/ui.tsx";
import { api, messageOf } from "../lib/api.ts";
import { shrinkImage } from "../lib/image.ts";
import { useSession } from "../lib/session.tsx";
import { centsToInput, inputToCents, todayText } from "../lib/format.ts";
import type { Expense, ListItem } from "../lib/types.ts";

interface Props {
  expense: Expense | null;
  categories: ListItem[];
  onClose: () => void;
  onSaved: (expense: Expense) => void;
}

interface Values {
  vendor: string;
  amount: string;
  expenseDate: string;
  categoryId: string;
  description: string;
}

interface ScanResult {
  isSample: boolean;
  vendor: string | null;
  amountCents: number | null;
  expenseDate: string | null;
  categoryId: string | null;
  description: string | null;
  warnings: string[];
}

const receiptTypes = "image/jpeg,image/png,image/webp,application/pdf";

export function ExpenseForm({ expense, categories, onClose, onSaved }: Props) {
  const notify = useNotify();
  const [values, setValues] = useState<Values>({
    vendor: expense?.vendor ?? "",
    amount: expense ? centsToInput(expense.amountCents) : "",
    expenseDate: expense?.expenseDate ?? todayText(),
    categoryId: expense?.categoryId ?? "",
    description: expense?.description ?? "",
  });
  const [file, setFile] = useState<File | null>(null);
  const { receiptScan, scanNeedsConsent } = useSession();
  const [hasConsent, setHasConsent] = useState(false);
  const [scanNote, setScanNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [amountError, setAmountError] = useState<string>();
  const [busy, setBusy] = useState<"save" | "send" | "scan" | null>(null);

  const bind = (name: keyof Values) => ({
    value: values[name],
    onChange: (event: { target: { value: string } }) =>
      setValues((previous) => ({ ...previous, [name]: event.target.value })),
  });

  async function readReceipt() {
    if (!file) return;
    setBusy("scan");
    setError(null);
    setScanNote(null);
    try {
      const form = new FormData();
      if (hasConsent) form.set("consent", "yes");
      form.set("file", await shrinkImage(file), file.name);
      const found = await api.post<ScanResult>("/receipt-scan", form);
      setValues((previous) => ({
        vendor: found.vendor ?? previous.vendor,
        amount: found.amountCents ? centsToInput(found.amountCents) : previous.amount,
        expenseDate: found.expenseDate ?? previous.expenseDate,
        categoryId: found.categoryId ?? previous.categoryId,
        description: found.description ?? previous.description,
      }));
      const intro = found.isSample
        ? "Sample values: this demo runs without an AI key, so your file was not read."
        : "Filled in from the receipt. Please check it.";
      setScanNote([intro, ...found.warnings].join(" "));
    } catch (problem) {
      setError(messageOf(problem));
    }
    setBusy(null);
  }

  /**
   * Saves the expense, then adds the receipt, then sends it for approval. If a
   * later step fails the expense is already stored, so the form closes and shows
   * it with an explanation instead of creating a second copy on the next try.
   */
  async function save(shouldSend: boolean) {
    const amountCents = inputToCents(values.amount);
    if (!amountCents) {
      setAmountError("Enter an amount like 49.90");
      return;
    }
    setAmountError(undefined);
    setError(null);
    setBusy(shouldSend ? "send" : "save");
    const { amount: _amount, ...rest } = values;
    const body = { ...rest, amountCents };

    let saved: Expense;
    try {
      saved = expense
        ? await api.put<Expense>(`/expenses/${expense.id}`, body)
        : await api.post<Expense>("/expenses", body);
    } catch (problem) {
      setError(messageOf(problem));
      setBusy(null);
      return;
    }
    try {
      if (file) {
        const form = new FormData();
        form.set("file", file);
        saved = await api.post<Expense>(`/expenses/${saved.id}/receipts`, form);
      }
      if (shouldSend) saved = await api.post<Expense>(`/expenses/${saved.id}/submit`);
      notify(shouldSend ? "Sent for approval" : "Expense saved");
    } catch (problem) {
      notify(`The expense is saved, but: ${messageOf(problem)}`, "bad");
    }
    onSaved(saved);
  }

  return (
    <Dialog title={expense ? "Edit expense" : "New expense"} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          const button = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
          void save(button?.value === "send");
        }}
      >
        {error && <ErrorNote message={error} />}
        <Field label="Receipt" hint="JPG, PNG, WebP or PDF, up to 10 MB">
          {(field) => (
            <input
              {...field}
              type="file"
              accept={receiptTypes}
              onChange={(event) => {
                setFile(event.target.files?.[0] ?? null);
                setHasConsent(false);
                setScanNote(null);
              }}
              className="input file:mr-3 file:rounded file:border-0 file:bg-brand-soft file:px-3 file:py-1 file:font-semibold file:text-brand"
            />
          )}
        </Field>
        {file && receiptScan !== "off" && (
          <div>
            {scanNeedsConsent && (
              <label className="mb-3 flex items-start gap-2 rounded-md bg-warn-soft px-3 py-2 text-sm text-warn">
                <input type="checkbox" checked={hasConsent} onChange={(event) => setHasConsent(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-brand" />
                <span>
                  This receipt has no personal data and may be sent to Google's free AI service.
                  Google may use it to improve its products.
                </span>
              </label>
            )}
            <Button look="secondary" icon="scan" isBusy={busy === "scan"} disabled={busy !== null || (scanNeedsConsent && !hasConsent)} onClick={() => void readReceipt()}>
              {busy === "scan" ? "Reading the receipt…" : "Fill in from the receipt"}
            </Button>
            <p role="status" className="mt-1 text-sm text-muted">
              {scanNote ?? (receiptScan === "on" ? "The file is sent to Google Gemini, an AI service, to read it." : "")}
            </p>
          </div>
        )}
        <Field label="Vendor">
          {(field) => <input {...field} {...bind("vendor")} required maxLength={200} className="input" />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Amount, $" error={amountError}>
            {(field) => <input {...field} {...bind("amount")} required inputMode="decimal" autoComplete="off" className="input tabular-nums" />}
          </Field>
          <Field label="Date">
            {(field) => <input {...field} {...bind("expenseDate")} type="date" required min="2000-01-01" max={todayText()} className="input" />}
          </Field>
        </div>
        <Field label="Category">
          {(field) => (
            <select {...field} {...bind("categoryId")} required className="input">
              <option value="" disabled>Choose a category</option>
              {categories
                .filter((item) => item.isActive || item.id === expense?.categoryId)
                .map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
            </select>
          )}
        </Field>
        <Field label="What was it for?">
          {(field) => <textarea {...field} {...bind("description")} rows={2} maxLength={1000} className="input" />}
        </Field>
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <Button type="submit" look="secondary" value="save" isBusy={busy === "save"} disabled={busy !== null}>
            {expense?.status === "rejected" ? "Save" : "Save as draft"}
          </Button>
          <Button type="submit" value="send" isBusy={busy === "send"} disabled={busy !== null}>
            Send for approval
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

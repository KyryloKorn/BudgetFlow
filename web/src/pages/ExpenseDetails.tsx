import { useState, type ReactNode } from "react";
import { Icon } from "../components/icons.tsx";
import { Button, Dialog, ErrorNote, Field, Loading, StatusPill, useNotify } from "../components/ui.tsx";
import { api, messageOf, useApi } from "../lib/api.ts";
import { formatDate, formatMoment, formatMoney, periodName } from "../lib/format.ts";
import { useMe } from "../lib/session.tsx";
import type { Budget, Expense, Receipt } from "../lib/types.ts";

interface Props {
  id: string;
  onClose: () => void;
  onChanged: () => void;
  onEdit: (expense: Expense) => void;
}

const Fact = ({ name, children }: { name: string; children: ReactNode }) => (
  <div>
    <dt className="text-sm text-muted">{name}</dt>
    <dd className="mt-0.5 break-words">{children}</dd>
  </div>
);

const describeAlert = ({ categoryName, month, usage }: Budget) =>
  `${categoryName ?? "All categories"}, ${month === null ? "full year" : periodName(month)}: ${usage.percent ?? 100}%`;

export function ExpenseDetails({ id, onClose, onChanged, onEdit }: Props) {
  const me = useMe();
  const notify = useNotify();
  const { data: expense, error, reload } = useApi<Expense>(`/expenses/${id}`);
  const [question, setQuestion] = useState<"reject" | "delete" | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const isOwn = expense?.authorId === me.id && me.role === "manager";
  const canEdit = isOwn && (expense?.status === "draft" || expense?.status === "rejected");
  const canDecide = expense?.status === "submitted" && me.role !== "manager" && expense.authorId !== me.id;

  async function run(action: () => Promise<unknown>, message: string | null, isFinal = true) {
    setIsBusy(true);
    try {
      await action();
      if (message) notify(message);
      onChanged();
      if (isFinal) onClose();
      else reload();
    } catch (problem) {
      notify(messageOf(problem), "bad");
      reload();
    } finally {
      setIsBusy(false);
    }
  }

  async function approve() {
    const { alerts } = await api.post<{ alerts: Budget[] }>(`/expenses/${id}/approve`);
    if (alerts.length === 0) notify("Expense approved");
    else notify(
        `Approved. ${alerts[0]!.departmentName} budgets used: ${alerts.map(describeAlert).join("; ")}`,
        "warn",
      );
  }

  async function openReceipt(receipt: Receipt) {
    const tab = window.open("", "_blank");
    try {
      const { url } = await api.get<{ url: string }>(`/receipts/${receipt.id}`);
      if (tab) tab.location.href = url;
      else location.assign(url);
    } catch (problem) {
      tab?.close();
      notify(messageOf(problem), "bad");
    }
  }

  function addReceipt(file: File | undefined) {
    if (!file) return;
    const form = new FormData();
    form.set("file", file);
    void run(() => api.post(`/expenses/${id}/receipts`, form), "Receipt added", false);
  }

  return (
    <Dialog title="Expense" onClose={onClose}>
      {error && <ErrorNote message={error} />}
      {!expense && !error && <Loading />}
      {expense && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-3xl font-semibold">{formatMoney(expense.amountCents)}</p>
              <p className="mt-1 break-words">{expense.vendor}</p>
            </div>
            <StatusPill status={expense.status} />
          </div>
          {expense.rejectionReason && (
            <p className="rounded-md bg-bad-soft px-4 py-3 text-sm text-bad">
              <strong>Rejected:</strong> {expense.rejectionReason}
            </p>
          )}
          <dl className="grid grid-cols-2 gap-4">
            <Fact name="Date">{formatDate(expense.expenseDate)}</Fact>
            <Fact name="Category">{expense.categoryName}</Fact>
            <Fact name="Department">{expense.departmentName}</Fact>
            <Fact name="Added by">{expense.authorName}</Fact>
            {expense.description && (
              <div className="col-span-2">
                <Fact name="What was it for?">{expense.description}</Fact>
              </div>
            )}
            {expense.decidedAt && (
              <div className="col-span-2">
                <Fact name={expense.status === "approved" ? "Approved" : "Rejected"}>
                  {expense.decidedByName}, {formatMoment(expense.decidedAt)}
                </Fact>
              </div>
            )}
          </dl>
          <section>
            <h3 className="text-sm text-muted">Receipts</h3>
            {expense.receipts.length === 0 && <p className="mt-0.5">No receipt attached</p>}
            <ul className="mt-1 space-y-1">
              {expense.receipts.map((receipt) => (
                <li key={receipt.id} className="flex items-center justify-between gap-2 rounded-md bg-page px-3 py-1">
                  <button
                    type="button"
                    onClick={() => void openReceipt(receipt)}
                    className="flex min-w-0 items-center gap-2 py-1.5 text-left text-sm font-medium text-brand hover:underline"
                  >
                    <Icon name="file" className="size-4" />
                    <span className="truncate">{receipt.fileName}</span>
                  </button>
                  {canEdit && (
                    <Button
                      look="quiet"
                      disabled={isBusy}
                      aria-label={`Remove ${receipt.fileName}`}
                      onClick={() => void run(() => api.delete(`/receipts/${receipt.id}`), "Receipt removed", false)}
                    >
                      Remove
                    </Button>
                  )}
                </li>
              ))}
            </ul>
            {canEdit && (
              <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-brand focus-within:underline hover:underline">
                <Icon name="upload" className="size-4" />
                Add a receipt
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  className="sr-only"
                  disabled={isBusy}
                  onChange={(event) => {
                    addReceipt(event.target.files?.[0]);
                    event.target.value = "";
                  }}
                />
              </label>
            )}
          </section>
          {question === "reject" && (
            <form
              className="space-y-3 border-t border-line pt-4"
              onSubmit={(event) => {
                event.preventDefault();
                const reason = new FormData(event.currentTarget).get("reason");
                void run(() => api.post(`/expenses/${id}/reject`, { reason }), "Expense rejected");
              }}
            >
              <Field label="Why is it rejected?" hint="The author will see this">
                {(field) => <textarea {...field} name="reason" required maxLength={500} rows={2} autoFocus className="input" />}
              </Field>
              <div className="flex justify-end gap-2">
                <Button look="secondary" onClick={() => setQuestion(null)}>Back</Button>
                <Button type="submit" look="danger" isBusy={isBusy}>Reject expense</Button>
              </div>
            </form>
          )}
          {question === "delete" && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
              <p className="text-sm">Delete this draft for good?</p>
              <div className="flex gap-2">
                <Button look="secondary" onClick={() => setQuestion(null)}>Keep it</Button>
                <Button look="danger" isBusy={isBusy} onClick={() => void run(() => api.delete(`/expenses/${id}`), "Draft deleted")}>
                  Delete draft
                </Button>
              </div>
            </div>
          )}
          {question === null && (canEdit || canDecide) && (
            <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-4">
              {canEdit && expense.status === "draft" && (
                <Button look="danger" disabled={isBusy} onClick={() => setQuestion("delete")}>Delete</Button>
              )}
              {canEdit && (
                <>
                  <Button look="secondary" disabled={isBusy} onClick={() => onEdit(expense)}>Edit</Button>
                  <Button isBusy={isBusy} onClick={() => void run(() => api.post(`/expenses/${id}/submit`), "Sent for approval")}>
                    Send for approval
                  </Button>
                </>
              )}
              {canDecide && (
                <>
                  <Button look="danger" disabled={isBusy} onClick={() => setQuestion("reject")}>Reject</Button>
                  <Button icon="check" isBusy={isBusy} onClick={() => void run(approve, null)}>Approve</Button>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}

import { useState } from "react";
import { Button, Dialog, ErrorNote, Field, useNotify } from "../components/ui.tsx";
import { api, messageOf } from "../lib/api.ts";
import { formatDate, formatMoney } from "../lib/format.ts";

interface ImportRow {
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

const duplicateNotes = { database: "Already in BudgetFlow", file: "Repeated in this file" };
const template = "Date,Vendor,Amount,Category,Description\n2026-01-31,Example Store,49.90,Office,Printer paper\n";
const templateUrl = `data:text/csv;charset=utf-8,${encodeURIComponent(template)}`;

export function ImportExpenses({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const notify = useNotify();
  const [rows, setRows] = useState<ImportRow[] | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set());
  const [shouldSubmit, setShouldSubmit] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  async function preview(file: File | undefined) {
    if (!file) return;
    setIsBusy(true);
    setError(null);
    setRows(null);
    try {
      const form = new FormData();
      form.set("file", file);
      const result = await api.post<ImportRow[]>("/import/preview", form);
      setRows(result);
      const ready = result.filter((row) => row.errors.length === 0 && !row.duplicate);
      setChosen(new Set(ready.map((row) => row.line)));
    } catch (problem) {
      setError(messageOf(problem));
    }
    setIsBusy(false);
  }

  async function save() {
    setIsBusy(true);
    setError(null);
    try {
      const { count } = await api.post<{ count: number }>("/import", {
        submit: shouldSubmit,
        rows: rows
          ?.filter((row) => chosen.has(row.line))
          .map(({ categoryId, vendor, description, amountCents, date }) => ({
            categoryId,
            vendor,
            description,
            amountCents,
            expenseDate: date,
          })),
      });
      notify(`${count} ${count === 1 ? "expense" : "expenses"} imported`);
      onImported();
    } catch (problem) {
      setError(messageOf(problem));
      setIsBusy(false);
    }
  }

  function toggle(line: number) {
    const next = new Set(chosen);
    if (!next.delete(line)) next.add(line);
    setChosen(next);
  }

  const withErrors = rows?.filter((row) => row.errors.length > 0).length ?? 0;
  const duplicates = rows?.filter((row) => row.errors.length === 0 && row.duplicate).length ?? 0;
  const total = rows
    ?.filter((row) => chosen.has(row.line))
    .reduce((sum, row) => sum + (row.amountCents ?? 0), 0);

  return (
    <Dialog title="Import expenses" onClose={onClose} width="max-w-4xl">
      <div className="space-y-4">
        <Field label="Excel or CSV file" hint="Columns: Date, Vendor, Amount, Category and, if you like, Description">
          {(field) => (
            <input
              {...field}
              type="file"
              accept=".csv,.xlsx"
              disabled={isBusy}
              onChange={(event) => {
                void preview(event.target.files?.[0]);
              }}
              className="input file:mr-3 file:rounded file:border-0 file:bg-brand-soft file:px-3 file:py-1 file:font-semibold file:text-brand"
            />
          )}
        </Field>
        <a href={templateUrl} download="budgetflow-template.csv" className="inline-block text-sm font-semibold text-brand hover:underline">
          Download a template
        </a>
        {error && <ErrorNote message={error} />}
        {rows && (
          <>
            <p role="status" className="text-sm">
              <strong>Rows found: {rows.length}.</strong>{" "}
              {withErrors > 0 && `Left out because of problems: ${withErrors}. `}
              {duplicates > 0 && `Possible duplicates: ${duplicates}, tick them if you still want them.`}
            </p>
            <div className="max-h-[45dvh] overflow-auto rounded-md border border-line">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 bg-page text-muted">
                  <tr>
                    <th scope="col" className="px-3 py-2"><span className="sr-only">Import</span></th>
                    <th scope="col" className="px-3 py-2 font-medium">Row</th>
                    <th scope="col" className="px-3 py-2 font-medium">Date</th>
                    <th scope="col" className="px-3 py-2 font-medium">Vendor</th>
                    <th scope="col" className="px-3 py-2 font-medium">Category</th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.line} className="border-t border-line align-top">
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          aria-label={`Import row ${row.line}`}
                          checked={chosen.has(row.line)}
                          disabled={row.errors.length > 0 || isBusy}
                          onChange={() => toggle(row.line)}
                          className="size-4 accent-brand"
                        />
                      </td>
                      <td className="px-3 py-2 text-muted tabular-nums">{row.line}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{row.date ? formatDate(row.date) : "–"}</td>
                      <td className="px-3 py-2">
                        <span className="break-words">{row.vendor || "–"}</span>
                        {row.errors.map((message) => (
                          <span key={message} className="block break-words text-bad">{message}</span>
                        ))}
                        {row.errors.length === 0 && row.duplicate && (
                          <span className="block text-warn">{duplicateNotes[row.duplicate]}</span>
                        )}
                      </td>
                      <td className="px-3 py-2">{row.categoryName || "–"}</td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {row.amountCents === null ? "–" : formatMoney(row.amountCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={shouldSubmit} onChange={(event) => setShouldSubmit(event.target.checked)} className="size-4 accent-brand" />
                Send them for approval right away
              </label>
              <Button isBusy={isBusy} disabled={chosen.size === 0} onClick={() => void save()}>
                Import {chosen.size} {chosen.size === 1 ? "expense" : "expenses"}, {formatMoney(total ?? 0)}
              </Button>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}

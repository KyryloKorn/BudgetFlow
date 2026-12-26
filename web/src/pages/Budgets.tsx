import { useMemo, useState, useSyncExternalStore } from "react";
import { DataTable, type Column } from "../components/DataTable.tsx";
import { BudgetMeter, BudgetPill, Button, Dialog, EmptyNote, ErrorNote, Field, Loading, PageHeader, useNotify } from "../components/ui.tsx";
import { currentYear, YearPicker } from "../components/YearPicker.tsx";
import { api, messageOf, useApi } from "../lib/api.ts";
import { centsToInput, formatMoney, inputToCents, monthLong, periodName } from "../lib/format.ts";
import { useMe } from "../lib/session.tsx";
import type { Budget, ListItem } from "../lib/types.ts";

const months = Array.from({ length: 12 }, (_, index) => index + 1);
const nameOf = (budget: Budget) =>
  `${budget.departmentName}, ${budget.categoryName ?? "all categories"}, ${periodName(budget.month)}`;

const phoneScreen = window.matchMedia("(max-width: 47.99rem)");
const watchScreen = (notify: () => void) => {
  phoneScreen.addEventListener("change", notify);
  return () => phoneScreen.removeEventListener("change", notify);
};
const useIsPhone = () => useSyncExternalStore(watchScreen, () => phoneScreen.matches);

interface FormProps {
  budget: Budget | null;
  budgets: Budget[];
  year: number;
  departments: ListItem[];
  categories: ListItem[];
  onClose: () => void;
  onSaved: () => void;
  onDelete: (() => void) | undefined;
}

function BudgetForm({ budget, budgets, year, departments, categories, onClose, onSaved, onDelete }: FormProps) {
  const notify = useNotify();
  const [departmentId, setDepartmentId] = useState(budget?.departmentId ?? "");
  const [categoryId, setCategoryId] = useState(budget?.categoryId ?? "");
  const [month, setMonth] = useState(String(budget?.month ?? ""));
  const [amount, setAmount] = useState(budget ? centsToInput(budget.amountCents) : "");
  const [error, setError] = useState<string>();
  const [isBusy, setIsBusy] = useState(false);

  const scope = { departmentId, categoryId: categoryId || null, year, month: month ? Number(month) : null };
  const existing = budgets.find(
    (item) =>
      item.departmentId === scope.departmentId &&
      item.categoryId === scope.categoryId &&
      item.month === scope.month,
  );

  async function save() {
    const amountCents = inputToCents(amount);
    if (amountCents === null) {
      setError("Enter an amount like 5000 or 5000.50");
      return;
    }
    setIsBusy(true);
    try {
      await api.put("/budgets", { ...scope, amountCents });
      notify("Budget saved");
      onSaved();
    } catch (problem) {
      setError(messageOf(problem));
      setIsBusy(false);
    }
  }

  return (
    <Dialog title={budget ? "Change budget" : `New budget for ${year}`} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <Field label="Department">
          {(field) => (
            <select {...field} required disabled={budget !== null} value={departmentId} onChange={(event) => setDepartmentId(event.target.value)} className="input">
              <option value="" disabled>Choose a department</option>
              {departments.filter((item) => item.isActive || item.id === budget?.departmentId).map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select>
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Category">
            {(field) => (
              <select {...field} disabled={budget !== null} value={categoryId} onChange={(event) => setCategoryId(event.target.value)} className="input">
                <option value="">All categories</option>
                {categories.filter((item) => item.isActive || item.id === budget?.categoryId).map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Period">
            {(field) => (
              <select {...field} disabled={budget !== null} value={month} onChange={(event) => setMonth(event.target.value)} className="input">
                <option value="">Full year {year}</option>
                {months.map((value) => (
                  <option key={value} value={value}>{monthLong(value)}</option>
                ))}
              </select>
            )}
          </Field>
        </div>
        <Field label="Amount, $" error={error}>
          {(field) => <input {...field} required inputMode="decimal" autoComplete="off" value={amount} onChange={(event) => setAmount(event.target.value)} className="input tabular-nums" />}
        </Field>
        {!budget && existing && (
          <p className="rounded-md bg-warn-soft px-4 py-3 text-sm text-warn">
            There is already a budget of {formatMoney(existing.amountCents)} for this. Saving replaces it.
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          {onDelete && <Button look="danger" className="mr-auto" onClick={onDelete}>Delete</Button>}
          <Button look="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" isBusy={isBusy}>Save budget</Button>
        </div>
      </form>
    </Dialog>
  );
}

export function Budgets() {
  const me = useMe();
  const notify = useNotify();
  const canEdit = me.role !== "manager";
  const isPhone = useIsPhone();
  const [year, setYear] = useState(currentYear);
  const budgets = useApi<Budget[]>(`/budgets?year=${year}`);
  const departments = useApi<ListItem[]>("/departments");
  const categories = useApi<ListItem[]>("/categories");
  const [form, setForm] = useState<Budget | "new" | null>(null);
  const [removing, setRemoving] = useState<Budget | null>(null);

  const columns = useMemo<Column<Budget>[]>(
    () => [
      {
        id: "scope",
        header: "Budget for",
        sortBy: (budget) => nameOf(budget),
        cell: (budget) => (
          <>
            {canEdit && isPhone ? (
              <button type="button" aria-label={`Change ${nameOf(budget)}`} className="block text-left font-medium text-brand hover:underline">
                {budget.departmentName}
              </button>
            ) : (
              <span className="block font-medium">{budget.departmentName}</span>
            )}
            <span className="block text-muted">{budget.categoryName ?? "All categories"}</span>
            <span className="block text-muted md:hidden">{periodName(budget.month)}</span>
          </>
        ),
      },
      { id: "period", header: "Period", hideOnPhone: true, sortBy: (budget) => budget.month ?? 0, cell: (budget) => periodName(budget.month) },
      {
        id: "used",
        header: "Used",
        sortBy: (budget) => budget.usage.percent ?? 0,
        cell: (budget) => (
          <div className="min-w-20 xl:min-w-56">
            <p className="mb-1.5 flex flex-wrap justify-between gap-x-3 whitespace-nowrap tabular-nums">
              <span>
                {formatMoney(budget.usage.spentCents)}
                <span className="hidden text-muted xl:inline"> of {formatMoney(budget.amountCents)}</span>
              </span>
              <span className="text-muted">{budget.usage.percent === null ? "–" : `${budget.usage.percent}%`}</span>
            </p>
            <BudgetMeter budget={budget} />
          </div>
        ),
      },
      {
        id: "left",
        header: "Left",
        align: "right",
        sortBy: (budget) => budget.usage.remainingCents,
        cell: (budget) => (
          <span className={budget.usage.remainingCents < 0 ? "font-semibold text-bad" : ""}>{formatMoney(budget.usage.remainingCents)}</span>
        ),
      },
      { id: "level", header: "State", hideOnPhone: true, sortBy: (budget) => budget.usage.percent ?? 0, cell: (budget) => <BudgetPill budget={budget} /> },
      ...(canEdit && !isPhone
        ? [
            {
              id: "actions",
              header: "",
              align: "right" as const,
              cell: (budget: Budget) => (
                <span className="flex justify-end">
                  <Button look="quiet" onClick={() => setForm(budget)} aria-label={`Change ${nameOf(budget)}`}>Change</Button>
                  <Button look="quiet" onClick={() => setRemoving(budget)} aria-label={`Delete ${nameOf(budget)}`}>Delete</Button>
                </span>
              ),
            },
          ]
        : []),
    ],
    [canEdit, isPhone],
  );

  return (
    <>
      <PageHeader title="Budgets">
        <YearPicker value={year} onChange={setYear} />
        {canEdit && <Button icon="plus" onClick={() => setForm("new")}>New budget</Button>}
      </PageHeader>
      <p className="mb-4 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
        <span className="flex items-center gap-2"><span className="h-2 w-5 rounded-full bg-mark" />Approved</span>
        <span className="flex items-center gap-2"><span className="h-2 w-5 rounded-full bg-[#9fc3cc]" />Waiting for approval, not counted yet</span>
      </p>
      {budgets.error && <ErrorNote message={budgets.error} onRetry={budgets.reload} />}
      <div className="card">
        {budgets.data ? (
          <DataTable
            label={`Budgets for ${year}`}
            columns={columns}
            rows={budgets.data}
            rowId={(budget) => budget.id}
            {...(canEdit && isPhone ? { onRowClick: setForm } : {})}
            empty={
              <EmptyNote title={`No budgets for ${year}`}>
                {canEdit ? "Add the first one with New budget." : "Finance has not set a budget for your department yet."}
              </EmptyNote>
            }
          />
        ) : (
          !budgets.error && <Loading />
        )}
      </div>
      {form && budgets.data && departments.data && categories.data && (
        <BudgetForm
          budget={form === "new" ? null : form}
          budgets={budgets.data}
          year={year}
          departments={departments.data}
          categories={categories.data}
          onClose={() => setForm(null)}
          onDelete={
            form !== "new" && isPhone
              ? () => {
                  setForm(null);
                  setRemoving(form);
                }
              : undefined
          }
          onSaved={() => {
            setForm(null);
            budgets.reload();
          }}
        />
      )}
      {removing && (
        <Dialog title="Delete budget" onClose={() => setRemoving(null)}>
          <p>Delete the budget for {nameOf(removing)}? The expenses stay as they are.</p>
          <div className="mt-5 flex justify-end gap-2">
            <Button look="secondary" onClick={() => setRemoving(null)}>Keep it</Button>
            <Button
              look="danger"
              onClick={async () => {
                try {
                  await api.delete(`/budgets/${removing.id}`);
                  notify("Budget deleted");
                } catch (problem) {
                  notify(messageOf(problem), "bad");
                }
                setRemoving(null);
                budgets.reload();
              }}
            >
              Delete budget
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

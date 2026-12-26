import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { DataTable, type Column } from "../components/DataTable.tsx";
import { DownloadButton } from "../components/DownloadButton.tsx";
import { Pager } from "../components/Pager.tsx";
import { Button, EmptyNote, ErrorNote, Loading, PageHeader, StatusPill } from "../components/ui.tsx";
import { useApi } from "../lib/api.ts";
import { formatDate, formatMoney } from "../lib/format.ts";
import { useMe } from "../lib/session.tsx";
import type { Expense, ExpensePage, ListItem } from "../lib/types.ts";
import { ExpenseDetails } from "./ExpenseDetails.tsx";
import { ExpenseForm } from "./ExpenseForm.tsx";
import { ImportExpenses } from "./ImportExpenses.tsx";

const filterNames = ["search", "status", "departmentId", "categoryId", "from", "to"] as const;
type FilterName = (typeof filterNames)[number];

export function Expenses() {
  const me = useMe();
  const [params, setParams] = useSearchParams();
  const departments = useApi<ListItem[]>("/departments");
  const categories = useApi<ListItem[]>("/categories");
  const [form, setForm] = useState<Expense | "new" | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [search, setSearch] = useState(params.get("search") ?? "");

  const openId = params.get("open");
  const page = Number(params.get("page") ?? 1);
  const sort = params.get("sort") ?? "expenseDate";
  const order = params.get("order") ?? "desc";

  const query = useMemo(() => {
    const result = new URLSearchParams({ page: String(page), sort, order });
    for (const name of filterNames) {
      const value = params.get(name);
      if (value) result.set(name, value);
    }
    return result.toString();
  }, [order, page, params, sort]);
  const { data, error, reload } = useApi<ExpensePage>(`/expenses?${query}`);

  const change = (updates: Record<string, string | null>, replace = false) =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        for (const [name, value] of Object.entries(updates)) {
          if (value) next.set(name, value);
          else next.delete(name);
        }
        return next;
      },
      { replace },
    );
  const setFilter = (name: FilterName, value: string) => change({ [name]: value, page: null }, true);

  useEffect(() => {
    if (search === (params.get("search") ?? "")) return;
    const timer = setTimeout(() => setFilter("search", search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const hasFilters = filterNames.some((name) => params.get(name));
  const clearFilters = () => {
    setSearch("");
    setParams({}, { replace: true });
  };

  const columns = useMemo<Column<Expense>[]>(
    () => [
      {
        id: "expenseDate",
        header: "Date",
        sortBy: (expense) => expense.expenseDate,
        cell: (expense) => <span className="min-[360px]:whitespace-nowrap">{formatDate(expense.expenseDate)}</span>,
      },
      {
        id: "vendor",
        header: "Vendor",
        sortBy: (expense) => expense.vendor,
        cell: (expense) => (
          <>
            <button type="button" className="text-left font-medium text-brand hover:underline">
              {expense.vendor}
            </button>
            <span className="mt-1 block md:hidden"><StatusPill status={expense.status} /></span>
          </>
        ),
      },
      ...(me.role === "manager"
        ? []
        : [{ id: "department", header: "Department", hideOnPhone: true, cell: (expense: Expense) => expense.departmentName }]),
      { id: "category", header: "Category", hideOnPhone: true, cell: (expense) => expense.categoryName },
      { id: "status", header: "Status", hideOnPhone: true, sortBy: (expense) => expense.status, cell: (expense) => <StatusPill status={expense.status} /> },
      {
        id: "amount",
        header: "Amount",
        align: "right",
        sortBy: (expense) => expense.amountCents,
        cell: (expense) => formatMoney(expense.amountCents),
      },
    ],
    [me.role],
  );

  const pickList = (name: "departmentId" | "categoryId", label: string, all: string, items: ListItem[] | undefined) => (
    <label className="text-sm">
      <span className="mb-1 block text-muted">{label}</span>
      <select value={params.get(name) ?? ""} onChange={(event) => setFilter(name, event.target.value)} className="input">
        <option value="">{all}</option>
        {items?.map((item) => (
          <option key={item.id} value={item.id}>{item.name}</option>
        ))}
      </select>
    </label>
  );

  return (
    <>
      <PageHeader title="Expenses">
        <DownloadButton path={`/reports/expenses.xlsx?${query}`} fileName="expenses.xlsx">Excel</DownloadButton>
        {me.role === "manager" && (
          <>
            <Button look="secondary" icon="upload" onClick={() => setIsImporting(true)}>Import</Button>
            <Button icon="plus" onClick={() => setForm("new")}>New expense</Button>
          </>
        )}
      </PageHeader>
      <div className="mb-4 grid grid-cols-2 items-end gap-3 md:grid-cols-3 xl:grid-cols-6">
        <label className="text-sm">
          <span className="mb-1 block text-muted">Search</span>
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Vendor or purpose" className="input" />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted">Status</span>
          <select value={params.get("status") ?? ""} onChange={(event) => setFilter("status", event.target.value)} className="input">
            <option value="">Any status</option>
            {me.role === "manager" && <option value="draft">Draft</option>}
            <option value="submitted">Waiting</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </select>
        </label>
        {me.role !== "manager" && pickList("departmentId", "Department", "All departments", departments.data)}
        {pickList("categoryId", "Category", "All categories", categories.data)}
        {(["from", "to"] as const).map((name) => (
          <label key={name} className="text-sm">
            <span className="mb-1 block text-muted">{name === "from" ? "From" : "To"}</span>
            <input type="date" value={params.get(name) ?? ""} onChange={(event) => setFilter(name, event.target.value)} className="input" />
          </label>
        ))}
      </div>
      {error && <ErrorNote message={error} onRetry={reload} />}
      <div className="card">
        {!data && !error && <Loading />}
        {data && (
          <>
            {data.total > 0 && (
              <p className="flex items-center justify-between gap-3 border-b border-line px-4 py-3 text-sm text-muted">
                <span>
                  Total of {data.total} {data.total === 1 ? "expense" : "expenses"}:{" "}
                  <strong className="text-ink tabular-nums">{formatMoney(data.totalCents)}</strong>
                </span>
                {hasFilters && <Button look="quiet" onClick={clearFilters}>Clear filters</Button>}
              </p>
            )}
            <DataTable
              label="Expenses"
              columns={columns}
              rows={data.items}
              rowId={(expense) => expense.id}
              onRowClick={(expense) => change({ open: expense.id })}
              serverSorting={{
                value: [{ id: sort, desc: order === "desc" }],
                onChange: ([next]) =>
                  next && change({ sort: next.id, order: next.desc ? "desc" : "asc", page: null }, true),
              }}
              empty={
                <EmptyNote title={hasFilters ? "Nothing matches these filters" : "No expenses yet"}>
                  {hasFilters ? (
                    <Button look="quiet" onClick={clearFilters}>Clear filters</Button>
                  ) : (
                    me.role === "manager" && "Add the first one with New expense."
                  )}
                </EmptyNote>
              }
            />
            <Pager page={page} pageSize={data.pageSize} total={data.total} onChange={(next) => change({ page: String(next) })} />
          </>
        )}
      </div>
      {openId && !form && (
        <ExpenseDetails key={openId} id={openId} onClose={() => change({ open: null }, true)} onChanged={reload} onEdit={setForm} />
      )}
      {isImporting && (
        <ImportExpenses
          onClose={() => setIsImporting(false)}
          onImported={() => {
            setIsImporting(false);
            reload();
          }}
        />
      )}
      {form && categories.data && (
        <ExpenseForm
          expense={form === "new" ? null : form}
          categories={categories.data}
          onClose={() => setForm(null)}
          onSaved={(expense) => {
            setForm(null);
            change({ open: expense.id }, true);
            reload();
          }}
        />
      )}
    </>
  );
}

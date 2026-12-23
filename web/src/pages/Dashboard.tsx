import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { DownloadButton } from "../components/DownloadButton.tsx";
import { Icon } from "../components/icons.tsx";
import { BudgetMeter, BudgetPill, ErrorNote, Loading, PageHeader } from "../components/ui.tsx";
import { currentYear, YearPicker } from "../components/YearPicker.tsx";
import { useApi } from "../lib/api.ts";
import { formatMoney, formatMoneyShort, monthLong, monthShort, periodName } from "../lib/format.ts";
import { useMe } from "../lib/session.tsx";
import type { Dashboard as DashboardData } from "../lib/types.ts";

function Figure({ name, value, children }: { name: string; value: string; children?: ReactNode }) {
  return (
    <div className="card px-5 py-4">
      <p className="text-sm text-muted">{name}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
      <div className="mt-1 text-sm text-muted">{children}</div>
    </div>
  );
}

function MonthChart({ months }: { months: DashboardData["byMonth"] }) {
  return (
    <section className="card p-5">
      <h2 className="font-semibold">Approved spending by month</h2>
      <div className="mt-4 h-64" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={months} margin={{ top: 4, right: 0, bottom: 0, left: 0 }} accessibilityLayer={false}>
            <CartesianGrid vertical={false} stroke="#e3e9ea" />
            <XAxis dataKey="month" tickFormatter={monthShort} tickLine={false} axisLine={{ stroke: "#a9b6b9" }} tick={{ fill: "#586a70", fontSize: 12 }} />
            <YAxis tickFormatter={formatMoneyShort} tickLine={false} axisLine={false} width={52} tick={{ fill: "#586a70", fontSize: 12 }} />
            <Tooltip
              cursor={{ fill: "#eef3f4" }}
              content={({ active, payload }) => {
                const point = payload?.[0]?.payload as DashboardData["byMonth"][number] | undefined;
                if (!active || !point) return null;
                return (
                  <div className="card px-3 py-2 text-sm shadow-md">
                    <p className="font-semibold tabular-nums">{formatMoney(point.cents)}</p>
                    <p className="text-muted">{monthLong(point.month)}</p>
                  </div>
                );
              }}
            />
            <Bar dataKey="cents" fill="#1d7f95" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <details className="mt-3 text-sm">
        <summary className="w-fit text-brand hover:underline">Show as a table</summary>
        <table className="mt-2 w-full max-w-xs">
          <tbody>
            {months.map(({ month, cents }) => (
              <tr key={month} className="border-b border-line last:border-0">
                <th scope="row" className="py-1.5 text-left font-normal">{monthLong(month)}</th>
                <td className="py-1.5 text-right tabular-nums">{formatMoney(cents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}

function RankedBars({ title, items }: { title: string; items: { name: string; cents: number }[] }) {
  const largest = Math.max(1, ...items.map((item) => item.cents));
  return (
    <section className="card p-5">
      <h2 className="font-semibold">{title}</h2>
      {items.length === 0 && <p className="mt-3 text-sm text-muted">Nothing approved yet</p>}
      <ul className="mt-4 space-y-3">
        {items.map(({ name, cents }) => (
          <li key={name} className="text-sm">
            <div className="flex justify-between gap-3">
              <span className="truncate">{name}</span>
              <span className="tabular-nums">{formatMoney(cents)}</span>
            </div>
            <div className="mt-1.5 h-2.5 rounded-r bg-mark" style={{ width: `${Math.max(1, (cents / largest) * 100)}%` }} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Warnings({ alerts }: { alerts: DashboardData["alerts"] }) {
  return (
    <section className="card">
      <h2 className="border-b border-line px-5 py-3 font-semibold">Budgets that need attention</h2>
      {alerts.length === 0 ? (
        <p className="flex items-center gap-2 px-5 py-4 text-sm text-muted">
          <Icon name="check" className="size-4 text-good" />
          Every budget is below 80%
        </p>
      ) : (
        <ul>
          {alerts.map((budget) => (
            <li key={budget.id} className="border-b border-line px-5 py-3 text-sm last:border-0">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-medium">{budget.departmentName}</p>
                  <p className="text-muted">
                    {budget.categoryName ?? "All categories"}, {periodName(budget.month)}
                  </p>
                </div>
                <BudgetPill budget={budget} />
              </div>
              <p className="mt-2 mb-1.5 tabular-nums">
                {formatMoney(budget.usage.spentCents)} of {formatMoney(budget.amountCents)}
              </p>
              <BudgetMeter budget={budget} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function Dashboard() {
  const me = useMe();
  const [year, setYear] = useState(currentYear);
  const { data, error, reload } = useApi<DashboardData>(`/dashboard?year=${year}`);
  const usedShare = data && data.budgetCents > 0 ? Math.floor((data.spentCents / data.budgetCents) * 100) : null;

  return (
    <>
      <PageHeader title={me.departmentName ? `${me.departmentName} dashboard` : "Dashboard"}>
        <YearPicker value={year} onChange={setYear} />
        <DownloadButton path={`/reports/summary.pdf?year=${year}`} fileName={`budget-summary-${year}.pdf`}>
          PDF report
        </DownloadButton>
      </PageHeader>
      {error && <ErrorNote message={error} onRetry={reload} />}
      {!data && !error && <Loading />}
      {data && (
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-3">
            <Figure name="Approved spending" value={formatMoney(data.spentCents)}>
              {usedShare === null ? "No yearly budget set" : `${usedShare}% of the yearly budget`}
            </Figure>
            <Figure name="Yearly budget" value={formatMoney(data.budgetCents)}>
              {data.budgetCents > 0 &&
                (data.budgetCents >= data.spentCents
                  ? `${formatMoney(data.budgetCents - data.spentCents)} left`
                  : `${formatMoney(data.spentCents - data.budgetCents)} over`)}
            </Figure>
            <Figure name="Waiting for approval" value={formatMoney(data.pendingCents)}>
              {data.pendingCount > 0 ? (
                <Link to="/expenses?status=submitted" className="font-semibold text-brand hover:underline">
                  {me.role === "manager" ? "See" : "Review"} {data.pendingCount}{" "}
                  {data.pendingCount === 1 ? "expense" : "expenses"}
                </Link>
              ) : (
                "Nothing is waiting"
              )}
            </Figure>
          </div>
          <div className="grid items-start gap-5 xl:grid-cols-[3fr_2fr]">
            <div className="space-y-5">
              <MonthChart months={data.byMonth} />
              <div className={me.role === "manager" ? "" : "grid gap-5 md:grid-cols-2"}>
                {me.role !== "manager" && <RankedBars title="By department" items={data.byDepartment} />}
                <RankedBars title="By category" items={data.byCategory} />
              </div>
            </div>
            <Warnings alerts={data.alerts} />
          </div>
        </div>
      )}
    </>
  );
}

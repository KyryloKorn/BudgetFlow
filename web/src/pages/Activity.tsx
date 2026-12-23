import { useState } from "react";
import { DataTable, type Column } from "../components/DataTable.tsx";
import { Pager } from "../components/Pager.tsx";
import { ErrorNote, Loading, PageHeader } from "../components/ui.tsx";
import { useApi } from "../lib/api.ts";
import { formatMoment, formatMoney } from "../lib/format.ts";
import type { ActivityPage } from "../lib/types.ts";

type Entry = ActivityPage["items"][number];

function describe({ details }: Entry): string {
  const parts = [details["vendor"], details["email"], details["name"]].filter(Boolean).map(String);
  if (typeof details["count"] === "number") parts.push(`${details["count"]} rows`);
  if (typeof details["amountCents"] === "number") parts.push(formatMoney(details["amountCents"]));
  if (details["reason"]) parts.push(`“${String(details["reason"])}”`);
  if (typeof details["isActive"] === "boolean") parts.push(details["isActive"] ? "active" : "switched off");
  if (details["passwordChanged"] === true) parts.push("new password");
  return parts.join(" · ");
}

const columns: Column<Entry>[] = [
  { id: "time", header: "Time", cell: (entry) => <span className="whitespace-nowrap">{formatMoment(entry.createdAt)}</span> },
  { id: "who", header: "Who", cell: (entry) => entry.actorName },
  { id: "what", header: "What", cell: (entry) => <span className="font-medium">{`${entry.entityType} ${entry.action}`}</span> },
  { id: "details", header: "Details", hideOnPhone: true, cell: describe },
];

export function Activity() {
  const [page, setPage] = useState(1);
  const { data, error, reload } = useApi<ActivityPage>(`/activity?page=${page}`);
  return (
    <>
      <PageHeader title="Activity" />
      {error && <ErrorNote message={error} onRetry={reload} />}
      <div className="card">
        {data ? (
          <>
            <DataTable label="Activity" columns={columns} rows={data.items} rowId={(entry) => entry.id} empty="Nothing has happened yet" />
            <Pager page={page} pageSize={data.pageSize} total={data.total} onChange={setPage} />
          </>
        ) : (
          !error && <Loading />
        )}
      </div>
    </>
  );
}

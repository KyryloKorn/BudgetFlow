import {
  createSortedRowModel,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_text,
  tableFeatures,
  useTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { useMemo, useState, type ReactNode } from "react";
import { EmptyNote } from "./ui.tsx";

const features = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, text: sortFn_text },
});

export interface Column<T> {
  id: string;
  header: string;
  cell: (row: T) => ReactNode;
  sortBy?: (row: T) => string | number;
  align?: "right";
  hideOnPhone?: boolean;
}

interface Props<T> {
  label: string;
  columns: Column<T>[];
  rows: T[];
  rowId: (row: T) => string;
  empty: ReactNode;
  onRowClick?: (row: T) => void;
  serverSorting?: { value: SortingState; onChange: (sorting: SortingState) => void };
  initialSorting?: SortingState;
}

const cellStyle = <T,>(column: Column<T> | undefined) =>
  [
    "px-2 py-3 min-[360px]:px-3 xl:px-4",
    column?.align === "right" ? "text-right tabular-nums" : "text-left",
    column?.hideOnPhone ? "hidden md:table-cell" : "",
  ].join(" ");

const sortMark = { asc: "▲", desc: "▼" };
const ariaSort = { asc: "ascending", desc: "descending" } as const;

/**
 * The one table used on every screen. Small lists are sorted in the browser;
 * with serverSorting the rows arrive already sorted and a click on a header
 * only reports the wanted order.
 */
export function DataTable<T extends object>(props: Props<T>) {
  const { columns, rows, rowId, serverSorting } = props;
  const [localSorting, setLocalSorting] = useState<SortingState>(props.initialSorting ?? []);
  const sorting = serverSorting?.value ?? localSorting;

  const definitions = useMemo<ColumnDef<typeof features, T>[]>(
    () =>
      columns.map((column) => ({
        id: column.id,
        header: column.header,
        accessorFn: column.sortBy ?? (() => ""),
        enableSorting: column.sortBy !== undefined,
      })),
    [columns],
  );
  const table = useTable({
    features,
    columns: definitions,
    data: rows,
    getRowId: rowId,
    state: { sorting },
    manualSorting: serverSorting !== undefined,
    enableSortingRemoval: false,
    onSortingChange: (update) => {
      const next = typeof update === "function" ? update(sorting) : update;
      if (serverSorting) serverSorting.onChange(next);
      else setLocalSorting(next);
    },
  });

  if (rows.length === 0) return typeof props.empty === "string" ? <EmptyNote title={props.empty} /> : props.empty;

  const byId = (id: string) => columns.find((column) => column.id === id);
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">{props.label}</caption>
        <thead>
          {table.getHeaderGroups().map((group) => (
            <tr key={group.id} className="border-b border-line text-muted">
              {group.headers.map(({ column }) => {
                const direction = column.getIsSorted();
                const title = byId(column.id)?.header;
                return (
                  <th
                    key={column.id}
                    scope="col"
                    aria-sort={direction ? ariaSort[direction] : undefined}
                    className={`${cellStyle(byId(column.id))} font-medium whitespace-nowrap`}
                  >
                    {column.getCanSort() ? (
                      <button
                        type="button"
                        onClick={column.getToggleSortingHandler()}
                        className={`inline-flex items-center gap-1 align-middle hover:text-ink ${byId(column.id)?.align === "right" ? "flex-row-reverse" : ""}`}
                      >
                        {title}
                        <span aria-hidden="true" className="w-3 text-[0.6rem]">
                          {direction && sortMark[direction]}
                        </span>
                      </button>
                    ) : (
                      title
                    )}
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>
        <tbody>
          {table.getRowModel().rows.map((row) => (
            <tr
              key={row.id}
              className={`border-b border-line last:border-0 hover:bg-page ${props.onRowClick ? "cursor-pointer" : ""}`}
              onClick={props.onRowClick && (() => props.onRowClick?.(row.original))}
            >
              {columns.map((column) => (
                <td key={column.id} className={cellStyle(column)}>
                  {column.cell(row.original)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

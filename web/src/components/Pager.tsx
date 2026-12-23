import { Button } from "./ui.tsx";

interface Props {
  page: number;
  pageSize: number;
  total: number;
  onChange: (page: number) => void;
}

export function Pager({ page, pageSize, total, onChange }: Props) {
  if (total === 0) return null;
  const last = Math.ceil(total / pageSize);
  const first = (page - 1) * pageSize + 1;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-3 text-sm">
      <span className="text-muted tabular-nums">
        {first}–{Math.min(total, page * pageSize)} of {total}
      </span>
      {last > 1 && (
        <span className="flex gap-2">
          <Button look="secondary" disabled={page <= 1} onClick={() => onChange(page - 1)}>Previous</Button>
          <Button look="secondary" disabled={page >= last} onClick={() => onChange(page + 1)}>Next</Button>
        </span>
      )}
    </div>
  );
}

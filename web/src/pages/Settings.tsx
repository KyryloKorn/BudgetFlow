import { useState } from "react";
import { Button, ErrorNote, Loading, PageHeader, useNotify } from "../components/ui.tsx";
import { api, messageOf, useApi } from "../lib/api.ts";
import type { ListItem } from "../lib/types.ts";

function EditableList({ title, path, single }: { title: string; path: string; single: string }) {
  const list = useApi<ListItem[]>(path);
  const notify = useNotify();
  const [editingId, setEditingId] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>, message: string): Promise<boolean> {
    try {
      await action();
      notify(message);
      list.reload();
      return true;
    } catch (problem) {
      notify(messageOf(problem), "bad");
      return false;
    }
  }

  return (
    <section className="card">
      <h2 className="border-b border-line px-5 py-3 font-semibold">{title}</h2>
      {list.error && <ErrorNote message={list.error} onRetry={list.reload} />}
      {!list.data && !list.error && <Loading />}
      <ul>
        {list.data?.map((item) => (
          <li key={item.id} className="border-b border-line px-5 py-2">
            {editingId === item.id ? (
              <form
                className="flex gap-2"
                onSubmit={async (event) => {
                  event.preventDefault();
                  const name = new FormData(event.currentTarget).get("name");
                  if (await run(() => api.patch(`${path}/${item.id}`, { name }), "Name changed")) setEditingId(null);
                }}
              >
                <input name="name" aria-label={`New name for ${item.name}`} defaultValue={item.name} required maxLength={80} autoFocus className="input" />
                <Button type="submit">Save</Button>
                <Button look="secondary" onClick={() => setEditingId(null)}>Cancel</Button>
              </form>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <span className={item.isActive ? "" : "text-muted"}>
                  {item.name}
                  {!item.isActive && " (archived)"}
                </span>
                <span className="flex">
                  <Button look="quiet" onClick={() => setEditingId(item.id)} aria-label={`Rename ${item.name}`}>Rename</Button>
                  <Button
                    look="quiet"
                    aria-label={`${item.isActive ? "Archive" : "Restore"} ${item.name}`}
                    onClick={() =>
                      void run(
                        () => api.patch(`${path}/${item.id}`, { isActive: !item.isActive }),
                        item.isActive ? `${item.name} archived` : `${item.name} restored`,
                      )
                    }
                  >
                    {item.isActive ? "Archive" : "Restore"}
                  </Button>
                </span>
              </div>
            )}
          </li>
        ))}
      </ul>
      <form
        className="flex gap-2 px-5 py-4"
        onSubmit={async (event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const name = new FormData(form).get("name");
          if (await run(() => api.post(path, { name }), `${single} added`)) form.reset();
        }}
      >
        <input name="name" aria-label={`New ${single.toLowerCase()}`} placeholder={`New ${single.toLowerCase()}`} required maxLength={80} className="input" />
        <Button type="submit" look="secondary" icon="plus">Add</Button>
      </form>
    </section>
  );
}

export function Settings() {
  return (
    <>
      <PageHeader title="Departments & categories" />
      <p className="mb-4 max-w-prose text-sm text-muted">
        Archived entries keep their history but can no longer be chosen.
      </p>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <EditableList title="Departments" path="/departments" single="Department" />
        <EditableList title="Categories" path="/categories" single="Category" />
      </div>
    </>
  );
}

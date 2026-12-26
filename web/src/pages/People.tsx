import { useMemo, useState } from "react";
import { DataTable, type Column } from "../components/DataTable.tsx";
import { Button, Dialog, ErrorNote, Field, Loading, PageHeader, useNotify } from "../components/ui.tsx";
import { api, messageOf, useApi } from "../lib/api.ts";
import { useMe, useSession } from "../lib/session.tsx";
import type { ListItem, Role, User } from "../lib/types.ts";

const roleNames: Record<Role, string> = { admin: "Administrator", finance: "Finance", manager: "Manager" };

interface FormProps {
  user: User | null;
  departments: ListItem[];
  onClose: () => void;
  onSaved: () => void;
}

function UserForm({ user, departments, onClose, onSaved }: FormProps) {
  const me = useMe();
  const notify = useNotify();
  const [role, setRole] = useState<Role>(user?.role ?? "manager");
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const isSelf = user?.id === me.id;

  async function save(form: FormData) {
    setIsBusy(true);
    setError(null);
    const password = String(form.get("password") ?? "");
    const common = {
      fullName: form.get("fullName"),
      role,
      departmentId: role === "manager" ? form.get("departmentId") : null,
    };
    try {
      if (user) {
        await api.put(`/users/${user.id}`, {
          ...common,
          isActive: isSelf || form.get("isActive") === "on",
          ...(password ? { password } : {}),
        });
      } else {
        await api.post("/users", { ...common, email: form.get("email"), password });
      }
      notify(user ? "Changes saved" : "Person added");
      onSaved();
    } catch (problem) {
      setError(messageOf(problem));
      setIsBusy(false);
    }
  }

  async function removeSecondStep() {
    setIsBusy(true);
    setError(null);
    try {
      await api.delete(`/users/${user!.id}/second-step`);
      notify("The second step was removed");
      onSaved();
    } catch (problem) {
      setError(messageOf(problem));
      setIsBusy(false);
    }
  }

  return (
    <Dialog title={user ? `Edit ${user.fullName}` : "Add a person"} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void save(new FormData(event.currentTarget));
        }}
      >
        {error && <ErrorNote message={error} />}
        <Field label="Full name">
          {(field) => <input {...field} name="fullName" required maxLength={120} defaultValue={user?.fullName} className="input" />}
        </Field>
        <Field label="Email">
          {(field) => (
            <input {...field} name="email" type="email" required disabled={user !== null} defaultValue={user?.email} className="input" />
          )}
        </Field>
        <Field label="Role" {...(isSelf ? { hint: "You cannot change your own role" } : {})}>
          {(field) => (
            <select {...field} value={role} disabled={isSelf} onChange={(event) => setRole(event.target.value as Role)} className="input">
              {Object.entries(roleNames).map(([value, name]) => (
                <option key={value} value={value}>{name}</option>
              ))}
            </select>
          )}
        </Field>
        {role === "manager" && (
          <Field label="Department">
            {(field) => (
              <select {...field} name="departmentId" required defaultValue={user?.departmentId ?? ""} className="input">
                <option value="" disabled>Choose a department</option>
                {departments
                  .filter((item) => item.isActive || item.id === user?.departmentId)
                  .map((item) => (
                    <option key={item.id} value={item.id}>{item.name}</option>
                  ))}
              </select>
            )}
          </Field>
        )}
        {!isSelf && <Field
          label={user ? "New password" : "First password"}
          hint={`At least 12 characters. The person replaces it at the next sign-in.${user ? " Leave empty to keep the current one." : ""}`}
        >
          {(field) => (
            <input {...field} name="password" type="password" minLength={12} maxLength={72} required={!user} autoComplete="new-password" className="input" />
          )}
        </Field>}
        {user && !isSelf && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="isActive" defaultChecked={user.isActive} className="size-4 accent-brand" />
            Can sign in
          </label>
        )}
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          {user?.hasSecondStep && !isSelf && (
            <Button look="danger" className="mr-auto" disabled={isBusy} onClick={() => void removeSecondStep()}>
              Remove second step
            </Button>
          )}
          <Button look="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" isBusy={isBusy}>{user ? "Save changes" : "Add person"}</Button>
        </div>
      </form>
    </Dialog>
  );
}

export function People() {
  const { demoMode } = useSession();
  const users = useApi<User[]>("/users");
  const departments = useApi<ListItem[]>("/departments");
  const [editing, setEditing] = useState<User | "new" | null>(null);

  const columns = useMemo<Column<User>[]>(() => {
    const departmentName = (user: User) =>
      departments.data?.find((item) => item.id === user.departmentId)?.name ?? "";
    return [
      {
        id: "name",
        header: "Name",
        sortBy: (user) => user.fullName,
        cell: (user) => (
          <>
            <span className="block font-medium">{user.fullName}</span>
            <span className="block break-all text-muted">{user.email}</span>
          </>
        ),
      },
      { id: "role", header: "Role", sortBy: (user) => roleNames[user.role], cell: (user) => roleNames[user.role] },
      { id: "department", header: "Department", hideOnPhone: true, sortBy: departmentName, cell: (user) => departmentName(user) || "All" },
      { id: "access", header: "Access", hideOnPhone: true, sortBy: (user) => Number(user.isActive), cell: (user) => (user.isActive ? "Can sign in" : "Switched off") },
      {
        id: "actions",
        header: "",
        align: "right",
        cell: (user) =>
          !demoMode && (
            <Button look="quiet" onClick={() => setEditing(user)} aria-label={`Edit ${user.fullName}`}>Edit</Button>
          ),
      },
    ];
  }, [demoMode, departments.data]);

  return (
    <>
      <PageHeader title="People">
        {!demoMode && <Button icon="plus" onClick={() => setEditing("new")}>Add a person</Button>}
      </PageHeader>
      {demoMode && <p className="mb-4 text-sm text-muted">Accounts are read-only in the demo.</p>}
      {users.error && <ErrorNote message={users.error} onRetry={users.reload} />}
      <div className="card">
        {users.data ? (
          <DataTable label="People" columns={columns} rows={users.data} rowId={(user) => user.id} empty="No people yet" />
        ) : (
          !users.error && <Loading />
        )}
      </div>
      {editing && departments.data && (
        <UserForm
          user={editing === "new" ? null : editing}
          departments={departments.data}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            users.reload();
          }}
        />
      )}
    </>
  );
}

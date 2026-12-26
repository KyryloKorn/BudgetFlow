import { useState } from "react";
import { Icon, type IconName } from "../components/icons.tsx";
import { Logo } from "../components/Layout.tsx";
import { Button, ErrorNote, Field } from "../components/ui.tsx";
import { messageOf } from "../lib/api.ts";
import { useSession } from "../lib/session.tsx";
import type { Role } from "../lib/types.ts";

const demoRoles: { role: Role; title: string; text: string; icon: IconName }[] = [
  { role: "manager", title: "Department manager", text: "Adds expenses and sends them for approval", icon: "expenses" },
  { role: "finance", title: "Finance", text: "Approves expenses and sets budgets", icon: "check" },
  { role: "admin", title: "Administrator", text: "Sees everything, manages people and settings", icon: "people" },
];

export function SignIn() {
  const { signIn, confirmCode, signInAsDemo, signOut, demoMode, notice, needsCode } = useSession();
  const [busy, setBusy] = useState<Role | "form" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(kind: Role | "form", action: () => Promise<void>) {
    setBusy(kind);
    setError(null);
    try {
      await action();
    } catch (problem) {
      setError(messageOf(problem));
    }
    setBusy(null);
  }

  return (
    <div className="grid min-h-dvh lg:grid-cols-[2fr_3fr]">
      <div className="flex flex-col bg-brand px-6 py-6 text-white lg:px-12 lg:py-10">
        <Logo />
        <div className="my-auto py-8">
          <h1 className="max-w-md text-3xl leading-tight font-semibold lg:text-4xl">
            Know what is left before you spend it
          </h1>
          <p className="mt-4 max-w-md text-white/85">
            Departments submit expenses, finance approves them, and every budget shows what is
            really left.
          </p>
        </div>
      </div>
      <main className="flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md space-y-6">
          {notice && !error && (
            <p role="status" className="rounded-md bg-warn-soft px-4 py-3 text-sm text-warn">{notice}</p>
          )}
          {error && <ErrorNote message={error} />}
          {needsCode && (
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                const code = String(new FormData(event.currentTarget).get("code")).replace(/\s/g, "");
                void run("form", () => confirmCode(code));
              }}
            >
              <h2 className="text-xl font-semibold">Enter the code from your app</h2>
              <Field label="6 digits" hint="Open the authenticator app on your phone">
                {(field) => (
                  <input {...field} name="code" required autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" className="input tabular-nums" />
                )}
              </Field>
              <Button type="submit" isBusy={busy === "form"} className="w-full">Continue</Button>
              <Button look="quiet" onClick={() => void signOut()} className="w-full">Use another account</Button>
            </form>
          )}
          {demoMode && !needsCode && (
            <section>
              <h2 className="text-xl font-semibold">Try the demo</h2>
              <p className="mt-1 text-sm text-muted">Pick a role, no account needed.</p>
              <ul className="mt-4 space-y-2">
                {demoRoles.map(({ role, title, text, icon }) => (
                  <li key={role}>
                    <button
                      type="button"
                      disabled={busy !== null}
                      aria-busy={busy === role || undefined}
                      onClick={() => void run(role, () => signInAsDemo(role))}
                      className="card flex w-full items-center gap-4 px-4 py-3 text-left hover:border-mark hover:bg-brand-soft disabled:opacity-60"
                    >
                      <Icon name={icon} className="size-6 text-brand" />
                      <span>
                        <span className="block font-semibold">
                          {busy === role ? "Signing in…" : title}
                        </span>
                        <span className="block text-sm text-muted">{text}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {!needsCode && <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              void run("form", () =>
                signIn(String(form.get("email")).trim(), String(form.get("password"))),
              );
            }}
          >
            <h2 className={demoMode ? "border-t border-line pt-6 font-semibold" : "text-xl font-semibold"}>
              {demoMode ? "Or sign in with your account" : "Sign in"}
            </h2>
            <Field label="Email">
              {(field) => (
                <input {...field} name="email" type="email" required autoComplete="username" className="input" />
              )}
            </Field>
            <Field label="Password">
              {(field) => (
                <input {...field} name="password" type="password" required autoComplete="current-password" className="input" />
              )}
            </Field>
            <Button type="submit" look={demoMode ? "secondary" : "primary"} isBusy={busy === "form"} disabled={busy !== null} className="w-full">
              {busy === "form" ? "Signing in…" : "Sign in"}
            </Button>
          </form>}
        </div>
      </main>
    </div>
  );
}

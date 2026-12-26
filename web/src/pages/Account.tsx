import { useState } from "react";
import { Icon } from "../components/icons.tsx";
import { Logo } from "../components/Layout.tsx";
import { Button, Dialog, ErrorNote, Field, PageHeader, useNotify } from "../components/ui.tsx";
import { api, messageOf } from "../lib/api.ts";
import { useMe, useSession, type NewDevice } from "../lib/session.tsx";

const minPasswordLength = 12;

function PasswordForm() {
  const { endSession } = useSession();
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  async function save(form: FormData) {
    const [currentPassword, newPassword, repeated] = ["current", "new", "repeated"].map((name) =>
      String(form.get(name)),
    );
    if (newPassword !== repeated) {
      setError("The new passwords are not the same");
      return;
    }
    setIsBusy(true);
    setError(null);
    try {
      await api.post("/me/password", { currentPassword, newPassword });
      await endSession("Your password was changed. Please sign in with the new one.");
    } catch (problem) {
      setError(messageOf(problem));
      setIsBusy(false);
    }
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void save(new FormData(event.currentTarget));
      }}
    >
      {error && <ErrorNote message={error} />}
      <Field label="Current password">
        {(field) => <input {...field} name="current" type="password" required autoComplete="current-password" className="input" />}
      </Field>
      <Field label="New password" hint={`At least ${minPasswordLength} characters. Several words are easy to remember.`}>
        {(field) => (
          <input {...field} name="new" type="password" required minLength={minPasswordLength} maxLength={72} autoComplete="new-password" className="input" />
        )}
      </Field>
      <Field label="Repeat the new password">
        {(field) => <input {...field} name="repeated" type="password" required autoComplete="new-password" className="input" />}
      </Field>
      <Button type="submit" isBusy={isBusy}>Change password</Button>
      <p className="text-sm text-muted">You will be signed out everywhere and sign in again.</p>
    </form>
  );
}

function SecondStep() {
  const { me, startSecondStep, finishSecondStep, reloadMe } = useSession();
  const notify = useNotify();
  const [device, setDevice] = useState<NewDevice | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  async function run(action: () => Promise<void>) {
    setIsBusy(true);
    setError(null);
    try {
      await action();
    } catch (problem) {
      setError(messageOf(problem));
    }
    setIsBusy(false);
  }

  return (
    <>
      <p className="text-sm">
        A code from an app on your phone, for example Google Authenticator, is asked after your
        password. Then a stolen password is not enough to sign in.
      </p>
      <p className="my-4 flex items-center gap-2 text-sm font-semibold">
        <Icon name={me?.hasSecondStep ? "check" : "warning"} className="size-4" />
        {me?.hasSecondStep ? "The second step is on" : "The second step is off"}
      </p>
      {error && !device && <div className="mb-4"><ErrorNote message={error} /></div>}
      {me?.hasSecondStep ? (
        <Button look="danger" onClick={() => setIsAsking(true)}>Turn off</Button>
      ) : (
        <Button isBusy={isBusy} onClick={() => void run(async () => setDevice(await startSecondStep()))}>Turn on</Button>
      )}
      {device && (
        <Dialog title="Turn on the second step" onClose={() => setDevice(null)}>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              const code = String(new FormData(event.currentTarget).get("code")).replace(/\s/g, "");
              void run(async () => {
                await finishSecondStep(device.id, code);
                setDevice(null);
                notify("The second step is on");
              });
            }}
          >
            {error && <ErrorNote message={error} />}
            <p className="text-sm">1. Scan this picture with the app on your phone.</p>
            <img src={device.picture} alt="Code to scan with the app" className="mx-auto size-48 bg-white p-2" />
            <p className="text-sm break-words text-muted">
              Cannot scan it? Type this key into the app: <strong className="text-ink">{device.secret}</strong>
            </p>
            <Field label="2. Enter the 6 digits the app shows">
              {(field) => (
                <input {...field} name="code" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" className="input tabular-nums" />
              )}
            </Field>
            <Button type="submit" isBusy={isBusy}>Turn on</Button>
          </form>
        </Dialog>
      )}
      {isAsking && (
        <Dialog title="Turn off the second step" onClose={() => setIsAsking(false)}>
          <p>Your password alone will be enough to sign in again.</p>
          <div className="mt-5 flex justify-end gap-2">
            <Button look="secondary" onClick={() => setIsAsking(false)}>Keep it on</Button>
            <Button
              look="danger"
              isBusy={isBusy}
              onClick={() =>
                void run(async () => {
                  setIsAsking(false);
                  await api.delete("/me/second-step");
                  await reloadMe();
                  notify("The second step is off");
                })
              }
            >
              Turn off
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

export function Account() {
  const me = useMe();
  const { demoMode } = useSession();
  return (
    <>
      <PageHeader title="My account" />
      <p className="mb-5 text-sm text-muted">{me.email}</p>
      {demoMode ? (
        <p className="text-sm text-muted">Accounts are read-only in the demo.</p>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <section className="card p-5">
            <h2 className="mb-4 font-semibold">Password</h2>
            <PasswordForm />
          </section>
          <section className="card p-5">
            <h2 className="mb-4 font-semibold">Second step at sign-in</h2>
            <SecondStep />
          </section>
        </div>
      )}
    </>
  );
}

/** Shown instead of the app until the password from the administrator is replaced. */
export function ChoosePassword() {
  const { signOut } = useSession();
  return (
    <div className="min-h-dvh">
      <header className="bg-brand px-5 py-4 text-white"><Logo /></header>
      <main className="mx-auto max-w-md space-y-5 px-4 py-10">
        <h1 className="text-xl font-semibold">Choose your own password</h1>
        <p className="text-sm text-muted">
          Your current password was set by an administrator. Replace it before you start.
        </p>
        <PasswordForm />
        <Button look="quiet" onClick={() => void signOut()}>Sign out</Button>
      </main>
    </div>
  );
}

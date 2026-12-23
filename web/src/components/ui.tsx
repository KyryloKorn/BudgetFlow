import {
  createContext,
  use,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import { formatMoney } from "../lib/format.ts";
import type { Budget, BudgetLevel, ExpenseStatus } from "../lib/types.ts";
import { Icon, type IconName } from "./icons.tsx";

const buttonStyles = {
  primary: "bg-brand text-white hover:bg-brand-strong",
  secondary: "border border-[#a9b6b9] bg-surface hover:bg-brand-soft",
  danger: "border border-bad text-bad bg-surface hover:bg-bad-soft",
  quiet: "text-brand hover:bg-brand-soft",
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  look?: keyof typeof buttonStyles;
  icon?: IconName;
  isBusy?: boolean;
}

export function Button({ look = "primary", icon, isBusy, children, ...props }: ButtonProps) {
  return (
    <button
      type="button"
      {...props}
      disabled={props.disabled || isBusy}
      aria-busy={isBusy || undefined}
      className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-md px-3.5 py-2 text-sm font-semibold whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-55 ${buttonStyles[look]} ${props.className ?? ""}`}
    >
      {icon && <Icon name={icon} className="size-4" />}
      {children}
    </button>
  );
}

interface FieldProps {
  label: string;
  error?: string | undefined;
  hint?: string;
  children: (props: {
    id: string;
    "aria-invalid": boolean;
    "aria-describedby": string | undefined;
  }) => ReactNode;
}

export function Field({ label, error, hint, children }: FieldProps) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">
        {label}
      </label>
      {children({
        id,
        "aria-invalid": Boolean(error),
        "aria-describedby": note ? `${id}-note` : undefined,
      })}
      {note && (
        <p id={`${id}-note`} className={`mt-1 text-sm ${error ? "text-bad" : "text-muted"}`}>
          {note}
        </p>
      )}
    </div>
  );
}

interface DialogProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  width?: string;
}

export function Dialog({ title, onClose, children, width = "max-w-lg" }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className={`m-auto max-h-[92dvh] w-[calc(100%-1.5rem)] overflow-y-auto rounded-xl bg-surface p-0 text-ink shadow-xl ${width}`}
    >
      <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-line bg-surface px-5 py-3">
        <h2 id={titleId} className="text-lg font-semibold">
          {title}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="-mr-2 rounded-md p-2 text-muted hover:bg-brand-soft"
        >
          <Icon name="cross" />
        </button>
      </div>
      <div className="p-5">{children}</div>
    </dialog>
  );
}

const statusLook: Record<ExpenseStatus, { label: string; icon: IconName; style: string }> = {
  draft: { label: "Draft", icon: "pencil", style: "bg-page text-muted" },
  submitted: { label: "Waiting", icon: "clock", style: "bg-brand-soft text-brand" },
  approved: { label: "Approved", icon: "check", style: "bg-good-soft text-good" },
  rejected: { label: "Rejected", icon: "cross", style: "bg-bad-soft text-bad" },
};

const pill = "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap";

export function StatusPill({ status }: { status: ExpenseStatus }) {
  const { label, icon, style } = statusLook[status];
  return (
    <span className={`${pill} ${style}`}>
      <Icon name={icon} className="size-3.5" />
      {label}
    </span>
  );
}

const levelLook: Record<BudgetLevel, { icon: IconName; style: string; bar: string }> = {
  ok: { icon: "check", style: "bg-good-soft text-good", bar: "bg-mark" },
  warning: { icon: "warning", style: "bg-warn-soft text-warn", bar: "bg-[#e09a00]" },
  limit: { icon: "warning", style: "bg-bad-soft text-bad", bar: "bg-bad" },
};

function levelLabel({ usage }: Budget): string {
  if (usage.level === "ok") return "On track";
  if (usage.level === "warning") return "Near limit";
  return usage.remainingCents < 0 ? "Over limit" : "Limit reached";
}

export function BudgetPill({ budget }: { budget: Budget }) {
  const { icon, style } = levelLook[budget.usage.level];
  return (
    <span className={`${pill} ${style}`}>
      <Icon name={icon} className="size-3.5" />
      {levelLabel(budget)}
    </span>
  );
}

export function BudgetMeter({ budget }: { budget: Budget }) {
  const { usage, amountCents } = budget;
  const share = (cents: number) =>
    amountCents === 0 ? (cents > 0 ? 100 : 0) : Math.min(100, (cents / amountCents) * 100);
  const spent = share(usage.spentCents);
  const pending = Math.min(100 - spent, share(usage.pendingCents));
  return (
    <div
      role="img"
      aria-label={`${formatMoney(usage.spentCents)} approved and ${formatMoney(usage.pendingCents)} waiting, of ${formatMoney(amountCents)}`}
      className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-[#e3e9ea]"
    >
      <span className={levelLook[usage.level].bar} style={{ width: `${spent}%` }} />
      <span className="bg-[#9fc3cc]" style={{ width: `${pending}%` }} />
    </div>
  );
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function ErrorNote({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-bad-soft px-4 py-3 text-sm text-bad"
    >
      <span>{message}</span>
      {onRetry && (
        <Button look="danger" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

export function EmptyNote({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="px-5 py-12 text-center">
      <p className="font-semibold">{title}</p>
      {children && <div className="mt-1 text-sm text-muted">{children}</div>}
    </div>
  );
}

export const Loading = () => (
  <p role="status" className="px-5 py-12 text-center text-sm text-muted">
    Loading…
  </p>
);

type Notify = (message: string, kind?: "good" | "warn" | "bad") => void;
const ToastContext = createContext<Notify>(() => {});
export const useNotify = () => use(ToastContext);

const toastStyles = { good: "bg-brand", warn: "bg-warn", bad: "bg-bad" };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<{ id: number; message: string; kind: "good" | "warn" | "bad" }[]>([]);
  const nextId = useRef(0);
  const area = useRef<HTMLDivElement>(null);

  const notify = useCallback<Notify>((message, kind = "good") => {
    const id = nextId.current++;
    setToasts((list) => [...list, { id, message, kind }]);
    setTimeout(() => setToasts((list) => list.filter((toast) => toast.id !== id)), 6000);
  }, []);

  useEffect(() => {
    const element = area.current;
    if (!element) return;
    if (element.matches(":popover-open")) element.hidePopover();
    if (toasts.length > 0) element.showPopover();
  }, [toasts]);

  return (
    <ToastContext value={notify}>
      {children}
      <div
        ref={area}
        popover="manual"
        role="status"
        className="fixed inset-auto right-4 bottom-4 left-4 m-0 bg-transparent sm:left-auto sm:w-96"
      >
        {toasts.map(({ id, message, kind }) => (
          <p
            key={id}
            className={`mt-2 rounded-md px-4 py-3 text-sm font-medium text-white shadow-lg ${toastStyles[kind]}`}
          >
            {message}
          </p>
        ))}
      </div>
    </ToastContext>
  );
}

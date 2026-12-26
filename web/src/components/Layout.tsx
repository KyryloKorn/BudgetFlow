import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { useMe, useSession } from "../lib/session.tsx";
import type { Role } from "../lib/types.ts";
import { Icon, type IconName } from "./icons.tsx";
import { IdleGuard } from "./IdleGuard.tsx";

const links: { to: string; label: string; icon: IconName; roles?: Role[] }[] = [
  { to: "/", label: "Dashboard", icon: "dashboard" },
  { to: "/expenses", label: "Expenses", icon: "expenses" },
  { to: "/budgets", label: "Budgets", icon: "budgets" },
  { to: "/people", label: "People", icon: "people", roles: ["admin"] },
  { to: "/settings", label: "Departments & categories", icon: "settings", roles: ["admin"] },
  { to: "/activity", label: "Activity", icon: "activity", roles: ["admin"] },
];

const roleNames: Record<Role, string> = {
  admin: "Administrator",
  manager: "Department manager",
  finance: "Finance",
};

export const Logo = () => (
  <span className="flex items-center gap-2 text-lg font-semibold tracking-tight">
    <img src="/favicon.svg" alt="" className="size-7 rounded-md ring-1 ring-white/25" />
    BudgetFlow
  </span>
);

export function Layout() {
  const me = useMe();
  const { signOut, demoMode } = useSession();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  useEffect(() => setIsMenuOpen(false), [pathname]);

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[15.5rem_1fr]">
      <a
        href="#content"
        className="sr-only z-50 rounded-md bg-surface px-3 py-2 focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>
      <header className="bg-brand text-white lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col">
        <div className="flex items-center justify-between px-5 py-4">
          <Logo />
          <button
            type="button"
            className="-mr-2 rounded-md p-2 lg:hidden"
            aria-expanded={isMenuOpen}
            aria-controls="menu"
            aria-label="Menu"
            onClick={() => setIsMenuOpen(!isMenuOpen)}
          >
            <Icon name={isMenuOpen ? "cross" : "menu"} />
          </button>
        </div>
        <div id="menu" className={`${isMenuOpen ? "flex" : "hidden"} flex-1 flex-col lg:flex`}>
          <nav aria-label="Main" className="flex-1 px-3">
            <ul className="space-y-0.5">
              {links
                .filter((link) => !link.roles || link.roles.includes(me.role))
                .map((link) => (
                  <li key={link.to}>
                    <NavLink
                      to={link.to}
                      end={link.to === "/"}
                      className={({ isActive }) =>
                        `flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium ${
                          isActive ? "bg-white text-brand" : "text-white/85 hover:bg-white/10"
                        }`
                      }
                    >
                      <Icon name={link.icon} />
                      {link.label}
                    </NavLink>
                  </li>
                ))}
            </ul>
          </nav>
          <div className="mt-4 flex items-center justify-between gap-2 border-t border-white/15 px-5 py-4 text-sm">
            <NavLink to="/account" title="My account" className="-mx-2 min-w-0 rounded-md px-2 py-1 hover:bg-white/10">
              <span className="block truncate font-semibold">{me.fullName}</span>
              <span className="block truncate text-white/75">{me.departmentName ?? roleNames[me.role]}</span>
            </NavLink>
            <button
              type="button"
              onClick={() => {
                void signOut();
                void navigate("/", { replace: true });
              }}
              aria-label="Sign out"
              title="Sign out"
              className="-mr-2 rounded-md p-2 hover:bg-white/10"
            >
              <Icon name="signOut" />
            </button>
          </div>
        </div>
      </header>
      <main id="content" className="min-w-0 px-4 py-6 sm:px-8">
        {demoMode && (
          <p className="mb-5 text-sm text-muted">
            Demo of a fictional company. Sign out to try another role.
          </p>
        )}
        <Outlet />
        <IdleGuard />
      </main>
    </div>
  );
}

import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router";
import { Layout } from "./components/Layout.tsx";
import { Loading, ToastProvider } from "./components/ui.tsx";
import { useSession } from "./lib/session.tsx";
import { Account, ChoosePassword } from "./pages/Account.tsx";
import { Activity } from "./pages/Activity.tsx";
import { Budgets } from "./pages/Budgets.tsx";
import { Expenses } from "./pages/Expenses.tsx";
import { People } from "./pages/People.tsx";
import { Settings } from "./pages/Settings.tsx";
import { SignIn } from "./pages/SignIn.tsx";

const Dashboard = lazy(async () => ({ default: (await import("./pages/Dashboard.tsx")).Dashboard }));

export function App() {
  const { me } = useSession();
  if (!me) return <SignIn />;
  if (me.mustChangePassword) return <ChoosePassword />;
  return (
    <ToastProvider key={me.id}>
      <Routes>
        <Route element={<Layout />}>
          <Route
            index
            element={
              <Suspense fallback={<Loading />}>
                <Dashboard />
              </Suspense>
            }
          />
          <Route path="expenses" element={<Expenses />} />
          <Route path="budgets" element={<Budgets />} />
          <Route path="account" element={<Account />} />
          {me.role === "admin" && (
            <>
              <Route path="people" element={<People />} />
              <Route path="settings" element={<Settings />} />
              <Route path="activity" element={<Activity />} />
            </>
          )}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </ToastProvider>
  );
}

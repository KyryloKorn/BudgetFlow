import type { Actor, ExpenseAccess } from "./types.ts";

const isAdmin = (a: Actor) => a.isActive && a.role === "admin";
const isAdminOrFinance = (a: Actor) =>
  a.isActive && (a.role === "admin" || a.role === "finance");
const isManagerOf = (a: Actor, departmentId: string) =>
  a.isActive && a.role === "manager" && a.departmentId === departmentId;

export const canManageCompany = isAdmin;
export const canViewActivityLog = isAdmin;
export const canManageBudgets = isAdminOrFinance;

export const canViewDepartment = (a: Actor, departmentId: string) =>
  isAdminOrFinance(a) || isManagerOf(a, departmentId);

export const canCreateExpense = isManagerOf;

export function canViewExpense(a: Actor, e: ExpenseAccess): boolean {
  if (!canViewDepartment(a, e.departmentId)) return false;
  return e.status !== "draft" || e.authorId === a.id;
}

export function canEditExpense(a: Actor, e: ExpenseAccess): boolean {
  return (
    isManagerOf(a, e.departmentId) &&
    e.authorId === a.id &&
    (e.status === "draft" || e.status === "rejected")
  );
}

export const canDeleteExpense = (a: Actor, e: ExpenseAccess) =>
  canEditExpense(a, e) && e.status === "draft";

export const canDecideExpense = (a: Actor, e: ExpenseAccess) =>
  isAdminOrFinance(a) && e.status === "submitted" && e.authorId !== a.id;

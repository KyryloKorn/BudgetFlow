export type Role = "admin" | "manager" | "finance";
export type ExpenseStatus = "draft" | "submitted" | "approved" | "rejected";
export type BudgetLevel = "ok" | "warning" | "limit";

export interface Me {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  departmentId: string | null;
  departmentName: string | null;
  mustChangePassword: boolean;
  hasSecondStep: boolean;
}

export interface User {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  departmentId: string | null;
  isActive: boolean;
  hasSecondStep: boolean;
}

export interface ListItem {
  id: string;
  name: string;
  isActive: boolean;
}

export interface Receipt {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

export interface Expense {
  id: string;
  departmentId: string;
  departmentName: string;
  categoryId: string;
  categoryName: string;
  authorId: string;
  authorName: string;
  vendor: string;
  description: string;
  amountCents: number;
  expenseDate: string;
  status: ExpenseStatus;
  submittedAt: string | null;
  decidedAt: string | null;
  decidedByName: string | null;
  rejectionReason: string | null;
  receipts: Receipt[];
}

export interface ExpensePage {
  items: Expense[];
  total: number;
  totalCents: number;
  pageSize: number;
}

export interface Budget {
  id: string;
  departmentId: string;
  departmentName: string;
  categoryId: string | null;
  categoryName: string | null;
  year: number;
  month: number | null;
  amountCents: number;
  usage: {
    spentCents: number;
    pendingCents: number;
    remainingCents: number;
    percent: number | null;
    level: BudgetLevel;
  };
}

export interface Dashboard {
  year: number;
  spentCents: number;
  pendingCents: number;
  pendingCount: number;
  budgetCents: number;
  byMonth: { month: number; cents: number }[];
  byDepartment: { name: string; cents: number }[];
  byCategory: { name: string; cents: number }[];
  alerts: Budget[];
}

export interface ActivityPage {
  total: number;
  pageSize: number;
  items: {
    id: string;
    actorName: string;
    action: string;
    entityType: string;
    details: Record<string, unknown>;
    createdAt: string;
  }[];
}

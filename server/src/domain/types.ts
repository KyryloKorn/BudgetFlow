export type Role = "admin" | "manager" | "finance";
export type ExpenseStatus = "draft" | "submitted" | "approved" | "rejected";

export interface Actor {
  id: string;
  role: Role;
  departmentId: string | null;
  isActive: boolean;
}

export interface ExpenseAccess {
  authorId: string;
  departmentId: string;
  status: ExpenseStatus;
}

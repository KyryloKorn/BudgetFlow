import assert from "node:assert/strict";
import { test } from "node:test";
import * as can from "./permissions.ts";
import type { Actor, ExpenseAccess, ExpenseStatus } from "./types.ts";

const actor = (id: string, role: Actor["role"], departmentId: string | null = null): Actor => ({
  id,
  role,
  departmentId,
  isActive: true,
});

const actors = {
  admin: actor("admin", "admin"),
  finance: actor("finance", "finance"),
  author: actor("author", "manager", "it"),
  colleague: actor("colleague", "manager", "it"),
  outsider: actor("outsider", "manager", "sales"),
};
const statuses: ExpenseStatus[] = ["draft", "submitted", "approved", "rejected"];

function whoCan(check: (a: Actor, e: ExpenseAccess) => boolean) {
  return Object.fromEntries(
    statuses.map((status) => [
      status,
      Object.values(actors)
        .filter((a) => check(a, { authorId: "author", departmentId: "it", status }))
        .map((a) => a.id),
    ]),
  );
}

test("view: drafts are private, the rest is for the department and finance", () => {
  const all = ["admin", "finance", "author", "colleague"];
  assert.deepEqual(whoCan(can.canViewExpense), {
    draft: ["author"],
    submitted: all,
    approved: all,
    rejected: all,
  });
});

test("edit: only the author, only draft or rejected", () => {
  assert.deepEqual(whoCan(can.canEditExpense), {
    draft: ["author"],
    submitted: [],
    approved: [],
    rejected: ["author"],
  });
});

test("delete: only the author's draft", () => {
  assert.deepEqual(whoCan(can.canDeleteExpense), {
    draft: ["author"],
    submitted: [],
    approved: [],
    rejected: [],
  });
});

test("decide: admin and finance, only submitted", () => {
  assert.deepEqual(whoCan(can.canDecideExpense), {
    draft: [],
    submitted: ["admin", "finance"],
    approved: [],
    rejected: [],
  });
});

test("nobody decides on their own expense after a role change", () => {
  const promoted = actor("author", "finance");
  const own: ExpenseAccess = { authorId: "author", departmentId: "it", status: "submitted" };
  assert.equal(can.canDecideExpense(promoted, own), false);
});

test("an author moved to another department loses the old expense", () => {
  const moved = actor("author", "manager", "sales");
  const own: ExpenseAccess = { authorId: "author", departmentId: "it", status: "draft" };
  assert.equal(can.canViewExpense(moved, own), false);
  assert.equal(can.canEditExpense(moved, own), false);
});

test("company-wide rights", () => {
  const who = (check: (a: Actor) => boolean) =>
    Object.values(actors).filter(check).map((a) => a.id);
  assert.deepEqual(who(can.canManageCompany), ["admin"]);
  assert.deepEqual(who(can.canViewActivityLog), ["admin"]);
  assert.deepEqual(who(can.canManageBudgets), ["admin", "finance"]);
  assert.deepEqual(who((a) => can.canCreateExpense(a, "it")), ["author", "colleague"]);
});

test("a switched-off account can do nothing", () => {
  for (const active of Object.values(actors)) {
    const off = { ...active, isActive: false };
    assert.equal(can.canManageCompany(off), false);
    assert.equal(can.canViewActivityLog(off), false);
    assert.equal(can.canManageBudgets(off), false);
    assert.equal(can.canCreateExpense(off, "it"), false);
    for (const status of statuses) {
      const e: ExpenseAccess = { authorId: "author", departmentId: "it", status };
      assert.equal(can.canViewExpense(off, e), false);
      assert.equal(can.canEditExpense(off, e), false);
      assert.equal(can.canDecideExpense(off, e), false);
    }
  }
});

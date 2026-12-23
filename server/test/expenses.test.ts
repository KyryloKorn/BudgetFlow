import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startTestApp, type Person, type TestApp } from "./test-app.ts";

let app: TestApp;
before(async () => {
  app = await startTestApp();
});
after(() => app.close());

const draft = (over: object = {}) => ({
  categoryId: app.categories.software.id,
  vendor: "Vendor",
  description: "Licence",
  amountCents: 1999,
  expenseDate: "2026-03-15",
  ...over,
});

async function create(over: object = {}, person: Person = app.manager): Promise<string> {
  const response = await person.post("/expenses", draft(over));
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return response.body.id;
}

async function createSubmitted(over: object = {}): Promise<string> {
  const id = await create(over);
  assert.equal((await app.manager.post(`/expenses/${id}/submit`)).status, 200);
  return id;
}

const pdf = (name = "účet.pdf") => {
  const form = new FormData();
  form.set("file", new Blob(["%PDF-1.7 test"], { type: "application/pdf" }), name);
  return form;
};

test("an expense goes from draft through rejection to approval", async () => {
  const id = await create();
  assert.equal((await app.finance.get(`/expenses/${id}`)).status, 404);

  assert.equal((await app.manager.post(`/expenses/${id}/submit`)).body.status, "submitted");
  assert.equal((await app.manager.put(`/expenses/${id}`, draft())).status, 403);
  assert.equal((await app.finance.post(`/expenses/${id}/reject`, { reason: " " })).status, 400);

  const rejected = await app.finance.post(`/expenses/${id}/reject`, { reason: "No receipt" });
  assert.deepEqual([rejected.body.status, rejected.body.rejectionReason], ["rejected", "No receipt"]);

  const edited = await app.manager.put(`/expenses/${id}`, draft({ amountCents: 1000 }));
  assert.deepEqual([edited.body.status, edited.body.amountCents], ["rejected", 1000]);
  const again = await app.manager.post(`/expenses/${id}/submit`);
  assert.deepEqual([again.body.status, again.body.rejectionReason], ["submitted", null]);

  const approved = await app.finance.post(`/expenses/${id}/approve`);
  assert.equal(approved.body.expense.status, "approved");
  assert.equal(approved.body.expense.decidedByName, "finance");
  assert.equal((await app.finance.post(`/expenses/${id}/approve`)).status, 403);
  assert.equal((await app.manager.delete(`/expenses/${id}`)).status, 403);
});

test("two people deciding at once: exactly one wins", async () => {
  for (let round = 0; round < 5; round += 1) {
    const id = await createSubmitted();
    const results = await Promise.all([
      app.finance.post(`/expenses/${id}/approve`),
      app.admin.post(`/expenses/${id}/reject`, { reason: "No" }),
    ]);
    const statuses = results.map((result) => result.status).sort();
    assert.equal(statuses[0], 200);
    assert.ok([403, 409].includes(statuses[1]!), String(statuses));
    const decisions = await app.db.activityLog.count({
      where: { entityId: id, action: { in: ["approved", "rejected"] } },
    });
    assert.equal(decisions, 1);
  }
});

test("nobody approves their own expense after a promotion", async () => {
  const person = await app.addPerson("promoted", "manager", app.departments.it.id);
  const id = await create({}, person);
  await person.post(`/expenses/${id}/submit`);
  await app.db.profile.update({
    where: { id: person.id },
    data: { role: "finance", departmentId: null },
  });
  assert.equal((await person.post(`/expenses/${id}/approve`)).status, 403);
  assert.equal((await app.finance.post(`/expenses/${id}/approve`)).status, 200);
});

test("another department sees and changes nothing", async () => {
  const id = await createSubmitted({ vendor: "Secret vendor" });
  assert.equal((await app.outsider.get(`/expenses/${id}`)).status, 404);
  assert.equal((await app.outsider.put(`/expenses/${id}`, draft())).status, 404);
  assert.equal((await app.outsider.post(`/expenses/${id}/approve`)).status, 404);
  const filter = `departmentId=${app.departments.it.id}&search=secret`;
  assert.equal((await app.outsider.get(`/expenses?${filter}`)).body.total, 0);
  assert.equal((await app.finance.get(`/expenses?${filter}`)).body.total, 1);
});

test("managers cannot approve, finance and admin cannot create", async () => {
  const id = await createSubmitted();
  assert.equal((await app.manager.post(`/expenses/${id}/approve`)).status, 403);
  assert.equal((await app.finance.post("/expenses", draft())).status, 403);
  assert.equal((await app.admin.post("/expenses", draft())).status, 403);
});

test("wrong input is refused with a message", async () => {
  const cases: [object, RegExp][] = [
    [{ amountCents: 0 }, /amount above zero/],
    [{ amountCents: 1.5 }, /amountCents/],
    [{ vendor: "  " }, /vendor/],
    [{ expenseDate: "2026-02-30" }, /valid date/],
    [{ expenseDate: "2999-01-01" }, /future/],
    [{ categoryId: "x" }, /category/],
    [{ categoryId: "00000000-0000-4000-8000-000000000000" }, /category/],
  ];
  for (const [over, message] of cases) {
    const response = await app.manager.post("/expenses", draft(over));
    assert.equal(response.status, 400, JSON.stringify(over));
    assert.match(response.body.error, message);
  }
  assert.equal((await app.manager.get("/expenses/not-an-id")).status, 400);
  assert.equal((await app.manager.get("/expenses?sort=password")).status, 400);
});

test("the client cannot set the author, department or status", async () => {
  const response = await app.manager.post(
    "/expenses",
    draft({ authorId: app.admin.id, departmentId: app.departments.sales.id, status: "approved" }),
  );
  assert.equal(response.body.authorId, app.manager.id);
  assert.equal(response.body.departmentId, app.departments.it.id);
  assert.equal(response.body.status, "draft");
});

test("list: filters, sorting, paging and exact totals", async () => {
  for (const amountCents of [10, 20, 29]) await create({ vendor: "Listed 100%", amountCents });
  const list = async (query: string) =>
    (await app.manager.get(`/expenses?search=${encodeURIComponent("listed 100%")}&${query}`)).body;

  const first = await list("sort=amount&order=asc&pageSize=2");
  assert.deepEqual(first.items.map((item: any) => item.amountCents), [10, 20]);
  assert.deepEqual([first.total, first.totalCents], [3, 59]);
  assert.equal((await list("sort=amount&order=asc&pageSize=2&page=2")).items.length, 1);
  assert.equal((await list("from=2026-03-15&to=2026-03-15")).total, 3);
  assert.equal((await list("from=2026-03-16")).total, 0);
  assert.equal((await list("status=approved")).total, 0);
});

test("receipts are checked, private and removed with the draft", async () => {
  const id = await create();
  const added = await app.manager.post(`/expenses/${id}/receipts`, pdf());
  assert.equal(added.status, 201);
  const [receipt] = added.body.receipts;
  assert.equal(receipt.fileName, "účet.pdf");

  const link = await app.manager.get(`/receipts/${receipt.id}`);
  assert.equal(await (await fetch(link.body.url)).text(), "%PDF-1.7 test");
  assert.equal((await app.finance.get(`/receipts/${receipt.id}`)).status, 404);
  assert.equal((await app.outsider.delete(`/receipts/${receipt.id}`)).status, 404);

  const page = new FormData();
  page.set("file", new Blob(["<script>"], { type: "image/png" }), "fake.png");
  assert.equal((await app.manager.post(`/expenses/${id}/receipts`, page)).status, 400);
  const huge = new FormData();
  huge.set("file", new Blob([new Uint8Array(10 * 1024 * 1024 + 1)]), "big.pdf");
  assert.equal((await app.manager.post(`/expenses/${id}/receipts`, huge)).status, 413);

  assert.equal(app.supabase.files.size, 1);
  assert.equal((await app.manager.delete(`/expenses/${id}`)).status, 204);
  assert.equal(app.supabase.files.size, 0);
});

test("a submitted expense keeps its receipts", async () => {
  const id = await create();
  const added = await app.manager.post(`/expenses/${id}/receipts`, pdf());
  const receiptId = added.body.receipts[0].id;
  await app.manager.post(`/expenses/${id}/submit`);
  assert.equal((await app.manager.delete(`/receipts/${receiptId}`)).status, 403);
  assert.equal((await app.manager.post(`/expenses/${id}/receipts`, pdf())).status, 403);
  assert.equal((await app.finance.get(`/receipts/${receiptId}`)).status, 200);
});

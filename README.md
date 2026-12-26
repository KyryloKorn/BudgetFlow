# BudgetFlow

Company expenses and budgets in one place. Departments submit expenses, finance
approves them, and every budget shows what is really left.

![Dashboard with spending by month and budgets that need attention](docs/dashboard.jpg)

## What it does

- **Three roles** with rights checked on the server
- **Approval flow**: draft, waiting, approved or rejected with a reason; a rejected expense can be corrected and sent again
- **Budgets** for a year or a month, for a whole department or one category, with warnings at 80% and 100%
- **Import from Excel and CSV** with a preview, a problem list per row and duplicate checks
- **Reports**: filtered expenses to Excel, a yearly summary to PDF
- **Receipts** in private storage; Gemini can read a receipt and fill in the form for the person to check
- **Activity log** of who changed what

| Budgets | Import |
|---|---|
| ![Budgets](docs/budgets.jpg) | ![Import](docs/import.jpg) |

## Roles

| | Admin | Finance | Department manager |
|---|---|---|---|
| People, departments, categories, activity log | yes | – | – |
| Set budgets | yes | yes | – |
| Create, import and submit expenses | – | – | own department |
| Approve or reject | yes | yes | – |
| See expenses and reports | all | all | own department |

Drafts are visible only to their author. Nobody can approve their own expense.

## Built with

React, TypeScript, Vite, Tailwind CSS, TanStack Table, Recharts · Node.js, Express,
Zod, Prisma · Supabase (Postgres, Auth, Storage) · ExcelJS, PDFKit · Gemini API · Docker

## Good to know

- The browser uses Supabase only to sign in. All data goes through the API, and row
  level security without any policy keeps every table closed to the public key.
- Money is stored as `numeric` and added up in whole cents, so totals are exact.
- The database itself refuses impossible states, such as an approved expense without
  an approver. `server/prisma/checks.sql` tests these rules.
- If two people decide on the same expense at once, only the first decision counts.
- The database connection is always encrypted and the server's certificate is checked.
- Uploaded files are read in a separate process with a memory and time limit, and
  requests are limited per address and per person.
- People choose their own password at the first sign-in and can add a code from an app as a
  second step. A session ends after 12 hours, after 30 minutes without activity, and when
  the password changes.
- A Content-Security-Policy limits what the pages may load and where they may send data.
- Values read from a receipt are treated as untrusted input and never saved without a person.

## Try it on your computer

With Docker, no accounts needed:

```
docker compose up --build
```

Open http://localhost:4000 and pick a role. The data is fictional and is created again
on every start.

Without Docker you need Node.js 24 and a Postgres server for tests. Set
`TEST_DATABASE_URL` to it, then run `npm install`, `npm run build` and `npm run demo`.

## Set up with Supabase

1. Create a project on supabase.com and turn off public sign-ups in the Auth settings.
2. Copy `.env.example` to `.env` and fill in the keys and both database addresses.
3. Install and prepare:

   ```
   npm install
   npm run migrate
   npm run build
   ```

4. Start with your own data or with the demo company:

   ```
   npm run create-admin -- you@example.com "Your Name"
   ```

   or, with `DEMO_MODE=true` in `.env`:

   ```
   npm run seed
   ```

   Demo mode lets every visitor become administrator, so give a public demo its own
   Supabase project. The server refuses to start in demo mode when it finds accounts
   that do not end in `@budgetflow.demo`.

5. Run `npm start` and open http://localhost:4000.

Behind a hosting provider's proxy set `TRUST_PROXY_HOPS` to the number of proxies,
usually 1. Otherwise all visitors share one request limit.

Google may use files sent to the free Gemini tier, so the form asks for consent before each
receipt. Set `GEMINI_PAID_PROJECT=true` only when the key belongs to a paid Google project.

To check your Gemini key, run `npm run try-scan`. It reads a made-up
receipt, or your own file: `npm run try-scan -- C:/path/receipt.jpg`.

For development run `npm run dev` and `npm run dev:web` in two terminals.

## Tests

```
npm test            # calculations, permissions, file parsing, reports
npm run test:api    # the whole API on a real Postgres, needs TEST_DATABASE_URL
```

The API tests use a small stand-in for Supabase and Gemini, so they need no accounts
and cost nothing.

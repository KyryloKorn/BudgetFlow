# BudgetFlow

Company expenses and budgets: departments submit expenses, finance approves them,
and only approved expenses count against the budget.

**Status: in development.** Ready so far: database schema with its rules, role
permissions and budget calculation. There is no API or interface yet.

## Roles

| | Admin | Finance | Department manager |
|---|---|---|---|
| Users, departments, categories, activity log | yes | – | – |
| Set budgets | yes | yes | – |
| Create and submit expenses | – | – | own department |
| Approve or reject | yes | yes | – |
| See expenses | all | all | own department |

Drafts are visible only to their author. Nobody can approve their own expense.

## Checks

Node 24 or newer runs the tests without installing anything:

```
cd server
npm test
```

`server/prisma/checks.sql` tests the database rules against a migrated database
and rolls everything back.

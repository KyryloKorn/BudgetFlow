-- Checks the database rules. Everything runs in one transaction and is rolled
-- back, so no data is left behind:
--   psql "$DIRECT_URL" -v ON_ERROR_STOP=1 -f prisma/checks.sql
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon;
  END IF;
END $$;

-- Fails unless the statement breaks exactly the named constraint.
CREATE FUNCTION pg_temp.must_break(rule text, stmt text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  broken text;
BEGIN
  BEGIN
    EXECUTE stmt;
  EXCEPTION WHEN integrity_constraint_violation THEN
    GET STACKED DIAGNOSTICS broken = CONSTRAINT_NAME;
    IF broken = rule THEN
      RAISE NOTICE 'ok: %', rule;
      RETURN;
    END IF;
    RAISE EXCEPTION 'expected % to break, but % did', rule, broken;
  END;
  RAISE EXCEPTION 'nothing stopped: %', stmt;
END $$;

INSERT INTO departments (id, name) VALUES
  ('d0000000-0000-0000-0000-000000000001', 'Check department');
INSERT INTO categories (id, name) VALUES
  ('c0000000-0000-0000-0000-000000000001', 'Check category');
INSERT INTO profiles (id, email, full_name, role, department_id) VALUES
  ('a0000000-0000-0000-0000-000000000001', 'manager@check.test', 'M', 'manager', 'd0000000-0000-0000-0000-000000000001'),
  ('a0000000-0000-0000-0000-000000000002', 'finance@check.test', 'F', 'finance', NULL);
INSERT INTO budgets (department_id, year, amount) VALUES
  ('d0000000-0000-0000-0000-000000000001', 2026, 1000);
INSERT INTO expenses (id, department_id, category_id, author_id, vendor, amount, expense_date) VALUES
  ('e0000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-000000000001',
   'c0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Shop', 10.50, '2026-12-01');

SELECT pg_temp.must_break('departments_name_not_blank', $q$INSERT INTO departments (name) VALUES ('  ')$q$);
SELECT pg_temp.must_break('categories_name_not_blank', $q$INSERT INTO categories (name) VALUES ('')$q$);
SELECT pg_temp.must_break('profiles_email_lowercase', $q$UPDATE profiles SET email = 'F@check.test' WHERE role = 'finance' AND email = 'finance@check.test'$q$);
SELECT pg_temp.must_break('profiles_manager_has_department', $q$UPDATE profiles SET department_id = NULL WHERE email = 'manager@check.test'$q$);
SELECT pg_temp.must_break('profiles_manager_has_department', $q$UPDATE profiles SET department_id = 'd0000000-0000-0000-0000-000000000001' WHERE email = 'finance@check.test'$q$);
SELECT pg_temp.must_break('budgets_scope_period_key', $q$INSERT INTO budgets (department_id, year, amount) VALUES ('d0000000-0000-0000-0000-000000000001', 2026, 5)$q$);
SELECT pg_temp.must_break('budgets_month_valid', $q$INSERT INTO budgets (department_id, year, month, amount) VALUES ('d0000000-0000-0000-0000-000000000001', 2026, 13, 5)$q$);
SELECT pg_temp.must_break('budgets_year_valid', $q$INSERT INTO budgets (department_id, year, amount) VALUES ('d0000000-0000-0000-0000-000000000001', 26, 5)$q$);
SELECT pg_temp.must_break('budgets_amount_not_negative', $q$INSERT INTO budgets (department_id, year, amount) VALUES ('d0000000-0000-0000-0000-000000000001', 2027, -1)$q$);
SELECT pg_temp.must_break('expenses_vendor_not_blank', $q$UPDATE expenses SET vendor = ' ' WHERE id = 'e0000000-0000-0000-0000-000000000001'$q$);
SELECT pg_temp.must_break('expenses_amount_positive', $q$UPDATE expenses SET amount = 0 WHERE id = 'e0000000-0000-0000-0000-000000000001'$q$);
SELECT pg_temp.must_break('expenses_status_fields', $q$UPDATE expenses SET status = 'submitted' WHERE id = 'e0000000-0000-0000-0000-000000000001'$q$);
SELECT pg_temp.must_break('expenses_status_fields', $q$UPDATE expenses SET status = 'approved', submitted_at = now() WHERE id = 'e0000000-0000-0000-0000-000000000001'$q$);
SELECT pg_temp.must_break('expenses_status_fields', $q$UPDATE expenses SET status = 'rejected', submitted_at = now(), decided_at = now(), decided_by = 'a0000000-0000-0000-0000-000000000002' WHERE id = 'e0000000-0000-0000-0000-000000000001'$q$);
SELECT pg_temp.must_break('expenses_not_self_decided', $q$UPDATE expenses SET status = 'approved', submitted_at = now(), decided_at = now(), decided_by = author_id WHERE id = 'e0000000-0000-0000-0000-000000000001'$q$);
SELECT pg_temp.must_break('receipts_mime_type_allowed', $q$INSERT INTO receipts (expense_id, storage_path, file_name, mime_type, size_bytes) VALUES ('e0000000-0000-0000-0000-000000000001', 'x', 'x', 'text/html', 5)$q$);
SELECT pg_temp.must_break('receipts_size_valid', $q$INSERT INTO receipts (expense_id, storage_path, file_name, mime_type, size_bytes) VALUES ('e0000000-0000-0000-0000-000000000001', 'x', 'x', 'image/png', 0)$q$);

-- The normal path has to work: submit, reject, submit again, approve.
UPDATE expenses SET status = 'submitted', submitted_at = now() WHERE id = 'e0000000-0000-0000-0000-000000000001';
UPDATE expenses SET status = 'rejected', decided_by = 'a0000000-0000-0000-0000-000000000002', decided_at = now(), rejection_reason = 'No receipt' WHERE id = 'e0000000-0000-0000-0000-000000000001';
UPDATE expenses SET status = 'submitted', submitted_at = now(), decided_by = NULL, decided_at = NULL, rejection_reason = NULL WHERE id = 'e0000000-0000-0000-0000-000000000001';
UPDATE expenses SET status = 'approved', decided_by = 'a0000000-0000-0000-0000-000000000002', decided_at = now() WHERE id = 'e0000000-0000-0000-0000-000000000001';

-- Browser roles: no grants, and no rows even if someone grants access later.
DO $$
DECLARE
  t record;
  r text;
  n bigint;
BEGIN
  FOR t IN SELECT c.oid, c.relname, c.relrowsecurity FROM pg_class c
           WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') LOOP
    IF NOT t.relrowsecurity THEN
      RAISE EXCEPTION 'RLS is off on %', t.relname;
    END IF;
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF has_table_privilege(r, t.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE') THEN
        RAISE EXCEPTION '% has access to %', r, t.relname;
      END IF;
      EXECUTE format('GRANT USAGE ON SCHEMA public TO %I', r);
      EXECUTE format('GRANT SELECT ON public.%I TO %I', t.relname, r);
      EXECUTE format('SET LOCAL ROLE %I', r);
      EXECUTE format('SELECT count(*) FROM public.%I', t.relname) INTO n;
      RESET ROLE;
      IF n <> 0 THEN
        RAISE EXCEPTION '% can read % rows of %', r, n, t.relname;
      END IF;
    END LOOP;
    RAISE NOTICE 'ok: % is closed to the browser', t.relname;
  END LOOP;
END $$;

ROLLBACK;

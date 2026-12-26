ALTER TABLE "profiles"
  -- Sign-ins older than this are refused, for example after a password change.
  ADD COLUMN "sessions_valid_from" TIMESTAMPTZ(3),
  ADD COLUMN "must_change_password" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "has_second_step" BOOLEAN NOT NULL DEFAULT false;

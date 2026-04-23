-- 009_fix_audit_log_retention.sql
-- Audit logs must survive the deletion of the admin user they reference;
-- otherwise deleting that user would remove the audit trail (bad for compliance).
--
-- Changes:
--   1. Allow admin_user_id to be NULL (was NOT NULL).
--   2. Change FK from ON DELETE CASCADE to ON DELETE SET NULL.
--   3. Add an `admin_email_snapshot` column that is populated at insert
--      time so the identity is recoverable even if the user row is gone.

ALTER TABLE admin_audit_log
  ALTER COLUMN admin_user_id DROP NOT NULL;

-- Drop the existing CASCADE FK. Its constraint name varies by Postgres
-- version, so we discover and drop it dynamically.
DO $$
DECLARE
  cons_name text;
BEGIN
  SELECT conname INTO cons_name
  FROM pg_constraint
  WHERE conrelid = 'admin_audit_log'::regclass
    AND contype = 'f'
    AND pg_get_constraintdef(oid) LIKE '%admin_user_id%';
  IF cons_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE admin_audit_log DROP CONSTRAINT %I', cons_name);
  END IF;
END$$;

ALTER TABLE admin_audit_log
  ADD CONSTRAINT admin_audit_log_admin_user_id_fkey
  FOREIGN KEY (admin_user_id) REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE admin_audit_log
  ADD COLUMN IF NOT EXISTS admin_email_snapshot VARCHAR(255);

-- Super admin: one owner account that alone controls access (adds, edits, switches off and removes
-- owner and staff logins). Other owners keep every other part of the admin app.
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_super_admin BOOLEAN NOT NULL DEFAULT FALSE;

-- Only one super admin, and it must be an owner.
CREATE UNIQUE INDEX IF NOT EXISTS users_one_super_admin ON users (is_super_admin) WHERE is_super_admin;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_super_admin_is_owner;
ALTER TABLE users ADD CONSTRAINT users_super_admin_is_owner CHECK (NOT is_super_admin OR role = 'ADMIN');

-- Dipak Shodhan's owner account is the super admin.
UPDATE users SET is_super_admin = TRUE
 WHERE lower(email) = 'nomnomtails@gmail.com' AND role = 'ADMIN'
   AND NOT EXISTS (SELECT 1 FROM users WHERE is_super_admin);

-- Dipak asked to remove the old "Super Admin" owner (superadmin@dogdash.com) entirely.
-- If other records still point at it, it is switched off and signed out instead.
DO $$
BEGIN
  DELETE FROM users WHERE lower(email) = 'superadmin@dogdash.com' AND NOT is_super_admin;
EXCEPTION WHEN foreign_key_violation THEN
  UPDATE users SET is_active = FALSE, session_version = session_version + 1, updated_at = now()
   WHERE lower(email) = 'superadmin@dogdash.com' AND NOT is_super_admin;
END $$;

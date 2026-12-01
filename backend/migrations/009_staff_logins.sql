-- Staff logins: the owner creates accounts that only open some sections of the admin app.
-- role STAFF + staff_access lists the sections: orders, kitchen, delivery.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('CUSTOMER', 'ADMIN', 'STAFF'));

ALTER TABLE users ADD COLUMN IF NOT EXISTS staff_access TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_staff_access_check;
ALTER TABLE users ADD CONSTRAINT users_staff_access_check
  CHECK (staff_access <@ ARRAY['orders', 'kitchen', 'delivery']::text[]);

-- Raised when a password is reset or a login is switched off: sign-ins made with an older number stop working.
ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0;

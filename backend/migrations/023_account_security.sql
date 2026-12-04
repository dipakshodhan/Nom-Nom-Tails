-- Account security: email confirmation, forgot-password links and owner-made reset links.
-- users.email_verified_at: when the customer proved they own the email (clicked our link, reset
-- their password by email, or signed in with Google). NULL = not confirmed yet (a gentle nudge in
-- the app; ordering is never blocked by it).
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ;

-- One-time links. Only a SHA-256 hash of the secret is stored, so a database leak can't be used to
-- reset passwords. purpose RESET = set a new password, VERIFY = confirm the email.
CREATE TABLE IF NOT EXISTS account_tokens (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose     TEXT NOT NULL CHECK (purpose IN ('RESET', 'VERIFY')),
  token_hash  TEXT NOT NULL UNIQUE,
  -- VERIFY links are for this exact email; changing the email makes older links useless.
  email       TEXT NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ,
  -- How the link reached the person: EMAIL (proves the inbox) or OWNER (an owner sent it on WhatsApp).
  via         TEXT NOT NULL DEFAULT 'EMAIL' CHECK (via IN ('EMAIL', 'OWNER')),
  -- The owner who made a WhatsApp link (for the record; kept even if that login is removed later).
  created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS account_tokens_user_idx ON account_tokens (user_id, purpose, created_at DESC);

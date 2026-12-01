-- 1. Pet profiles: asked for at sign-up, used to suggest a meal plan and a daily portion.
CREATE TABLE IF NOT EXISTS pets (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  age_months  INTEGER NOT NULL CHECK (age_months BETWEEN 1 AND 360),
  weight_kg   NUMERIC(5,2) NOT NULL CHECK (weight_kg > 0 AND weight_kg <= 120),
  activity    TEXT NOT NULL DEFAULT 'NORMAL' CHECK (activity IN ('LOW', 'NORMAL', 'HIGH')),
  is_neutered BOOLEAN NOT NULL DEFAULT TRUE,
  allergies   TEXT[] NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pets_user_idx ON pets (user_id);

-- 2. Ingredient transparency, filled in from the admin page. Empty until the kitchen adds them;
--    the app shows a section only when it has data. nutrition is
--    {"kcalPer100g": n, "proteinPct": n, "fatPct": n, "fibrePct": n, "moisturePct": n}, every key optional.
--    is_community_meal marks bowls that feed community dogs (the Kindness impact counter counts these).
ALTER TABLE products
  ADD COLUMN IF NOT EXISTS ingredients TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS allergens TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS nutrition JSONB,
  ADD COLUMN IF NOT EXISTS benefits TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS is_community_meal BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE products SET is_community_meal = TRUE WHERE name ILIKE '%community%';

-- 3. Self-serve subscription controls. A paused subscription delivers nothing from paused_from
--    until paused_until (exclusive; NULL = until the customer resumes). skipped_dates are single
--    deliveries the customer skipped. Every missed delivery moves end_date one week later, so the
--    customer still gets every delivery they paid for.
ALTER TABLE subscriptions
  ADD COLUMN IF NOT EXISTS paused_from DATE,
  ADD COLUMN IF NOT EXISTS paused_until DATE,
  ADD COLUMN IF NOT EXISTS skipped_dates DATE[] NOT NULL DEFAULT '{}';

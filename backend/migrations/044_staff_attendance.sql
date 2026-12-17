-- Automatic staff attendance (Dipak, 2026-12-17): a payroll person can be linked to their app login, and a
-- day counts as worked when that login does work in the app (cooks, packs, delivers, marks kitchen work...).
-- Pay stays monthly salary ÷ days in the month × days worked; a day with no work is not paid.

-- 1. Which login belongs to which payroll person (one login per person).
ALTER TABLE cf_staff ADD COLUMN IF NOT EXISTS user_id TEXT REFERENCES users(id) ON DELETE SET NULL;
-- Days before linked_on work the old way (blank = worked), so linking mid-month doesn't turn earlier days into days off.
ALTER TABLE cf_staff ADD COLUMN IF NOT EXISTS linked_on DATE;
CREATE UNIQUE INDEX IF NOT EXISTS cf_staff_user_key ON cf_staff (user_id) WHERE user_id IS NOT NULL;

-- 2. The owner's own marks per day. Was A (absent) / H (half day); now also P (worked) and O (day off).
ALTER TABLE cf_attendance DROP CONSTRAINT IF EXISTS cf_attendance_status_check;
ALTER TABLE cf_attendance ADD CONSTRAINT cf_attendance_status_check CHECK (status IN ('P', 'A', 'H', 'O'));

-- 3. What each login did each day (India date): one row per kind of work, with a count and first/last time.
-- kind: seen (opened the app, not work), cook, kitchen, pack, deliver, photo, orders, office.
CREATE TABLE IF NOT EXISTS staff_work (
  user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day       DATE NOT NULL,
  kind      TEXT NOT NULL CHECK (kind IN ('seen', 'cook', 'kitchen', 'pack', 'deliver', 'photo', 'orders', 'office')),
  n         INTEGER NOT NULL DEFAULT 1 CHECK (n >= 0),
  first_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, day, kind)
);
CREATE INDEX IF NOT EXISTS staff_work_day_idx ON staff_work (day);

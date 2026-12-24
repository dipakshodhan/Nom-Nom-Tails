-- Whole-month business accounts (Dipak, 2026-12-24): one total per expense category per month, plus the
-- month's community sales, typed in or brought over from the account sheets. A figure here is used instead
-- of what the app works out from bills, purchases, payroll and expense entries; an empty one is worked out.
CREATE TABLE IF NOT EXISTS account_months (
  month             TEXT PRIMARY KEY CHECK (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  billed_paise      INTEGER CHECK (billed_paise >= 0),
  received_paise    INTEGER CHECK (received_paise >= 0),
  outstanding_paise INTEGER CHECK (outstanding_paise >= 0),
  kg                NUMERIC(10, 2) CHECK (kg >= 0),
  spots             INTEGER CHECK (spots >= 0),
  notes             TEXT NOT NULL DEFAULT '',
  updated_by        TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS account_month_expenses (
  month        TEXT NOT NULL REFERENCES account_months(month) ON DELETE CASCADE,
  category     TEXT NOT NULL,
  amount_paise INTEGER NOT NULL CHECK (amount_paise >= 0),
  details      TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (month, category)
);

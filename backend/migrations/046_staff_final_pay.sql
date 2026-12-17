-- Final pay (Dipak, 2026-12-17): the app's payroll figure is only a suggestion. At month end the owner enters
-- each person's final salary for the month; To pay, the payroll total and the dashboard then use it.
CREATE TABLE IF NOT EXISTS cf_staff_final_pay (
  staff_id     TEXT NOT NULL REFERENCES cf_staff(id) ON DELETE CASCADE,
  month        TEXT NOT NULL CHECK (month ~ '^\d{4}-\d{2}$'),
  amount_paise INTEGER NOT NULL CHECK (amount_paise >= 0),
  notes        TEXT NOT NULL DEFAULT '',
  set_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (staff_id, month)
);

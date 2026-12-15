-- Community dog food: a separate owner section of the admin for the bulk food that feeders buy
-- to feed community dogs (streeties). Nothing here touches website orders, meal plans or the
-- kindness meter. Money is in paise and kg are kept to 2 decimals (bills keep their paise).

-- Staff can be given the community sections too: production sheet, packing sheet, delivery runs.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_staff_access_check;
ALTER TABLE users ADD CONSTRAINT users_staff_access_check
  CHECK (staff_access <@ ARRAY['orders', 'kitchen', 'delivery', 'cf_production', 'cf_packing', 'cf_delivery']::text[]);

-- 1. Ingredients (with cost per unit and how many days ahead they are bought).
CREATE TABLE IF NOT EXISTS cf_ingredients (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name        TEXT NOT NULL,
  unit        TEXT NOT NULL DEFAULT 'kg' CHECK (unit IN ('kg', 'L', 'tbsp', 'pcs')),
  cost_paise  INTEGER NOT NULL DEFAULT 0 CHECK (cost_paise >= 0),
  buy_days    INTEGER NOT NULL DEFAULT 0 CHECK (buy_days BETWEEN 0 AND 60),
  track_stock BOOLEAN NOT NULL DEFAULT TRUE,
  sort        INTEGER NOT NULL DEFAULT 0,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS cf_ingredients_name_key ON cf_ingredients (lower(name));

-- 2. The items (Classic, Basic, Extra, 2 x Extra), each with a base recipe for base_kg of food.
CREATE TABLE IF NOT EXISTS cf_items (
  id            TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  code          TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  short_name    TEXT NOT NULL,
  chicken_note  TEXT NOT NULL DEFAULT '',
  base_kg       NUMERIC(10, 3) NOT NULL DEFAULT 42.2 CHECK (base_kg > 0),
  price_paise   INTEGER NOT NULL DEFAULT 0 CHECK (price_paise >= 0),
  pieces_per_kg NUMERIC(8, 2) NOT NULL DEFAULT 0 CHECK (pieces_per_kg >= 0),
  sort          INTEGER NOT NULL DEFAULT 0,
  is_active     BOOLEAN NOT NULL DEFAULT TRUE
);
CREATE TABLE IF NOT EXISTS cf_recipe_lines (
  item_id       TEXT NOT NULL REFERENCES cf_items(id) ON DELETE CASCADE,
  ingredient_id TEXT NOT NULL REFERENCES cf_ingredients(id) ON DELETE CASCADE,
  qty           NUMERIC(12, 4) NOT NULL CHECK (qty >= 0),
  PRIMARY KEY (item_id, ingredient_id)
);

-- 3. Feeders. An account is one bill; it has one or more feeding spots (each its own drop).
--    opening_* is the balance brought in when the account starts in the app.
CREATE TABLE IF NOT EXISTS cf_accounts (
  id                    TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name                  TEXT NOT NULL,
  phone                 TEXT NOT NULL DEFAULT '',
  notes                 TEXT NOT NULL DEFAULT '',
  delivery_charge_paise INTEGER NOT NULL DEFAULT 0 CHECK (delivery_charge_paise >= 0),
  gst_pct               NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (gst_pct >= 0 AND gst_pct <= 28),
  opening_month         TEXT NOT NULL CHECK (opening_month ~ '^\d{4}-\d{2}$'),
  opening_balance_paise INTEGER NOT NULL DEFAULT 0,
  is_active             BOOLEAN NOT NULL DEFAULT TRUE,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS cf_accounts_name_key ON cf_accounts (lower(name));

-- Delivery routes, in the owner's order, each with the runner who usually takes it.
CREATE TABLE IF NOT EXISTS cf_routes (
  id                TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name              TEXT NOT NULL,
  sort              INTEGER NOT NULL DEFAULT 0,
  default_runner_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  is_active         BOOLEAN NOT NULL DEFAULT TRUE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS cf_routes_name_key ON cf_routes (lower(name));

CREATE TABLE IF NOT EXISTS cf_spots (
  id                TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  account_id        TEXT NOT NULL REFERENCES cf_accounts(id) ON DELETE RESTRICT,
  name              TEXT NOT NULL,
  area              TEXT NOT NULL DEFAULT '',
  phone             TEXT NOT NULL DEFAULT '',
  map_url           TEXT NOT NULL DEFAULT '',
  route_id          TEXT REFERENCES cf_routes(id) ON DELETE SET NULL,
  drop_order        INTEGER NOT NULL DEFAULT 0,
  item_id           TEXT NOT NULL REFERENCES cf_items(id),
  price_paise       INTEGER NOT NULL DEFAULT 0 CHECK (price_paise >= 0),
  packet_sizes      NUMERIC(6, 2)[] NOT NULL DEFAULT '{}',
  packing_note      TEXT NOT NULL DEFAULT '',
  notes             TEXT NOT NULL DEFAULT '',
  is_active         BOOLEAN NOT NULL DEFAULT TRUE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS cf_spots_name_key ON cf_spots (lower(name));
CREATE INDEX IF NOT EXISTS cf_spots_account_idx ON cf_spots (account_id);

-- 4. Calendar. A spot's schedule is made of rules grouped by start date: the rules with the latest
--    start date on or before a day all apply that day (their kg add up), until a newer start date
--    or their end date. Overrides are single-day changes (0 = skip that day).
--    kind DAILY: every day; WEEKDAYS: weekdays in days (0 = Sunday); EVERY_N: every n days counted
--    from anchor_date (e.g. alternate days); MONTH_DAYS: days of the month in days.
CREATE TABLE IF NOT EXISTS cf_patterns (
  id         TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  spot_id    TEXT NOT NULL REFERENCES cf_spots(id) ON DELETE CASCADE,
  start_date DATE NOT NULL,
  end_date   DATE,
  kind       TEXT NOT NULL CHECK (kind IN ('DAILY', 'WEEKDAYS', 'EVERY_N', 'MONTH_DAYS')),
  days       INTEGER[] NOT NULL DEFAULT '{}',
  every_n     INTEGER NOT NULL DEFAULT 1 CHECK (every_n BETWEEN 1 AND 31),
  anchor_date DATE,
  kg          NUMERIC(8, 2) NOT NULL CHECK (kg >= 0),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS cf_patterns_spot_idx ON cf_patterns (spot_id, start_date);
CREATE TABLE IF NOT EXISTS cf_overrides (
  spot_id    TEXT NOT NULL REFERENCES cf_spots(id) ON DELETE CASCADE,
  date       DATE NOT NULL,
  kg         NUMERIC(8, 2) NOT NULL CHECK (kg >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (spot_id, date)
);
CREATE INDEX IF NOT EXISTS cf_overrides_date_idx ON cf_overrides (date);
-- Every calendar change, so a bill can be explained. late = made after that day's production was locked.
CREATE TABLE IF NOT EXISTS cf_changes (
  id         TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  spot_id    TEXT NOT NULL REFERENCES cf_spots(id) ON DELETE CASCADE,
  date_from  DATE NOT NULL,
  date_to    DATE,
  summary    TEXT NOT NULL,
  late       BOOLEAN NOT NULL DEFAULT FALSE,
  by_name    TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cf_changes_created_idx ON cf_changes (created_at DESC);
CREATE INDEX IF NOT EXISTS cf_changes_date_idx ON cf_changes (date_from);

-- 5. Production lock per day.
CREATE TABLE IF NOT EXISTS cf_locks (
  date      DATE PRIMARY KEY,
  locked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  by_name   TEXT NOT NULL DEFAULT ''
);

-- 6. Deliveries: who runs each drop on a day (if not the route's usual runner), and when it was handed over.
CREATE TABLE IF NOT EXISTS cf_deliveries (
  spot_id      TEXT NOT NULL REFERENCES cf_spots(id) ON DELETE CASCADE,
  date         DATE NOT NULL,
  runner_id    TEXT REFERENCES users(id) ON DELETE SET NULL,
  delivered_at TIMESTAMPTZ,
  delivered_by TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (spot_id, date)
);
CREATE INDEX IF NOT EXISTS cf_deliveries_runner_idx ON cf_deliveries (date, runner_id);

-- 7. Bills: payments against a bill month, and month closes (a closed month's bill is frozen).
CREATE TABLE IF NOT EXISTS cf_payments (
  id           TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  account_id   TEXT NOT NULL REFERENCES cf_accounts(id) ON DELETE CASCADE,
  month        TEXT NOT NULL CHECK (month ~ '^\d{4}-\d{2}$'),
  paid_on      DATE NOT NULL,
  amount_paise INTEGER NOT NULL CHECK (amount_paise <> 0),
  method       TEXT NOT NULL DEFAULT 'UPI',
  reference    TEXT NOT NULL DEFAULT '',
  notes        TEXT NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cf_payments_account_idx ON cf_payments (account_id, month);
CREATE TABLE IF NOT EXISTS cf_bills (
  account_id     TEXT NOT NULL REFERENCES cf_accounts(id) ON DELETE CASCADE,
  month          TEXT NOT NULL,
  kg             NUMERIC(10, 2) NOT NULL,
  days           INTEGER NOT NULL,
  food_paise     INTEGER NOT NULL,
  delivery_paise INTEGER NOT NULL,
  gst_paise      INTEGER NOT NULL,
  total_paise    INTEGER NOT NULL,
  lines          JSONB NOT NULL DEFAULT '[]',
  PRIMARY KEY (account_id, month)
);
CREATE TABLE IF NOT EXISTS cf_month_closes (
  month     TEXT PRIMARY KEY,
  closed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  by_name   TEXT NOT NULL DEFAULT ''
);

-- 8. Purchasing and stock.
CREATE TABLE IF NOT EXISTS cf_purchases (
  id            TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  bought_on     DATE NOT NULL,
  supplier      TEXT NOT NULL DEFAULT '',
  ingredient_id TEXT NOT NULL REFERENCES cf_ingredients(id) ON DELETE RESTRICT,
  qty           NUMERIC(12, 3) NOT NULL CHECK (qty > 0),
  rate_paise    INTEGER NOT NULL DEFAULT 0 CHECK (rate_paise >= 0),
  total_paise   INTEGER NOT NULL DEFAULT 0 CHECK (total_paise >= 0),
  is_paid       BOOLEAN NOT NULL DEFAULT FALSE,
  paid_on       DATE,
  method        TEXT NOT NULL DEFAULT '',
  notes         TEXT NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cf_purchases_date_idx ON cf_purchases (bought_on);
-- A stock count sets what was on hand at the end of that day.
CREATE TABLE IF NOT EXISTS cf_stock_counts (
  ingredient_id TEXT NOT NULL REFERENCES cf_ingredients(id) ON DELETE CASCADE,
  counted_on    DATE NOT NULL,
  qty           NUMERIC(12, 3) NOT NULL CHECK (qty >= 0),
  PRIMARY KEY (ingredient_id, counted_on)
);

-- 9. Kitchen staff, attendance (only absences and half days are stored) and pay.
CREATE TABLE IF NOT EXISTS cf_staff (
  id           TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name         TEXT NOT NULL,
  role         TEXT NOT NULL DEFAULT '',
  phone        TEXT NOT NULL DEFAULT '',
  salary_paise INTEGER NOT NULL DEFAULT 0 CHECK (salary_paise >= 0),
  joined_on    DATE NOT NULL,
  left_on      DATE,
  sort         INTEGER NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS cf_attendance (
  staff_id TEXT NOT NULL REFERENCES cf_staff(id) ON DELETE CASCADE,
  date     DATE NOT NULL,
  status   TEXT NOT NULL CHECK (status IN ('A', 'H')),
  PRIMARY KEY (staff_id, date)
);
CREATE TABLE IF NOT EXISTS cf_staff_payments (
  id           TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  staff_id     TEXT NOT NULL REFERENCES cf_staff(id) ON DELETE CASCADE,
  month        TEXT NOT NULL CHECK (month ~ '^\d{4}-\d{2}$'),
  paid_on      DATE NOT NULL,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  kind         TEXT NOT NULL DEFAULT 'SALARY' CHECK (kind IN ('ADVANCE', 'SALARY')),
  notes        TEXT NOT NULL DEFAULT '',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 10. Settings (vessels, other costs per kg, reminder message).
CREATE TABLE IF NOT EXISTS cf_settings (
  key   TEXT PRIMARY KEY,
  value JSONB NOT NULL
);

-- Starting data from the December 2026 master sheet (Daily Operations + Costs and Profit Planning).
INSERT INTO cf_ingredients (name, unit, cost_paise, buy_days, track_stock, sort) VALUES
  ('Water', 'L', 0, 0, FALSE, 1),
  ('Chicken feet', 'kg', 2500, 2, TRUE, 2),
  ('Pet Fiest', 'kg', 4000, 2, TRUE, 3),
  ('Chicken skin', 'kg', 2500, 2, TRUE, 4),
  ('Janta chicken', 'kg', 3000, 2, TRUE, 5),
  ('Broken rice', 'kg', 3800, 5, TRUE, 6),
  ('Ration rice', 'kg', 2500, 5, TRUE, 7),
  ('Turmeric powder', 'tbsp', 300, 5, TRUE, 8)
ON CONFLICT DO NOTHING;

INSERT INTO cf_items (code, name, short_name, chicken_note, price_paise, sort) VALUES
  ('CLASSIC', 'Classic Chicken Bowl', 'Classic', '26–27% chicken', 3500, 1),
  ('BASIC', 'Basic Chicken Bowl', 'Basic', '22% chicken', 3200, 2),
  ('EXTRA', 'Extra Chicken Bowl', 'Extra', '30–31% chicken', 3750, 3),
  ('EXTRA2', '2 X Extra Chicken Bowl', '2 x Extra', '32.5–35% chicken', 4000, 4)
ON CONFLICT (code) DO NOTHING;

-- Base recipes per 42.2 kg (chicken mix % x chicken kg, rice 30% broken / 70% ration).
INSERT INTO cf_recipe_lines (item_id, ingredient_id, qty)
SELECT i.id, g.id, v.qty
FROM (VALUES
  ('CLASSIC', 'Water', 23), ('CLASSIC', 'Chicken feet', 5.6), ('CLASSIC', 'Pet Fiest', 1.12), ('CLASSIC', 'Chicken skin', 2.464),
  ('CLASSIC', 'Janta chicken', 2.016), ('CLASSIC', 'Turmeric powder', 3), ('CLASSIC', 'Broken rice', 3), ('CLASSIC', 'Ration rice', 7),
  ('EXTRA', 'Water', 21.988), ('EXTRA', 'Chicken feet', 6.3), ('EXTRA', 'Pet Fiest', 1.26), ('EXTRA', 'Chicken skin', 2.772),
  ('EXTRA', 'Janta chicken', 2.268), ('EXTRA', 'Turmeric powder', 3), ('EXTRA', 'Broken rice', 2.868), ('EXTRA', 'Ration rice', 6.692),
  ('BASIC', 'Water', 23.53), ('BASIC', 'Chicken feet', 5.064), ('BASIC', 'Pet Fiest', 0), ('BASIC', 'Chicken skin', 2.11),
  ('BASIC', 'Janta chicken', 1.266), ('BASIC', 'Turmeric powder', 3), ('BASIC', 'Broken rice', 3.0687), ('BASIC', 'Ration rice', 7.1603),
  ('EXTRA2', 'Water', 21.247), ('EXTRA2', 'Chicken feet', 6.1718), ('EXTRA2', 'Pet Fiest', 2.743), ('EXTRA2', 'Chicken skin', 2.743),
  ('EXTRA2', 'Janta chicken', 2.0573), ('EXTRA2', 'Turmeric powder', 3), ('EXTRA2', 'Broken rice', 2.7711), ('EXTRA2', 'Ration rice', 6.4659)
) AS v(code, ingredient, qty)
JOIN cf_items i ON i.code = v.code
JOIN cf_ingredients g ON lower(g.name) = lower(v.ingredient)
ON CONFLICT DO NOTHING;

INSERT INTO cf_settings (key, value) VALUES
  ('vessels', '{"count": 3, "capacityKg": 160}'),
  ('otherCosts', '{"packagingPaise": 50, "fuelPaise": 150, "miscPaise": 250}'),
  ('reminder', '{"template": "Hello {customer},\n\nThis is a payment reminder for {month}.\nSummary: {delivery_days} days, {total_kgs} kg of {item_name}\nDelivery area: {delivery_area}\n\nDaily breakdown:\n{daily_breakdown}\n\nFood charges: {food_charges}\nDelivery charges: {delivery_charges}\nBalance brought forward: {balance_brought_forward}\nCurrent month due: {current_month_due}\nTotal due: {total_due}\nPayment received: {payment_received}\nRemaining balance: {remaining_balance}\n\nYou can process the payment via GPay at 9916869595.\nPlease share a screenshot once done.\n\nThank you for supporting our streeties! 💛"}')
ON CONFLICT (key) DO NOTHING;

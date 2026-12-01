-- Admin tools for running the business: payment tracker, delivery run, customer notes,
-- daily dish capacity, coupons and referral credit.

-- 1. Payments ledger. Every amount collected (or corrected, as a negative amount) for an order or a
--    subscription, with when and how it came in. orders.paid_amount stays the running total.
CREATE TABLE IF NOT EXISTS payments (
  id              TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  order_id        TEXT REFERENCES orders(id) ON DELETE CASCADE,
  subscription_id TEXT REFERENCES subscriptions(id) ON DELETE CASCADE,
  amount          INTEGER NOT NULL,
  method          TEXT CHECK (method IN ('CASH', 'UPI', 'ONLINE')),
  recorded_by     TEXT REFERENCES users(id) ON DELETE SET NULL,
  received_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((order_id IS NULL) <> (subscription_id IS NULL))
);
CREATE INDEX IF NOT EXISTS payments_received_idx ON payments (received_at);
CREATE INDEX IF NOT EXISTS payments_order_idx ON payments (order_id);

-- Payments recorded before the ledger existed count on the day the order was last updated.
INSERT INTO payments (order_id, amount, method, received_at)
SELECT id, paid_amount, payment_method, updated_at FROM orders WHERE paid_amount > 0;

-- Subscriptions are paid on delivery too, so they get the same collection fields as orders.
ALTER TABLE subscriptions
  ADD COLUMN IF NOT EXISTS paid_amount    INTEGER NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'UNSETTLED' CHECK (payment_status IN ('UNSETTLED', 'PARTIAL', 'SETTLED')),
  ADD COLUMN IF NOT EXISTS payment_method TEXT CHECK (payment_method IN ('CASH', 'ONLINE', 'UPI'));

-- 2. Delivery run: subscription deliveries are not orders, so their "out for delivery" and
--    "delivered" marks are kept per subscription and date.
CREATE TABLE IF NOT EXISTS subscription_deliveries (
  subscription_id TEXT NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
  delivery_date   DATE NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('IN_DELIVERY', 'DELIVERED', 'MISSED')),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (subscription_id, delivery_date)
);

-- 3. Private notes about a customer, only shown in the admin page.
ALTER TABLE users ADD COLUMN IF NOT EXISTS admin_note TEXT NOT NULL DEFAULT '';

-- 4. Daily capacity per dish: how many can be cooked for one delivery date. NULL = no limit.
--    Once orders for a date reach it, that date can't be picked for the dish.
ALTER TABLE products ADD COLUMN IF NOT EXISTS daily_capacity INTEGER CHECK (daily_capacity IS NULL OR daily_capacity > 0);

-- 5. Coupons. kind PERCENT takes value as a whole percent (10 = 10%), FLAT as paise.
CREATE TABLE IF NOT EXISTS coupons (
  id                 TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  code               TEXT NOT NULL CHECK (code ~ '^[A-Z0-9_-]{3,30}$'),
  description        TEXT NOT NULL DEFAULT '',
  kind               TEXT NOT NULL CHECK (kind IN ('PERCENT', 'FLAT')),
  value              INTEGER NOT NULL CHECK (value > 0),
  max_discount       INTEGER CHECK (max_discount IS NULL OR max_discount > 0),
  min_order          INTEGER NOT NULL DEFAULT 0 CHECK (min_order >= 0),
  starts_on          DATE,
  ends_on            DATE,
  usage_limit        INTEGER CHECK (usage_limit IS NULL OR usage_limit > 0),
  per_customer_limit INTEGER NOT NULL DEFAULT 1 CHECK (per_customer_limit > 0),
  first_order_only   BOOLEAN NOT NULL DEFAULT FALSE,
  is_active          BOOLEAN NOT NULL DEFAULT TRUE,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (kind <> 'PERCENT' OR value <= 100)
);
CREATE UNIQUE INDEX IF NOT EXISTS coupons_code_key ON coupons (code);

-- What each order got off. total_amount is still what the customer pays; subtotal = items before discounts.
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS coupon_code     TEXT,
  ADD COLUMN IF NOT EXISTS discount_amount INTEGER NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  ADD COLUMN IF NOT EXISTS discount_label  TEXT,
  ADD COLUMN IF NOT EXISTS credit_used     INTEGER NOT NULL DEFAULT 0 CHECK (credit_used >= 0);
CREATE INDEX IF NOT EXISTS orders_coupon_idx ON orders (coupon_code) WHERE coupon_code IS NOT NULL;

-- 6. Referrals. Each customer has a code to share. A friend who signs up with it can get money off
--    their first order, and the referrer earns credit once that order is paid. Credit is spent at checkout.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS referral_code        TEXT,
  ADD COLUMN IF NOT EXISTS referred_by          TEXT REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS referral_rewarded_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS credit_balance       INTEGER NOT NULL DEFAULT 0 CHECK (credit_balance >= 0);
UPDATE users SET referral_code = upper(substr(md5(id || random()::text), 1, 7)) WHERE referral_code IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS users_referral_code_key ON users (referral_code);

CREATE TABLE IF NOT EXISTS credit_ledger (
  id         TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount     INTEGER NOT NULL,
  reason     TEXT NOT NULL,
  order_id   TEXT REFERENCES orders(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS credit_ledger_user_idx ON credit_ledger (user_id, created_at DESC);

-- Business settings edited from the admin page. Referrals start switched off until the owner turns them on.
CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO settings (key, value) VALUES ('referral', '{"enabled": false, "rewardAmount": 10000, "friendDiscount": 10000}')
ON CONFLICT (key) DO NOTHING;

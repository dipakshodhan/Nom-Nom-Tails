-- Online payment gateway (Razorpay first; built so another provider can be added). Switched OFF
-- until the super admin adds keys and turns it on in the admin page. While off, customers pay as
-- before (UPI from the WhatsApp invoice) and the admin confirms by hand.

-- One row per online payment attempt: the gateway's order for the amount due on one of our orders
-- or subscriptions, and what came of it.
CREATE TABLE IF NOT EXISTS gateway_payments (
  id                  TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  provider            TEXT NOT NULL,
  user_id             TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  order_id            TEXT REFERENCES orders(id) ON DELETE CASCADE,
  subscription_id     TEXT REFERENCES subscriptions(id) ON DELETE CASCADE,
  amount              INTEGER NOT NULL CHECK (amount > 0),
  currency            TEXT NOT NULL DEFAULT 'INR',
  provider_order_id   TEXT NOT NULL,
  provider_payment_id TEXT,
  status              TEXT NOT NULL DEFAULT 'CREATED' CHECK (status IN ('CREATED', 'PAID', 'FAILED')),
  method              TEXT,
  error               TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at             TIMESTAMPTZ,
  CHECK ((order_id IS NULL) <> (subscription_id IS NULL)),
  UNIQUE (provider, provider_order_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS gateway_payments_payment_idx ON gateway_payments (provider, provider_payment_id) WHERE provider_payment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS gateway_payments_order_idx ON gateway_payments (order_id);
CREATE INDEX IF NOT EXISTS gateway_payments_subscription_idx ON gateway_payments (subscription_id);

-- The gateway's payment id on the payments ledger, so a line can be traced to the gateway dashboard.
ALTER TABLE payments ADD COLUMN IF NOT EXISTS reference TEXT;

INSERT INTO settings (key, value)
VALUES ('payment_gateway', '{"enabled": false, "provider": "razorpay", "keyId": "", "keySecret": "", "webhookSecret": "", "checkoutName": "Nom Nom Tails", "orders": true, "subscriptions": true}')
ON CONFLICT (key) DO NOTHING;

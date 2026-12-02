-- 1. "Feed a community dog" add-on at checkout: the customer adds any number of community dog meals
--    to an order, at the price per meal in settings ('community_meal', default ₹15). They are paid
--    with the order, so they count towards the kindness meter only once the order is paid in full
--    and not cancelled, the same rule as everything else on the meter.
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS community_meals      INTEGER NOT NULL DEFAULT 0 CHECK (community_meals >= 0),
  ADD COLUMN IF NOT EXISTS community_meal_price INTEGER NOT NULL DEFAULT 0 CHECK (community_meal_price >= 0);

INSERT INTO settings (key, value)
VALUES ('community_meal', '{"enabled": true, "price": 1500}')
ON CONFLICT (key) DO NOTHING;

-- 2. GST invoices. One invoice per order, numbered PREFIX/2026-27/0001 within each financial year
--    (April to March). data is a copy of what the invoice shows (business details, lines, tax), taken
--    when it is created or refreshed, so later changes to settings don't rewrite old invoices.
--    token makes the public PDF link unguessable, so it can be sent to the customer on WhatsApp.
CREATE TABLE IF NOT EXISTS invoices (
  id         TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  order_id   TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  number     TEXT NOT NULL,
  fy         TEXT NOT NULL,
  seq        INTEGER NOT NULL CHECK (seq > 0),
  token      TEXT NOT NULL,
  data       JSONB NOT NULL,
  sent_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS invoices_order_key ON invoices (order_id);
CREATE UNIQUE INDEX IF NOT EXISTS invoices_number_key ON invoices (number);
CREATE UNIQUE INDEX IF NOT EXISTS invoices_fy_seq_key ON invoices (fy, seq);
CREATE UNIQUE INDEX IF NOT EXISTS invoices_token_key ON invoices (token);

-- Business details printed on invoices. Edited in the admin page under Invoice settings.
INSERT INTO settings (key, value)
VALUES ('invoice', '{
  "businessName": "Nom Nom Tails Care Collective",
  "legalName": "",
  "gstin": "",
  "address": "Bengaluru, Karnataka",
  "state": "Karnataka",
  "phone": "9916869595",
  "email": "nomnomtails@gmail.com",
  "website": "nomnomtails.in",
  "upiId": "",
  "upiName": "Nom Nom Tails",
  "logoUrl": "",
  "gstRate": 5,
  "hsnCode": "",
  "prefix": "NNT",
  "accentColor": "#F28C28",
  "notes": "Thank you for feeding with kindness! Your order is confirmed once payment is received.",
  "terms": "Prices include GST. Meals are freshly cooked for your delivery date and can''t be returned.",
  "signatory": "Authorised signatory"
}')
ON CONFLICT (key) DO NOTHING;

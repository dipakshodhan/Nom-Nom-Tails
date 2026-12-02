-- Accounting, purchasing and stock for the kitchen. Owner-only admin sections.
-- Money is in paise. Stock quantities are in each ingredient's own unit (kg, g, l, ml, pcs).

-- 1. Suppliers of raw ingredients, packaging and anything else the kitchen buys.
CREATE TABLE IF NOT EXISTS suppliers (
  id         TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name       TEXT NOT NULL,
  phone      TEXT,
  gstin      TEXT,
  address    TEXT NOT NULL DEFAULT '',
  notes      TEXT NOT NULL DEFAULT '',
  is_active  BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS suppliers_name_key ON suppliers (lower(name));

-- 2. Stock items (raw ingredients and packaging).
--    recipe_names: ingredient names in dish recipes (Dishes -> Sizes & prices) that this item covers,
--    so each day's cooking can be taken out of stock automatically.
--    per_delivery: how much one delivery bag uses (e.g. 1 container), for packaging.
CREATE TABLE IF NOT EXISTS stock_items (
  id            TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name          TEXT NOT NULL,
  category      TEXT NOT NULL DEFAULT 'Other',
  unit          TEXT NOT NULL CHECK (unit IN ('kg', 'g', 'l', 'ml', 'pcs')),
  recipe_names  TEXT[] NOT NULL DEFAULT '{}',
  per_delivery  NUMERIC(12, 3) NOT NULL DEFAULT 0 CHECK (per_delivery >= 0),
  reorder_level NUMERIC(14, 3) NOT NULL DEFAULT 0 CHECK (reorder_level >= 0),
  reorder_qty   NUMERIC(14, 3) CHECK (reorder_qty IS NULL OR reorder_qty > 0),
  supplier_id   TEXT REFERENCES suppliers(id) ON DELETE SET NULL,
  last_price    INTEGER CHECK (last_price IS NULL OR last_price >= 0),
  gst_rate      NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (gst_rate >= 0 AND gst_rate <= 40),
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS stock_items_name_key ON stock_items (lower(name));

-- 3. How much of each stock item one portion of a normal (not weight-sized) dish uses.
CREATE TABLE IF NOT EXISTS dish_stock_usage (
  product_id    TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  stock_item_id TEXT NOT NULL REFERENCES stock_items(id) ON DELETE CASCADE,
  qty           NUMERIC(12, 4) NOT NULL CHECK (qty > 0),
  PRIMARY KEY (product_id, stock_item_id)
);

-- 4. Purchase orders and supplier bills. ORDERED = sent to the supplier, not here yet.
--    RECEIVED = goods arrived and the bill is entered: its lines add to stock.
CREATE SEQUENCE IF NOT EXISTS purchase_number_seq;
CREATE TABLE IF NOT EXISTS purchases (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  number      TEXT NOT NULL DEFAULT ('PO-' || lpad(nextval('purchase_number_seq')::text, 4, '0')),
  supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  status      TEXT NOT NULL CHECK (status IN ('ORDERED', 'RECEIVED', 'CANCELLED')),
  bill_no     TEXT NOT NULL DEFAULT '',
  order_date  DATE NOT NULL,
  bill_date   DATE,
  due_date    DATE,
  subtotal    INTEGER NOT NULL DEFAULT 0,
  gst_amount  INTEGER NOT NULL DEFAULT 0,
  total       INTEGER NOT NULL DEFAULT 0,
  notes       TEXT NOT NULL DEFAULT '',
  created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (status <> 'RECEIVED' OR bill_date IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS purchases_number_key ON purchases (number);
CREATE INDEX IF NOT EXISTS purchases_supplier_idx ON purchases (supplier_id, bill_date);

CREATE TABLE IF NOT EXISTS purchase_lines (
  id            TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  purchase_id   TEXT NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  stock_item_id TEXT REFERENCES stock_items(id) ON DELETE SET NULL,
  description   TEXT NOT NULL,
  qty           NUMERIC(14, 3) NOT NULL CHECK (qty > 0),
  unit          TEXT NOT NULL DEFAULT '',
  unit_price    INTEGER NOT NULL CHECK (unit_price >= 0),
  gst_rate      NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (gst_rate >= 0 AND gst_rate <= 40),
  amount        INTEGER NOT NULL,
  gst_amount    INTEGER NOT NULL,
  sort_order    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS purchase_lines_purchase_idx ON purchase_lines (purchase_id);

-- 5. Money paid to suppliers. purchase_id is the bill it pays (empty = paid on account, oldest bills first).
CREATE TABLE IF NOT EXISTS supplier_payments (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  supplier_id TEXT NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  purchase_id TEXT REFERENCES purchases(id) ON DELETE SET NULL,
  amount      INTEGER NOT NULL CHECK (amount > 0),
  paid_on     DATE NOT NULL,
  method      TEXT NOT NULL CHECK (method IN ('CASH', 'UPI', 'BANK', 'CARD')),
  reference   TEXT NOT NULL DEFAULT '',
  note        TEXT NOT NULL DEFAULT '',
  created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS supplier_payments_supplier_idx ON supplier_payments (supplier_id, paid_on);

-- 6. Stock movements. on hand = sum of qty. + comes in, - goes out.
--    OPENING first count, PURCHASE from a received bill, USAGE a day's cooking, WASTAGE spoilt or thrown,
--    ADJUST a correction after counting.
CREATE TABLE IF NOT EXISTS stock_moves (
  id               TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  stock_item_id    TEXT NOT NULL REFERENCES stock_items(id) ON DELETE CASCADE,
  moved_on         DATE NOT NULL,
  kind             TEXT NOT NULL CHECK (kind IN ('OPENING', 'PURCHASE', 'USAGE', 'WASTAGE', 'ADJUST')),
  qty              NUMERIC(14, 3) NOT NULL,
  unit_cost        INTEGER,
  purchase_line_id TEXT REFERENCES purchase_lines(id) ON DELETE CASCADE,
  cook_date        DATE,
  note             TEXT NOT NULL DEFAULT '',
  created_by       TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stock_moves_item_idx ON stock_moves (stock_item_id, moved_on);
CREATE INDEX IF NOT EXISTS stock_moves_cook_idx ON stock_moves (cook_date) WHERE cook_date IS NOT NULL;

-- Delivery days whose cooking has been taken out of stock. auto = done by the app from the recipes;
-- the owner can correct a day, which replaces its usage.
CREATE TABLE IF NOT EXISTS cook_days (
  delivery_date DATE PRIMARY KEY,
  auto          BOOLEAN NOT NULL DEFAULT TRUE,
  recorded_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
  recorded_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. Expenses, other income and moving money between cash and bank.
--    method: how it was paid (CASH = cash book; UPI, BANK, CARD = bank book).
--    For TRANSFER, money leaves the method's book and goes to transfer_to.
CREATE TABLE IF NOT EXISTS money_entries (
  id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  kind        TEXT NOT NULL CHECK (kind IN ('EXPENSE', 'INCOME', 'TRANSFER')),
  entry_date  DATE NOT NULL,
  category    TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  amount      INTEGER NOT NULL CHECK (amount > 0),
  gst_amount  INTEGER NOT NULL DEFAULT 0 CHECK (gst_amount >= 0),
  method      TEXT NOT NULL CHECK (method IN ('CASH', 'UPI', 'BANK', 'CARD')),
  transfer_to TEXT CHECK (transfer_to IN ('CASH', 'BANK')),
  supplier_id TEXT REFERENCES suppliers(id) ON DELETE SET NULL,
  reference   TEXT NOT NULL DEFAULT '',
  created_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (gst_amount <= amount),
  CHECK ((kind = 'TRANSFER') = (transfer_to IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS money_entries_date_idx ON money_entries (entry_date);

-- Opening balances and whether input GST can be claimed. Edited under Accounts -> Settings.
INSERT INTO settings (key, value)
VALUES ('accounts', '{"booksFrom": null, "openingCash": 0, "openingBank": 0, "claimInputGst": false}')
ON CONFLICT (key) DO NOTHING;

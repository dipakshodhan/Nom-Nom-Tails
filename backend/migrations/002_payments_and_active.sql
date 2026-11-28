-- Cash/UPI collection per order (the old system tracked this as settlements), and disabling accounts.
ALTER TABLE orders
  ADD COLUMN paid_amount    INTEGER NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'UNSETTLED' CHECK (payment_status IN ('UNSETTLED', 'PARTIAL', 'SETTLED')),
  ADD COLUMN payment_method TEXT CHECK (payment_method IN ('CASH', 'ONLINE', 'UPI'));

ALTER TABLE users ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT TRUE;

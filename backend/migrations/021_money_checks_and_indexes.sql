-- Safety net: amounts that can never be negative are now refused by the database itself, so a bug
-- can't save a negative order total, plan price or bill. (Ledgers that hold corrections, like
-- payments and credit_ledger, stay signed.)
--
-- Added NOT VALID, so rows already saved are never a reason for this update to fail; then each rule
-- is checked against existing rows and marked validated where they all pass.
ALTER TABLE orders                 ADD CONSTRAINT orders_total_amount_nonneg        CHECK (total_amount >= 0) NOT VALID;
ALTER TABLE order_items            ADD CONSTRAINT order_items_price_nonneg          CHECK (price >= 0) NOT VALID;
ALTER TABLE subscriptions          ADD CONSTRAINT subscriptions_price_nonneg        CHECK (price >= 0) NOT VALID;
ALTER TABLE campaign_contributions ADD CONSTRAINT campaign_contributions_amount_nonneg CHECK (amount >= 0) NOT VALID;
ALTER TABLE purchases              ADD CONSTRAINT purchases_amounts_nonneg          CHECK (subtotal >= 0 AND gst_amount >= 0 AND total >= 0) NOT VALID;
ALTER TABLE purchase_lines         ADD CONSTRAINT purchase_lines_amounts_nonneg     CHECK (amount >= 0 AND gst_amount >= 0) NOT VALID;
ALTER TABLE stock_moves            ADD CONSTRAINT stock_moves_unit_cost_nonneg      CHECK (unit_cost IS NULL OR unit_cost >= 0) NOT VALID;

DO $$
DECLARE
  c RECORD;
BEGIN
  FOR c IN
    SELECT conrelid::regclass AS tbl, conname FROM pg_constraint
    WHERE conname IN ('orders_total_amount_nonneg', 'order_items_price_nonneg', 'subscriptions_price_nonneg',
                      'campaign_contributions_amount_nonneg', 'purchases_amounts_nonneg', 'purchase_lines_amounts_nonneg',
                      'stock_moves_unit_cost_nonneg')
  LOOP
    BEGIN
      EXECUTE format('ALTER TABLE %s VALIDATE CONSTRAINT %I', c.tbl, c.conname);
    EXCEPTION WHEN check_violation THEN
      RAISE NOTICE 'kept % unvalidated: some existing rows break it', c.conname;
    END;
  END LOOP;
END $$;

-- Indexes for links the admin pages look up often (customer view, order page, notifications).
CREATE INDEX IF NOT EXISTS orders_address_id_idx                 ON orders (address_id);
CREATE INDEX IF NOT EXISTS payments_subscription_id_idx          ON payments (subscription_id);
CREATE INDEX IF NOT EXISTS campaign_contributions_user_id_idx    ON campaign_contributions (user_id);
CREATE INDEX IF NOT EXISTS credit_ledger_order_id_idx            ON credit_ledger (order_id);
CREATE INDEX IF NOT EXISTS gateway_payments_user_id_idx          ON gateway_payments (user_id);
CREATE INDEX IF NOT EXISTS admin_notifications_order_id_idx      ON admin_notifications (order_id);
CREATE INDEX IF NOT EXISTS admin_notifications_subscription_id_idx ON admin_notifications (subscription_id);
CREATE INDEX IF NOT EXISTS admin_notifications_customer_id_idx   ON admin_notifications (customer_id);
CREATE INDEX IF NOT EXISTS subscriptions_meal_plan_id_idx        ON subscriptions (meal_plan_id);
CREATE INDEX IF NOT EXISTS users_referred_by_idx                 ON users (referred_by);

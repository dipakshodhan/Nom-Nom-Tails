-- A kindness contribution is paid together with the order it was added to (cash/UPI on delivery),
-- so it stays PENDING until that order is paid, and FAILED if the order is cancelled.
ALTER TABLE campaign_contributions ADD COLUMN order_id TEXT REFERENCES orders(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX campaign_contributions_order_campaign_key ON campaign_contributions (order_id, campaign_id) WHERE order_id IS NOT NULL;

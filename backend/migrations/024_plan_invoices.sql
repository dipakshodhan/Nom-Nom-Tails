-- Invoices for meal plans. Until now an invoice always belonged to an order, so a new meal plan
-- (which waits for payment like an order) had no invoice to send on WhatsApp. An invoice now
-- belongs to exactly one order or one meal plan, and shares the same numbering.
ALTER TABLE invoices ALTER COLUMN order_id DROP NOT NULL;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS subscription_id TEXT REFERENCES subscriptions(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS invoices_subscription_key ON invoices (subscription_id);
ALTER TABLE invoices DROP CONSTRAINT IF EXISTS invoices_one_owner;
ALTER TABLE invoices ADD CONSTRAINT invoices_one_owner CHECK ((order_id IS NULL) <> (subscription_id IS NULL));

-- Order update emails (Dipak, 2026-12-09): each customer notification about an order, plan,
-- sponsorship or payment is also emailed to the customer from orders@, and new orders, plans and
-- sponsorships are emailed to the shop's orders inbox. emailed_at marks a row as handled, so each
-- email goes once. Rows made before this migration are marked handled: no flood of old emails.
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS emailed_at TIMESTAMPTZ;
ALTER TABLE admin_notifications ADD COLUMN IF NOT EXISTS emailed_at TIMESTAMPTZ;
UPDATE notifications SET emailed_at = now() WHERE emailed_at IS NULL;
UPDATE admin_notifications SET emailed_at = now() WHERE emailed_at IS NULL;
CREATE INDEX IF NOT EXISTS notifications_unemailed_idx ON notifications (created_at) WHERE emailed_at IS NULL;
CREATE INDEX IF NOT EXISTS admin_notifications_unemailed_idx ON admin_notifications (created_at) WHERE emailed_at IS NULL;

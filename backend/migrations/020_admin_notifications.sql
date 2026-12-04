-- In-app notifications for the admin app: every order and subscription update (new order, payment,
-- status change, invoice sent, customer pause/skip...) lands here, so the owner and staff see it in
-- the bell. area = which staff section may see it ('orders', 'delivery'), or 'owner' for owners only.
-- Read state is one timestamp per admin login: anything newer than admin_notifications_seen_at is unread.
CREATE TABLE admin_notifications (
  id              TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  type            TEXT NOT NULL,
  title           TEXT NOT NULL,
  body            TEXT NOT NULL DEFAULT '',
  area            TEXT NOT NULL DEFAULT 'orders' CHECK (area IN ('orders', 'delivery', 'owner')),
  order_id        TEXT REFERENCES orders(id) ON DELETE CASCADE,
  subscription_id TEXT REFERENCES subscriptions(id) ON DELETE CASCADE,
  customer_id     TEXT REFERENCES users(id) ON DELETE SET NULL,
  actor_id        TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX admin_notifications_created_idx ON admin_notifications (created_at DESC);

ALTER TABLE users ADD COLUMN IF NOT EXISTS admin_notifications_seen_at TIMESTAMPTZ NOT NULL DEFAULT now();

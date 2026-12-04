-- Sponsor meals for streeties, with no food order: the customer picks how many meals (price per meal
-- from settings 'community_meal', ₹15 incl. GST), pays, done. A sponsorship is kept as an order of
-- kind 'SPONSORSHIP' with no items and community_meals = the meals sponsored, so it reuses invoices,
-- the payment flow ("Paid · confirm", Pay online), the payments ledger and the kindness meter.
-- It is never cooked or delivered: kitchen, delivery run and food sales count only kind 'FOOD'.
-- Once paid it goes straight to DELIVERED (shown as "Done"); the meals go to our volunteer feeders.
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'FOOD' CHECK (kind IN ('FOOD', 'SPONSORSHIP'));

CREATE INDEX IF NOT EXISTS orders_sponsorships_idx ON orders (user_id, created_at DESC) WHERE kind = 'SPONSORSHIP';

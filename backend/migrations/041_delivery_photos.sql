-- Delivery proof (Dipak, 2026-12-16): a runner takes a photo at each stop before ticking Delivered, and
-- the next stop opens only after that. Photos are kept for 30 days, then the server deletes them.
-- kind: 'cf' (community drop, ref = spot id), 'order' (ref = order id) or 'subscription' (ref = plan id).
-- One photo per stop per day: taking it again replaces the old one.
CREATE TABLE IF NOT EXISTS delivery_photos (
  id          TEXT PRIMARY KEY,
  day         DATE NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('cf', 'order', 'subscription')),
  ref         TEXT NOT NULL,
  file        TEXT NOT NULL,
  taken_by    TEXT REFERENCES users(id) ON DELETE SET NULL,
  taken_name  TEXT NOT NULL DEFAULT '',
  taken_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (day, kind, ref)
);
CREATE INDEX IF NOT EXISTS delivery_photos_taken_at_idx ON delivery_photos (taken_at);
CREATE INDEX IF NOT EXISTS delivery_photos_ref_idx ON delivery_photos (kind, ref);

-- Packed ticks on the community Packing screen, saved on the server (they were kept on each phone),
-- so a runner's phone knows when every bag on their route is packed and the route can start.
CREATE TABLE IF NOT EXISTS delivery_packed (
  day         DATE NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('cf', 'order', 'subscription')),
  ref         TEXT NOT NULL,
  packed_name TEXT NOT NULL DEFAULT '',
  packed_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (day, kind, ref)
);

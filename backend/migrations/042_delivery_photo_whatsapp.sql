-- Delivery proof, part 2 (Dipak, 2026-12-16): after the photo the runner sends it to the customer on
-- WhatsApp, then ticks Delivered. token: the long random part of the photo link in that message (opens
-- without signing in, until the photo is deleted after 30 days). sent_at: when the runner tapped Send.
ALTER TABLE delivery_photos ADD COLUMN IF NOT EXISTS token TEXT;
ALTER TABLE delivery_photos ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS delivery_photos_token_idx ON delivery_photos (token);

-- The kg a community bag had when it was ticked Packed: if the customer's kg changes afterwards,
-- the bag shows as not packed again ("pack this bag again") and the route waits for it.
ALTER TABLE delivery_packed ADD COLUMN IF NOT EXISTS packed_kg NUMERIC;

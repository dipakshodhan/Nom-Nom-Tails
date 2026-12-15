-- Route planning for the community food runs: map pins for each drop (from its Google Maps link),
-- and home pet food (shop) deliveries placed on a community route for the day.

ALTER TABLE cf_spots ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION;
ALTER TABLE cf_spots ADD COLUMN IF NOT EXISTS lng DOUBLE PRECISION;
-- The map link the pin was read from; a different link means the pin is looked up again.
ALTER TABLE cf_spots ADD COLUMN IF NOT EXISTS pin_from TEXT NOT NULL DEFAULT '';

-- A shop order or meal-plan delivery on a day, put on a community route by the owner (or by the
-- "best order" suggestion). Without a row the stop goes on the route nearest to its address.
CREATE TABLE IF NOT EXISTS cf_shop_stops (
  date       DATE NOT NULL,
  kind       TEXT NOT NULL CHECK (kind IN ('order', 'subscription')),
  ref_id     TEXT NOT NULL,
  route_id   TEXT REFERENCES cf_routes(id) ON DELETE SET NULL,
  sort       NUMERIC,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (date, kind, ref_id)
);

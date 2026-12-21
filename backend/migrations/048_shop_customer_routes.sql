-- Home pet food (shop) deliveries keep the community route the owner picked for that customer,
-- every day, until it is changed (before, the pick was for one day only).

CREATE TABLE IF NOT EXISTS cf_shop_routes (
  user_id       TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  -- NULL = kept off every route ("No route"). A deleted route drops the row: the customer goes
  -- back on the nearest route.
  route_id      TEXT REFERENCES cf_routes(id) ON DELETE CASCADE,
  -- Delivered right after this drop; NULL = at the start (small sort) or end (sort 9999) of the route.
  after_spot_id TEXT,
  sort          NUMERIC NOT NULL DEFAULT 9999,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Keep each customer's latest one-day pick as their lasting route.
INSERT INTO cf_shop_routes (user_id, route_id, after_spot_id, sort, updated_at)
SELECT DISTINCT ON (x.user_id) x.user_id, x.route_id, sp.id,
       CASE WHEN sp.id IS NULL THEN COALESCE(x.sort, 9999) ELSE x.sort - floor(x.sort) END, x.updated_at
FROM (
  SELECT COALESCE(o.user_id, s.user_id) AS user_id, ss.route_id, ss.sort, ss.updated_at
  FROM cf_shop_stops ss
  LEFT JOIN orders o ON ss.kind = 'order' AND o.id = ss.ref_id
  LEFT JOIN subscriptions s ON ss.kind = 'subscription' AND s.id = ss.ref_id
) x
LEFT JOIN LATERAL (
  SELECT id FROM cf_spots WHERE route_id = x.route_id AND x.sort IS NOT NULL AND drop_order = floor(x.sort) ORDER BY id LIMIT 1
) sp ON true
WHERE x.user_id IS NOT NULL
ORDER BY x.user_id, x.updated_at DESC
ON CONFLICT (user_id) DO NOTHING;

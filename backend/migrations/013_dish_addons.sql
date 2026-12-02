-- Add-ons customers can pick on a dish ("Extra chicken", "Extra vegetables"), set up by the owner
-- per dish, and EasyBase sold only with rice.
--
-- 1. products.addons (NULL = no add-ons). JSON list of groups:
--      [{ id, name, required, multiple, options: [{ id, name, price, grams, ingredient, sizes, isActive }] }]
--    price is paise per portion (per meal for a dish priced by dog weight); grams and ingredient feed
--    the kitchen sheet and stock; sizes overrides price and grams per weight band ({ sizeId: { price, grams } }).
ALTER TABLE products ADD COLUMN IF NOT EXISTS addons JSONB;

-- 2. Cart lines remember the chosen add-ons. The same dish can be in the cart more than once with
--    different add-ons, so a line is now keyed by dish + add-ons (line_key = sorted option ids, '' = none).
ALTER TABLE cart_items ADD COLUMN IF NOT EXISTS addons JSONB;
ALTER TABLE cart_items ADD COLUMN IF NOT EXISTS line_key TEXT NOT NULL DEFAULT '';
ALTER TABLE cart_items DROP CONSTRAINT IF EXISTS cart_items_pkey;
ALTER TABLE cart_items ADD PRIMARY KEY (user_id, product_id, line_key);

-- 3. Order lines keep a full copy of the add-ons (name, price, grams), so later edits never change
--    them. Subscriptions to a sized dish keep theirs inside subscriptions.portion.
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS addons JSONB;

-- 4. Styles a sized dish offers to customers (both when not set). EasyBase is now sold only with rice:
--    its gravy-only prices stay saved, so the owner can switch it back on in Sizes & prices. Orders and
--    subscriptions already placed keep their style.
--    The menu's "from ₹…/day" becomes the cheapest day with rice.
UPDATE products p
   SET sizing = jsonb_set(p.sizing, '{offeredStyles}', '["GRAVY_RICE"]'::jsonb),
       price = COALESCE((SELECT MIN((z->'options'->'GRAVY_RICE'->>'mealPrice')::int * COALESCE((p.sizing->>'mealsPerDay')::int, 2))
                           FROM jsonb_array_elements(p.sizing->'sizes') z), p.price),
       updated_at = now()
 WHERE p.name = 'EasyBase Daily Fresh Dog Food' AND p.sizing IS NOT NULL;
DELETE FROM cart_items c USING products p
 WHERE p.id = c.product_id AND p.name = 'EasyBase Daily Fresh Dog Food' AND c.portion->>'style' = 'GRAVY';

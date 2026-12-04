-- Dishes priced by the dog's weight (EasyBase...):
-- 1. Customers can pick 1 meal a day as well as the usual 2 (sizing.mealOptions).
-- 2. Delivery goes up from ₹10 to ₹20 a day. Customers only ever see prices with delivery included.
-- Orders and subscriptions already made keep their own copy of the price, so they don't change.
UPDATE products
   SET sizing = sizing || jsonb_build_object(
         'deliveryFeePerDay', 2000,
         'mealOptions', CASE WHEN COALESCE((sizing->>'mealsPerDay')::int, 2) = 1 THEN '[1]'::jsonb
                             ELSE jsonb_build_array(1, COALESCE((sizing->>'mealsPerDay')::int, 2)) END),
       updated_at = now()
 WHERE sizing IS NOT NULL;

-- The menu's "from ₹…/day" is now the cheapest single meal a day.
UPDATE products p
   SET price = COALESCE((
         SELECT MIN((z->'options'->st->>'mealPrice')::int)
           FROM jsonb_array_elements(p.sizing->'sizes') z,
                jsonb_array_elements_text(COALESCE(p.sizing->'offeredStyles', '["GRAVY_RICE","GRAVY"]'::jsonb)) st
          WHERE z->'options'->st ? 'mealPrice'), p.price)
 WHERE p.sizing IS NOT NULL;

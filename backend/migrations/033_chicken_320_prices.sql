-- Boneless chicken went up from ₹280 to ₹320 a kg (Dipak, 2026-12-10).
-- Chicken is 24% of each EasyBase meal (Minis 66 g ... Titans 186 g), so each size's price per meal goes up by
-- chicken g × ₹0.04 × 1.10 (packaging + wastage) ÷ 0.65 (35% margin) × 1.05 (welfare) × 1.05 (GST),
-- added to today's price and rounded to whole rupees, so every size keeps its current margin.
-- Daily Fresh gravy-only prices (saved but not on sale) get the same rise so they are right if switched back on.
-- A price only changes if it is still the old one (an owner edit in admin is left alone).
-- Orders, plans and invoices already made keep their own copy of the price.
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('easybase',        'GRAVY_RICE', 'up-to-10kg',  5300,  5800),
      ('easybase',        'GRAVY_RICE', 'up-to-15kg',  7200,  7900),
      ('easybase',        'GRAVY_RICE', 'up-to-20kg',  8900,  9700),
      ('easybase',        'GRAVY_RICE', 'up-to-25kg', 10600, 11600),
      ('easybase',        'GRAVY_RICE', 'up-to-30kg', 12100, 13200),
      ('easybase',        'GRAVY_RICE', 'up-to-35kg', 13600, 14900),
      ('easybase',        'GRAVY_RICE', 'up-to-40kg', 15000, 16400),
      ('easybase',        'GRAVY',      'up-to-10kg',  5400,  5900),
      ('easybase',        'GRAVY',      'up-to-15kg',  7300,  8000),
      ('easybase',        'GRAVY',      'up-to-20kg',  9000,  9800),
      ('easybase',        'GRAVY',      'up-to-25kg', 10700, 11700),
      ('easybase',        'GRAVY',      'up-to-30kg', 12300, 13400),
      ('easybase',        'GRAVY',      'up-to-35kg', 13800, 15100),
      ('easybase',        'GRAVY',      'up-to-40kg', 15200, 16600),
      ('easybase-frozen', 'GRAVY',      'up-to-10kg',  5100,  5600),
      ('easybase-frozen', 'GRAVY',      'up-to-15kg',  6800,  7500),
      ('easybase-frozen', 'GRAVY',      'up-to-20kg',  8500,  9300),
      ('easybase-frozen', 'GRAVY',      'up-to-25kg', 10000, 11000),
      ('easybase-frozen', 'GRAVY',      'up-to-30kg', 11500, 12600),
      ('easybase-frozen', 'GRAVY',      'up-to-35kg', 12900, 14200),
      ('easybase-frozen', 'GRAVY',      'up-to-40kg', 14300, 15700)
    ) AS t(slug, style, size_id, old_price, new_price)
  LOOP
    UPDATE products p
       SET sizing = jsonb_set(p.sizing, ARRAY['sizes', (s.idx - 1)::text, 'options', r.style, 'mealPrice'], to_jsonb(r.new_price)),
           updated_at = now()
      FROM (SELECT p2.id, z.idx
              FROM products p2, jsonb_array_elements(p2.sizing->'sizes') WITH ORDINALITY AS z(size, idx)
             WHERE p2.slug = r.slug
               AND z.size->>'id' = r.size_id
               AND (z.size->'options'->r.style->>'mealPrice')::int = r.old_price) s
     WHERE p.id = s.id;
  END LOOP;
END $$;

-- The menu's "from ₹…/day": the cheapest day (fewest meals a day on offer), as the admin save works it out.
UPDATE products p
   SET price = COALESCE((
         SELECT MIN((z->'options'->st->>'mealPrice')::int)
           FROM jsonb_array_elements(p.sizing->'sizes') z,
                jsonb_array_elements_text(COALESCE(p.sizing->'offeredStyles', '["GRAVY_RICE","GRAVY"]'::jsonb)) st
          WHERE z->'options'->st ? 'mealPrice')
         * COALESCE((SELECT MIN(m::int) FROM jsonb_array_elements_text(p.sizing->'mealOptions') m),
                    (p.sizing->>'mealsPerDay')::int, 2), p.price)
 WHERE p.slug IN ('easybase', 'easybase-frozen')
   AND p.sizing ? 'sizes';

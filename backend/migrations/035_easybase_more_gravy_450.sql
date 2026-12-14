-- Even more gravy in both EasyBase dishes (Dipak, 2026-12-14), second step after migration 034.
-- The gravy now cooks with 450 ml of water per kg of raw gravy mix (was 350 ml). The ingredients per meal
-- do not change, so nutrition per meal and prices stay the same. About 100 g per kg still steams off, so the
-- gravy cooks to 1.35 x the raw mix (was 1.25 x): each meal gets another 10% of the raw gravy mix in weight
-- (Minis: Frozen 224 -> 242 g, Daily Fresh bowl 320 -> 338 g; Titans: Frozen 632 -> 682 g, Daily Fresh 903 -> 953 g).
-- Whole-gram gravy-only sizes (Frozen) are worked out afresh: raw gravy mix x 1.35, rounded.
-- Only dishes still at 350 ml are changed, so a value the owner typed in admin is left alone.
UPDATE products p
   SET sizing = p.sizing || jsonb_build_object(
         'waterMlPerKg', 450,
         'sizes', (
           SELECT jsonb_agg(
                    jsonb_set(z, '{options}', (
                      SELECT jsonb_object_agg(o.key,
                               o.value || jsonb_build_object('grams',
                                 CASE WHEN o.key = 'GRAVY' AND (o.value->>'grams')::numeric = round((o.value->>'grams')::numeric)
                                      THEN round((z->>'baseGrams')::numeric * g.share * 1.35)
                                      ELSE round((o.value->>'grams')::numeric + (z->>'baseGrams')::numeric * g.share * 0.10, 2) END))
                        FROM jsonb_each(z->'options') o))
                    ORDER BY (z->>'maxWeightKg')::numeric)
             FROM jsonb_array_elements(p.sizing->'sizes') z)),
       updated_at = now()
  FROM (SELECT p2.id,
               (SELECT COALESCE(SUM((r->>'percent')::numeric), 0) / 100
                  FROM jsonb_array_elements(p2.sizing->'recipe') r
                 WHERE COALESCE(r->>'onlyStyle', '') <> 'GRAVY_RICE') AS share
          FROM products p2) g
 WHERE g.id = p.id
   AND p.slug IN ('easybase', 'easybase-frozen')
   AND p.sizing IS NOT NULL
   AND (p.sizing->>'waterMlPerKg')::numeric = 350;

-- Nutrition per 100 g as fed: the same food in more gravy (Daily Fresh Minis bowl 320.38 -> 338.31 g,
-- Frozen 224 -> 242 g; the extra weight is water). Only changed while migration 034's values are still there.
UPDATE products
   SET nutrition = '{"kcalPer100g": 73, "proteinPct": 7.7, "fatPct": 2.0, "fibrePct": 0.4, "moisturePct": 80.4}'::jsonb,
       updated_at = now()
 WHERE slug = 'easybase'
   AND nutrition = '{"kcalPer100g": 77, "proteinPct": 8.1, "fatPct": 2.1, "fibrePct": 0.5, "moisturePct": 79.3}'::jsonb;

UPDATE products
   SET nutrition = '{"kcalPer100g": 64, "proteinPct": 9.9, "fatPct": 2.6, "fibrePct": 0.4, "moisturePct": 83.5}'::jsonb,
       updated_at = now()
 WHERE slug = 'easybase-frozen'
   AND nutrition = '{"kcalPer100g": 69, "proteinPct": 10.7, "fatPct": 2.9, "fibrePct": 0.5, "moisturePct": 82.2}'::jsonb;

-- A little more gravy in both EasyBase dishes (Dipak, 2026-12-11).
-- The gravy now cooks with 350 ml of water per kg of raw gravy mix (was 250 ml). The ingredients per meal
-- do not change (the recipe percentages of baseGrams stay as they are), so nutrition per meal and prices
-- stay the same. About 100 g per kg still steams off, so the gravy cooks to 1.25 x the raw mix (was 1.15 x):
-- each meal gets 10% of the raw gravy mix more in weight (Minis +18 g: Frozen 206 -> 224 g,
-- Daily Fresh bowl 302 -> 320 g; Titans +51 g: Frozen 581 -> 632 g, Daily Fresh 852 -> 903 g).
-- Whole-gram gravy-only sizes (Frozen) are worked out afresh: raw gravy mix x 1.25, rounded.
-- Only dishes still at 250 ml are changed, so a value the owner typed in admin is left alone.
UPDATE products p
   SET sizing = p.sizing || jsonb_build_object(
         'waterMlPerKg', 350,
         'sizes', (
           SELECT jsonb_agg(
                    jsonb_set(z, '{options}', (
                      SELECT jsonb_object_agg(o.key,
                               o.value || jsonb_build_object('grams',
                                 CASE WHEN o.key = 'GRAVY' AND (o.value->>'grams')::numeric = round((o.value->>'grams')::numeric)
                                      THEN round((z->>'baseGrams')::numeric * g.share * 1.25)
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
   AND (p.sizing->>'waterMlPerKg')::numeric = 250;

-- Nutrition per 100 g as fed: the same food in more gravy, so each 100 g holds a little less
-- (Daily Fresh Minis bowl 302.45 -> 320.38 g, Frozen 206 -> 224 g; the extra weight is water).
-- Only changed while the old calculated values are still there (lab values typed in admin are kept).
UPDATE products
   SET nutrition = '{"kcalPer100g": 77, "proteinPct": 8.1, "fatPct": 2.1, "fibrePct": 0.5, "moisturePct": 79.3}'::jsonb,
       updated_at = now()
 WHERE slug = 'easybase'
   AND nutrition = '{"kcalPer100g": 82, "proteinPct": 8.6, "fatPct": 2.2, "fibrePct": 0.5, "moisturePct": 78.1}'::jsonb;

UPDATE products
   SET nutrition = '{"kcalPer100g": 69, "proteinPct": 10.7, "fatPct": 2.9, "fibrePct": 0.5, "moisturePct": 82.2}'::jsonb,
       updated_at = now()
 WHERE slug = 'easybase-frozen'
   AND nutrition = '{"kcalPer100g": 75, "proteinPct": 11.6, "fatPct": 3.1, "fibrePct": 0.5, "moisturePct": 80.6}'::jsonb;

-- EasyBase Frozen nutrition per 100 g of the frozen gravy, as fed before rice is added (Dipak, 2026-12-08).
-- The Frozen sheet has no nutrition figures, so these are calculated from the Daily Fresh sheet's
-- recipe-based figures ("Website Listing", section 3: 82 kcal, protein 8.6%, fat 2.2%, fibre 0.5%,
-- moisture 78.1% per 100 g of the 302 g Minis bowl), taking out the 96 g of cooked broken rice
-- (raw white rice at 3.2x yield: 2.2% protein, 0.2% fat, 0.4% fibre, 72.5% moisture, 97 kcal per 100 g,
-- modified Atwater 3.5/8.5/3.5 as the Daily Fresh figure uses). The gravy is the same recipe in both
-- dishes. Left: 206 g of gravy. Replace with lab-tested values when available.
-- Only set while the dish has no nutrition, so values the owner typed in admin are kept.
UPDATE products
   SET nutrition = '{"kcalPer100g": 75, "proteinPct": 11.6, "fatPct": 3.1, "fibrePct": 0.5, "moisturePct": 80.6}'::jsonb,
       updated_at = now()
 WHERE slug = 'easybase-frozen'
   AND (nutrition IS NULL OR nutrition = '{}'::jsonb);

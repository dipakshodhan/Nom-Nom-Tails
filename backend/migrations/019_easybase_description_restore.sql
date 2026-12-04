-- Back to the full EasyBase description from the "E-commerce Listing" sheet (Dipak, 2026-12-04),
-- replacing the short one from migration 017. Every claim checked against the sheet:
--   * "7 weight tiers ... from 10 kg to 40 kg" is now "for dogs up to 40 kg": the smallest tier is
--     "up to 10 kg", so dogs under 10 kg are covered too.
--   * Pet dogs are called furbabies, per the site's wording.
-- Only replaces the text migration 017 wrote, so an owner's own edit in admin is kept.
UPDATE products
   SET description = $$A wholesome, home-style meal cooked fresh every morning in our Bengaluru kitchen and delivered to your door. Eight real ingredients in every bowl: soft broken rice, pressure-cooked boneless chicken, chicken neck paste, pumpkin, carrot, small daily portions of chicken gizzard and liver, and organic turmeric. Easy to digest and ready to serve.

Instead of loading rich organ meat onto one or two days a week, EasyBase blends small, gentle portions of chicken gizzard and liver into every meal, so your furbaby gets steady nutrition in every bowl, without sudden tummy upsets.

• Cooked fresh daily in small batches with human-grade ingredients
• Thick pressure-cooked gravy folded into soft broken rice: just open and serve
• 7 weight tiers, portioned for furbabies up to 40 kg
• Every bowl gives back: 5% of every order feeds community dogs in Bengaluru

How to serve: at room temperature or warm for 15–20 seconds; stir and check the temperature. No cooking or mixing needed.
Storage: no preservatives. Refrigerate at 0–4°C on arrival and use within 24–36 hours.
Switching foods: days 1–2, 25% EasyBase and 75% old food; days 3–4, half and half; days 5–6, 75% EasyBase; day 7 on, 100% EasyBase. Always keep fresh water available.
Portions are a starting point. Check your furbaby's waist and ribs every 2 weeks; we adjust portions on request. Puppies, pregnant or nursing furbabies and furbabies with medical conditions: ask your vet first. Not suitable for furbabies with a chicken or rice allergy, copper-storage disease, or a vet-prescribed low-purine diet.$$,
       updated_at = now()
 WHERE name ILIKE 'EasyBase%'
   AND description LIKE 'Fresh home-cooked dog food with rice, made every morning in our Bengaluru kitchen%';

-- Google description: the 017 one said "7 sizes from 10 to 40 kg" (the smallest size is up to 10 kg).
-- Now follows the sheet's meta description, limited to what the sheet backs.
UPDATE products
   SET seo = seo || '{"metaDescription": "Fresh home-cooked dog food in Bengaluru: chicken, organs, veggies and rice, cooked every morning. No preservatives. 5% of every order feeds community dogs."}'::jsonb
 WHERE name ILIKE 'EasyBase%'
   AND seo->>'metaDescription' = 'Fresh home-cooked dog food with chicken and rice, made daily in Bengaluru and delivered to your door. 7 sizes from 10 to 40 kg. Try a day, then subscribe.';

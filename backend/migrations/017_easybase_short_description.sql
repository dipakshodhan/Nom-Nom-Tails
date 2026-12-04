-- Shorter, crisper EasyBase description (Dipak, 2026-12-04), with furbaby wording and a
-- keyword-led first sentence (it doubles as the Google description when the dish has none).
-- Only replaces the long text from migration 014, so an owner's own edit in admin is kept.
UPDATE products
   SET description = $$Fresh home-cooked dog food with rice, made every morning in our Bengaluru kitchen and delivered to your door. 8 real ingredients, no preservatives, ready to serve.

• Chicken, rice, pumpkin, carrot, organic turmeric, and a little gizzard and liver
• A gentle daily organ boost: steady nutrition, no tummy upsets
• 7 sizes for furbabies from 10 kg to 40 kg
• 5% of every order feeds community dogs

Serve: at room temperature, or warm for 15–20 seconds and stir.
Store: refrigerate at 0–4°C and use within 24–36 hours.
Switching: mix it in over a week (25%, 50%, 75%, then 100%). Keep fresh water out.
Puppies, pregnant or nursing furbabies, or any medical condition: ask your vet first. Not for chicken or rice allergies, copper-storage disease or low-purine diets.$$,
       updated_at = now()
 WHERE name ILIKE 'EasyBase%'
   AND description LIKE 'A wholesome, home-style meal cooked fresh every morning%'
   AND description LIKE '%Instead of loading rich organ meat%';

-- Search title and description for the dish page, only where the owner has not set their own.
UPDATE products
   SET seo = COALESCE(seo, '{}'::jsonb)
             || CASE WHEN COALESCE(seo->>'metaTitle', '') = '' THEN '{"metaTitle": "EasyBase Fresh Dog Food with Rice, Bengaluru"}'::jsonb ELSE '{}'::jsonb END
             || CASE WHEN COALESCE(seo->>'metaDescription', '') = '' THEN '{"metaDescription": "Fresh home-cooked dog food with chicken and rice, made daily in Bengaluru and delivered to your door. 7 sizes from 10 to 40 kg. Try a day, then subscribe."}'::jsonb ELSE '{}'::jsonb END
 WHERE name ILIKE 'EasyBase%';

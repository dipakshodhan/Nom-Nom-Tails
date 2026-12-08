-- EasyBase Frozen photos (Dipak, 2026-12-08): hero, ingredients, size guide, thaw & serve, benefits.
-- The files ship with the website at nomnomtails.in/dishes/easybase-frozen/, so the website deploy
-- goes before the API rebuild. Only set while the dish has no photos, so photos the owner added in
-- admin are kept. The dish stays switched off: the owner switches it on in admin.
UPDATE products
   SET images = '[
         {"url": "https://nomnomtails.in/dishes/easybase-frozen/01-easybase-frozen-dog-food-gravy-only-hero.webp", "alt": "Bowl of EasyBase Frozen chicken gravy with organ pieces and vegetables: home-made dog food, gravy only"},
         {"url": "https://nomnomtails.in/dishes/easybase-frozen/02-easybase-frozen-7-real-ingredients.webp", "alt": "The 7 ingredients in EasyBase Frozen: chicken cubes, neck paste, gizzard, liver, pumpkin, carrot and turmeric"},
         {"url": "https://nomnomtails.in/dishes/easybase-frozen/03-easybase-frozen-portion-sizes-by-dog-weight.webp", "alt": "Four dogs of increasing size showing EasyBase Frozen portion tiers from Minis (up to 10 kg) to Titans (35 to 40 kg)"},
         {"url": "https://nomnomtails.in/dishes/easybase-frozen/04-easybase-frozen-thaw-mix-with-rice-serve.webp", "alt": "Thaw a pouch of EasyBase Frozen gravy, mix with home-cooked rice and serve; 14 frozen pouches delivered weekly"},
         {"url": "https://nomnomtails.in/dishes/easybase-frozen/05-easybase-frozen-benefits.webp", "alt": "Smiling woman with two dogs, with EasyBase Frozen benefits: lean muscle, bone support, daily vitality and gut health"}
       ]'::jsonb,
       image_url = 'https://nomnomtails.in/dishes/easybase-frozen/01-easybase-frozen-dog-food-gravy-only-hero.webp',
       updated_at = now()
 WHERE slug = 'easybase-frozen'
   AND image_url IS NULL
   AND (images IS NULL OR images = '[]'::jsonb);

-- How to serve, from the thaw & serve photo. Only added to the description migration 027 wrote.
UPDATE products
   SET description = replace(description,
         'Portions are a starting point.',
         'How to serve: thaw a pouch, then mix it with warm home-cooked rice.' || chr(10) || 'Portions are a starting point.'),
       updated_at = now()
 WHERE slug = 'easybase-frozen'
   AND description LIKE 'The same thick chicken gravy as EasyBase Daily Fresh%'
   AND description NOT LIKE '%How to serve:%';

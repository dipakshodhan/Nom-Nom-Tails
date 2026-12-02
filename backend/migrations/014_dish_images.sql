-- Several photos per dish (shown as a swipeable carousel on the dish page), and the EasyBase
-- listing details from the "E-commerce Listing" tab of the recipe sheet.
--
-- 1. products.images: ordered JSON list of { url, alt }. The first photo is the main one and is also
--    kept in products.image_url, so cards, carts and order history keep working unchanged.
--    NULL or [] = only image_url (dishes set up before this).
ALTER TABLE products ADD COLUMN IF NOT EXISTS images JSONB;

-- 2. EasyBase Daily Fresh, from the listing sheet: name, description, ingredients, nutrition, the
--    five photos (served by the website at nomnomtails.in/dishes/easybase/) and the new meal sizes and
--    prices with rice. Gravy-only prices stay saved (not offered), the ₹10/day delivery charge and
--    the weekly / monthly terms stay as they are, and the dish stays hidden until the owner switches it on.
UPDATE products p
   SET name = 'EasyBase Daily Fresh Home-Made Dog Food (With Rice)',
       description = $$A wholesome, home-style meal cooked fresh every morning in our Bengaluru kitchen and delivered to your door. Eight real ingredients in every bowl: soft broken rice, pressure-cooked boneless chicken, chicken neck paste, pumpkin, carrot, small daily portions of chicken gizzard and liver, and organic turmeric. Easy to digest and ready to serve.

Instead of loading rich organ meat onto one or two days a week, EasyBase blends small, gentle portions of chicken gizzard and liver into every meal, so your dog gets steady nutrition in every bowl, without sudden tummy upsets.

• Cooked fresh daily in small batches with human-grade ingredients
• Thick pressure-cooked gravy folded into soft broken rice: just open and serve
• 7 weight tiers, portioned for dogs from 10 kg to 40 kg
• Every bowl gives back: 5% of every order feeds community dogs in Bengaluru

How to serve: at room temperature or warm for 15–20 seconds; stir and check the temperature. No cooking or mixing needed.
Storage: no preservatives. Refrigerate at 0–4°C on arrival and use within 24–36 hours.
Switching foods: days 1–2, 25% EasyBase and 75% old food; days 3–4, half and half; days 5–6, 75% EasyBase; day 7 on, 100% EasyBase. Always keep fresh water available.
Portions are a starting point. Check your dog's waist and ribs every 2 weeks; we adjust portions on request. Puppies, pregnant or nursing dogs and dogs with medical conditions: ask your vet first. Not suitable for dogs with a chicken or rice allergy, copper-storage disease, or a vet-prescribed low-purine diet.$$,
       ingredients = ARRAY['Cooked broken rice (34.9%)', 'Boneless chicken cubes (24%)', 'Chicken neck paste (12%)', 'Chopped pumpkin (10%)',
                           'Chopped carrot (10%)', 'Chicken gizzard (7%)', 'Chicken liver (2%)', 'Organic turmeric (0.2%)'],
       allergens = ARRAY['chicken', 'rice'],
       nutrition = '{"kcalPer100g": 82, "proteinPct": 8.6, "fatPct": 2.2, "fibrePct": 0.5, "moisturePct": 78.1}'::jsonb,
       benefits = $$Lean muscle: boneless chicken (24%)
Bone & joint support: pressure-cooked chicken neck paste (12%)
Steady vitamins & minerals: daily gizzard (7%) and liver (2%)
Calm tummies & firm stools: pumpkin and carrot (20%)
Steady energy: soft cooked broken rice$$,
       images = '[
         {"url": "https://nomnomtails.in/dishes/easybase/01-easybase-daily-fresh-dog-food-with-rice-hero.webp", "alt": "Bowl of EasyBase Daily Fresh dog food: chicken cubes, organ pieces, carrot and turmeric rice in gravy"},
         {"url": "https://nomnomtails.in/dishes/easybase/02-easybase-8-real-ingredients.webp", "alt": "The 8 ingredients in EasyBase: rice, chicken cubes, neck paste, pumpkin, carrot, gizzard, liver and turmeric"},
         {"url": "https://nomnomtails.in/dishes/easybase/03-easybase-daily-organ-boost-gravy-rice.webp", "alt": "EasyBase meal with daily chicken gizzard and liver, pressure-cooked gravy and broken rice"},
         {"url": "https://nomnomtails.in/dishes/easybase/04-easybase-portion-sizes-by-dog-weight.webp", "alt": "Four dogs of increasing size showing EasyBase portion tiers from Minis (up to 10 kg) to Titans (up to 40 kg)"},
         {"url": "https://nomnomtails.in/dishes/easybase/05-easybase-benefits-lean-muscle-bone-gut-health.webp", "alt": "Smiling woman with two dogs, with EasyBase benefits: lean muscle, bone support, daily vitality and gut health"}
       ]'::jsonb,
       image_url = 'https://nomnomtails.in/dishes/easybase/01-easybase-daily-fresh-dog-food-with-rice-hero.webp',
       sizing = p.sizing || jsonb_build_object(
         'sizes', (
           SELECT jsonb_agg(CASE WHEN n.opt IS NULL THEN z ELSE jsonb_set(z, '{options,GRAVY_RICE}', n.opt) END ORDER BY (z->>'maxWeightKg')::numeric)
             FROM jsonb_array_elements(p.sizing->'sizes') z
             LEFT JOIN (VALUES
               ('up-to-10kg', '{"grams": 302.45, "mealPrice": 5326}'::jsonb),
               ('up-to-15kg', '{"grams": 406.9,  "mealPrice": 7165}'::jsonb),
               ('up-to-20kg', '{"grams": 505.9,  "mealPrice": 8907}'::jsonb),
               ('up-to-25kg', '{"grams": 599.35, "mealPrice": 10554}'::jsonb),
               ('up-to-30kg', '{"grams": 687.35, "mealPrice": 12102}'::jsonb),
               ('up-to-35kg', '{"grams": 769.9,  "mealPrice": 13556}'::jsonb),
               ('up-to-40kg', '{"grams": 852.35, "mealPrice": 15008}'::jsonb)
             ) AS n(id, opt) ON n.id = z->>'id'),
         'recipe', CASE WHEN p.sizing->'recipe' @> '[{"ingredient": "Organic turmeric"}]'::jsonb THEN p.sizing->'recipe'
                        ELSE COALESCE(p.sizing->'recipe', '[]'::jsonb) || '[{"ingredient": "Organic turmeric", "percent": 0.2}]'::jsonb END),
       updated_at = now()
 WHERE p.name = 'EasyBase Daily Fresh Dog Food' AND p.sizing IS NOT NULL;

-- 3. Quarterly plans (12 weeks) for sized dishes, with their own discount. Each dish chooses which plans
--    customers can pick (sizing.offeredTerms; weekly and monthly when not set). EasyBase: 2% off the
--    food weekly, 5% monthly (unchanged), 12% quarterly from the sheet but switched off for now.
ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS subscriptions_term_check;
ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_term_check CHECK (term IN ('WEEK', 'MONTH', 'QUARTER'));
UPDATE products
   SET sizing = sizing || '{"weeklyDiscountPct": 2, "quarterlyDiscountPct": 12, "offeredTerms": ["WEEK", "MONTH"]}'::jsonb
 WHERE name = 'EasyBase Daily Fresh Home-Made Dog Food (With Rice)' AND sizing IS NOT NULL;

-- The menu's "from ₹…/day" is the cheapest day with rice.
UPDATE products p
   SET price = COALESCE((SELECT MIN((z->'options'->'GRAVY_RICE'->>'mealPrice')::int * COALESCE((p.sizing->>'mealsPerDay')::int, 2))
                           FROM jsonb_array_elements(p.sizing->'sizes') z), p.price)
 WHERE p.name = 'EasyBase Daily Fresh Home-Made Dog Food (With Rice)' AND p.sizing IS NOT NULL;

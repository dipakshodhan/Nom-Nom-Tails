-- EasyBase Frozen (Dipak, 2026-12-08), from the "EasyBase Frozen Master Sheet"
-- (19rrmSJe4_EjrouURqvCA9zVpMTaZduyjrK-i6Z4LXFM, tabs "Recipe & Pricing" and "Costs & Settings").
--
-- * Gravy only, no rice: the same gravy recipe, shares and water as EasyBase Daily Fresh, cooked
--   (1.15 x raw), portioned and frozen. Grams per meal = the frozen cooked gravy (Minis 206 g ...).
-- * 2 meals a day, no single-meal option. Price per meal = the sheet's "Price used" (₹51 ... ₹143).
-- * Delivered once a week (sizing.weeklyDelivery): a plan delivers 7 days of meals on the start date's
--   weekday, ₹20 delivery per weekly delivery, the monthly plan is 4 weeks (28 days, 56 meals).
--   Weekly 2% / monthly 5% off the food. E.g. The Minis: ₹720 a week, ₹2,793 a month (matches the sheet).
-- * No trial for now (plans only). Added switched off: add photos in admin, then switch it on.
INSERT INTO products (name, slug, description, price, image_url, is_active, sort_order, ingredients, allergens, benefits, seo, sizing)
SELECT
  'EasyBase Frozen Dog Food (Gravy Only)',
  'easybase-frozen',
  $$The same thick chicken gravy as EasyBase Daily Fresh, cooked in our Bengaluru kitchen, portioned for your furbaby and frozen. One delivery a week brings 14 meals. Add freshly cooked rice at home.

• Same gravy recipe as Daily Fresh: boneless chicken, chicken neck paste, pumpkin, carrot, small daily portions of chicken gizzard and liver, and organic turmeric
• 7 weight tiers for furbabies up to 40 kg, 2 meals a day
• Delivered once a week. The monthly plan is 4 weeks (56 meals)
• 5% of every order feeds community dogs in Bengaluru

Rice at home: mix cooked rice into each meal so the bowl matches a Daily Fresh meal. Cooked rice per meal: Minis 96 g, Tweeners 130 g, Classics 161 g, Sturdies 191 g, Chunkies 219 g, Jumbos 245 g, Titans 271 g (1 part uncooked rice makes about 3.2 parts cooked). Less active furbabies a quarter less, very active ones a quarter more.
Portions are a starting point. Check your furbaby's waist and ribs every 2 weeks.$$,
  10200,
  NULL,
  FALSE,
  1,
  ARRAY['Boneless chicken cubes', 'Chicken neck paste', 'Chopped pumpkin', 'Chopped carrot', 'Chicken gizzard', 'Chicken liver', 'Organic turmeric'],
  ARRAY['chicken'],
  $$Lean muscle: boneless chicken
Bone & joint support: pressure-cooked chicken neck paste
Steady vitamins & minerals: daily gizzard and liver
Calm tummies: pumpkin and carrot
A week in one delivery: measured frozen meals, 2 a day$$,
  '{"metaTitle": "EasyBase Frozen Dog Food, Bengaluru", "metaDescription": "Frozen home-cooked chicken gravy for dogs, portioned by weight and delivered once a week in Bengaluru. Add rice at home. 5% of every order feeds community dogs."}'::jsonb,
  '{
    "mealsPerDay": 2,
    "mealOptions": [2],
    "deliveryFeePerDay": 2000,
    "weeklyDelivery": true,
    "trial": false,
    "weeklyDiscountPct": 2,
    "monthlyDiscountPct": 5,
    "quarterlyDiscountPct": 0,
    "offeredTerms": ["WEEK", "MONTH"],
    "offeredStyles": ["GRAVY"],
    "sizes": [
      {"id": "up-to-10kg", "name": "The Minis",    "maxWeightKg": 10, "baseGrams": 275, "options": {"GRAVY": {"grams": 206, "mealPrice": 5100}}},
      {"id": "up-to-15kg", "name": "The Tweeners", "maxWeightKg": 15, "baseGrams": 370, "options": {"GRAVY": {"grams": 277, "mealPrice": 6800}}},
      {"id": "up-to-20kg", "name": "The Classics", "maxWeightKg": 20, "baseGrams": 460, "options": {"GRAVY": {"grams": 345, "mealPrice": 8500}}},
      {"id": "up-to-25kg", "name": "The Sturdies", "maxWeightKg": 25, "baseGrams": 545, "options": {"GRAVY": {"grams": 409, "mealPrice": 10000}}},
      {"id": "up-to-30kg", "name": "The Chunkies", "maxWeightKg": 30, "baseGrams": 625, "options": {"GRAVY": {"grams": 469, "mealPrice": 11500}}},
      {"id": "up-to-35kg", "name": "The Jumbos",   "maxWeightKg": 35, "baseGrams": 700, "options": {"GRAVY": {"grams": 525, "mealPrice": 12900}}},
      {"id": "up-to-40kg", "name": "The Titans",   "maxWeightKg": 40, "baseGrams": 775, "options": {"GRAVY": {"grams": 581, "mealPrice": 14300}}}
    ],
    "recipe": [
      {"ingredient": "Boneless chicken cubes", "percent": 24},
      {"ingredient": "Chicken neck paste",     "percent": 12},
      {"ingredient": "Chopped pumpkin",        "percent": 10},
      {"ingredient": "Chopped carrot",         "percent": 10},
      {"ingredient": "Chicken gizzard",        "percent": 7},
      {"ingredient": "Chicken liver",          "percent": 2},
      {"ingredient": "Organic turmeric",       "percent": 0.2}
    ],
    "waterMlPerKg": 250
  }'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM products WHERE name = 'EasyBase Frozen Dog Food (Gravy Only)' OR slug = 'easybase-frozen');

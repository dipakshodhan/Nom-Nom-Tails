-- EasyBase Veg Daily Fresh (Dipak, 2026-12-21), from the "EasyBase Veg Daily Fresh Master Sheet"
-- (1vVMHQNx7BXx_0y-GBzkVWZ55Q-T56ypetw8g5GTne0o, tabs "Website Listing" and "Recipe & Pricing").
--
-- * A BASE MEAL: no calcium, premix or vitamins added (Dipak's choice). The listing says to add
--   vet-advised calcium, vitamin B12 and vitamin D, and that it is not for puppies or pregnant/nursing dogs.
-- * Same rules as EasyBase Daily Fresh: sold with rice only, 1 or 2 meals a day, delivered daily,
--   ₹20 delivery per day on top of the food, trial day once, weekly 2% / monthly 5% off the food.
--   Price per meal = the sheet's proposed price (Minis ₹58 ... Titans ₹161), so a Minis trial day
--   with 1 meal is ₹78 and a monthly plan ₹2,253 (matches the sheet).
-- * Meal grams = the sheet's meal served (Minis 275 g ... Titans 775 g). The recipe is what the kitchen
--   weighs (sheet section 8): soya chunks and moong dal DRY (about a third of their cooked weight),
--   rice as cooked weight (the kitchen sheet turns it into raw rice at 3.2x and 1:2.3 water).
--   Gravy water: 450 ml per kg of raw gravy mix, the same as the chicken EasyBase (Dipak, 2026-12-21).
-- * Nutrition per 100 g as fed is the sheet's recipe-based estimate (replace with lab values later).
-- * Added switched off: the owner switches it on in admin. Photos ship with the website at
--   nomnomtails.in/dishes/easybase-veg/, so the website deploy goes before the API rebuild.
-- * "Feeds community dogs" follows EasyBase Daily Fresh, so veg orders count towards the dogs-fed meter too.
INSERT INTO products (name, slug, description, price, image_url, images, is_active, sort_order, ingredients, allergens,
                      nutrition, benefits, is_community_meal, seo, sizing)
SELECT
  'EasyBase Veg Daily Fresh Home-Made Dog Food (With Rice)',
  'easybase-veg',
  $$A wholesome veg base meal, cooked fresh every morning in our Bengaluru kitchen. Soya chunks, yellow moong dal and paneer lightly fried in ghee, with pumpkin and carrot in a thick dal gravy, folded into soft broken rice. No onion, garlic, salt or preservatives.

• A base meal, not a complete diet: no added calcium, vitamin B12 or vitamin D. Ask your vet which supplements to add.
• Not for growing puppies or pregnant or nursing furbabies.
• 7 weight tiers for furbabies up to 40 kg, 1 or 2 meals a day
• 5% of every order feeds community dogs in Bengaluru

How to serve: warm for 15–20 seconds, add your vet's calcium, B12 and vitamin D, stir and check it's warm, not hot.
Storage: refrigerate on arrival and use within 24–36 hours.
Portions are a starting point. Check your furbaby's waist and ribs every 2 weeks.$$,
  5800,
  'https://nomnomtails.in/dishes/easybase-veg/01-easybase-veg-daily-fresh-dog-food-with-rice-hero.webp',
  '[
    {"url": "https://nomnomtails.in/dishes/easybase-veg/01-easybase-veg-daily-fresh-dog-food-with-rice-hero.webp", "alt": "Bowl of EasyBase Veg dog food: paneer cubes, soya, golden moong dal gravy, carrot and pumpkin with rice"},
    {"url": "https://nomnomtails.in/dishes/easybase-veg/02-easybase-veg-ingredients.webp", "alt": "The 9 ingredients in EasyBase Veg: paneer in ghee, soya chunks, yellow moong dal, broken rice, pumpkin, carrot, sunflower oil and turmeric"},
    {"url": "https://nomnomtails.in/dishes/easybase-veg/03-easybase-veg-dal-gravy-rice.webp", "alt": "EasyBase Veg meal with pressure-cooked moong dal gravy folded into soft broken rice"},
    {"url": "https://nomnomtails.in/dishes/easybase-veg/04-easybase-veg-portion-sizes-by-dog-weight.webp", "alt": "Four dogs of increasing size showing EasyBase Veg portion tiers from Minis (up to 10 kg) to Titans (35 to 40 kg)"},
    {"url": "https://nomnomtails.in/dishes/easybase-veg/05-easybase-veg-benefits.webp", "alt": "Man serving EasyBase Veg to two dogs, with its benefits: plant and dairy protein, gentle on tummies, steady energy, a simple base meal"},
    {"url": "https://nomnomtails.in/dishes/easybase-veg/06-easybase-veg-how-to-serve.webp", "alt": "How to serve EasyBase Veg: warm for 15 to 20 seconds, add your vet''s calcium, B12 and vitamin D, stir and serve warm"}
  ]'::jsonb,
  FALSE,
  2,
  ARRAY['Cooked broken rice (22.2%)', 'Soya chunks (19.3%)', 'Chopped pumpkin (16.7%)', 'Chopped carrot (16.7%)',
        'Yellow moong dal (13.5%)', 'Paneer (10%)', 'Sunflower oil (0.9%)', 'Ghee (0.4%)', 'Organic turmeric (0.2%)'],
  ARRAY['dairy', 'soy', 'rice'],
  '{"kcalPer100g": 115, "proteinPct": 6.9, "fatPct": 3.7, "fibrePct": 1.9, "moisturePct": 74.5}'::jsonb,
  $$Plant and dairy protein: soya chunks, moong dal and paneer
Calm tummies & firm stools: pumpkin and carrot
Steady energy: soft cooked broken rice
A simple base meal: add calcium, vitamin B12 and vitamin D as your vet advises$$,
  COALESCE((SELECT is_community_meal FROM products WHERE slug = 'easybase'), FALSE),
  '{"metaTitle": "EasyBase Veg Fresh Dog Food with Rice, Bengaluru", "metaDescription": "Freshly cooked vegetarian dog food with paneer, soya, moong dal, veggies and rice, delivered daily across Bengaluru. No preservatives. 5% feeds community dogs."}'::jsonb,
  '{
    "mealsPerDay": 2,
    "mealOptions": [1, 2],
    "deliveryFeePerDay": 2000,
    "trial": true,
    "weeklyDiscountPct": 2,
    "monthlyDiscountPct": 5,
    "quarterlyDiscountPct": 0,
    "offeredTerms": ["WEEK", "MONTH"],
    "offeredStyles": ["GRAVY_RICE"],
    "sizes": [
      {"id": "up-to-10kg", "name": "The Minis",    "maxWeightKg": 10, "baseGrams": 275, "options": {"GRAVY_RICE": {"grams": 275, "mealPrice": 5800}}},
      {"id": "up-to-15kg", "name": "The Tweeners", "maxWeightKg": 15, "baseGrams": 370, "options": {"GRAVY_RICE": {"grams": 370, "mealPrice": 7700}}},
      {"id": "up-to-20kg", "name": "The Classics", "maxWeightKg": 20, "baseGrams": 460, "options": {"GRAVY_RICE": {"grams": 460, "mealPrice": 9600}}},
      {"id": "up-to-25kg", "name": "The Sturdies", "maxWeightKg": 25, "baseGrams": 545, "options": {"GRAVY_RICE": {"grams": 545, "mealPrice": 11400}}},
      {"id": "up-to-30kg", "name": "The Chunkies", "maxWeightKg": 30, "baseGrams": 625, "options": {"GRAVY_RICE": {"grams": 625, "mealPrice": 13000}}},
      {"id": "up-to-35kg", "name": "The Jumbos",   "maxWeightKg": 35, "baseGrams": 700, "options": {"GRAVY_RICE": {"grams": 700, "mealPrice": 14600}}},
      {"id": "up-to-40kg", "name": "The Titans",   "maxWeightKg": 40, "baseGrams": 775, "options": {"GRAVY_RICE": {"grams": 775, "mealPrice": 16100}}}
    ],
    "recipe": [
      {"ingredient": "Cooked broken rice",       "percent": 22.23, "onlyStyle": "GRAVY_RICE"},
      {"ingredient": "Paneer",                   "percent": 10},
      {"ingredient": "Soya chunks (dry)",        "percent": 6.45},
      {"ingredient": "Yellow moong dal (dry)",   "percent": 4.51},
      {"ingredient": "Chopped pumpkin",          "percent": 16.67},
      {"ingredient": "Chopped carrot",           "percent": 16.67},
      {"ingredient": "Sunflower oil",            "percent": 0.89},
      {"ingredient": "Ghee",                     "percent": 0.44},
      {"ingredient": "Organic turmeric",         "percent": 0.22}
    ],
    "waterMlPerKg": 450,
    "riceCookedYield": 3.2,
    "riceWaterMlPerKg": 2300
  }'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM products WHERE slug = 'easybase-veg');

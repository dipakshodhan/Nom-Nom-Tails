-- Dishes portioned and priced by the dog's weight (EasyBase Daily Fresh Dog Food first).
--
-- 1. products.sizing (NULL = a normal dish with one price). For a sized dish it holds, as JSON:
--      mealsPerDay, deliveryFeePerDay (paise), trial (one trial day per customer allowed),
--      weeklyDiscountPct, monthlyDiscountPct (off the food, not the delivery),
--      sizes: [{ id, name, maxWeightKg, baseGrams, options: { GRAVY: { grams, mealPrice }, GRAVY_RICE: {...} } }]
--      recipe: [{ ingredient, percent, onlyStyle }]  -- percent of baseGrams, the same for every size
--    products.price is kept as the cheapest day's food, for "from ₹…" on the menu.
ALTER TABLE products ADD COLUMN IF NOT EXISTS sizing JSONB;

-- 2. The size a cart line, order line or subscription is for. Order lines and subscriptions keep a
--    full copy (size, style, grams, price), so later price changes never alter them.
ALTER TABLE cart_items ADD COLUMN IF NOT EXISTS portion JSONB;
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS portion JSONB;
CREATE INDEX IF NOT EXISTS order_items_trial_idx ON order_items (product_id) WHERE (portion->>'trial')::boolean;

-- 3. Delivery charge on an order (sized dishes charge it per delivery day).
ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_fee INTEGER NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0);

-- 4. Weekly / monthly subscriptions to one sized dish, delivered every day. They have no meal plan,
--    so meal_plan_id becomes optional and plan_name holds what the customer sees
--    ("EasyBase Daily Fresh Dog Food · The Classics · Gravy + rice").
ALTER TABLE subscriptions ALTER COLUMN meal_plan_id DROP NOT NULL;
ALTER TABLE subscriptions
  ADD COLUMN IF NOT EXISTS product_id TEXT REFERENCES products(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS plan_name  TEXT,
  ADD COLUMN IF NOT EXISTS term       TEXT CHECK (term IN ('WEEK', 'MONTH')),
  ADD COLUMN IF NOT EXISTS portion    JSONB;
ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS subscriptions_plan_or_dish;
ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_plan_or_dish CHECK (meal_plan_id IS NOT NULL OR product_id IS NOT NULL);
-- DAILY = every day (sized dishes); the weekdays stay for meal plans.
ALTER TABLE subscriptions DROP CONSTRAINT IF EXISTS subscriptions_delivery_day_check;
ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_delivery_day_check
  CHECK (delivery_day IN ('MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY','DAILY'));
CREATE INDEX IF NOT EXISTS subscriptions_product_idx ON subscriptions (product_id) WHERE product_id IS NOT NULL;

-- 5. EasyBase Daily Fresh Dog Food, from the recipe and pricing sheet (Option A = gravy only,
--    Option B = gravy + rice). Added hidden: add a photo in the admin, then switch it on.
INSERT INTO products (name, description, price, image_url, is_active, sort_order, ingredients, allergens, nutrition, benefits, sizing)
SELECT
  'EasyBase Daily Fresh Dog Food',
  'Fresh chicken gravy with organ meat, pumpkin and carrot, cooked every morning. Portioned for your dog''s weight: pick their size and we send two meals a day.',
  10806,
  NULL,
  FALSE,
  0,
  ARRAY['Boneless chicken', 'Chicken neck paste', 'Chicken gizzard', 'Chicken liver', 'Pumpkin', 'Carrot', 'Rice (gravy + rice only)'],
  ARRAY['chicken', 'rice'],
  '{"kcalPer100g": 115}'::jsonb,
  'Lean chicken and a little organ meat for protein, iron and vitamin A. Pumpkin and carrot add fibre for steady digestion. Two measured meals a day, so feeding stays consistent.',
  '{
    "mealsPerDay": 2,
    "deliveryFeePerDay": 1000,
    "trial": true,
    "weeklyDiscountPct": 0,
    "monthlyDiscountPct": 5,
    "sizes": [
      {"id": "up-to-10kg", "name": "The Minis",     "maxWeightKg": 10, "baseGrams": 275, "options": {"GRAVY": {"grams": 205.6, "mealPrice": 5403},  "GRAVY_RICE": {"grams": 301.85, "mealPrice": 5691}}},
      {"id": "up-to-15kg", "name": "The Tweeners",  "maxWeightKg": 15, "baseGrams": 370, "options": {"GRAVY": {"grams": 276.6, "mealPrice": 7269},  "GRAVY_RICE": {"grams": 406.1,  "mealPrice": 7657}}},
      {"id": "up-to-20kg", "name": "The Classics",  "maxWeightKg": 20, "baseGrams": 460, "options": {"GRAVY": {"grams": 343.9, "mealPrice": 9037},  "GRAVY_RICE": {"grams": 504.9,  "mealPrice": 9519}}},
      {"id": "up-to-25kg", "name": "The Sturdies",  "maxWeightKg": 25, "baseGrams": 545, "options": {"GRAVY": {"grams": 407.4, "mealPrice": 10708}, "GRAVY_RICE": {"grams": 598.15, "mealPrice": 11279}}},
      {"id": "up-to-30kg", "name": "The Chunkies",  "maxWeightKg": 30, "baseGrams": 625, "options": {"GRAVY": {"grams": 467.2, "mealPrice": 12280}, "GRAVY_RICE": {"grams": 685.95, "mealPrice": 12935}}},
      {"id": "up-to-35kg", "name": "The Jumbos",    "maxWeightKg": 35, "baseGrams": 700, "options": {"GRAVY": {"grams": 523.3, "mealPrice": 13753}, "GRAVY_RICE": {"grams": 768.3,  "mealPrice": 14486}}},
      {"id": "up-to-40kg", "name": "The Titans",    "maxWeightKg": 40, "baseGrams": 775, "options": {"GRAVY": {"grams": 579.3, "mealPrice": 15227}, "GRAVY_RICE": {"grams": 850.55, "mealPrice": 16038}}}
    ],
    "recipe": [
      {"ingredient": "Boneless chicken cubes", "percent": 24},
      {"ingredient": "Chicken gizzard",        "percent": 7},
      {"ingredient": "Chicken liver",          "percent": 2},
      {"ingredient": "Chicken neck paste",     "percent": 12},
      {"ingredient": "Chopped pumpkin",        "percent": 10},
      {"ingredient": "Chopped carrot",         "percent": 10},
      {"ingredient": "Cooked broken rice",     "percent": 35, "onlyStyle": "GRAVY_RICE"}
    ]
  }'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM products WHERE name = 'EasyBase Daily Fresh Dog Food');

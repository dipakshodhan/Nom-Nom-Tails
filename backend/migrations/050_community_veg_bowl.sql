-- Community food: Veg Bowl (rice, dal, vegetables, ghee), cooked on its own in the 5 litre cooker.
-- batch_kg set = the item is cooked separately, in batches of up to that many kg, and stays out of the shared vessels.
ALTER TABLE cf_items ADD COLUMN IF NOT EXISTS batch_kg NUMERIC(10, 3) CHECK (batch_kg > 0);
ALTER TABLE cf_items ADD COLUMN IF NOT EXISTS cook_note TEXT NOT NULL DEFAULT '';

-- The first four are already there unless renamed in the admin: listed so the recipe never loses a line.
INSERT INTO cf_ingredients (name, unit, cost_paise, buy_days, track_stock, sort) VALUES
  ('Water', 'L', 0, 0, FALSE, 1),
  ('Broken rice', 'kg', 3800, 5, TRUE, 6),
  ('Ration rice', 'kg', 2500, 5, TRUE, 7),
  ('Turmeric powder', 'tbsp', 300, 5, TRUE, 8),
  ('Masoor dal', 'kg', 12000, 5, TRUE, 20),
  ('Pumpkin', 'kg', 8000, 2, TRUE, 21),
  ('Carrot', 'kg', 8000, 2, TRUE, 22),
  ('Ghee', 'kg', 75000, 5, TRUE, 23)
ON CONFLICT DO NOTHING;

INSERT INTO cf_items (code, name, short_name, chicken_note, base_kg, price_paise, sort, batch_kg, cook_note) VALUES
  ('VEG', 'Veg Bowl', 'Veg', 'No chicken', 3, 6250, 5, 3,
   E'1. Cooker: add both rices, dal, turmeric and one third of the ghee.\n2. Keep 1 cup of the water aside. Pour the rest into the cooker. Never fill above half.\n3. Medium flame, 3 whistles. Switch off and wait 15 to 20 minutes.\n4. Small pan: cook the pumpkin and carrot in the 1 cup of water until soft.\n5. Mix both together and add the rest of the ghee.')
ON CONFLICT (code) DO NOTHING;

-- One 3 kg batch, from the Veg Bowl tab of the master sheet.
INSERT INTO cf_recipe_lines (item_id, ingredient_id, qty)
SELECT i.id, g.id, v.qty
FROM (VALUES
  ('Broken rice', 0.17), ('Ration rice', 0.39), ('Masoor dal', 0.28), ('Water', 1.95),
  ('Pumpkin', 0.23), ('Carrot', 0.15), ('Ghee', 0.027), ('Turmeric powder', 0.167)
) AS v(ingredient, qty)
JOIN cf_items i ON i.code = 'VEG'
JOIN cf_ingredients g ON lower(g.name) = lower(v.ingredient)
ON CONFLICT DO NOTHING;

-- Veg Bowl: lower-cost recipe (some dal replaced by soya, fewer vegetables, mostly sunflower oil) at Rs 46/kg.
INSERT INTO cf_ingredients (name, unit, cost_paise, buy_days, track_stock, sort) VALUES
  ('Soya chunks', 'kg', 14000, 5, TRUE, 24),
  ('Sunflower oil', 'kg', 20000, 5, TRUE, 25)
ON CONFLICT DO NOTHING;

UPDATE cf_items SET price_paise = 4600,
  cook_note = E'1. Cooker: add both rices, dal, turmeric and 2 tsp of the oil.\n2. Keep 1½ cups (375 ml) of the water aside. Pour the rest into the cooker. Never fill above half.\n3. Medium flame, 3 whistles. Switch off and wait 15 to 20 minutes.\n4. Small pan: break the soya chunks small. Cook soya, pumpkin and carrot in the 1½ cups of water until soft.\n5. Mix both together. Add 1 tsp ghee and the other 3 tsp oil.'
WHERE code = 'VEG';

-- One 3 kg batch, from the Veg Bowl tab of the master sheet.
INSERT INTO cf_recipe_lines (item_id, ingredient_id, qty)
SELECT i.id, g.id, v.qty
FROM (VALUES
  ('Broken rice', 0.185), ('Ration rice', 0.433), ('Masoor dal', 0.18), ('Soya chunks', 0.05), ('Water', 2.075),
  ('Pumpkin', 0.14), ('Carrot', 0.05), ('Ghee', 0.0045), ('Sunflower oil', 0.0225), ('Turmeric powder', 0.167)
) AS v(ingredient, qty)
JOIN cf_items i ON i.code = 'VEG'
JOIN cf_ingredients g ON lower(g.name) = lower(v.ingredient)
ON CONFLICT (item_id, ingredient_id) DO UPDATE SET qty = EXCLUDED.qty;

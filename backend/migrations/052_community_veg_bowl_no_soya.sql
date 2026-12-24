-- Veg Bowl: only rice, dal, vegetables, ghee and turmeric (no soya, no oil). Price stays Rs 46/kg.
DELETE FROM cf_recipe_lines
WHERE item_id = (SELECT id FROM cf_items WHERE code = 'VEG')
  AND ingredient_id IN (SELECT id FROM cf_ingredients WHERE lower(name) IN ('soya chunks', 'sunflower oil'));

-- Added by 051 for Veg Bowl only; keep them if they are used anywhere else.
DELETE FROM cf_ingredients g
WHERE lower(name) IN ('soya chunks', 'sunflower oil')
  AND NOT EXISTS (SELECT 1 FROM cf_recipe_lines WHERE ingredient_id = g.id)
  AND NOT EXISTS (SELECT 1 FROM cf_purchases WHERE ingredient_id = g.id)
  AND NOT EXISTS (SELECT 1 FROM cf_stock_counts WHERE ingredient_id = g.id);

UPDATE cf_items SET
  cook_note = E'1. Cooker: add both rices, dal, turmeric and 1 tsp of the ghee.\n2. Keep 1½ cups (375 ml) of the water aside. Pour the rest into the cooker. Never fill above half.\n3. Medium flame, 3 whistles. Switch off and wait 15 to 20 minutes.\n4. Small pan: cook pumpkin and carrot in the 1½ cups of water until soft.\n5. Mix both together. Add the other 1 tsp ghee.'
WHERE code = 'VEG';

-- One 3 kg batch, from the Veg Bowl tab of the master sheet.
UPDATE cf_recipe_lines l SET qty = v.qty
FROM (VALUES ('broken rice', 0.18), ('ration rice', 0.42), ('masoor dal', 0.25), ('ghee', 0.009)) AS v(ingredient, qty)
JOIN cf_ingredients g ON lower(g.name) = v.ingredient
WHERE l.ingredient_id = g.id AND l.item_id = (SELECT id FROM cf_items WHERE code = 'VEG');

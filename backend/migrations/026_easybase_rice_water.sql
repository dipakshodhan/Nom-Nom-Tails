-- Raw rice and its cooking water on the kitchen sheet. The recipe has rice as cooked weight
-- ("Cooked broken rice", 35% of the base). The recipe sheet now says 1 kg of raw rice makes about 3.2 kg (pressure cooker, 3.2-3.25x;
-- the lower end, so bags never come up short), and Dipak cooks it rice to water 1:2.3 (2026-12-08). So the kitchen sheet shows raw rice
-- = cooked / 3.2 and water = raw x 2.3. Only set when the owner hasn't set values already.
UPDATE products p
   SET sizing = p.sizing || '{"riceCookedYield": 3.2, "riceWaterMlPerKg": 2300}'::jsonb,
       updated_at = now()
 WHERE p.name ILIKE 'EasyBase%'
   AND p.sizing IS NOT NULL
   AND NOT (p.sizing ? 'riceCookedYield');

-- Water for the EasyBase gravy on the kitchen sheet. The recipe sheet ("Recipe & Pricing", section 2)
-- adds 250 ml of water per 1 kg of raw gravy mix (rice not counted), so the gravy cooks to about
-- 1.15 x its raw weight. sizing.waterMlPerKg holds that; the kitchen sheet works out the millilitres
-- per bag from the gravy lines of the recipe. Only set when the owner hasn't set a value already.
UPDATE products p
   SET sizing = p.sizing || '{"waterMlPerKg": 250}'::jsonb,
       updated_at = now()
 WHERE p.name ILIKE 'EasyBase%'
   AND p.sizing IS NOT NULL
   AND NOT (p.sizing ? 'waterMlPerKg');

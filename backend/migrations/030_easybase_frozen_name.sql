-- New name for EasyBase Frozen (Dipak, 2026-12-09): "EasyBase Frozen Home Made Dog Food (Gravy Only)".
-- The address (slug easybase-frozen) stays, so shared links keep working. Orders and plans already
-- made keep the name they were bought under. Only renames if the owner hasn't renamed it in admin.
UPDATE products
   SET name = 'EasyBase Frozen Home Made Dog Food (Gravy Only)',
       updated_at = now()
 WHERE slug = 'easybase-frozen'
   AND name = 'EasyBase Frozen Dog Food (Gravy Only)';

-- Google title to match, only if it is still the one migration 027 wrote.
UPDATE products
   SET seo = seo || '{"metaTitle": "EasyBase Frozen Home Made Dog Food, Bengaluru"}'::jsonb
 WHERE slug = 'easybase-frozen'
   AND seo->>'metaTitle' = 'EasyBase Frozen Dog Food, Bengaluru';

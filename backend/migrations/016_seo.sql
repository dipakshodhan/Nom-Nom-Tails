-- Search and sharing: a readable web address per dish and the owner's SEO text.
--
-- 1. products.slug: the dish's address on the website, nomnomtails.in/dish/<slug>. Old links with
--    the dish id keep working (the page and the API accept either). Filled from the dish name now;
--    a second dish with the same name gets the start of its id added.
-- 2. products.seo: what Google and link previews show for the dish, set in admin under
--    Dishes > SEO & sharing: { metaTitle, metaDescription, keywords, shareImage, shareImageAlt, noindex }.
--    Empty values fall back to the dish name, description and first photo.
-- 3. settings 'seo': site-wide titles, descriptions, default share image, business details for
--    Google (LocalBusiness) and search console verification codes. Edited on the SEO & sharing page.
ALTER TABLE products ADD COLUMN IF NOT EXISTS slug TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS seo JSONB;

WITH base AS (
  SELECT id, created_at,
         COALESCE(NULLIF(trim(BOTH '-' FROM left(regexp_replace(lower(name), '[^a-z0-9]+', '-', 'g'), 70)), ''), 'dish') AS s
    FROM products
   WHERE slug IS NULL
), ranked AS (
  SELECT id, s, row_number() OVER (PARTITION BY s ORDER BY created_at, id) AS n FROM base
)
UPDATE products p
   SET slug = CASE WHEN r.n = 1 AND NOT EXISTS (SELECT 1 FROM products o WHERE o.slug = r.s)
                   THEN r.s ELSE r.s || '-' || left(replace(p.id, '-', ''), 6) END
  FROM ranked r
 WHERE r.id = p.id;

-- EasyBase gets the short address nomnomtails.in/dish/easybase.
UPDATE products SET slug = 'easybase'
 WHERE id = (SELECT id FROM products WHERE name ILIKE 'EasyBase%' ORDER BY created_at LIMIT 1)
   AND NOT EXISTS (SELECT 1 FROM products WHERE slug = 'easybase');

CREATE UNIQUE INDEX IF NOT EXISTS products_slug_key ON products (slug);

INSERT INTO settings (key, value) VALUES ('seo', '{}'::jsonb) ON CONFLICT (key) DO NOTHING;

-- Contact email (Dipak, 2026-12-09): hello@nomnomtails.in on the Contact page, policies and invoices.
-- Only changes it if the owner hasn't already set another address in admin Invoice settings.
UPDATE settings
   SET value = jsonb_set(value, '{email}', '"hello@nomnomtails.in"')
 WHERE key = 'invoice'
   AND coalesce(value->>'email', '') IN ('', 'nomnomtails@gmail.com');

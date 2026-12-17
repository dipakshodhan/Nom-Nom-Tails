-- Manager role (Dipak, 2026-12-17): a staff login that runs purchasing, stock, the kitchen and community
-- food planning, without orders or money pages. Checked in the API (adminGate, MANAGER_ROUTES).
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_staff_access_check;
ALTER TABLE users ADD CONSTRAINT users_staff_access_check
  CHECK (staff_access <@ ARRAY['orders', 'kitchen', 'delivery', 'cf_production', 'cf_packing', 'cf_delivery', 'manager']::text[]);

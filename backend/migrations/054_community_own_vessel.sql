-- Community food (Dipak 2026-12-26): Basic cooks in a vessel of its own; Classic, Extra and 2 X Extra share the others.
ALTER TABLE cf_items ADD COLUMN IF NOT EXISTS own_vessel BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE cf_items SET own_vessel = TRUE WHERE code = 'BASIC';

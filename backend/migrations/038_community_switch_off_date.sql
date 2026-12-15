-- Community dog food: remember the day a feeding spot or bill was switched off. Before this, only
-- "today onwards" was zeroed, so each day the spot stayed off slipped back into the bill once it
-- was in the past. Spots and bills that are off right now start counting as off from today (IST).
ALTER TABLE cf_spots ADD COLUMN IF NOT EXISTS off_from DATE;
ALTER TABLE cf_accounts ADD COLUMN IF NOT EXISTS off_from DATE;
UPDATE cf_spots SET off_from = (now() AT TIME ZONE 'Asia/Kolkata')::date WHERE NOT is_active AND off_from IS NULL;
UPDATE cf_accounts SET off_from = (now() AT TIME ZONE 'Asia/Kolkata')::date WHERE NOT is_active AND off_from IS NULL;

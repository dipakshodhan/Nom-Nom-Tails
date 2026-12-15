-- Community food: remember when the owner chose the runner for a drop on a day, so that
-- choosing "No runner" sticks instead of falling back to the route's usual runner.
ALTER TABLE cf_deliveries ADD COLUMN IF NOT EXISTS runner_set BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE cf_deliveries SET runner_set = TRUE WHERE runner_id IS NOT NULL;

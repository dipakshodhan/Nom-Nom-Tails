-- Plans the owner paused or resumed in the admin app didn't get (or lose) their pause dates, so paused plans were
-- still cooked and resumed ones stayed off the kitchen list. Put the plans that are in that state right.
UPDATE subscriptions SET paused_from = (now() AT TIME ZONE 'Asia/Kolkata')::date + 1 WHERE status = 'PAUSED' AND paused_from IS NULL;
UPDATE subscriptions SET paused_from = NULL, paused_until = NULL WHERE status = 'ACTIVE' AND paused_from IS NOT NULL;

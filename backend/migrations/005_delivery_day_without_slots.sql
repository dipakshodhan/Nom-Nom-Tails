-- Delivery time slots are switched off: orders need only a date, and subscriptions store the
-- weekday they deliver on. The time_slots table and its rows are kept untouched (no data lost),
-- and old orders/subscriptions keep their time_slot_id and slot_label.
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS delivery_day TEXT
  CHECK (delivery_day IN ('MONDAY','TUESDAY','WEDNESDAY','THURSDAY','FRIDAY','SATURDAY','SUNDAY'));

-- Fill the weekday for existing subscriptions from the slot they were created with.
UPDATE subscriptions s SET delivery_day = t.day
  FROM time_slots t WHERE s.time_slot_id = t.id AND s.delivery_day IS NULL;

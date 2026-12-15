-- Runner live location (Dipak, 2026-12-15): delivery staff can share where they are while the
-- delivery screen is open, so the owner can tell a customer where their delivery is.
-- staff_live: the latest spot per runner and whether they are sharing now.
-- staff_track: today's points and ticked drops, for the owner's map. Kept for 7 days only.
CREATE TABLE IF NOT EXISTS staff_live (
  user_id     TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  sharing     BOOLEAN NOT NULL DEFAULT FALSE,
  lat         DOUBLE PRECISION,
  lng         DOUBLE PRECISION,
  accuracy_m  INTEGER,
  at          TIMESTAMPTZ,
  changed_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS staff_track (
  id          BIGSERIAL PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  lat         DOUBLE PRECISION,
  lng         DOUBLE PRECISION,
  drop_name   TEXT
);
CREATE INDEX IF NOT EXISTS staff_track_user_at_idx ON staff_track (user_id, at);
CREATE INDEX IF NOT EXISTS staff_track_at_idx ON staff_track (at);

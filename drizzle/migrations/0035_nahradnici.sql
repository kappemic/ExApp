-- Waiting list of a full trip. Idempotent and additive.
-- A separate table on purpose: taken seats are counted as all rows of participants.
-- clock_timestamp(): the order is the moment of joining, not the start of the transaction.

CREATE TABLE IF NOT EXISTS nahradnici (
  expedition_id text NOT NULL REFERENCES expeditions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (expedition_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_nahradnici_poradi ON nahradnici (expedition_id, created_at);
CREATE INDEX IF NOT EXISTS idx_nahradnici_user ON nahradnici (user_id);

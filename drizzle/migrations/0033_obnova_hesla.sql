-- One-time codes for a forgotten password. Idempotent and additive.
-- One row per member: a new code replaces the previous one.
-- The code itself is never stored, only its bcrypt hash.

CREATE TABLE IF NOT EXISTS obnova_hesla (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  kod_hash text NOT NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  CONSTRAINT obnova_hesla_platnost_check CHECK (expires_at > created_at)
);

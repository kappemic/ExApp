-- Day-before trip reminders: one row per trip, holding the date it was sent for.
-- Idempotent, additive, no data rewrite.

CREATE TABLE IF NOT EXISTS vypravy_pripominky (
  expedition_id text PRIMARY KEY REFERENCES expeditions(id) ON DELETE CASCADE,
  datum date NOT NULL,
  odeslano_at timestamptz NOT NULL DEFAULT now()
);

-- Message a member leaves for the trip organiser when signing up. Idempotent and additive.
-- Kept apart from participants, so reading the participant list can never leak it.

CREATE TABLE IF NOT EXISTS vzkazy_prihlasek (
  participant_id uuid PRIMARY KEY REFERENCES participants(id) ON DELETE CASCADE,
  text text NOT NULL,
  CONSTRAINT vzkazy_prihlasek_text_check CHECK (char_length(text) BETWEEN 1 AND 300)
);

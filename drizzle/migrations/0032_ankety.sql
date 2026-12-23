-- Polls in chat messages. Idempotent and additive.
-- The question is the text of the message, so message tables do not change.

CREATE TABLE IF NOT EXISTS ankety (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  druh text NOT NULL CHECK (druh IN ('zprava', 'soukroma', 'skupina')),
  zprava_id uuid NOT NULL,
  moznosti text[] NOT NULL CHECK (cardinality(moznosti) BETWEEN 2 AND 10),
  vic_odpovedi boolean NOT NULL DEFAULT false,
  konec timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ankety_druh_zprava_key UNIQUE (druh, zprava_id)
);

CREATE TABLE IF NOT EXISTS anketa_hlasy (
  anketa_id uuid NOT NULL REFERENCES ankety(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  moznost integer NOT NULL CHECK (moznost >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (anketa_id, user_id, moznost)
);

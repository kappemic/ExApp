-- What each member does not want to be notified about. Idempotent and additive.
-- A row means "off", so everybody without rows keeps getting everything.

CREATE TABLE IF NOT EXISTS oznameni_vypnuta (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  druh text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, druh),
  CONSTRAINT oznameni_vypnuta_druh_check
    CHECK (druh IN ('noveVypravy', 'zmenyVyprav', 'schuzky', 'zminky', 'soukrome', 'prihlasky'))
);
CREATE TABLE IF NOT EXISTS konverzace_ztlumene (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  conversation_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, conversation_key)
);

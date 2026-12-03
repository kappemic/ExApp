-- Message actions: reply quote, edit mark, and "delete for me".
-- Idempotent and additive. Deleted-for-everyone stays the existing smazano_at.

ALTER TABLE zpravy ADD COLUMN IF NOT EXISTS odpoved_na_id uuid REFERENCES zpravy(id) ON DELETE SET NULL;
ALTER TABLE zpravy ADD COLUMN IF NOT EXISTS upraveno_at timestamptz;
ALTER TABLE soukrome_zpravy ADD COLUMN IF NOT EXISTS odpoved_na_id uuid REFERENCES soukrome_zpravy(id) ON DELETE SET NULL;
ALTER TABLE soukrome_zpravy ADD COLUMN IF NOT EXISTS upraveno_at timestamptz;
ALTER TABLE skupina_zpravy ADD COLUMN IF NOT EXISTS odpoved_na_id uuid REFERENCES skupina_zpravy(id) ON DELETE SET NULL;
ALTER TABLE skupina_zpravy ADD COLUMN IF NOT EXISTS upraveno_at timestamptz;

CREATE TABLE IF NOT EXISTS skryte_zpravy (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  druh text NOT NULL CHECK (druh IN ('zprava', 'soukroma', 'skupina')),
  zprava_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, druh, zprava_id)
);

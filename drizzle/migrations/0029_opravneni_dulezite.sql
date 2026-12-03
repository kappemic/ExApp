-- Messages from the chat channel Důležité can go to Discord too.
ALTER TABLE discord_nastaveni ADD COLUMN IF NOT EXISTS dulezite boolean NOT NULL DEFAULT true;

-- Who sees and does what (set by the main admin). One row (id = 1).
-- `data` holds only the changed items. Missing keys mean the default.
CREATE TABLE IF NOT EXISTS opravneni_nastaveni (
  id smallint PRIMARY KEY DEFAULT 1,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE opravneni_nastaveni DROP CONSTRAINT IF EXISTS opravneni_nastaveni_jeden_radek;
ALTER TABLE opravneni_nastaveni ADD CONSTRAINT opravneni_nastaveni_jeden_radek CHECK (id = 1);

INSERT INTO opravneni_nastaveni (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

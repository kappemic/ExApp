-- Which messages the server sends to the club Discord channel.
-- One row (id = 1). A missing row or table means everything is on.
CREATE TABLE IF NOT EXISTS discord_nastaveni (
  id smallint PRIMARY KEY DEFAULT 1,
  nova_vyprava boolean NOT NULL DEFAULT true,
  zmena_vypravy boolean NOT NULL DEFAULT true,
  zrusena_vyprava boolean NOT NULL DEFAULT true,
  oznameni boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE discord_nastaveni DROP CONSTRAINT IF EXISTS discord_nastaveni_jeden_radek;
ALTER TABLE discord_nastaveni ADD CONSTRAINT discord_nastaveni_jeden_radek CHECK (id = 1);

INSERT INTO discord_nastaveni (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

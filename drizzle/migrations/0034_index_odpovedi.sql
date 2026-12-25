-- Indexes for the reply quote (odpoved_na_id, migration 0031). Idempotent and additive.
-- ON DELETE SET NULL looks for replies to every deleted message. Without an index
-- each lookup reads the whole table, so deleting a trip or a group with a long
-- thread takes tens of seconds. Partial: most messages are not replies.

CREATE INDEX IF NOT EXISTS idx_zpravy_odpoved_na
  ON zpravy (odpoved_na_id) WHERE odpoved_na_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_soukrome_zpravy_odpoved_na
  ON soukrome_zpravy (odpoved_na_id) WHERE odpoved_na_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_skupina_zpravy_odpoved_na
  ON skupina_zpravy (odpoved_na_id) WHERE odpoved_na_id IS NOT NULL;

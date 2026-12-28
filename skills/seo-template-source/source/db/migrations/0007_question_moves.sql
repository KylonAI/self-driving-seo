-- A move can now propose buyer questions to track (for example from the person's own customer calls).
-- Approving it adds exactly the questions shown on the move.

ALTER TABLE seo_moves DROP CONSTRAINT IF EXISTS seo_moves_kind_check;
ALTER TABLE seo_moves ADD CONSTRAINT seo_moves_kind_check CHECK (kind IN ('page','listing','fix','question','other'));

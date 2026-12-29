-- A move can carry the exact text to paste and where it goes, so the first fix is ready before any setup.
ALTER TABLE seo_moves ADD COLUMN paste_text TEXT NULL;
ALTER TABLE seo_moves ADD COLUMN paste_where VARCHAR(500) NULL;

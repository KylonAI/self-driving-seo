-- Team sites: more than one language, an owner and lane on every move, a limit on how many moves
-- wait for a person, publishing through a Kylon App draft, and a competitor screen so listing
-- moves never pitch a rival.

ALTER TABLE seo_sites ADD COLUMN locales JSONB NOT NULL DEFAULT '["en"]'::jsonb;
ALTER TABLE seo_sites ADD COLUMN max_waiting INTEGER NOT NULL DEFAULT 3 CHECK (max_waiting BETWEEN 1 AND 50);
ALTER TABLE seo_sites ADD COLUMN publish_target VARCHAR(255) NULL;
ALTER TABLE seo_sites ADD COLUMN category TEXT NULL;

ALTER TABLE seo_questions ADD COLUMN locale VARCHAR(16) NOT NULL DEFAULT 'en';

ALTER TABLE seo_moves ADD COLUMN locale VARCHAR(16) NULL;
ALTER TABLE seo_moves ADD COLUMN owner VARCHAR(128) NULL;
ALTER TABLE seo_moves ADD COLUMN lane VARCHAR(64) NULL;
ALTER TABLE seo_moves ADD COLUMN target_domain VARCHAR(255) NULL;
CREATE INDEX seo_moves_site_owner ON seo_moves (site_id, owner, stage);

ALTER TABLE seo_competitors ADD COLUMN relation VARCHAR(16) NOT NULL DEFAULT 'unknown' CHECK (relation IN ('rival', 'source', 'unknown'));
ALTER TABLE seo_competitors ADD COLUMN relation_by VARCHAR(16) NULL;

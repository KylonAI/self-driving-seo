-- Optional automatic publishing for fixes that change no wording, their 7-day watch, and what
-- recently changed on the site, so work isn't proposed on a page as it was before a change.

ALTER TABLE seo_sites ADD COLUMN auto_publish_fixes BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE seo_sites ADD COLUMN auto_publish_by VARCHAR(255) NULL;
ALTER TABLE seo_sites ADD COLUMN auto_publish_at TIMESTAMPTZ NULL;
ALTER TABLE seo_sites ADD COLUMN changes_checked_at TIMESTAMPTZ NULL;
ALTER TABLE seo_sites ADD COLUMN changes_reliable BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE seo_sites ADD COLUMN changes_note TEXT NULL;

-- pages: the pages a move touches. evidence_at: when its evidence was last checked on the site.
-- safe_changes: the link changes the App itself checked, before cleared_at, and lets the agent publish.
ALTER TABLE seo_moves ADD COLUMN pages JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE seo_moves ADD COLUMN evidence_at TIMESTAMPTZ NULL;
ALTER TABLE seo_moves ADD COLUMN safe_changes JSONB NULL;
ALTER TABLE seo_moves ADD COLUMN cleared_at TIMESTAMPTZ NULL;
ALTER TABLE seo_moves ADD COLUMN reverted_at TIMESTAMPTZ NULL;
-- How often each old and new address was linked on each page, when cleared and then when live.
ALTER TABLE seo_moves ADD COLUMN link_counts JSONB NULL;

-- The pages a person's answer was about, kept as they were then.
ALTER TABLE seo_decisions ADD COLUMN pages JSONB NOT NULL DEFAULT '[]'::jsonb;

-- A watched page with a move_id was published without asking: the App works out its status.
ALTER TABLE seo_watch_items ADD COLUMN move_id VARCHAR(64) NULL REFERENCES seo_moves(id) ON DELETE SET NULL;
ALTER TABLE seo_watch_items ADD COLUMN days INTEGER NOT NULL DEFAULT 14 CHECK (days BETWEEN 1 AND 90);
ALTER TABLE seo_watch_items ADD COLUMN decision VARCHAR(16) NULL CHECK (decision IN ('keep','revert','reverted'));
ALTER TABLE seo_watch_items ADD COLUMN decided_by VARCHAR(255) NULL;
-- What an alert is about, and what a person already chose to keep.
ALTER TABLE seo_watch_items ADD COLUMN alert_kind VARCHAR(16) NULL CHECK (alert_kind IN ('page','traffic','late'));
ALTER TABLE seo_watch_items ADD COLUMN kept JSONB NOT NULL DEFAULT '[]'::jsonb;
CREATE INDEX seo_watch_items_move ON seo_watch_items (move_id) WHERE move_id IS NOT NULL;

CREATE TABLE seo_site_changes (
  id VARCHAR(64) PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  site_id VARCHAR(64) NOT NULL REFERENCES seo_sites(id) ON DELETE CASCADE,
  page VARCHAR(1024) NOT NULL,
  changed_at TIMESTAMPTZ NOT NULL,
  source VARCHAR(32) NOT NULL,
  summary TEXT NULL,
  UNIQUE (site_id, page, changed_at)
);
CREATE INDEX seo_site_changes_recent ON seo_site_changes (site_id, changed_at DESC);

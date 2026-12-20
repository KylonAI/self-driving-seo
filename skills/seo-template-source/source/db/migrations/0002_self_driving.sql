-- Self-driving: the goal, moves toward it, decisions people make, rules learned from them,
-- and the log of what the agent did by itself.

ALTER TABLE seo_sites ADD COLUMN goal_metric VARCHAR(32) NOT NULL DEFAULT 'buyer_answers_named';
ALTER TABLE seo_sites ADD COLUMN goal_target INTEGER NULL;
ALTER TABLE seo_sites ADD COLUMN goal_of INTEGER NULL;
ALTER TABLE seo_sites ADD COLUMN goal_date DATE NULL;
ALTER TABLE seo_sites ADD COLUMN started_at TIMESTAMPTZ NULL;
ALTER TABLE seo_sites ADD COLUMN publish_via VARCHAR(32) NULL;

CREATE TABLE seo_moves (
  id VARCHAR(64) PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  site_id VARCHAR(64) NOT NULL REFERENCES seo_sites(id) ON DELETE CASCADE,
  kind VARCHAR(16) NOT NULL DEFAULT 'page' CHECK (kind IN ('page','listing','fix','other')),
  title TEXT NOT NULL,
  why TEXT NULL,
  evidence TEXT NULL,
  target_questions JSONB NOT NULL DEFAULT '[]'::jsonb,
  stage VARCHAR(16) NOT NULL DEFAULT 'proposed' CHECK (stage IN ('proposed','drafting','your_turn','live','measured','dropped')),
  ask TEXT NULL,
  action_label VARCHAR(64) NULL,
  action_url VARCHAR(2048) NULL,
  live_at TIMESTAMPTZ NULL,
  named_before INTEGER NULL,
  named_after INTEGER NULL,
  result TEXT NULL,
  result_checked_at TIMESTAMPTZ NULL,
  added_by VARCHAR(16) NOT NULL DEFAULT 'agent'
);
CREATE INDEX seo_moves_site_stage ON seo_moves (site_id, stage);

CREATE TABLE seo_decisions (
  id VARCHAR(64) PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  site_id VARCHAR(64) NOT NULL REFERENCES seo_sites(id) ON DELETE CASCADE,
  move_id VARCHAR(64) NULL REFERENCES seo_moves(id) ON DELETE SET NULL,
  kind VARCHAR(64) NOT NULL,
  decision VARCHAR(16) NOT NULL CHECK (decision IN ('approved','not_now','undone')),
  decided_by VARCHAR(128) NOT NULL
);

CREATE TABLE seo_rules (
  id VARCHAR(64) PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  site_id VARCHAR(64) NOT NULL REFERENCES seo_sites(id) ON DELETE CASCADE,
  kind VARCHAR(64) NOT NULL,
  rule TEXT NOT NULL,
  learned_from JSONB NOT NULL DEFAULT '[]'::jsonb,
  learned_by VARCHAR(128) NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'active' CHECK (status IN ('active','dropped')),
  UNIQUE (site_id, kind)
);

CREATE TABLE seo_activity (
  id VARCHAR(64) PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  site_id VARCHAR(64) NOT NULL REFERENCES seo_sites(id) ON DELETE CASCADE,
  kind VARCHAR(64) NOT NULL,
  text TEXT NOT NULL,
  detail TEXT NULL,
  undo JSONB NULL,
  undone_at TIMESTAMPTZ NULL
);
CREATE INDEX seo_activity_site ON seo_activity (site_id, created_at DESC);

CREATE TABLE seo_plan (
  id VARCHAR(64) PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  site_id VARCHAR(64) NOT NULL REFERENCES seo_sites(id) ON DELETE CASCADE,
  at_label VARCHAR(64) NOT NULL,
  text TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0
);

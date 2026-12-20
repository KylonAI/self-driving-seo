-- Self-driving SEO: one site per App, its strategy, and everything the agent tracks for it.
-- added_by / updated_by record who set a value: 'you', 'agent' or 'audit'.

CREATE TABLE seo_sites (
  id VARCHAR(64) PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  domain VARCHAR(255) NOT NULL UNIQUE,
  brand_names JSONB NOT NULL DEFAULT '[]'::jsonb,
  goal TEXT NULL,
  positioning TEXT NULL,
  market VARCHAR(64) NOT NULL DEFAULT 'US',
  scan_id VARCHAR(64) NULL,
  goal_by VARCHAR(16) NULL,
  positioning_by VARCHAR(16) NULL,
  brand_by VARCHAR(16) NULL
);

CREATE TABLE seo_competitors (
  id VARCHAR(64) PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  site_id VARCHAR(64) NOT NULL REFERENCES seo_sites(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  domain VARCHAR(255) NULL,
  cited_in INTEGER NOT NULL DEFAULT 0,
  added_by VARCHAR(16) NOT NULL DEFAULT 'agent',
  UNIQUE (site_id, name)
);

CREATE TABLE seo_key_pages (
  id VARCHAR(64) PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  site_id VARCHAR(64) NOT NULL REFERENCES seo_sites(id) ON DELETE CASCADE,
  path VARCHAR(1024) NOT NULL,
  role VARCHAR(32) NOT NULL DEFAULT 'page' CHECK (role IN ('home','money','guide','page')),
  target TEXT NULL,
  added_by VARCHAR(16) NOT NULL DEFAULT 'agent',
  UNIQUE (site_id, path)
);

CREATE TABLE seo_questions (
  id VARCHAR(64) PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  site_id VARCHAR(64) NOT NULL REFERENCES seo_sites(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  kind VARCHAR(32) NOT NULL DEFAULT 'buyer' CHECK (kind IN ('buyer','brand')),
  tracked BOOLEAN NOT NULL DEFAULT TRUE,
  added_by VARCHAR(16) NOT NULL DEFAULT 'audit',
  UNIQUE (site_id, text)
);

CREATE TABLE seo_answer_runs (
  id VARCHAR(64) PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  site_id VARCHAR(64) NOT NULL REFERENCES seo_sites(id) ON DELETE CASCADE,
  source VARCHAR(16) NOT NULL DEFAULT 'audit' CHECK (source IN ('audit','weekly')),
  scan_id VARCHAR(64) NULL,
  ran_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  answers INTEGER NOT NULL DEFAULT 0,
  named INTEGER NOT NULL DEFAULT 0,
  buyer_answers INTEGER NOT NULL DEFAULT 0,
  buyer_named INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE seo_answers (
  id VARCHAR(64) PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  run_id VARCHAR(64) NOT NULL REFERENCES seo_answer_runs(id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  engine VARCHAR(32) NOT NULL,
  status VARCHAR(16) NOT NULL CHECK (status IN ('cited','mentioned','absent','error')),
  markdown TEXT NULL,
  sources JSONB NOT NULL DEFAULT '[]'::jsonb,
  capture_method VARCHAR(32) NULL,
  captured_from VARCHAR(255) NULL,
  captured_at TIMESTAMPTZ NULL,
  country VARCHAR(8) NULL,
  searched_for TEXT NULL
);
CREATE INDEX seo_answers_run ON seo_answers (run_id);

CREATE TABLE seo_findings (
  id VARCHAR(64) PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  site_id VARCHAR(64) NOT NULL REFERENCES seo_sites(id) ON DELETE CASCADE,
  kind VARCHAR(64) NOT NULL,
  page VARCHAR(1024) NULL,
  detail TEXT NULL,
  severity VARCHAR(8) NOT NULL DEFAULT 'P3',
  status VARCHAR(16) NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_draft','fixed','ignored')),
  UNIQUE (site_id, kind, page)
);

CREATE TABLE seo_fixes (
  id VARCHAR(64) PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  site_id VARCHAR(64) NOT NULL REFERENCES seo_sites(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  page VARCHAR(1024) NULL,
  diff TEXT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','reverted')),
  preview_url VARCHAR(2048) NULL,
  published_at TIMESTAMPTZ NULL
);

CREATE TABLE seo_watch_items (
  id VARCHAR(64) PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  site_id VARCHAR(64) NOT NULL REFERENCES seo_sites(id) ON DELETE CASCADE,
  fix_id VARCHAR(64) NULL REFERENCES seo_fixes(id) ON DELETE SET NULL,
  page VARCHAR(1024) NOT NULL,
  published_at TIMESTAMPTZ NOT NULL,
  live_check VARCHAR(32) NOT NULL DEFAULT 'waiting',
  traffic_note TEXT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'watching' CHECK (status IN ('watching','alert','done'))
);

CREATE TABLE seo_research_log (
  id VARCHAR(64) PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  site_id VARCHAR(64) NOT NULL REFERENCES seo_sites(id) ON DELETE CASCADE,
  entry_date DATE NOT NULL DEFAULT CURRENT_DATE,
  summary TEXT NOT NULL,
  created_by VARCHAR(16) NOT NULL DEFAULT 'agent'
);

CREATE TABLE seo_reports (
  id VARCHAR(64) PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  site_id VARCHAR(64) NOT NULL REFERENCES seo_sites(id) ON DELETE CASCADE,
  week_of DATE NOT NULL,
  verdict TEXT NOT NULL,
  moves JSONB NOT NULL DEFAULT '[]'::jsonb,
  checked JSONB NOT NULL DEFAULT '[]'::jsonb,
  agent_note TEXT NULL
);

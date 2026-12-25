-- Deeper engines: which searches' Google AI Overviews cite the site and its competitors,
-- the weekly link check, and a cost cap that every Automation run reserves against before it spends.

ALTER TABLE seo_sites ADD COLUMN run_cap_usd NUMERIC(8,2) NOT NULL DEFAULT 2.00 CHECK (run_cap_usd >= 0);

CREATE TABLE seo_aio_pulls (
  id VARCHAR(64) PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  site_id VARCHAR(64) NOT NULL REFERENCES seo_sites(id) ON DELETE CASCADE,
  batch_id VARCHAR(64) NOT NULL,
  domain VARCHAR(255) NOT NULL,
  own BOOLEAN NOT NULL DEFAULT false,
  total INTEGER NOT NULL,
  pulled INTEGER NOT NULL
);
CREATE INDEX seo_aio_pulls_site ON seo_aio_pulls (site_id, created_at DESC);

CREATE TABLE seo_aio_citations (
  id VARCHAR(64) PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  pull_id VARCHAR(64) NOT NULL REFERENCES seo_aio_pulls(id) ON DELETE CASCADE,
  domain VARCHAR(255) NOT NULL,
  keyword TEXT NOT NULL,
  volume INTEGER NULL,
  url VARCHAR(2048) NOT NULL,
  title TEXT NULL,
  passage TEXT NULL,
  position INTEGER NULL,
  seen_at TIMESTAMPTZ NULL
);
CREATE INDEX seo_aio_citations_pull ON seo_aio_citations (pull_id);

CREATE TABLE seo_link_checks (
  id VARCHAR(64) PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  site_id VARCHAR(64) NOT NULL REFERENCES seo_sites(id) ON DELETE CASCADE,
  pages INTEGER NOT NULL,
  links INTEGER NOT NULL,
  complete BOOLEAN NOT NULL,
  problems INTEGER NOT NULL,
  note TEXT NULL
);
CREATE INDEX seo_link_checks_site ON seo_link_checks (site_id, created_at DESC);

-- committed_usd = settled costs plus estimates still reserved. It only grows through one
-- conditional UPDATE, so parallel calls can't reserve past the cap together.
CREATE TABLE seo_cost_runs (
  id VARCHAR(64) PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  site_id VARCHAR(64) NOT NULL REFERENCES seo_sites(id) ON DELETE CASCADE,
  automation VARCHAR(16) NOT NULL CHECK (automation IN ('check','plan','drive','report','manual')),
  run_date DATE NOT NULL,
  cap_usd NUMERIC(8,2) NOT NULL,
  committed_usd NUMERIC(10,5) NOT NULL DEFAULT 0,
  refused INTEGER NOT NULL DEFAULT 0,
  UNIQUE (site_id, automation, run_date)
);

CREATE TABLE seo_costs (
  id VARCHAR(64) PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  run_id VARCHAR(64) NOT NULL REFERENCES seo_cost_runs(id) ON DELETE CASCADE,
  what TEXT NOT NULL,
  estimate_usd NUMERIC(10,5) NOT NULL CHECK (estimate_usd >= 0),
  actual_usd NUMERIC(10,5) NULL CHECK (actual_usd >= 0)
);
CREATE INDEX seo_costs_run ON seo_costs (run_id);

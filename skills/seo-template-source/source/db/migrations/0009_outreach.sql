-- Whether anyone already contacted a site the engine wants to be listed on, so a listing isn't
-- pitched twice. One row per site; contacted_on is NULL when nothing was found.
-- found_at: when this contact was first saved, so a person's later Go ahead counts as knowing it.
-- dismissed: dates of contacts that turned out to be about another site, so they aren't saved again.
-- looked_in: where the agent searched. Empty when it had nowhere to search.
CREATE TABLE seo_outreach (
  id VARCHAR(64) PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  site_id VARCHAR(64) NOT NULL REFERENCES seo_sites(id) ON DELETE CASCADE,
  domain VARCHAR(255) NOT NULL,
  contacted_on DATE NULL,
  outcome VARCHAR(16) NULL CHECK (outcome IN ('no_reply','talking','declined','listed')),
  note TEXT NULL,
  found_at TIMESTAMPTZ NULL,
  dismissed JSONB NOT NULL DEFAULT '[]'::jsonb,
  looked_in JSONB NOT NULL DEFAULT '[]'::jsonb,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((contacted_on IS NULL) = (outcome IS NULL)),
  UNIQUE (site_id, domain)
);

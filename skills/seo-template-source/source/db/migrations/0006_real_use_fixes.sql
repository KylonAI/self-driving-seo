-- One row per competitor domain, and the phrases an AI Overview check was limited to.

-- An address with no site in it was saved as a blank domain. Those are different companies, not doubles.
UPDATE seo_competitors SET domain = NULL WHERE btrim(domain) = '';

-- The audit named a site by its domain and people named it by its brand, so one site could have two
-- rows. Keep the row a person decided on, else a competitor (never pitched for a
-- listing) over a listing source over an unknown one, else the named one.
UPDATE seo_competitors c SET cited_in = m.most
FROM (SELECT site_id, domain, max(cited_in) AS most FROM seo_competitors WHERE domain IS NOT NULL GROUP BY site_id, domain HAVING count(*) > 1) m
WHERE c.site_id = m.site_id AND c.domain = m.domain;

DELETE FROM seo_competitors c
USING (
  SELECT id, row_number() OVER (
    PARTITION BY site_id, domain
    ORDER BY (relation_by IS NOT DISTINCT FROM 'you') DESC, CASE relation WHEN 'rival' THEN 0 WHEN 'source' THEN 1 ELSE 2 END, (name <> domain) DESC, updated_at DESC, id
  ) AS place
  FROM seo_competitors WHERE domain IS NOT NULL
) r
WHERE r.id = c.id AND r.place > 1;

CREATE UNIQUE INDEX seo_competitors_site_domain ON seo_competitors (site_id, domain) WHERE domain IS NOT NULL;

ALTER TABLE seo_aio_pulls ADD COLUMN about JSONB NOT NULL DEFAULT '[]'::jsonb;

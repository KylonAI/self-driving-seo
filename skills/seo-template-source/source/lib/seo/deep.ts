import "server-only";

import { randomUUID } from "node:crypto";
import { executeQuery, queryRows, type DbRow } from "@/lib/db";
import { hostOf, summarize, type AioCitation } from "./citations";
import { DriveError } from "./drive";
import type { SeoAio, SeoCostRun, SeoLinkCheck } from "./types";

const id = () => randomUUID().replace(/-/g, "").slice(0, 16);
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v == null ? null : String(v));
const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const int = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);
const usd = (v: unknown, name: string) => {
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 10000) throw new DriveError(400, `${name} must be an amount in US dollars, 0 or more.`);
  return v;
};

async function theSite(): Promise<{ id: string; domain: string }> {
  const [site] = await queryRows<DbRow>("SELECT id, domain FROM seo_sites ORDER BY created_at LIMIT 1");
  if (!site) throw new DriveError(404, "Import an audit first.");
  return { id: String(site.id), domain: String(site.domain) };
}

// ---------------------------------------------------------------- cost cap

const AUTOMATIONS = ["check", "plan", "drive", "report", "manual"];

/**
 * Reserve an estimate before a paid call. The day's run of an Automation shares one cap,
 * so calling again doesn't get a fresh allowance. Refused (409) when it wouldn't fit.
 */
export async function reserveCost(input: { automation?: string; what?: string; estimateUsd?: number }) {
  const site = await theSite();
  const automation = String(input.automation ?? "");
  if (!AUTOMATIONS.includes(automation)) throw new DriveError(400, `automation must be one of ${AUTOMATIONS.join(", ")}.`);
  const what = str(input.what, 300);
  if (!what) throw new DriveError(400, "Say what the call is for in what.");
  const estimate = usd(input.estimateUsd, "estimateUsd");
  // The cap follows the Strategy page until the run spends something; a person can also raise it mid-run.
  const [run] = await queryRows<DbRow>(
    `INSERT INTO seo_cost_runs (id, site_id, automation, run_date, cap_usd)
     SELECT ?::text, id, ?::text, (now() AT TIME ZONE 'UTC')::date, run_cap_usd FROM seo_sites WHERE id = ?::text
     ON CONFLICT (site_id, automation, run_date) DO UPDATE SET cap_usd = EXCLUDED.cap_usd, updated_at = now()
     RETURNING id`,
    [id(), automation, site.id],
  );
  const runId = String(run.id);
  const [cost] = await queryRows<DbRow>(
    `WITH ok AS (
       UPDATE seo_cost_runs SET committed_usd = committed_usd + ?::numeric, updated_at = now()
       WHERE id = ?::text AND committed_usd + ?::numeric <= cap_usd RETURNING id
     )
     INSERT INTO seo_costs (id, run_id, what, estimate_usd) SELECT ?::text, id, ?::text, ?::numeric FROM ok RETURNING id`,
    [estimate, runId, estimate, id(), what, estimate],
  );
  if (!cost) {
    const [now] = await queryRows<DbRow>("UPDATE seo_cost_runs SET refused = refused + 1, updated_at = now() WHERE id = ? RETURNING cap_usd, committed_usd", [runId]);
    const left = Math.max(0, Number(now.cap_usd) - Number(now.committed_usd));
    throw new DriveError(409, `Over this run's cost cap: $${left.toFixed(3)} of $${Number(now.cap_usd).toFixed(2)} left, this needs $${estimate.toFixed(3)}. Skip it and say so in the activity log; only a person raises the cap, on the Strategy page.`);
  }
  return { id: String(cost.id), runId };
}

/** After the call: replace the estimate with what it cost (0 if it failed and wasn't charged). */
export async function settleCost(costId: string, input: { actualUsd?: number }) {
  const actual = usd(input.actualUsd, "actualUsd");
  const [row] = await queryRows<DbRow>(
    `WITH c AS (
       UPDATE seo_costs SET actual_usd = ?::numeric, updated_at = now() WHERE id = ?::text AND actual_usd IS NULL RETURNING run_id, estimate_usd
     )
     UPDATE seo_cost_runs r SET committed_usd = r.committed_usd - c.estimate_usd + ?::numeric, updated_at = now() FROM c WHERE r.id = c.run_id RETURNING r.id`,
    [actual, costId, actual],
  );
  if (!row) throw new DriveError(409, "No open reservation with that id.");
}

// ------------------------------------------------- AI Overview citations

interface PullInput { domain?: string; total?: number; about?: string[]; rows?: { keyword?: string; volume?: number | null; url?: string; title?: string | null; passage?: string | null; position?: number | null; seenAt?: string | null }[] }

/** One weekly pull for the site and up to three competitors. Rows are kept for the newest pull only; totals stay for the trend. */
export async function saveAioPull(input: { domains?: PullInput[] }) {
  const site = await theSite();
  const own = hostOf(site.domain);
  const domains = (Array.isArray(input.domains) ? input.domains : []).map((d) => ({ ...d, domain: hostOf(String(d?.domain ?? "")) }));
  if (!domains.some((d) => d.domain === own)) throw new DriveError(400, `Include ${own} itself, or the gap to competitors can't be shown.`);
  if (domains.length > 4) throw new DriveError(400, "At most the site and three competitors.");
  if (new Set(domains.map((d) => d.domain)).size !== domains.length) throw new DriveError(400, "Each domain once.");
  const ready = domains.map((d) => {
    const total = int(d.total);
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d.domain) || total === null || !Array.isArray(d.rows)) throw new DriveError(400, "Each domain needs domain, total and rows.");
    const rows = d.rows.slice(0, 1000).flatMap((r) => {
      const keyword = str(r?.keyword, 500);
      const url = str(r?.url, 2048);
      if (!keyword || !url || !/^https?:\/\//.test(url)) return [];
      const seen = r.seenAt && !Number.isNaN(Date.parse(r.seenAt)) ? new Date(r.seenAt).toISOString() : null;
      return [{ id: id(), keyword, volume: int(r.volume), url, title: str(r.title, 500), passage: str(r.passage, 1000), position: int(r.position), seen_at: seen }];
    });
    if (total > 0 && !rows.length) throw new DriveError(400, `${d.domain}: total is ${total} but no usable rows were sent.`);
    const about = [...new Set((Array.isArray(d.about) ? d.about : []).flatMap((a) => str(a, 80) ?? []))].sort().slice(0, 8);
    return { pullId: id(), domain: d.domain, total, about, rows };
  });
  // One statement, so a failure can't leave half a pull behind.
  const batch = id();
  await executeQuery(
    `WITH d AS (SELECT * FROM jsonb_to_recordset(?::jsonb) AS x("pullId" text, domain text, total int, about jsonb, rows jsonb)),
     old AS (DELETE FROM seo_aio_citations WHERE pull_id IN (SELECT id FROM seo_aio_pulls WHERE site_id = ?::text)),
     p AS (
       INSERT INTO seo_aio_pulls (id, site_id, batch_id, domain, own, total, about, pulled)
       SELECT "pullId", ?::text, ?::text, domain, domain = ?::text, total, about, jsonb_array_length(rows) FROM d RETURNING id
     )
     INSERT INTO seo_aio_citations (id, pull_id, domain, keyword, volume, url, title, passage, position, seen_at)
     SELECT r.id, d."pullId", d.domain, r.keyword, r.volume, r.url, r.title, r.passage, r.position, r.seen_at
     FROM d JOIN p ON p.id = d."pullId", jsonb_to_recordset(d.rows) AS r(id text, keyword text, volume int, url text, title text, passage text, position int, seen_at timestamptz)`,
    [JSON.stringify(ready), site.id, site.id, batch, own],
  );
  return { batchId: batch, saved: ready.map((d) => ({ domain: d.domain, total: d.total, rows: d.rows.length })) };
}

// -------------------------------------------------------------- link check

const LINK_KINDS: Record<string, string> = { broken_link: "P1", redirected_link: "P3", orphan_page: "P2" };

/**
 * Save the weekly link check. Problems become site problems for the daily draft. One that a
 * complete check no longer finds is marked fixed; an ignored one stays ignored.
 */
export async function saveLinkCheck(input: { pages?: number; links?: number; complete?: boolean; note?: string | null; findings?: { kind?: string; page?: string; detail?: string }[] }) {
  const site = await theSite();
  const pages = int(input.pages);
  if (!pages) throw new DriveError(400, "The check read no pages, so there is nothing to save.");
  if (!Array.isArray(input.findings)) throw new DriveError(400, "findings must be a list, empty when there are no problems.");
  const byKey = new Map<string, { id: string; kind: string; page: string; detail: string; severity: string }>();
  for (const f of input.findings.slice(0, 500)) {
    const kind = String(f?.kind ?? "");
    const page = str(f?.page, 1024);
    if (!LINK_KINDS[kind] || !page) throw new DriveError(400, `Each finding needs a page and a kind: ${Object.keys(LINK_KINDS).join(", ")}.`);
    byKey.set(`${kind} ${page}`, { id: id(), kind, page, detail: str(f.detail, 1000) ?? "", severity: LINK_KINDS[kind] });
  }
  const findings = [...byKey.values()];
  const complete = input.complete === true && input.findings.length <= 500;
  const [done] = await queryRows<DbRow>(
    `WITH f AS (SELECT * FROM jsonb_to_recordset(?::jsonb) AS x(id text, kind text, page text, detail text, severity text)),
     gone AS (
       UPDATE seo_findings s SET status = 'fixed', updated_at = now()
       WHERE ?::boolean AND s.site_id = ?::text AND s.kind IN ('broken_link','redirected_link','orphan_page') AND s.status IN ('open','in_draft')
         AND NOT EXISTS (SELECT 1 FROM f WHERE f.kind = s.kind AND f.page = s.page) RETURNING 1
     ),
     up AS (
       INSERT INTO seo_findings (id, site_id, kind, page, detail, severity) SELECT id, ?::text, kind, page, detail, severity FROM f
       ON CONFLICT (site_id, kind, page) DO UPDATE SET detail = EXCLUDED.detail, severity = EXCLUDED.severity, updated_at = now(),
         status = CASE WHEN seo_findings.status = 'fixed' THEN 'open' ELSE seo_findings.status END
       RETURNING (xmax = 0) AS fresh
     ),
     c AS (INSERT INTO seo_link_checks (id, site_id, pages, links, complete, problems, note) VALUES (?::text, ?::text, ?::int, ?::int, ?::boolean, ?::int, ?::text))
     SELECT (SELECT count(*)::int FROM gone) AS fixed, (SELECT count(*)::int FROM up WHERE fresh) AS fresh`,
    [JSON.stringify(findings), complete, site.id, site.id, id(), site.id, pages, int(input.links) ?? 0, complete, findings.length, str(input.note, 500)],
  );
  return { problems: findings.length, new: Number(done.fresh), fixed: Number(done.fixed) };
}

// ------------------------------------------------------------------- state

/** The newest AI Overview check, or null before the first one. Kept out of /api/seo because it can hold thousands of rows. */
export async function loadAio(limit = 100): Promise<SeoAio | null> {
  const [site] = await queryRows<DbRow>("SELECT id FROM seo_sites ORDER BY created_at LIMIT 1");
  if (!site) return null;
  const siteId = String(site.id);
  const [pulls, rows] = await Promise.all([
    queryRows<DbRow>("SELECT * FROM seo_aio_pulls WHERE site_id = ? ORDER BY created_at DESC, own DESC, total DESC LIMIT 40", [siteId]),
    queryRows<DbRow>("SELECT c.* FROM seo_aio_citations c JOIN seo_aio_pulls p ON p.id = c.pull_id WHERE p.site_id = ? ORDER BY c.volume DESC NULLS LAST, c.keyword", [siteId]),
  ]);
  if (!pulls.length) return null;
  const latest = pulls.filter((p) => p.batch_id === pulls[0].batch_id);
  const citations: AioCitation[] = rows.map((r) => ({
    domain: String(r.domain), keyword: String(r.keyword), volume: r.volume == null ? null : Number(r.volume), url: String(r.url), title: (r.title as string) ?? null,
    passage: (r.passage as string) ?? null, position: r.position == null ? null : Number(r.position), seenAt: iso(r.seen_at),
  }));
  return {
    pulledAt: iso(latest[0].created_at) ?? "",
    domains: latest.map((p) => {
      // Only the check just before this one, and only when it looked at the same phrases.
      const last = pulls.find((x) => x.domain === p.domain && x.batch_id !== p.batch_id);
      const before = last && JSON.stringify(last.about) === JSON.stringify(p.about) ? last : null;
      return { domain: String(p.domain), own: Boolean(p.own), total: Number(p.total), pulled: Number(p.pulled), about: (p.about as string[]) ?? [], previousTotal: before ? Number(before.total) : null };
    }),
    ...summarize(citations, String(latest.find((p) => p.own)?.domain ?? ""), Math.min(Math.max(Math.trunc(limit) || 100, 1), 100)),
  };
}

export async function loadDeep(siteId: string): Promise<{ linkCheck: SeoLinkCheck | null; costRuns: SeoCostRun[] }> {
  const [checks, runs] = await Promise.all([
    queryRows<DbRow>("SELECT * FROM seo_link_checks WHERE site_id = ? ORDER BY created_at DESC LIMIT 1", [siteId]),
    queryRows<DbRow>("SELECT *, run_date::text AS day FROM seo_cost_runs WHERE site_id = ? ORDER BY created_at DESC LIMIT 8", [siteId]),
  ]);
  const check = checks[0];
  return {
    linkCheck: check
      ? { ranAt: iso(check.created_at) ?? "", pages: Number(check.pages), links: Number(check.links), complete: Boolean(check.complete), problems: Number(check.problems), note: (check.note as string) ?? null }
      : null,
    costRuns: runs.map((r) => ({ id: String(r.id), automation: String(r.automation), date: String(r.day), capUsd: Number(r.cap_usd), committedUsd: Number(r.committed_usd), refused: Number(r.refused) })),
  };
}

import "server-only";

import { randomUUID } from "node:crypto";
import { queryRows, type DbRow } from "@/lib/db";
import { DriveError } from "./drive";
import { cleanDomain, contactBlocker, isSharedHost, OUTCOMES, type Outcome } from "./screen";
import type { PastOutreach, Who } from "./types";

/** A check counts for a day and a half, like the check of recent site changes. */
const CHECK_HOURS = 36;
/** Days a person's "Not now", or an email already sent for a move, keeps a site from being proposed again. */
const QUIET_DAYS = 90;

const DOMAIN = /^[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)+$/u;
const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === "string" ? (JSON.parse(v) as string[]) : []);
const COLUMNS = "domain, contacted_on::text AS contacted_on, outcome, note, looked_in, checked_at";

const toOutreach = (r: DbRow): PastOutreach => ({
  contactedOn: (r.contacted_on as string) ?? null,
  outcome: (r.outcome as Outcome) ?? null,
  note: (r.note as string) ?? null,
  lookedIn: list(r.looked_in),
  checkedAt: new Date(r.checked_at as string | Date).toISOString(),
});

/** What is known about earlier contact, by site. */
export async function pastOutreach(siteId: string): Promise<Map<string, PastOutreach>> {
  const rows = await queryRows<DbRow>(`SELECT ${COLUMNS} FROM seo_outreach WHERE site_id = ?`, [siteId]);
  return new Map(rows.map((r) => [String(r.domain), toOutreach(r)]));
}

function day(v: unknown, domain: string): string | null {
  if (v == null || v === "") return null;
  const d = String(v);
  const at = /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T00:00:00Z`) : null;
  if (!at || Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== d || at.getTime() > Date.now() + 86400_000)
    throw new DriveError(400, `contactedOn for ${domain} must be a date like 2026-01-31 that isn't in the future, or null when nobody was contacted.`);
  return d;
}

/**
 * Agent: who was already contacted about being listed, from sent email, the CRM and the like.
 * A later search that finds nothing, or something older, never erases a contact already known;
 * a person's correction does.
 */
export async function saveOutreach(input: { sites?: { domain?: string; contactedOn?: string | null; outcome?: string | null; note?: string | null }[]; lookedIn?: unknown }, by: Who) {
  const [site] = await queryRows<DbRow>("SELECT id FROM seo_sites ORDER BY created_at LIMIT 1");
  if (!site) throw new DriveError(404, "Import an audit first.");
  if (!Array.isArray(input.sites) || !input.sites.length) throw new DriveError(400, "Send sites: [{ domain, contactedOn, outcome?, note? }]. contactedOn is null when nobody was contacted.");
  if (input.sites.length > 100) throw new DriveError(400, "Up to 100 sites at a time.");
  if (!Array.isArray(input.lookedIn)) throw new DriveError(400, 'Say where you searched: lookedIn, such as ["Gmail", "CRM"]. Send an empty list when there was nowhere to search.');
  const lookedIn = [...new Set(input.lookedIn.map((v) => text(v, 60)).filter((v) => v != null))].slice(0, 10);
  const rows = new Map<string, { id: string; domain: string; contacted_on: string | null; outcome: string | null; note: string | null }>();
  for (const s of input.sites) {
    const domain = cleanDomain(String(s?.domain ?? ""));
    if (!DOMAIN.test(domain) || domain.length > 255) throw new DriveError(400, `"${String(s?.domain).slice(0, 120)}" isn't a site's domain.`);
    if (s.contactedOn === undefined) throw new DriveError(400, `Send contactedOn for ${domain}: the date of the last contact, or null when there was none.`);
    const contacted_on = day(s.contactedOn, domain);
    if (contacted_on && !OUTCOMES.includes(s.outcome as Outcome)) throw new DriveError(400, `Say how the contact with ${domain} ended: outcome ${OUTCOMES.join(", ")}.`);
    const seen = rows.get(domain);
    if (seen && (seen.contacted_on ?? "") > (contacted_on ?? "")) continue;
    rows.set(domain, { id: randomUUID().replace(/-/g, "").slice(0, 16), domain, contacted_on, outcome: contacted_on ? String(s.outcome) : null, note: contacted_on ? text(s.note, 500) : null });
  }
  const takes = by === "agent" ? "(EXCLUDED.contacted_on IS NOT NULL AND (o.contacted_on IS NULL OR EXCLUDED.contacted_on >= o.contacted_on))" : "true";
  const saved = await queryRows<DbRow>(
    `INSERT INTO seo_outreach AS o (id, site_id, domain, contacted_on, outcome, note, looked_in)
     SELECT x.id, ?::text, x.domain, x.contacted_on, x.outcome, x.note, ?::jsonb FROM jsonb_to_recordset(?::jsonb) AS x(id text, domain text, contacted_on date, outcome text, note text)
     ON CONFLICT (site_id, domain) DO UPDATE SET
       contacted_on = CASE WHEN ${takes} THEN EXCLUDED.contacted_on ELSE o.contacted_on END,
       outcome = CASE WHEN ${takes} THEN EXCLUDED.outcome ELSE o.outcome END,
       note = CASE WHEN ${takes} THEN EXCLUDED.note ELSE o.note END,
       looked_in = EXCLUDED.looked_in, checked_at = now(), updated_at = now()
     RETURNING ${COLUMNS}`,
    [String(site.id), JSON.stringify(lookedIn), JSON.stringify([...rows.values()])],
  );
  const refused = saved.flatMap((r) => {
    const reason = contactBlocker(String(r.domain), toOutreach(r));
    return reason ? [{ domain: String(r.domain), reason }] : [];
  });
  return { saved: saved.length, refused };
}

/**
 * An agent looks for earlier contact before it asks a person to pitch a site, and again before it
 * hands over the email. The App adds what it knows itself: another move for the same site, and a
 * person's "Not now". moveId is the move being changed, when there is one.
 */
export async function checkOutreach(siteId: string, domain: string, moveId: string | null) {
  const [row] = await queryRows<DbRow>(`SELECT ${COLUMNS} FROM seo_outreach WHERE site_id = ? AND domain = ?`, [siteId, domain]);
  const known = row ? toOutreach(row) : null;
  if (!known || Date.now() - new Date(known.checkedAt).getTime() > CHECK_HOURS * 3600_000)
    throw new DriveError(409, `Check first whether someone already contacted ${domain}: search sent email and the CRM or partner list for the domain and the people there, then send what you found to POST /api/outreach.`);
  const blocker = contactBlocker(domain, known);
  if (blocker) throw new DriveError(409, blocker);
  // On a forum or a blog host every thread and author is someone else.
  if (isSharedHost(domain)) return;
  const [other] = await queryRows<DbRow>(
    `SELECT title, stage FROM seo_moves WHERE site_id = ? AND kind = 'listing' AND target_domain = ? AND id <> ?
       AND (stage IN ('proposed', 'drafting', 'your_turn') OR (stage IN ('live', 'measured') AND COALESCE(live_at, updated_at) > now() - make_interval(days => ?::int)))
     ORDER BY created_at DESC LIMIT 1`,
    [siteId, domain, moveId ?? "", QUIET_DAYS],
  );
  if (other) throw new DriveError(409, `There is already a move for ${domain}: "${String(other.title)}" (${String(other.stage).replace("_", " ")}). Pick another site.`);
  const [last] = await queryRows<DbRow>(
    `SELECT d.decision, d.created_at > now() - make_interval(days => ?::int) AS recent FROM seo_decisions d JOIN seo_moves m ON m.id = d.move_id
     WHERE d.site_id = ? AND m.kind = 'listing' AND m.target_domain = ? ORDER BY d.created_at DESC LIMIT 1`,
    [QUIET_DAYS, siteId, domain],
  );
  if (last?.recent && last.decision !== "approved") throw new DriveError(409, `A person said no to ${domain} in the last ${QUIET_DAYS} days. Pick another site.`);
}

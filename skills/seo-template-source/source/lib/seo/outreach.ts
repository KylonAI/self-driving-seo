import "server-only";

import { randomUUID } from "node:crypto";
import { queryRows, transaction, type DbRow } from "@/lib/db";
import { DriveError } from "./drive";
import { cleanDomain, contactBlocker, isSharedHost, mergeContact, OUTCOMES, sameSite, type Contact, type Outcome } from "./screen";
import type { PastOutreach } from "./types";

/** A check counts for a day and a half, like the check of recent site changes. */
const CHECK_HOURS = 36;
/** Days a person's "Not now", or an email already sent for a move, keeps a site from being proposed again. */
const QUIET_DAYS = 90;

const DOMAIN = /^[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)+$/u;
const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === "string" ? (JSON.parse(v) as string[]) : []);
const time = (v: unknown) => (v == null ? 0 : new Date(v as string | Date).getTime());
const COLUMNS = "domain, contacted_on::text AS contacted_on, outcome, note, found_at, dismissed, looked_in, checked_at";

const toContact = (r: DbRow): Contact => ({ contactedOn: (r.contacted_on as string) ?? null, outcome: (r.outcome as Outcome) ?? null, note: (r.note as string) ?? null, dismissed: list(r.dismissed) });

/** What is known about earlier contact with each site. */
export const outreachRows = (siteId: string) => queryRows<DbRow>(`SELECT ${COLUMNS} FROM seo_outreach WHERE site_id = ?`, [siteId]);

/** What a person sees on a listing: contact with the site itself, or else with its parent or a subdomain. */
export function pastOutreach(rows: DbRow[], domain: string): PastOutreach | null {
  const own = rows.find((r) => r.domain === domain);
  const row = own?.contacted_on ? own : (rows.find((r) => r.contacted_on && !isSharedHost(domain) && sameSite(String(r.domain), domain)) ?? own);
  if (!row) return null;
  const { contactedOn, outcome, note } = toContact(row);
  return { contactedOn, outcome, note, lookedIn: list(row.looked_in), checkedAt: new Date(row.checked_at as string | Date).toISOString() };
}

/** Contact that rules the site out. approvedAt: a person said Go ahead then, knowing what was saved by then. */
function contactRefusal(rows: DbRow[], domain: string, approvedAt = 0): string | null {
  for (const r of rows) {
    if (!sameSite(String(r.domain), domain) || time(r.found_at) < approvedAt) continue;
    const reason = contactBlocker(String(r.domain), toContact(r));
    if (reason) return reason;
  }
  return null;
}

/** What the App knows itself: another move for the same site, and a person's "Not now". */
async function moveRefusal(siteId: string, domain: string, moveId: string | null): Promise<string | null> {
  // On a forum or a blog host every thread and author is someone else.
  if (isSharedHost(domain)) return null;
  const rows = await queryRows<DbRow>(
    `SELECT m.id, m.title, m.stage, m.target_domain, m.live_at, m.updated_at, d.decision, d.created_at AS decided_at FROM seo_moves m
     LEFT JOIN LATERAL (SELECT decision, created_at FROM seo_decisions WHERE move_id = m.id ORDER BY created_at DESC LIMIT 1) d ON true
     WHERE m.site_id = ? AND m.kind = 'listing' AND m.target_domain IS NOT NULL`,
    [siteId],
  );
  const same = rows.filter((r) => sameSite(cleanDomain(String(r.target_domain)), domain));
  const since = Date.now() - QUIET_DAYS * 86400_000;
  const other = same.find((r) => r.id !== moveId && (["proposed", "drafting", "your_turn"].includes(String(r.stage)) || (r.stage !== "dropped" && time(r.live_at ?? r.updated_at) > since)));
  if (other) return `There is already a move for ${domain}: "${String(other.title)}" (${String(other.stage).replace("_", " ")}). Pick another site.`;
  const last = same.filter((r) => r.decision).sort((a, b) => time(b.decided_at) - time(a.decided_at))[0];
  if (last && last.decision !== "approved" && time(last.decided_at) > since) return `A person said no to ${domain} in the last ${QUIET_DAYS} days. Pick another site.`;
  return null;
}

function day(v: unknown, domain: string): string | null {
  if (v == null || v === "") return null;
  const d = String(v);
  const at = /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T00:00:00Z`) : null;
  if (!at || Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== d || at.getTime() > Date.now() + 86400_000)
    throw new DriveError(400, `contactedOn for ${domain} must be a date like 2026-01-31 that isn't in the future, or null when nobody was contacted.`);
  return d;
}

interface SiteInput { domain?: string; contactedOn?: string | null; outcome?: string | null; note?: string | null; wrongMatch?: boolean }

/**
 * Agent: who was already contacted about being listed, from sent email, the CRM and the like.
 * Answers with every site that can't be proposed and why, so nothing is drafted for it. moveId is
 * the move being handed over, which doesn't count against its own site.
 */
export async function saveOutreach(input: { sites?: SiteInput[]; lookedIn?: unknown; moveId?: string }) {
  const [site] = await queryRows<DbRow>("SELECT id FROM seo_sites ORDER BY created_at LIMIT 1");
  if (!site) throw new DriveError(404, "Import an audit first.");
  const sid = String(site.id);
  if (!Array.isArray(input.sites) || !input.sites.length) throw new DriveError(400, "Send sites: [{ domain, contactedOn, outcome?, note? }]. contactedOn is null when nobody was contacted.");
  if (input.sites.length > 100) throw new DriveError(400, "Up to 100 sites at a time.");
  if (!Array.isArray(input.lookedIn)) throw new DriveError(400, 'Say where you searched: lookedIn, such as ["Gmail", "CRM"]. Send an empty list when there was nowhere to search.');
  const lookedIn = [...new Set(input.lookedIn.map((v) => text(v, 60)).filter((v) => v != null))].slice(0, 10);
  const found = input.sites.map((s) => {
    const domain = cleanDomain(String(s?.domain ?? ""));
    if (!DOMAIN.test(domain) || domain.length > 255) throw new DriveError(400, `"${String(s?.domain).slice(0, 120)}" isn't a site's domain.`);
    if (s.contactedOn === undefined) throw new DriveError(400, `Send contactedOn for ${domain}: the date of the last contact, or null when there was none.`);
    const contactedOn = day(s.contactedOn, domain);
    if (contactedOn && !OUTCOMES.includes(s.outcome as Outcome)) throw new DriveError(400, `Say how the contact with ${domain} ended: outcome ${OUTCOMES.join(", ")}.`);
    return { domain, contactedOn, outcome: contactedOn ? (s.outcome as Outcome) : null, note: contactedOn ? text(s.note, 500) : null, wrongMatch: s.wrongMatch === true };
  });
  const domains = [...new Set(found.map((f) => f.domain))];
  await transaction(async (tx) => {
    // One at a time, so two agents saving at once can't lose a contact.
    await tx.queryRows("SELECT id FROM seo_sites WHERE id = ? FOR NO KEY UPDATE", [sid]);
    const before = new Map((await tx.queryRows<DbRow>(`SELECT ${COLUMNS} FROM seo_outreach WHERE site_id = ?`, [sid])).map((r) => [String(r.domain), r]));
    for (const domain of domains) {
      const row = before.get(domain);
      const old = row ? toContact(row) : null;
      let now: Contact = old ?? { contactedOn: null, outcome: null, note: null, dismissed: [] };
      for (const f of found) if (f.domain === domain) now = mergeContact(now, f);
      // A contact already saved for this site, its parent or a subdomain is no news to whoever said Go ahead.
      const known = [...before.values()].filter((r) => sameSite(String(r.domain), domain) && r.contacted_on === now.contactedOn && r.outcome === now.outcome).map((r) => time(r.found_at));
      const foundAt = now.contactedOn ? new Date(Math.min(Date.now(), ...known)).toISOString() : null;
      await tx.executeQuery(
        `INSERT INTO seo_outreach (id, site_id, domain, contacted_on, outcome, note, found_at, dismissed, looked_in) VALUES (?, ?, ?, ?::date, ?, ?, ?, ?::jsonb, ?::jsonb)
         ON CONFLICT (site_id, domain) DO UPDATE SET contacted_on = EXCLUDED.contacted_on, outcome = EXCLUDED.outcome, note = EXCLUDED.note, found_at = EXCLUDED.found_at,
           dismissed = EXCLUDED.dismissed, looked_in = EXCLUDED.looked_in, checked_at = now(), updated_at = now()`,
        [randomUUID().replace(/-/g, "").slice(0, 16), sid, domain, now.contactedOn, now.outcome, now.note, foundAt, JSON.stringify(now.dismissed), JSON.stringify(lookedIn)],
      );
    }
  });
  const rows = await outreachRows(sid);
  const approvedAt = input.moveId ? await goAhead(input.moveId) : 0;
  const refused: { domain: string; reason: string }[] = [];
  for (const domain of domains) {
    const reason = contactRefusal(rows, domain, approvedAt) ?? (approvedAt ? null : await moveRefusal(sid, domain, input.moveId ?? null));
    if (reason) refused.push({ domain, reason });
  }
  return { saved: domains.length, refused };
}

/** When a person last said Go ahead to this move. A move a person added is their call from the start. */
async function goAhead(moveId: string): Promise<number> {
  const [m] = await queryRows<DbRow>(
    "SELECT m.added_by, (SELECT max(created_at) FROM seo_decisions WHERE move_id = m.id AND decision = 'approved') AS approved_at FROM seo_moves m WHERE m.id = ?",
    [moveId],
  );
  return m?.added_by === "you" ? Infinity : time(m?.approved_at);
}

/**
 * An agent looks for earlier contact before it asks a person to pitch a site (moveId null, or a
 * dropped move it brings back), and again before it hands over the email. A Go ahead stands, unless
 * the contact was found after it.
 */
export async function checkOutreach(siteId: string, domain: string, moveId: string | null, handover = false) {
  if (!domain) throw new DriveError(400, "Say which site this listing is for (targetDomain).");
  const rows = await outreachRows(siteId);
  const own = rows.find((r) => r.domain === domain);
  if (!own || Date.now() - time(own.checked_at) > CHECK_HOURS * 3600_000)
    throw new DriveError(409, `Check first whether someone already contacted ${domain}: search sent email and the CRM or partner list for the domain and the people there, then send what you found to POST /api/outreach.`);
  const approvedAt = handover && moveId ? await goAhead(moveId) : 0;
  const reason = contactRefusal(rows, domain, approvedAt) ?? (handover ? null : await moveRefusal(siteId, domain, moveId));
  if (reason) throw new DriveError(422, reason);
}

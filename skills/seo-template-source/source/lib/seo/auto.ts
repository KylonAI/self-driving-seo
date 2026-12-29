import "server-only";

import { randomUUID } from "node:crypto";
import { executeQuery, queryRows, type DbRow } from "@/lib/db";
import { DriveError, logActivity } from "./drive";
import { readPage, trailOf } from "./fetch";
import { judgeWatch, linksOn, onlyLinksDiffer, pagePath, redirectBlocker, type LinkChange, type LinkSwap, type TrafficDay } from "./safe";

const id = () => randomUUID().replace(/-/g, "").slice(0, 16);
const json = <T>(v: unknown, fallback: T): T => (v == null ? fallback : typeof v === "string" ? (JSON.parse(v) as T) : (v as T));
const HOUR = 3600_000;
const time = (v: unknown) => (v == null ? 0 : new Date(v as string | Date).getTime());
const date = (v: unknown) => new Date(v as string | Date).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Los_Angeles" });
const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/** Days an automatic fix is watched, and how long a page is left alone after any change. */
const WATCH_DAYS = 7;
const PAGES_A_DAY = 20;
/** A check of recent site changes counts for a day and a half, so a daily run always has a fresh one. */
const CHECK_HOURS = 36;
const CLEARED_HOURS = 24;

export interface SafeChange extends LinkChange { path: string; swaps: LinkSwap[] }

async function theSite(): Promise<DbRow> {
  const [site] = await queryRows<DbRow>("SELECT * FROM seo_sites ORDER BY created_at LIMIT 1");
  if (!site) throw new DriveError(404, "Import an audit first.");
  return site;
}

export const changesAreFresh = (site: DbRow) => Date.now() - time(site.changes_checked_at) < CHECK_HOURS * HOUR;
export const CHECK_FIRST = "Check what recently changed on the site first: run the skill's scripts/recent_changes.py, add the site's own change history, and send both to POST /api/site-changes.";

/** The newest change to each page in the last days, by page path. */
export async function recentChanges(siteId: string, days: number): Promise<Map<string, Date>> {
  const rows = await queryRows<DbRow>("SELECT page, max(changed_at) AS at FROM seo_site_changes WHERE site_id = ? AND changed_at > now() - make_interval(days => ?::int) GROUP BY page", [siteId, days]);
  return new Map(rows.map((r) => [String(r.page), new Date(r.at as string | Date)]));
}

/** Pages as the App names them. Throws on one that isn't on the site. */
export function sitePages(pages: unknown, domain: string, max = 100): string[] {
  if (!Array.isArray(pages)) throw new DriveError(400, "pages must be a list of page addresses.");
  if (pages.length > max) throw new DriveError(400, `Up to ${max} pages on one move.`);
  return [...new Set(pages.map((p) => {
    const path = typeof p === "string" && p.trim() ? pagePath(p, domain) : null;
    if (!path) throw new DriveError(400, `"${String(p).slice(0, 120)}" isn't a page on ${domain}.`);
    return path;
  }))];
}

/** Agent: what changed on the site lately. Remembered, so work isn't proposed from an old reading of a page. */
export async function saveSiteChanges(input: { changes?: { page?: string; changedAt?: string; source?: string; summary?: string }[]; reliable?: boolean; note?: string }) {
  const site = await theSite();
  if (!Array.isArray(input.changes)) throw new DriveError(400, "Send changes: [{ page, changedAt, source, summary? }]. An empty list means nothing changed.");
  if (input.changes.length > 2000) throw new DriveError(400, "Up to 2000 changes at a time.");
  if (typeof input.reliable !== "boolean") throw new DriveError(400, "Say whether this covers every recent change: reliable true or false.");
  const rows = new Map<string, object>();
  for (const c of input.changes) {
    const page = pagePath(String(c?.page ?? ""), String(site.domain));
    const at = Date.parse(String(c?.changedAt ?? ""));
    if (!c?.page || !page) throw new DriveError(400, `"${String(c?.page).slice(0, 120)}" isn't a page on ${site.domain}.`);
    if (Number.isNaN(at) || at > Date.now() + 24 * HOUR) throw new DriveError(400, `changedAt for ${page} must be a date that isn't in the future.`);
    const changed_at = new Date(at).toISOString();
    rows.set(`${page} ${changed_at}`, { id: id(), page: page.slice(0, 1024), changed_at, source: str(c.source, 32) ?? "agent", summary: str(c.summary, 500) });
  }
  await executeQuery(
    `INSERT INTO seo_site_changes (id, site_id, page, changed_at, source, summary)
     SELECT x.id, ?::text, x.page, x.changed_at, x.source, x.summary FROM jsonb_to_recordset(?::jsonb) AS x(id text, page text, changed_at timestamptz, source text, summary text)
     ON CONFLICT (site_id, page, changed_at) DO UPDATE SET summary = COALESCE(EXCLUDED.summary, seo_site_changes.summary), updated_at = now()`,
    [String(site.id), JSON.stringify([...rows.values()])],
  );
  await executeQuery("DELETE FROM seo_site_changes WHERE site_id = ? AND changed_at < now() - interval '90 days'", [String(site.id)]);
  await executeQuery("UPDATE seo_sites SET changes_checked_at = now(), changes_reliable = ?, changes_note = ?, updated_at = now() WHERE id = ?", [input.reliable, str(input.note, 1000), String(site.id)]);
  return { saved: rows.size };
}

/** Why this site can't publish by itself right now, or null. */
function siteBlocker(site: DbRow): string | null {
  if (!site.auto_publish_fixes) return "Publishing small fixes without asking is off. A person turns it on, on the Strategy page.";
  if (!["github", "cms", "kylon_app"].includes(String(site.publish_via))) return "This site is published by hand, so a person publishes every change.";
  return null;
}

/**
 * Agent: asks to publish a fix without a person. The App checks it itself: only link addresses
 * change, the old address permanently redirects to the new one, and nothing else happened on the
 * page lately. Cleared for a day; anything else goes to a person the usual way.
 */
export async function clearForPublishing(moveId: string, input: { changes?: Partial<LinkChange>[] }) {
  const site = await theSite();
  const sid = String(site.id);
  const domain = String(site.domain);
  const blocked = siteBlocker(site);
  if (blocked) throw new DriveError(409, blocked);
  const [m] = await queryRows<DbRow>("SELECT * FROM seo_moves WHERE id = ? AND site_id = ?", [moveId, sid]);
  if (!m) throw new DriveError(404, "No such move.");
  if (m.kind !== "fix") throw new DriveError(409, "Only a fix can go out without asking. A person publishes pages, wording and listings.");
  if (m.stage !== "proposed" && m.stage !== "drafting") throw new DriveError(409, "Only a proposed fix or one being drafted can be cleared.");
  if (m.reverted_at) throw new DriveError(409, "A person took this fix back, so it needs their go-ahead.");
  if (!changesAreFresh(site)) throw new DriveError(409, CHECK_FIRST);
  if (!site.changes_reliable) throw new DriveError(409, "The last check couldn't see every recent change on the site, so a person publishes this one.");
  const [alert] = await queryRows<DbRow>("SELECT page FROM seo_watch_items WHERE site_id = ? AND move_id IS NOT NULL AND (status = 'alert' OR decision = 'revert') LIMIT 1", [sid]);
  if (alert) throw new DriveError(409, `${alert.page} waits for a decision or is being put back. Nothing else goes out by itself until that is settled.`);

  if (!Array.isArray(input.changes) || !input.changes.length) throw new DriveError(400, "Send changes: [{ page, before, after }].");
  if (input.changes.length > 100) throw new DriveError(400, "Up to 100 changes in one fix.");
  const changes: SafeChange[] = input.changes.map((c) => {
    const [path] = sitePages([c?.page], domain);
    if (typeof c?.before !== "string" || typeof c?.after !== "string" || c.before.length > 5000 || c.after.length > 5000) throw new DriveError(400, `Send before and after for ${path}, up to 5,000 characters each.`);
    const differ = onlyLinksDiffer(c.before, c.after);
    if (!differ.ok) throw new DriveError(422, `${path}: ${differ.reason}`);
    return { page: `https://${domain}${path}`, path, before: c.before, after: c.after, swaps: differ.swaps };
  });
  const pages = [...new Set(changes.map((c) => c.path))];
  const back = (await queryRows<DbRow>("SELECT pages FROM seo_moves WHERE site_id = ? AND reverted_at IS NOT NULL", [sid])).flatMap((r) => json<string[]>(r.pages, []));
  const again = pages.find((p) => back.includes(p));
  if (again) throw new DriveError(409, `A person took an automatic fix back on ${again}, so changes there need their go-ahead.`);
  const [today] = await queryRows<DbRow>("SELECT COALESCE(sum(jsonb_array_length(pages)), 0)::int AS n FROM seo_moves WHERE site_id = ? AND id <> ? AND cleared_at > now() - interval '24 hours'", [sid, moveId]);
  if (Number(today?.n ?? 0) + pages.length > PAGES_A_DAY) throw new DriveError(409, `At most ${PAGES_A_DAY} pages change by themselves in a day. The rest can wait for tomorrow or for a person.`);
  const changed = await recentChanges(sid, WATCH_DAYS);
  const watched = (await queryRows<DbRow>("SELECT page FROM seo_watch_items WHERE site_id = ? AND status <> 'done'", [sid])).map((w) => pagePath(String(w.page), domain));
  for (const p of pages) {
    const at = changed.get(p);
    if (at) throw new DriveError(409, `${p} changed on ${date(at)}. A page that changed in the last ${WATCH_DAYS} days needs a person, so a drop can be traced to one change.`);
    if (watched.includes(p)) throw new DriveError(409, `${p} is still being watched after an earlier change, so a person publishes this one.`);
  }
  // A path like /pricing opens where the site itself does, with or without www.
  const home = (await trailOf(`https://${domain}/`)).at(-1);
  if (home?.status !== 200 || !pagePath(home.url, domain)) throw new DriveError(422, `${domain} couldn't be read, so nothing goes out by itself.`);
  const swaps = new Map<string, [string, string]>();
  for (const c of changes) for (const s of c.swaps) {
    const [from, to] = [new URL(s.from, home.url).toString(), new URL(s.to, home.url).toString()];
    swaps.set(`${from} ${to}`, [from, to]);
  }
  if (swaps.size > PAGES_A_DAY) throw new DriveError(400, `Up to ${PAGES_A_DAY} different links in one fix.`);
  const blockers = await Promise.all([...swaps.values()].map(async ([from, to]) => redirectBlocker(from, to, await trailOf(from))));
  const why = blockers.find(Boolean);
  if (why) throw new DriveError(422, why);

  // Only while it is still where it was: a person may have dropped it during the checks.
  const saved = await queryRows<DbRow>(
    "UPDATE seo_moves SET safe_changes = ?::jsonb, pages = ?::jsonb, cleared_at = now(), evidence_at = now(), stage = 'drafting', updated_at = now() WHERE id = ? AND stage IN ('proposed', 'drafting') RETURNING id",
    [JSON.stringify(changes), JSON.stringify(pages), moveId],
  );
  if (!saved.length) throw new DriveError(409, "This move changed while it was being checked. Read it again.");
  return { cleared: true, pages, until: new Date(Date.now() + CLEARED_HOURS * HOUR).toISOString() };
}

/**
 * Agent: a cleared fix is on the live site. The App looks for the new links there itself, starts the
 * 7-day watch and logs it with Undo.
 */
export async function publishedByItself(m: DbRow) {
  const site = await theSite();
  const sid = String(site.id);
  const moveId = String(m.id);
  const changes = json<SafeChange[]>(m.safe_changes, []);
  if (!changes.length || !m.cleared_at) throw new DriveError(409, "A person publishes this move. Set it to your_turn with a link to the draft.");
  const blocked = siteBlocker(site);
  if (blocked) throw new DriveError(409, `${blocked} Set this move to your_turn.`);
  if (Date.now() - time(m.cleared_at) > CLEARED_HOURS * HOUR) throw new DriveError(409, "This fix was cleared more than a day ago. Clear it again before publishing.");
  const pages = [...new Set(changes.map((c) => c.path))];
  const missing = (await Promise.all(pages.map(async (path) => {
    const url = `https://${site.domain}${path}`;
    const html = await readPage(url, 3_000_000);
    if (html == null) return `${path} couldn't be read`;
    const links = linksOn(html, url);
    const gone = changes.filter((c) => c.path === path).flatMap((c) => c.swaps).find((s) => !links.has(new URL(s.to, url).toString()));
    return gone ? `${path} doesn't link to ${gone.to} yet` : null;
  }))).find(Boolean);
  if (missing) throw new DriveError(409, `Not live yet: ${missing}. Check the live page and send this again, or put the change back.`);

  const moved = await queryRows<DbRow>("UPDATE seo_moves SET stage = 'live', live_at = now(), updated_at = now() WHERE id = ? AND stage = 'drafting' RETURNING id", [moveId]);
  if (!moved.length) throw new DriveError(409, "This move is no longer being drafted.");
  const old = await queryRows<DbRow>("SELECT id, page FROM seo_watch_items WHERE site_id = ?", [sid]);
  for (const path of pages) {
    const url = `https://${site.domain}${path}`;
    // One row a page: a finished watch on it, however it was written, becomes this one.
    const row = old.find((w) => pagePath(String(w.page), String(site.domain)) === path);
    if (row) await executeQuery("UPDATE seo_watch_items SET move_id = ?, days = ?, published_at = now(), live_check = 'new links live', traffic_note = NULL, status = 'watching', decision = NULL, decided_by = NULL, updated_at = now() WHERE id = ?", [moveId, WATCH_DAYS, String(row.id)]);
    else await executeQuery("INSERT INTO seo_watch_items (id, site_id, page, published_at, live_check, status, move_id, days) VALUES (?, ?, ?, now(), 'new links live', 'watching', ?, ?)", [id(), sid, url, moveId, WATCH_DAYS]);
    await executeQuery("INSERT INTO seo_site_changes (id, site_id, page, changed_at, source, summary) VALUES (?, ?, ?, now(), 'self-driving seo', ?) ON CONFLICT DO NOTHING", [id(), sid, path, String(m.title).slice(0, 500)]);
  }
  await logActivity({ kind: "publish:fix", text: `Published: ${m.title}`, detail: `${pages.length} page${pages.length === 1 ? "" : "s"}, link addresses only. Watched for ${WATCH_DAYS} days.`, undo: { moveId, revert: true } });
}

/** A person wants an automatic fix put back. The daily drive restores the old links, then says so. */
export async function askToRevert(moveId: string, by: string): Promise<boolean> {
  const rows = await queryRows<DbRow>(
    "UPDATE seo_watch_items SET decision = 'revert', decided_by = ?, status = 'alert', traffic_note = 'Being put back.', updated_at = now() WHERE move_id = ? AND decision IS DISTINCT FROM 'reverted' RETURNING id",
    [by, moveId],
  );
  if (rows.length) await executeQuery("UPDATE seo_moves SET reverted_at = now(), result = 'Being put back', updated_at = now() WHERE id = ?", [moveId]);
  return rows.length > 0;
}

/** A person's answer to an alert on an automatic fix. */
export async function decideWatch(watchId: string, decision: "keep" | "revert", by: string) {
  const [w] = await queryRows<DbRow>("SELECT * FROM seo_watch_items WHERE id = ?", [watchId]);
  if (!w?.move_id) throw new DriveError(404, "No automatic fix is being watched there.");
  if (w.status !== "alert" || w.decision === "revert" || w.decision === "reverted") throw new DriveError(409, "This page isn't waiting for a decision.");
  await executeQuery("INSERT INTO seo_decisions (id, site_id, move_id, kind, decision, decided_by) VALUES (?, ?, ?, 'watch:fix', ?, ?)", [id(), String(w.site_id), String(w.move_id), decision === "keep" ? "approved" : "undone", by]);
  if (decision === "revert") await askToRevert(String(w.move_id), by);
  else await executeQuery("UPDATE seo_watch_items SET decision = 'keep', decided_by = ?, status = 'watching', updated_at = now() WHERE id = ?", [by, watchId]);
}

export interface AutoWatchInput { pageOk?: boolean; liveCheck?: string; daily?: Partial<TrafficDay>[]; dataFrom?: string; dataThrough?: string; reverted?: boolean }

/**
 * The daily reading of a page that was published without asking. The App works out the status, so
 * an alert never depends on the agent's judgment. newAlert is true once: that is when to ask a person.
 */
export async function readAutoWatch(w: DbRow, input: AutoWatchInput) {
  const watchId = String(w.id);
  const reply = (status: string, note: string | null, newAlert = false) => ({ id: watchId, status, note, newAlert, moveId: String(w.move_id) });
  if (input.reverted) {
    if (w.decision !== "revert") throw new DriveError(409, "No person asked to put this page back.");
    await executeQuery("UPDATE seo_watch_items SET decision = 'reverted', status = 'done', live_check = 'old links back', traffic_note = 'Put back.', updated_at = now() WHERE id = ?", [watchId]);
    await executeQuery("INSERT INTO seo_site_changes (id, site_id, page, changed_at, source, summary) VALUES (?, ?, ?, now(), 'self-driving seo', 'Put an automatic fix back') ON CONFLICT DO NOTHING", [id(), String(w.site_id), pagePath(String(w.page), (await theSite()).domain as string) ?? String(w.page)]);
    const [left] = await queryRows<DbRow>("SELECT count(*)::int AS n FROM seo_watch_items WHERE move_id = ? AND decision = 'revert'", [String(w.move_id)]);
    if (!Number(left?.n ?? 0)) await executeQuery("UPDATE seo_moves SET stage = 'dropped', result = 'Reverted', updated_at = now() WHERE id = ?", [String(w.move_id)]);
    return reply("done", "Put back.");
  }
  if (typeof input.pageOk !== "boolean") throw new DriveError(400, "Say whether the page is up with its tags and the new links in place: pageOk true or false.");
  const live = str(input.liveCheck, 32);
  // A finished watch, an open question and a page being put back stay as they are.
  if (w.status === "done" || w.status === "alert") {
    if (live && w.status === "alert") await executeQuery("UPDATE seo_watch_items SET live_check = ?, updated_at = now() WHERE id = ?", [live, watchId]);
    return reply(String(w.status), (w.traffic_note as string) ?? null);
  }
  const DATE = /^\d{4}-\d{2}-\d{2}$/;
  for (const d of [input.dataFrom, input.dataThrough]) if (d !== undefined && !DATE.test(String(d))) throw new DriveError(400, "dataFrom and dataThrough must be YYYY-MM-DD.");
  if (input.daily !== undefined && (!Array.isArray(input.daily) || input.daily.length > 100 || !input.dataFrom || !input.dataThrough))
    throw new DriveError(400, "Send daily with dataFrom and dataThrough, the range you read, up to 100 days.");
  const daily = input.daily?.map((d) => {
    if (!DATE.test(String(d?.date)) || ![d?.clicks, d?.impressions].every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0)) throw new DriveError(400, "daily is [{ date: YYYY-MM-DD, clicks, impressions }].");
    return d as TrafficDay;
  });
  const v = input.pageOk
    ? judgeWatch({ publishedAt: new Date(w.published_at as string | Date).toISOString(), days: Number(w.days), now: new Date().toISOString(), keep: w.decision === "keep", daily, dataFrom: input.dataFrom, dataThrough: input.dataThrough })
    : { status: "alert" as const, note: `The page isn't right any more${live ? `: ${live}` : ""}.` };
  const changed = await queryRows<DbRow>(
    `UPDATE seo_watch_items SET status = ?::text, traffic_note = ?::text, live_check = COALESCE(?::text, live_check), decision = CASE WHEN ?::text = 'alert' THEN NULL ELSE decision END, updated_at = now()
     WHERE id = ? AND status = 'watching' RETURNING id`,
    [v.status, v.note, live, v.status, watchId],
  );
  if (!changed.length) return reply(String(w.status), (w.traffic_note as string) ?? null);
  if (v.status === "done") {
    const [open] = await queryRows<DbRow>("SELECT count(*)::int AS n FROM seo_watch_items WHERE move_id = ? AND status <> 'done'", [String(w.move_id)]);
    if (!Number(open?.n ?? 0)) await executeQuery("UPDATE seo_moves SET stage = 'measured', result = COALESCE(result, ?), result_checked_at = now(), updated_at = now() WHERE id = ? AND stage = 'live'", [v.note, String(w.move_id)]);
  }
  return reply(v.status, v.note, v.status === "alert");
}

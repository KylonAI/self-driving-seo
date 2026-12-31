import "server-only";

import { randomUUID } from "node:crypto";
import { executeQuery, queryRows, transaction, type DbRow, type Tx } from "@/lib/db";
import { DriveError } from "./drive";
import { readPage, trailOf } from "./fetch";
import { historyGap, judgeWatch, linksOn, onlyLinksDiffer, onSite, pagePath, redirectBlocker, type LinkChange, type LinkSwap, type SiteHistory, type TrafficDay } from "./safe";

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

/** Holds the site while pages are counted and claimed, so two requests at once can't both pass. */
async function lockSite(tx: Tx, siteId: string): Promise<DbRow> {
  const [site] = await tx.queryRows<DbRow>("SELECT * FROM seo_sites WHERE id = ? FOR NO KEY UPDATE", [siteId]);
  return site;
}

type Counts = Record<string, Record<string, number>>;

/** How often each of these addresses is linked on the live page now. Null when it can't be read. */
async function countLinks(domain: string, path: string, swaps: LinkSwap[]): Promise<Record<string, number> | null> {
  const url = `https://${domain}${path}`;
  const html = await readPage(url, 3_000_000, domain);
  if (html == null) return null;
  const links = linksOn(html, url);
  return Object.fromEntries(swaps.flatMap((s) => [s.from, s.to]).map((a) => [a, links.get(new URL(a, url).toString()) ?? 0]));
}

const swapsOn = (changes: SafeChange[], path: string) => changes.filter((c) => c.path === path).flatMap((c) => c.swaps);

/** Published without asking, so its pages, stage and lines belong to the App until a person takes it back. */
export const isAutomatic = (m: DbRow) => (m.stage === "live" || m.stage === "measured") && json<SafeChange[]>(m.safe_changes, []).length > 0;

export const changesAreFresh = (site: DbRow) => Date.now() - time(site.changes_checked_at) < CHECK_HOURS * HOUR;
export const CHECK_FIRST = "Check what recently changed on the site first: run the skill's scripts/recent_changes.py, add the site's own change history, and send both to POST /api/site-changes.";

/** The newest change to each page in the last days, by page path. */
export async function recentChanges(siteId: string, days: number, db: Pick<Tx, "queryRows"> = { queryRows }): Promise<Map<string, Date>> {
  const rows = await db.queryRows<DbRow>("SELECT page, max(changed_at) AS at FROM seo_site_changes WHERE site_id = ? AND changed_at > now() - make_interval(days => ?::int) GROUP BY page", [siteId, days]);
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

/**
 * Agent: what changed on the site lately. Remembered, so work isn't proposed from an old reading of a page.
 * It only lets fixes go out without asking when the site's own change history was read, not just its sitemap.
 */
export async function saveSiteChanges(input: { changes?: { page?: string; changedAt?: string; source?: string; summary?: string }[]; reliable?: boolean; siteHistory?: SiteHistory | null; note?: string }) {
  const site = await theSite();
  if (!Array.isArray(input.changes)) throw new DriveError(400, "Send changes: [{ page, changedAt, source, summary? }]. An empty list means nothing changed.");
  if (input.changes.length > 2000) throw new DriveError(400, "Up to 2000 changes at a time.");
  if (typeof input.reliable !== "boolean") throw new DriveError(400, "Say whether this covers every recent change: reliable true or false.");
  const gap = historyGap(input.siteHistory, (site.publish_via as string) ?? null, Date.now());
  const reliable = input.reliable && !gap;
  const note = [gap, str(input.note, 1000)].filter(Boolean).join(" ") || null;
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
  await executeQuery("UPDATE seo_sites SET changes_checked_at = now(), changes_reliable = ?, changes_note = ?, updated_at = now() WHERE id = ?", [reliable, note, String(site.id)]);
  return { saved: rows.size, reliable, note };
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
  if (!changesAreFresh(site)) throw new DriveError(409, CHECK_FIRST);
  if (!site.changes_reliable) throw new DriveError(409, "The last check couldn't see every recent change on the site, so a person publishes this one." + (site.changes_note ? ` ${site.changes_note}` : ""));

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
  if (pages.length > PAGES_A_DAY) throw new DriveError(409, `At most ${PAGES_A_DAY} pages change by themselves in a day.`);
  await checkPages({ queryRows }, sid, domain, moveId, pages);
  // A path like /pricing opens where the site itself does, with or without www.
  const home = (await trailOf(`https://${domain}/`, domain)).at(-1);
  if (home?.status !== 200 || !pagePath(home.url, domain)) throw new DriveError(422, `${domain} couldn't be read, so nothing goes out by itself.`);
  const swaps = new Map<string, [string, string]>();
  for (const c of changes) for (const s of c.swaps) {
    const [from, to] = [new URL(s.from, home.url).toString(), new URL(s.to, home.url).toString()];
    swaps.set(`${from} ${to}`, [from, to]);
  }
  if (swaps.size > PAGES_A_DAY) throw new DriveError(400, `Up to ${PAGES_A_DAY} different links in one fix.`);
  const blockers = await Promise.all([...swaps.values()].map(async ([from, to]) => redirectBlocker(from, to, onSite(new URL(from), domain) ? await trailOf(from, domain) : [], domain)));
  const why = blockers.find(Boolean);
  if (why) throw new DriveError(422, why);

  const counts: Counts = {};
  await Promise.all(pages.map(async (path) => {
    const found = await countLinks(domain, path, swapsOn(changes, path));
    if (!found) throw new DriveError(422, `${path} couldn't be read, so a person publishes this one.`);
    const gone = swapsOn(changes, path).find((s) => !found[s.from]);
    if (gone) throw new DriveError(422, `${path} doesn't link to ${gone.from} now, so the App couldn't tell when this fix is live. A person publishes it.`);
    counts[path] = found;
  }));

  await transaction(async (tx) => {
    const now = await lockSite(tx, sid);
    const off = siteBlocker(now);
    if (off) throw new DriveError(409, off);
    await checkPages(tx, sid, domain, moveId, pages);
    // Only while it is still where it was: a person may have dropped it during the checks.
    const saved = await tx.queryRows<DbRow>(
      "UPDATE seo_moves SET safe_changes = ?::jsonb, link_counts = ?::jsonb, pages = ?::jsonb, cleared_at = now(), evidence_at = now(), stage = 'drafting', updated_at = now() WHERE id = ? AND stage IN ('proposed', 'drafting') RETURNING id",
      [JSON.stringify(changes), JSON.stringify(counts), JSON.stringify(pages), moveId],
    );
    if (!saved.length) throw new DriveError(409, "This move changed while it was being checked. Read it again.");
  });
  return { cleared: true, pages, until: new Date(Date.now() + CLEARED_HOURS * HOUR).toISOString() };
}

/** Each fix a person declined or took back, with the pages it was about. */
const saidNo = (db: Pick<Tx, "queryRows">, sid: string) =>
  db.queryRows<DbRow>("SELECT move_id, pages, created_at FROM seo_decisions WHERE site_id = ? AND (decision = 'undone' OR (decision = 'not_now' AND kind IN ('propose:fix', 'publish:fix')))", [sid]);

/** Why these pages can't change by themselves now. Asked before the slow checks, and again under the lock. */
async function checkPages(db: Pick<Tx, "queryRows">, sid: string, domain: string, moveId: string, pages: string[]) {
  const [alert] = await db.queryRows<DbRow>("SELECT page FROM seo_watch_items WHERE site_id = ? AND move_id IS NOT NULL AND status = 'alert' LIMIT 1", [sid]);
  if (alert) throw new DriveError(409, `${alert.page} waits for a decision or is being put back. Nothing else goes out by itself until that is settled.`);

  // A person's no holds for the pages it was about, whatever became of the move since.
  const answers = await saidNo(db, sid);
  if (answers.some((d) => d.move_id === moveId)) throw new DriveError(409, "A person said no to this fix, so it needs their go-ahead.");
  const no = new Set(answers.flatMap((d) => json<string[]>(d.pages, [])));
  const again = pages.find((p) => no.has(p));
  if (again) throw new DriveError(409, `A person said no to a fix on ${again} or took one back, so changes there need their go-ahead.`);

  // One fix a page: a clearance holds its pages until that fix is live, dropped or handed to a person.
  const held = await db.queryRows<DbRow>("SELECT title, safe_changes FROM seo_moves WHERE site_id = ? AND id <> ? AND stage = 'drafting' AND cleared_at IS NOT NULL", [sid, moveId]);
  const holds = held.map((h) => ({ title: h.title, pages: [...new Set(json<SafeChange[]>(h.safe_changes, []).map((c) => c.path))] }));
  for (const h of holds) {
    const p = pages.find((x) => h.pages.includes(x));
    if (p) throw new DriveError(409, `${p} is already being changed by "${h.title}". Finish or drop that one first.`);
  }
  const [out] = await db.queryRows<DbRow>("SELECT count(*)::int AS n FROM seo_watch_items WHERE site_id = ? AND move_id IS NOT NULL AND published_at > now() - interval '24 hours'", [sid]);
  const used = Number(out?.n ?? 0) + holds.reduce((n, h) => n + h.pages.length, 0);
  if (used + pages.length > PAGES_A_DAY) throw new DriveError(409, `At most ${PAGES_A_DAY} pages change by themselves in a day. The rest can wait for tomorrow or for a person.`);

  const changed = await recentChanges(sid, WATCH_DAYS, db);
  const watched = (await db.queryRows<DbRow>("SELECT page FROM seo_watch_items WHERE site_id = ? AND status <> 'done'", [sid])).map((w) => pagePath(String(w.page), domain));
  for (const p of pages) {
    const at = changed.get(p);
    if (at) throw new DriveError(409, `${p} changed on ${date(at)}. A page that changed in the last ${WATCH_DAYS} days needs a person, so a drop can be traced to one change.`);
    if (watched.includes(p)) throw new DriveError(409, `${p} is still being watched after an earlier change, so a person publishes this one.`);
  }
}

/**
 * Agent: a cleared fix is on the live site. The App counts the links there itself: fewer old ones and
 * more new ones than before. Then it starts the 7-day watch and logs the fix with Undo. One that went
 * live after its clearance ended is still recorded, and a person is asked about it at once.
 */
export async function publishedByItself(m: DbRow) {
  const site = await theSite();
  const sid = String(site.id);
  const domain = String(site.domain);
  const moveId = String(m.id);
  const changes = json<SafeChange[]>(m.safe_changes, []);
  if (!changes.length || !m.cleared_at) throw new DriveError(409, "A person publishes this move. Set it to your_turn with a link to the draft.");
  const pages = [...new Set(changes.map((c) => c.path))];
  const before = json<Counts>(m.link_counts, {});
  const counts: Counts = {};
  const missing = (await Promise.all(pages.map(async (path) => {
    const swaps = swapsOn(changes, path);
    const found = await countLinks(domain, path, swaps);
    if (!found) return `${path} couldn't be read`;
    counts[path] = found;
    const was = (a: string) => before[path]?.[a] ?? 0;
    const old = swaps.find((s) => found[s.from] >= was(s.from));
    if (old) return `${path} still links to ${old.from}`;
    const next = swaps.find((s) => found[s.to] <= was(s.to));
    return next ? `${path} doesn't link to ${next.to} yet` : null;
  }))).find(Boolean);

  return transaction(async (tx) => {
    const now = await lockSite(tx, sid);
    const old = await tx.queryRows<DbRow>("SELECT id, page, decision FROM seo_watch_items WHERE site_id = ?", [sid]);
    const rowOf = (path: string) => old.find((w) => pagePath(String(w.page), domain) === path);
    // A person's Undo comes first: taking the page over here would lose it.
    const back = pages.find((p) => rowOf(p)?.decision === "revert");
    if (back) throw new DriveError(409, `A person took back an earlier fix on ${back}. Put back whatever part of this one is already live, then restore that page's old links.`);
    const blocked = siteBlocker(now);
    const refused = (await saidNo(tx, sid)).some((d) => time(d.created_at) > time(m.cleared_at) && json<string[]>(d.pages, []).some((p) => pages.includes(p)));
    const late = blocked ? "after publishing without asking was turned off"
      : refused ? "after a person said no to a fix on the same page"
      : Date.now() - time(m.cleared_at) > CLEARED_HOURS * HOUR ? "more than a day after it was checked" : null;
    if (missing) {
      const undo = "Put back whatever part of this fix is already live, then";
      if (blocked) throw new DriveError(409, `${blocked} ${undo} set this move to your_turn.`);
      if (refused) throw new DriveError(409, `A person said no to a fix on the same page since this one was cleared. ${undo} set this move to your_turn.`);
      if (late) throw new DriveError(409, `This fix was cleared more than a day ago. ${undo} clear it again before publishing.`);
      throw new DriveError(409, `Not live yet: ${missing}. Check the live page and send this again, or put the change back.`);
    }
    const moved = await tx.queryRows<DbRow>("UPDATE seo_moves SET stage = 'live', live_at = now(), link_counts = ?::jsonb, updated_at = now() WHERE id = ? AND stage = 'drafting' AND cleared_at IS NOT NULL RETURNING id", [JSON.stringify(counts), moveId]);
    if (!moved.length) throw new DriveError(409, "This move is no longer being drafted, so put the change back.");
    const note = late ? `Went live ${late}.` : null;
    for (const path of pages) {
      const row = [moveId, WATCH_DAYS, note, late ? "alert" : "watching", late ? "late" : null];
      // One row a page: an earlier watch on it, however it was written, becomes this one.
      const had = rowOf(path);
      if (had) await tx.executeQuery("UPDATE seo_watch_items SET move_id = ?, days = ?, traffic_note = ?, status = ?, alert_kind = ?, published_at = now(), live_check = 'new links live', kept = '[]'::jsonb, decision = NULL, decided_by = NULL, updated_at = now() WHERE id = ?", [...row, String(had.id)]);
      else await tx.executeQuery("INSERT INTO seo_watch_items (move_id, days, traffic_note, status, alert_kind, id, site_id, page, published_at, live_check) VALUES (?, ?, ?, ?, ?, ?, ?, ?, now(), 'new links live')", [...row, id(), sid, `https://${domain}${path}`]);
      await tx.executeQuery("INSERT INTO seo_site_changes (id, site_id, page, changed_at, source, summary) VALUES (?, ?, ?, now(), 'self-driving seo', ?) ON CONFLICT DO NOTHING", [id(), sid, path, String(m.title).slice(0, 500)]);
    }
    await tx.executeQuery("INSERT INTO seo_activity (id, site_id, kind, text, detail, undo) VALUES (?, ?, 'publish:fix', ?, ?, ?)", [
      id(), sid, `Published: ${m.title}`.slice(0, 500), `${pages.length} page${pages.length === 1 ? "" : "s"}, link addresses only. Watched for ${WATCH_DAYS} days.${note ? ` ${note}` : ""}`, JSON.stringify({ moveId, revert: true }),
    ]);
    return { live: true, pages, newAlert: Boolean(late), note };
  });
}

/**
 * A person wants an automatic fix put back. The daily drive restores the old links, then says so.
 * False when none of its pages are its own any more, because a later fix took them over. When only
 * some are, the rest say so where the person looks. Holds the site, so a fix going live at the same
 * moment can't take a page over in between.
 */
export async function askToRevert(moveId: string, by: string): Promise<boolean> {
  const site = await theSite();
  return transaction(async (tx) => {
    await lockSite(tx, String(site.id));
    const rows = await tx.queryRows<DbRow>(
      "UPDATE seo_watch_items SET decision = 'revert', decided_by = ?, status = 'alert', traffic_note = 'Being put back.', updated_at = now() WHERE move_id = ? AND decision IS DISTINCT FROM 'reverted' AND decision IS DISTINCT FROM 'revert' RETURNING id",
      [by, moveId],
    );
    if (!rows.length) return false;
    const [m] = await tx.queryRows<DbRow>("UPDATE seo_moves SET reverted_at = now(), result = 'Being put back', updated_at = now() WHERE id = ? RETURNING pages", [moveId]);
    const pages = json<string[]>(m?.pages, []);
    const own = (await tx.queryRows<DbRow>("SELECT page FROM seo_watch_items WHERE move_id = ?", [moveId])).map((w) => pagePath(String(w.page), String(site.domain)));
    const taken = pages.filter((p) => !own.includes(p));
    if (taken.length) await tx.executeQuery("UPDATE seo_watch_items SET traffic_note = ? WHERE move_id = ? AND decision = 'revert'", [`Being put back. Not on ${taken.join(", ")}: a later fix changed ${taken.length === 1 ? "that page" : "those pages"}, so undo that one too if you want it back.`, moveId]);
    await tx.executeQuery("INSERT INTO seo_decisions (id, site_id, move_id, kind, decision, decided_by, pages) VALUES (?, ?, ?, 'watch:fix', 'undone', ?, ?::jsonb)", [id(), String(site.id), moveId, by, JSON.stringify(pages)]);
    return true;
  });
}

/** A person's answer to an alert on an automatic fix. Keep on a page being put back settles it as it is. */
export async function decideWatch(watchId: string, decision: "keep" | "revert", by: string) {
  const [w] = await queryRows<DbRow>("SELECT * FROM seo_watch_items WHERE id = ?", [watchId]);
  if (!w?.move_id) throw new DriveError(404, "No automatic fix is being watched there.");
  if (w.status !== "alert") throw new DriveError(409, "This page isn't waiting for a decision.");
  const moveId = String(w.move_id);
  if (decision === "revert") {
    await askToRevert(moveId, by);
    return;
  }
  await transaction(async (tx) => {
    const settled = w.decision === "revert";
    const kept = [...new Set([...json<string[]>(w.kept, []), String(w.alert_kind ?? "traffic")])];
    const [saved] = await tx.queryRows<DbRow>(
      `UPDATE seo_watch_items SET decision = 'keep', decided_by = ?, kept = ?::jsonb, status = ?, traffic_note = CASE WHEN ?::boolean THEN 'A person settled this page as it is.' ELSE traffic_note END, updated_at = now()
       WHERE id = ? AND status = 'alert' AND decision IS NOT DISTINCT FROM ?::text RETURNING id`,
      [by, JSON.stringify(kept), settled ? "done" : "watching", String(settled), watchId, (w.decision as string) ?? null],
    );
    if (!saved) throw new DriveError(409, "This page just changed. Read it again.");
    await tx.executeQuery("INSERT INTO seo_decisions (id, site_id, move_id, kind, decision, decided_by) VALUES (?, ?, ?, 'watch:fix', 'approved', ?)", [id(), String(w.site_id), moveId, by]);
    if (settled) await finishRevert(tx, moveId);
  });
}

/** Once no page of a fix is still being put back, its move is closed. */
async function finishRevert(tx: Tx, moveId: string) {
  const rows = await tx.queryRows<DbRow>("SELECT decision FROM seo_watch_items WHERE move_id = ?", [moveId]);
  if (rows.some((r) => r.decision === "revert")) return;
  const back = rows.some((r) => r.decision === "reverted");
  await tx.executeQuery("UPDATE seo_moves SET stage = ?, result = ?, updated_at = now() WHERE id = ?", [back ? "dropped" : "measured", back ? "Reverted" : "Settled as it is by a person", moveId]);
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
    const site = await theSite();
    const domain = String(site.domain);
    const path = pagePath(String(w.page), domain) ?? "/";
    const [m] = await queryRows<DbRow>("SELECT safe_changes, link_counts FROM seo_moves WHERE id = ?", [String(w.move_id)]);
    const swaps = swapsOn(json<SafeChange[]>(m?.safe_changes, []), path);
    const live = json<Counts>(m?.link_counts, {})[path] ?? {};
    const found = await countLinks(domain, path, swaps);
    if (!found) throw new DriveError(409, `${path} couldn't be read. Try again in a few minutes.`);
    const gone = swaps.find((s) => found[s.from] <= (live[s.from] ?? 0));
    if (!swaps.length || gone) throw new DriveError(409, `${path} doesn't have ${gone ? `the old link to ${gone.from}` : "the old link"} back yet. If it can't be put back, tell the person; they can settle it in the App.`);
    return transaction(async (tx) => {
      const [done] = await tx.queryRows<DbRow>("UPDATE seo_watch_items SET decision = 'reverted', status = 'done', live_check = 'old links back', traffic_note = 'Put back.', updated_at = now() WHERE id = ? AND decision = 'revert' RETURNING id", [watchId]);
      if (!done) throw new DriveError(409, "This page just changed. Read it again.");
      await tx.executeQuery("INSERT INTO seo_site_changes (id, site_id, page, changed_at, source, summary) VALUES (?, ?, ?, now(), 'self-driving seo', 'Put an automatic fix back') ON CONFLICT DO NOTHING", [id(), String(w.site_id), path]);
      await finishRevert(tx, String(w.move_id));
      return reply("done", "Put back.");
    });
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
  const kept = json<string[]>(w.kept, []);
  const broken = !input.pageOk && !kept.includes("page");
  const v = broken
    ? { status: "alert" as const, note: `The page isn't right any more${live ? `: ${live}` : ""}.` }
    : judgeWatch({ publishedAt: new Date(w.published_at as string | Date).toISOString(), days: Number(w.days), now: new Date().toISOString(), keep: kept.includes("traffic"), daily, dataFrom: input.dataFrom, dataThrough: input.dataThrough });
  // Someone kept the page as it was then; once it is right again, a new break is a new question.
  const still = input.pageOk ? kept.filter((k) => k !== "page") : kept;
  const changed = await queryRows<DbRow>(
    `UPDATE seo_watch_items SET status = ?::text, traffic_note = ?::text, live_check = COALESCE(?::text, live_check), alert_kind = ?::text, kept = ?::jsonb,
       decision = CASE WHEN ?::text = 'alert' THEN NULL ELSE decision END, updated_at = now()
     WHERE id = ? AND status = 'watching' RETURNING id`,
    [v.status, v.note, live, v.status === "alert" ? (broken ? "page" : "traffic") : null, JSON.stringify(still), v.status, watchId],
  );
  if (!changed.length) return reply(String(w.status), (w.traffic_note as string) ?? null);
  if (v.status === "done") {
    const [open] = await queryRows<DbRow>("SELECT count(*)::int AS n FROM seo_watch_items WHERE move_id = ? AND status <> 'done'", [String(w.move_id)]);
    if (!Number(open?.n ?? 0)) await executeQuery("UPDATE seo_moves SET stage = 'measured', result = COALESCE(result, ?), result_checked_at = now(), updated_at = now() WHERE id = ? AND stage = 'live'", [v.note, String(w.move_id)]);
  }
  return reply(v.status, v.note, v.status === "alert");
}

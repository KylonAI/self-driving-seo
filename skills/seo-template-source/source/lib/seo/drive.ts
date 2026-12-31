import "server-only";

import { randomUUID } from "node:crypto";
import { executeQuery, queryRows, type DbRow } from "@/lib/db";
import { askToRevert, changesAreFresh, CHECK_FIRST, isAutomatic, publishedByItself, recentChanges, sitePages, type SafeChange } from "./auto";
import { pasteProblem } from "./first-fix";
import { checkOutreach, outreachRows, pastOutreach } from "./outreach";
import { cleanDomain, listingBlocker, type Relation } from "./screen";
import { agentMayMove } from "./stages";
import type { MoveKind, MoveStage, PublishVia, RuleProgress, SeoDrive, SeoMove, Who } from "./types";

const id = () => randomUUID().replace(/-/g, "").slice(0, 16);
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v == null ? null : String(v));
const arr = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === "string" ? (JSON.parse(v) as string[]) : []);

/**
 * Kinds of decision that can become a rule after three same approvals in a row.
 * Publishing and sending never can. A person can separately let fixes that change no wording go out
 * without asking (auto.ts); that is a setting on the Strategy page, never something learned.
 */
export const LEARNABLE: Record<string, { label: string; rule: string }> = {
  "propose:listing": { label: "Add a site AI cites to get listed on", rule: "Add sites AI cites in answers that leave you out to the listing targets without asking." },
  "propose:fix": { label: "Put a site problem into the daily draft", rule: "Put new site problems straight into the daily draft without asking first." },
  "propose:page": { label: "Start drafting a page for a lost question", rule: "Start drafting a page when a buyer question is lost in 3 or more apps, without asking first." },
  "add:question": { label: "Add a question from Search Console", rule: "Track new buyer questions from Search Console without asking." },
};

export async function loadDrive(siteId: string, site: DbRow): Promise<SeoDrive> {
  const [moves, rules, activity, plan, decisions, activityWeek, changed, outreach] = await Promise.all([
    queryRows<DbRow>("SELECT * FROM seo_moves WHERE site_id = ? AND stage <> 'dropped' ORDER BY created_at", [siteId]),
    queryRows<DbRow>("SELECT * FROM seo_rules WHERE site_id = ? ORDER BY created_at DESC", [siteId]),
    // The latest, and every automatic fix still being watched, so its Undo stays in reach.
    queryRows<DbRow>(
      `SELECT a.*, w.watched FROM seo_activity a
       CROSS JOIN LATERAL (SELECT a.undone_at IS NULL AND a.undo ->> 'moveId' IN (SELECT move_id FROM seo_watch_items WHERE site_id = a.site_id AND move_id IS NOT NULL AND status <> 'done') AS watched) w
       WHERE a.site_id = ? AND (w.watched OR a.id IN (SELECT id FROM seo_activity WHERE site_id = ? ORDER BY created_at DESC LIMIT 20)) ORDER BY a.created_at DESC`,
      [siteId, siteId],
    ),
    queryRows<DbRow>("SELECT * FROM seo_plan WHERE site_id = ? ORDER BY position, created_at", [siteId]),
    queryRows<DbRow>("SELECT kind, decision, created_at FROM seo_decisions WHERE site_id = ? ORDER BY created_at DESC LIMIT 200", [siteId]),
    queryRows<DbRow>("SELECT count(*)::int AS n FROM seo_activity WHERE site_id = ? AND created_at > now() - interval '7 days' AND undone_at IS NULL", [siteId]),
    recentChanges(siteId, 90),
    outreachRows(siteId),
  ]);
  const ruleKinds = new Set(rules.filter((r) => r.status === "active").map((r) => String(r.kind)));
  const ruleProgress: RuleProgress[] = Object.entries(LEARNABLE)
    .filter(([kind]) => !ruleKinds.has(kind))
    .map(([kind, v]) => ({ kind, label: v.label, streak: streak(decisions, kind) }));
  const startedAt = iso(site.started_at);
  const weekDecisions = decisions.filter((d) => Date.now() - new Date(String(d.created_at)).getTime() < 7 * 86400_000).length;
  const done = Number(activityWeek[0]?.n ?? 0);
  const fullWeek = startedAt ? Date.now() - new Date(startedAt).getTime() >= 7 * 86400_000 : false;
  return {
    goal: {
      target: site.goal_target == null ? null : Number(site.goal_target),
      of: site.goal_of == null ? null : Number(site.goal_of),
      date: site.goal_date ? String(iso(site.goal_date)).slice(0, 10) : null,
      startedAt,
      publishVia: (site.publish_via as string) ?? null,
      publishTarget: (site.publish_target as string) ?? null,
    },
    moves: moves.map((r) => toMove(r, changed, outreach)),
    rules: rules.map((r) => ({ id: String(r.id), kind: String(r.kind), rule: String(r.rule), learnedBy: (r.learned_by as string) ?? null, status: String(r.status), createdAt: iso(r.created_at) ?? "" })),
    ruleProgress,
    activity: activity.map((a) => ({ id: String(a.id), kind: String(a.kind), text: String(a.text), detail: (a.detail as string) ?? null, canUndo: a.undo != null && a.undone_at == null, undoneAt: iso(a.undone_at), watched: a.watched === true, createdAt: iso(a.created_at) ?? "" })),
    plan: plan.map((p) => ({ id: String(p.id), atLabel: String(p.at_label), text: String(p.text) })),
    doneByItselfWeek: done,
    tookOverPct: fullWeek && weekDecisions + done > 0 ? Math.round((weekDecisions / (weekDecisions + done)) * 100) : null,
  };
}

/** Approvals of this kind in a row, newest first, stopping at the first other decision of the kind. */
function streak(decisions: DbRow[], kind: string) {
  let n = 0;
  for (const d of decisions) {
    if (d.kind !== kind) continue;
    if (d.decision !== "approved") break;
    n++;
  }
  return n;
}

function toMove(r: DbRow, changed: Map<string, Date>, outreach: DbRow[]): SeoMove {
  const pages = arr(r.pages);
  const seen = new Date((r.evidence_at ?? r.created_at) as string | Date).getTime();
  const waits = r.stage === "proposed" || r.stage === "your_turn";
  const since = waits ? pages.map((p) => changed.get(p)?.getTime() ?? 0).filter((t) => t > seen) : [];
  const safe = (typeof r.safe_changes === "string" ? JSON.parse(r.safe_changes) : r.safe_changes) as SafeChange[] | null;
  return {
    id: String(r.id),
    kind: r.kind as MoveKind,
    title: String(r.title),
    why: (r.why as string) ?? null,
    evidence: (r.evidence as string) ?? null,
    targetQuestions: arr(r.target_questions),
    stage: r.stage as MoveStage,
    ask: (r.ask as string) ?? null,
    actionLabel: (r.action_label as string) ?? null,
    actionUrl: (r.action_url as string) ?? null,
    liveAt: iso(r.live_at),
    namedBefore: r.named_before == null ? null : Number(r.named_before),
    namedAfter: r.named_after == null ? null : Number(r.named_after),
    result: (r.result as string) ?? null,
    locale: (r.locale as string) ?? null,
    owner: (r.owner as string) ?? null,
    lane: (r.lane as string) ?? null,
    targetDomain: (r.target_domain as string) ?? null,
    pastOutreach: r.kind === "listing" ? pastOutreach(outreach, cleanDomain(String(r.target_domain ?? ""))) : null,
    pages,
    evidenceAt: iso(r.evidence_at),
    changedSince: since.length ? new Date(Math.max(...since)).toISOString() : null,
    safeChanges: safe?.map(({ page, before, after }) => ({ page, before, after })) ?? null,
    clearedAt: iso(r.cleared_at),
    pasteText: (r.paste_text as string) ?? null,
    pasteWhere: (r.paste_where as string) ?? null,
    addedBy: r.added_by as Who,
    createdAt: iso(r.created_at) ?? "",
    updatedAt: iso(r.updated_at) ?? "",
  };
}

export class DriveError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function theSite(): Promise<DbRow> {
  const [site] = await queryRows<DbRow>("SELECT * FROM seo_sites ORDER BY created_at LIMIT 1");
  if (!site) throw new DriveError(404, "Import an audit first.");
  return site;
}

async function siteId(): Promise<string> {
  return String((await theSite()).id);
}

export async function logActivity(input: { kind: string; text: string; detail?: string | null; undo?: unknown }) {
  const sid = await siteId();
  await executeQuery("INSERT INTO seo_activity (id, site_id, kind, text, detail, undo) VALUES (?, ?, ?, ?, ?, ?)", [
    id(), sid, input.kind.slice(0, 64), input.text.slice(0, 500), input.detail?.slice(0, 1000) ?? null, input.undo == null ? null : JSON.stringify(input.undo),
  ]);
}

export interface MoveInput {
  kind?: MoveKind;
  title?: string;
  why?: string | null;
  evidence?: string | null;
  targetQuestions?: string[];
  stage?: MoveStage;
  ask?: string | null;
  actionLabel?: string | null;
  actionUrl?: string | null;
  namedBefore?: number | null;
  namedAfter?: number | null;
  result?: string | null;
  locale?: string | null;
  owner?: string | null;
  lane?: string | null;
  targetDomain?: string | null;
  /** Pages of the site the move touches, as addresses or paths. */
  pages?: string[];
  /** When the evidence was last checked on the site as it is; now, when left out. */
  evidenceAt?: string | null;
  pasteText?: string | null;
  pasteWhere?: string | null;
}

function evidenceTime(v: string | null | undefined): string | null {
  if (v == null || v === "") return null;
  const at = Date.parse(v);
  if (Number.isNaN(at) || at > Date.now() + 3600_000) throw new DriveError(400, "evidenceAt must be a time that isn't in the future.");
  return new Date(at).toISOString();
}

/**
 * An agent looks at what recently changed before it proposes work on the site. A page that changed
 * in the last week needs evidence read after that change, not before it.
 */
async function checkSiteChanges(site: DbRow, kind: MoveKind, pages: string[], evidenceAt: string | null) {
  if (kind !== "page" && kind !== "fix") return;
  if (!changesAreFresh(site)) throw new DriveError(409, CHECK_FIRST);
  if (kind === "fix" && !pages.length) throw new DriveError(400, "Say which pages this fix touches (pages).");
  const changed = await recentChanges(String(site.id), 7);
  for (const p of pages) {
    const at = changed.get(p);
    if (at && !(evidenceAt && new Date(evidenceAt) > at))
      throw new DriveError(409, `${p} changed on ${at.toISOString().slice(0, 16).replace("T", " ")} UTC. Read it as it is now; if the work is still needed, propose it with evidenceAt set to when you read it.`);
  }
}

const LOCALE = /^[a-z]{2,3}(-[a-z0-9]{2,8})?$/i;
const short = (v: string | null | undefined, max: number) => (v == null ? null : String(v).trim().slice(0, max) || null);
function locale(v: string | null | undefined) {
  if (v == null || v === "") return null;
  if (!LOCALE.test(String(v))) throw new DriveError(400, "Locale must be a language code such as en, ja or pt-BR.");
  return String(v).toLowerCase();
}

/**
 * Screens a listing target: never a competitor, never a platform, never a product the answers
 * recommend (unless a person marked the site as a listing source). Returns the site's relation.
 */
async function screenListing(sid: string, domain: string | null | undefined): Promise<{ domain: string; relation: Relation }> {
  const d = cleanDomain(domain ?? "");
  const [comp] = d ? await queryRows<DbRow>("SELECT relation FROM seo_competitors WHERE site_id = ? AND (domain = ? OR name = ?) ORDER BY CASE relation WHEN 'rival' THEN 0 WHEN 'source' THEN 1 ELSE 2 END LIMIT 1", [sid, d, d]) : [];
  const relation = ((comp?.relation as string) ?? "unknown") as Relation;
  const [run] = await queryRows<DbRow>("SELECT id FROM seo_answer_runs WHERE site_id = ? ORDER BY ran_at DESC LIMIT 1", [sid]);
  const texts = run ? (await queryRows<DbRow>("SELECT markdown FROM seo_answers WHERE run_id = ? AND markdown IS NOT NULL", [String(run.id)])).map((r) => String(r.markdown)) : [];
  const blocker = listingBlocker({ domain: d, relation, answerTexts: texts });
  if (blocker) throw new DriveError(422, blocker);
  return { domain: d, relation };
}

/** Moves waiting for a person: proposed or your turn. Per owner when the move has one. */
async function waitingCount(sid: string, owner: string | null, except: string | null = null) {
  const [row] = await queryRows<DbRow>(
    `SELECT count(*)::int AS n FROM seo_moves WHERE site_id = ? AND stage IN ('proposed', 'your_turn') AND ${owner ? "lower(owner) = lower(?)" : "owner IS NULL"} AND id <> ?`,
    owner ? [sid, owner, except ?? ""] : [sid, except ?? ""],
  );
  return Number(row?.n ?? 0);
}

async function checkWaiting(site: DbRow, owner: string | null, except: string | null = null) {
  const limit = Number(site.max_waiting ?? 3);
  if ((await waitingCount(String(site.id), owner, except)) >= limit)
    throw new DriveError(409, `${limit} moves already wait for ${owner ?? "a person"}. Finish or drop one before adding another.`);
}

const PASTE_MAX = 20_000;
function pasted(v: unknown): string | null {
  if (v == null) return null;
  if (typeof v !== "string") throw new DriveError(400, "pasteText must be text. Send structured data as a string, in its script tag.");
  return v.trim() || null;
}
/**
 * A person is only shown text that is ready: it says where it goes and has no blanks. While a move
 * is still being drafted anything may be stored; the audit's own suggestion starts out that way.
 */
function checkPaste(x: { stage: MoveStage; text: string | null; where: string | null; sent: boolean; domain: string }) {
  if ((x.text?.length ?? 0) > PASTE_MAX) throw new DriveError(400, `pasteText can be up to ${PASTE_MAX} characters.`);
  if (x.stage !== "your_turn" || !x.text) return;
  if (!x.where) {
    if (x.sent) throw new DriveError(422, "Say where the text goes (pasteWhere): the page and the spot on it.");
    return;
  }
  const problem = pasteProblem(x.text, x.domain);
  if (problem) throw new DriveError(422, problem);
}

const STAGES: MoveStage[] = ["proposed", "drafting", "your_turn", "live", "measured", "dropped"];
const KINDS: MoveKind[] = ["page", "listing", "fix", "other"];

/** seed: the first moves from an audit, made before anyone could check what changed. */
export async function createMove(input: MoveInput, by: Who = "agent", seed = false) {
  const site = await theSite();
  const sid = String(site.id);
  if (!input.title?.trim()) throw new DriveError(400, "A move needs a title.");
  const kind = input.kind ?? "other";
  if (!KINDS.includes(kind)) throw new DriveError(400, `Kind must be one of ${KINDS.join(", ")}.`);
  const stage = STAGES.includes(input.stage as MoveStage) ? input.stage! : "proposed";
  if (by === "agent" && !["proposed", "drafting", "your_turn"].includes(stage)) throw new DriveError(409, "An agent's move starts as proposed, drafting or your_turn.");
  const pages = input.pages == null ? [] : sitePages(input.pages, String(site.domain));
  const evidenceAt = evidenceTime(input.evidenceAt);
  if (by === "agent" && !seed) await checkSiteChanges(site, kind, pages, evidenceAt);
  const owner = short(input.owner, 128);
  const lane = short(input.lane, 64);
  const loc = locale(input.locale);
  let targetDomain = short(input.targetDomain, 255);
  if (kind === "listing") {
    const screened = await screenListing(sid, targetDomain);
    targetDomain = screened.domain;
    // A learned rule lets the agent start a listing without asking, but only on a site a person
    // has already marked as a listing source. Anything else waits as a proposal.
    if (by === "agent" && stage !== "proposed" && screened.relation !== "source")
      throw new DriveError(409, `Propose ${targetDomain} first: only sites marked as a listing source can skip the ask.`);
    if (by === "agent" && !seed) await checkOutreach(sid, targetDomain, null);
  }
  const pasteText = pasted(input.pasteText);
  const pasteWhere = short(input.pasteWhere, 500);
  checkPaste({ stage, text: pasteText, where: pasteWhere, sent: true, domain: String(site.domain) });
  if (stage === "proposed" || stage === "your_turn") await checkWaiting(site, owner);
  const moveId = id();
  await executeQuery(
    "INSERT INTO seo_moves (id, site_id, kind, title, why, evidence, target_questions, stage, ask, action_label, action_url, named_before, locale, owner, lane, target_domain, paste_text, paste_where, added_by, pages, evidence_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [moveId, sid, kind, input.title.trim().slice(0, 300), input.why ?? null, input.evidence ?? null, JSON.stringify(input.targetQuestions ?? []), stage, input.ask ?? null, input.actionLabel ?? null, input.actionUrl ?? null, input.namedBefore ?? null, loc, owner, lane, targetDomain, pasteText, pasteWhere, by, JSON.stringify(pages), evidenceAt ?? new Date().toISOString()],
  );
  return { id: moveId };
}

/**
 * Moves a move along. An agent can't take a move out of proposed (only drop it): that is a
 * person's decision. Re-proposing a move or giving a waiting move to another owner counts
 * against the waiting limit. The one move an agent takes live itself is a fix the App cleared.
 */
export async function updateMove(moveId: string, input: MoveInput, by: Who = "agent") {
  const [m] = await queryRows<DbRow>("SELECT * FROM seo_moves WHERE id = ?", [moveId]);
  if (!m) throw new DriveError(404, "No such move.");
  const from = String(m.stage) as MoveStage;
  const to = input.stage ?? from;
  if (isAutomatic(m) && (to !== from || input.pages !== undefined || input.result !== undefined)) {
    // Its links are on the live site, so dropping it means putting them back.
    if (by !== "agent" && to === "dropped" && (await askToRevert(moveId, "you"))) return;
    throw new DriveError(409, "This fix went out by itself, so the App keeps its stage, pages and result. A person can undo it in the App.");
  }
  if (by === "agent" && from === "drafting" && to === "live") return publishedByItself(m);
  if (by === "agent" && !agentMayMove(from, to))
    throw new DriveError(409, from === "proposed"
      ? "This move waits for a person's decision. Only they can start it."
      : `An agent can't move a move from ${from} to ${to}. Re-propose it (stage proposed) and let a person decide.`);
  const owner = input.owner !== undefined ? short(input.owner, 128) : ((m.owner as string) ?? null);
  const ownerChanged = input.owner !== undefined && (owner ?? "").toLowerCase() !== String(m.owner ?? "").toLowerCase();
  if ((to === "proposed" && from !== "proposed") || (ownerChanged && (to === "proposed" || to === "your_turn")))
    await checkWaiting(await theSite(), owner, moveId);
  const pasteText = input.pasteText !== undefined ? pasted(input.pasteText) : ((m.paste_text as string) ?? null);
  const pasteWhere = input.pasteWhere !== undefined ? short(input.pasteWhere, 500) : ((m.paste_where as string) ?? null);
  checkPaste({ stage: to, text: pasteText, where: pasteWhere, sent: input.pasteText !== undefined, domain: String((await theSite()).domain) });
  const sets: string[] = [];
  const params: (string | number | null)[] = [];
  const set = (col: string, v: string | number | null) => {
    sets.push(`${col} = ?`);
    params.push(v);
  };
  if (input.title !== undefined) set("title", String(input.title).slice(0, 300));
  if (input.why !== undefined) set("why", input.why);
  if (input.evidence !== undefined) set("evidence", input.evidence);
  if (input.targetQuestions !== undefined) set("target_questions", JSON.stringify(input.targetQuestions));
  if (input.stage !== undefined) {
    if (!STAGES.includes(input.stage)) throw new DriveError(400, `Stage must be one of ${STAGES.join(", ")}.`);
    set("stage", input.stage);
    if (input.stage === "live") sets.push("live_at = COALESCE(live_at, now())");
    if (input.stage === "measured") sets.push("result_checked_at = now()");
  }
  if (input.ask !== undefined) set("ask", input.ask);
  if (input.actionLabel !== undefined) set("action_label", input.actionLabel);
  if (input.actionUrl !== undefined) set("action_url", input.actionUrl);
  if (input.namedBefore !== undefined) set("named_before", input.namedBefore);
  if (input.namedAfter !== undefined) set("named_after", input.namedAfter);
  if (input.result !== undefined) set("result", input.result);
  if (input.locale !== undefined) set("locale", locale(input.locale));
  if (input.owner !== undefined) set("owner", short(input.owner, 128));
  if (input.lane !== undefined) set("lane", short(input.lane, 64));
  if (input.pasteText !== undefined) set("paste_text", pasteText);
  if (input.pasteWhere !== undefined) set("paste_where", pasteWhere);
  let target = cleanDomain(String(m.target_domain ?? ""));
  if (input.targetDomain !== undefined) {
    if (m.kind === "listing") {
      const { domain } = await screenListing(String(m.site_id), input.targetDomain);
      // What a person was asked about, or decided on, is this site.
      if (by === "agent" && target && domain !== target) throw new DriveError(409, `This move is about ${target}. Propose ${domain} as its own move.`);
      target = domain;
      set("target_domain", domain);
    } else set("target_domain", short(input.targetDomain, 255));
  }
  // Someone may have written to the site since this was proposed, so look again before a person is asked to.
  if (by === "agent" && m.kind === "listing" && to !== from && (to === "proposed" || to === "your_turn")) await checkOutreach(String(m.site_id), target, moveId, to === "your_turn");
  if (input.pages !== undefined) {
    const pages = sitePages(input.pages, String((await theSite()).domain));
    // A person's no is kept by page, so a fix always names them.
    if (m.kind === "fix" && !pages.length) throw new DriveError(400, "A fix names the pages it changes.");
    if (by === "agent" && m.kind === "fix" && (from === "proposed" || from === "your_turn") && arr(m.pages).length && [...pages].sort().join(" ") !== [...arr(m.pages)].sort().join(" "))
      throw new DriveError(409, "A person is deciding on this fix, so its pages stay as they are. Drop it and propose the right pages instead.");
    set("pages", JSON.stringify(pages));
  }
  // The audit's first fix starts without pages; a person's no needs a page to be kept for.
  if (by === "agent" && m.kind === "fix" && to === "your_turn" && from !== to && input.pages === undefined && !arr(m.pages).length)
    throw new DriveError(400, "Say which pages this fix changes (pages) before a person decides on it.");
  if (input.evidenceAt !== undefined) set("evidence_at", evidenceTime(input.evidenceAt) ?? new Date().toISOString());
  // What a move touches or a new go at it is a new thing to check.
  if (input.pages !== undefined || (input.stage !== undefined && input.stage !== "live" && input.stage !== "measured")) sets.push("cleared_at = NULL", "safe_changes = NULL", "link_counts = NULL");
  if (!sets.length) return;
  sets.push("updated_at = now()");
  // Only from the stage it was read in: it may have gone live, or been dropped, in the meantime.
  const saved = await queryRows<DbRow>(`UPDATE seo_moves SET ${sets.join(", ")} WHERE id = ? AND stage = ? RETURNING id`, [...params, moveId, from]);
  if (!saved.length) throw new DriveError(409, "This move just changed. Look at it again.");
}

/**
 * A person's decision on a move. "Approve" on a proposed move starts it (drafting);
 * on a your-turn move it means they published or sent it (live). "Not now" drops it.
 * Three same approvals in a row on a learnable kind become a rule.
 */
export async function decide(moveId: string, decision: "approved" | "not_now", by: string) {
  const [m] = await queryRows<DbRow>("SELECT * FROM seo_moves WHERE id = ?", [moveId]);
  if (!m) throw new DriveError(404, "No such move.");
  const stage = String(m.stage) as MoveStage;
  if (stage !== "proposed" && stage !== "your_turn") throw new DriveError(409, "This move isn't waiting for a decision.");
  const kind = `${stage === "proposed" ? "propose" : "publish"}:${m.kind}`;
  await executeQuery("INSERT INTO seo_decisions (id, site_id, move_id, kind, decision, decided_by, pages) VALUES (?, ?, ?, ?, ?, ?, ?::jsonb)", [id(), String(m.site_id), moveId, kind, decision, by, JSON.stringify(arr(m.pages))]);
  if (decision === "not_now") await updateMove(moveId, { stage: "dropped" }, "you");
  else await updateMove(moveId, { stage: stage === "proposed" ? "drafting" : "live" }, "you");
  if (decision === "approved" && LEARNABLE[kind]) {
    const recent = await queryRows<DbRow>("SELECT kind, decision FROM seo_decisions WHERE site_id = ? ORDER BY created_at DESC LIMIT 200", [String(m.site_id)]);
    if (streak(recent, kind) >= 3) {
      await executeQuery(
        `INSERT INTO seo_rules (id, site_id, kind, rule, learned_by) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (site_id, kind) DO UPDATE SET status = 'active', rule = EXCLUDED.rule, learned_by = EXCLUDED.learned_by, updated_at = now()`,
        [id(), String(m.site_id), kind, LEARNABLE[kind].rule, by],
      );
    }
  }
}

/** Undo something the agent did by itself; it also drops a rule of that kind, so it asks again. */
export async function undoActivity(activityId: string, by: string) {
  const [a] = await queryRows<DbRow>("SELECT * FROM seo_activity WHERE id = ?", [activityId]);
  if (!a) throw new DriveError(404, "No such entry.");
  if (a.undone_at) return;
  const undo = (typeof a.undo === "string" ? JSON.parse(a.undo) : a.undo) as { moveId?: string; revert?: boolean } | null;
  const [undone] = undo?.moveId ? await queryRows<DbRow>("SELECT * FROM seo_moves WHERE id = ?", [undo.moveId]) : [];
  const live = Boolean(undo?.moveId && (undo.revert || (undone && isAutomatic(undone))));
  if (undo?.moveId && live) {
    // Already on the live site: the old links go back first, and then the move is dropped.
    if (!(await askToRevert(undo.moveId, by))) throw new DriveError(409, "This page changed again since, or is already being put back. Ask the agent to restore the old link.");
  } else if (undo?.moveId) {
    // The move may be gone (or the id was wrong when the entry was logged); still undo the entry.
    try {
      await updateMove(undo.moveId, { stage: "dropped" }, "you");
    } catch (e) {
      if (!(e instanceof DriveError && e.status === 404)) throw e;
    }
  }
  await executeQuery("UPDATE seo_activity SET undone_at = now(), updated_at = now() WHERE id = ?", [activityId]);
  // askToRevert already kept that answer.
  if (!live) await executeQuery("INSERT INTO seo_decisions (id, site_id, move_id, kind, decision, decided_by, pages) VALUES (?, ?, ?, ?, 'undone', ?, ?::jsonb)", [id(), String(a.site_id), undone ? String(undone.id) : null, String(a.kind), by, JSON.stringify(undone?.kind === "fix" ? arr(undone.pages) : [])]);
  await executeQuery("UPDATE seo_rules SET status = 'dropped', updated_at = now() WHERE site_id = ? AND kind = ?", [String(a.site_id), String(a.kind)]);
}

export async function dropRule(ruleId: string) {
  await executeQuery("UPDATE seo_rules SET status = 'dropped', updated_at = now() WHERE id = ?", [ruleId]);
}

export async function replacePlan(items: { atLabel: string; text: string }[]) {
  const sid = await siteId();
  await executeQuery("DELETE FROM seo_plan WHERE site_id = ?", [sid]);
  let i = 0;
  for (const item of items.slice(0, 8)) {
    await executeQuery("INSERT INTO seo_plan (id, site_id, at_label, text, position) VALUES (?, ?, ?, ?, ?)", [id(), sid, item.atLabel.slice(0, 64), item.text.slice(0, 400), i++]);
  }
}

export const PUBLISH_VIA: PublishVia[] = ["github", "cms", "manual", "kylon_app"];

/**
 * The start card's answers: goal, brand, how they publish. Marks the site as started.
 * publishVia "kylon_app" means the site is a Kylon App: publishTarget is its App id, and every
 * change goes out as a draft of that App that a person publishes.
 */
export async function startDriving(input: { goalTarget?: number; goalOf?: number; goalDate?: string; brandNames?: string[]; publishVia?: string; publishTarget?: string; goal?: string }, caller: string, by: Who) {
  const site = await theSite();
  const sid = String(site.id);
  if (by === "agent" && site.auto_publish_fixes && ((input.publishVia != null && input.publishVia !== site.publish_via) || (input.publishTarget != null && (input.publishTarget.trim() || null) !== (site.publish_target ?? null))))
    throw new DriveError(403, "Fixes go out without asking here, so only a person changes how the site publishes, on the Strategy page.");
  if (input.publishVia != null && !PUBLISH_VIA.includes(input.publishVia as PublishVia))
    throw new DriveError(400, `publishVia must be one of ${PUBLISH_VIA.join(", ")}.`);
  if (input.publishVia === "kylon_app" && !input.publishTarget?.trim())
    throw new DriveError(400, "Publishing through a Kylon App needs the App id (publishTarget).");
  const brands = input.brandNames ? JSON.stringify(input.brandNames.slice(0, 10)) : null;
  if (input.publishTarget != null) await executeQuery("UPDATE seo_sites SET publish_target = ?, updated_at = now() WHERE id = ?", [input.publishTarget.trim().slice(0, 255) || null, sid]);
  await executeQuery(
    `UPDATE seo_sites SET
       goal_target = COALESCE(?::int, goal_target), goal_of = COALESCE(?::int, goal_of), goal_date = COALESCE(?::date, goal_date),
       goal = COALESCE(?::text, goal), goal_by = CASE WHEN ?::text IS NULL THEN goal_by ELSE ?::text END,
       brand_by = CASE WHEN ?::jsonb IS NULL THEN brand_by ELSE ?::text END, brand_names = COALESCE(?::jsonb, brand_names), publish_via = COALESCE(?::text, publish_via),
       changes_reliable = changes_reliable AND publish_via IS NOT DISTINCT FROM COALESCE(?::text, publish_via),
       started_at = COALESCE(started_at, now()), updated_at = now()
     WHERE id = ?::text`,
    [
      input.goalTarget ?? null, input.goalOf ?? null, input.goalDate ?? null,
      input.goal ?? null, input.goal ?? null, by,
      brands, by, brands, input.publishVia ?? null, input.publishVia ?? null, sid,
    ],
  );
  // Only a person's start counts as a decision; an agent's is something done by itself.
  if (by === "you") await executeQuery("INSERT INTO seo_decisions (id, site_id, kind, decision, decided_by) VALUES (?, ?, 'start', 'approved', ?)", [id(), sid, caller]);
  else await logActivity({ kind: "start", text: "Filled in the start card and started", detail: "A person can change the goal, brand names and publishing on the Strategy page." });
}

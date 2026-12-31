import "server-only";

import { randomUUID } from "node:crypto";
import { executeQuery, queryRows, type DbRow } from "@/lib/db";
import { loadDeep } from "./deep";
import { createMove, DriveError, loadDrive, logActivity, replacePlan, type MoveInput, PUBLISH_VIA } from "./drive";
import { HOST, readPage } from "./fetch";
import { pickFirstFix, type AuditFinding, type AuditFix } from "./first-fix";
import { cleanDomain, coversOthers, isListingHost, pageSummary, isPlatform, isRecommendedProduct, listingBlocker, looksLikeRival, type Relation } from "./screen";
import { pagePath } from "./safe";
import type { AnswerSource, AnswerStatus, SeoAnswer, SeoState, Who, PublishVia } from "./types";

const SCAN_API = process.env.SEO_SCAN_API_BASE ?? "https://kylon.io/api/seo-diagnosis";
const id = () => randomUUID().replace(/-/g, "").slice(0, 16);
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v == null ? null : String(v));
const day = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? "").slice(0, 10));
const json = <T>(v: unknown, fallback: T): T => {
  if (v == null) return fallback;
  if (typeof v === "string") {
    try {
      return JSON.parse(v) as T;
    } catch {
      return fallback;
    }
  }
  return v as T;
};

/** Everything the five pages show, for the App's one site. */
export async function loadState(): Promise<SeoState> {
  const [site] = await queryRows<DbRow>("SELECT * FROM seo_sites ORDER BY created_at LIMIT 1");
  const empty: SeoState = {
    site: null, competitors: [], keyPages: [], questions: [], runs: [], answers: [], findings: [], fixes: [], watch: [], log: [], reports: [],
    drive: { goal: { target: null, of: null, date: null, startedAt: null, publishVia: null, publishTarget: null }, moves: [], rules: [], ruleProgress: [], activity: [], plan: [], doneByItselfWeek: 0, tookOverPct: null },
    linkCheck: null, costRuns: [],
  };
  if (!site) return empty;
  const sid = String(site.id);
  const [competitors, keyPages, questions, runs, findings, fixes, watch, log, reports] = await Promise.all([
    queryRows<DbRow>("SELECT * FROM seo_competitors WHERE site_id = ? ORDER BY cited_in DESC, name", [sid]),
    queryRows<DbRow>("SELECT * FROM seo_key_pages WHERE site_id = ? ORDER BY created_at", [sid]),
    queryRows<DbRow>("SELECT * FROM seo_questions WHERE site_id = ? ORDER BY kind DESC, created_at", [sid]),
    queryRows<DbRow>("SELECT * FROM seo_answer_runs WHERE site_id = ? ORDER BY ran_at DESC", [sid]),
    queryRows<DbRow>("SELECT * FROM seo_findings WHERE site_id = ? ORDER BY severity, kind", [sid]),
    queryRows<DbRow>("SELECT * FROM seo_fixes WHERE site_id = ? ORDER BY created_at DESC", [sid]),
    queryRows<DbRow>("SELECT * FROM seo_watch_items WHERE site_id = ? ORDER BY published_at DESC", [sid]),
    queryRows<DbRow>("SELECT * FROM seo_research_log WHERE site_id = ? ORDER BY entry_date DESC, created_at DESC", [sid]),
    queryRows<DbRow>("SELECT * FROM seo_reports WHERE site_id = ? ORDER BY week_of DESC", [sid]),
  ]);
  const latest = runs[0];
  const [drive, deep] = await Promise.all([loadDrive(sid, site), loadDeep(sid)]);
  const answers = latest
    ? await queryRows<DbRow>("SELECT * FROM seo_answers WHERE run_id = ? ORDER BY created_at, engine", [String(latest.id)])
    : [];
  return {
    site: {
      id: sid,
      domain: String(site.domain),
      brandNames: json<string[]>(site.brand_names, []),
      goal: (site.goal as string) ?? null,
      positioning: (site.positioning as string) ?? null,
      market: String(site.market),
      scanId: (site.scan_id as string) ?? null,
      goalBy: (site.goal_by as Who) ?? null,
      positioningBy: (site.positioning_by as Who) ?? null,
      brandBy: (site.brand_by as Who) ?? null,
      createdAt: iso(site.created_at) ?? "",
      runCapUsd: Number(site.run_cap_usd),
      locales: json<string[]>(site.locales, ["en"]),
      maxWaiting: Number(site.max_waiting ?? 3),
      category: (site.category as string) ?? null,
      autoPublishFixes: Boolean(site.auto_publish_fixes),
      autoPublishAt: iso(site.auto_publish_at),
      autoPublishBy: (site.auto_publish_by as string) ?? null,
      changesCheckedAt: iso(site.changes_checked_at),
      changesReliable: Boolean(site.changes_reliable),
      changesNote: (site.changes_note as string) ?? null,
    },
    competitors: competitors.map((r) => ({ id: String(r.id), name: String(r.name), domain: (r.domain as string) ?? null, citedIn: Number(r.cited_in), relation: ((r.relation as string) ?? "unknown") as Relation, addedBy: r.added_by as Who, updatedAt: iso(r.updated_at) ?? "" })),
    keyPages: keyPages.map((r) => ({ id: String(r.id), path: String(r.path), role: String(r.role), target: (r.target as string) ?? null, addedBy: r.added_by as Who, updatedAt: iso(r.updated_at) ?? "" })),
    questions: questions.map((r) => ({ id: String(r.id), text: String(r.text), kind: r.kind as "buyer" | "brand", tracked: Boolean(r.tracked), locale: String(r.locale ?? "en"), addedBy: r.added_by as Who })),
    runs: runs.map((r) => ({ id: String(r.id), source: String(r.source), scanId: (r.scan_id as string) ?? null, ranAt: iso(r.ran_at) ?? "", answers: Number(r.answers), named: Number(r.named), buyerAnswers: Number(r.buyer_answers), buyerNamed: Number(r.buyer_named) })),
    answers: answers.map(toAnswer),
    findings: findings.map((r) => ({ id: String(r.id), kind: String(r.kind), page: (r.page as string) ?? null, detail: (r.detail as string) ?? null, severity: String(r.severity), status: String(r.status) })),
    fixes: fixes.map((r) => ({ id: String(r.id), title: String(r.title), page: (r.page as string) ?? null, diff: (r.diff as string) ?? null, status: String(r.status), previewUrl: (r.preview_url as string) ?? null, publishedAt: iso(r.published_at), createdAt: iso(r.created_at) ?? "" })),
    watch: watch.map((r) => ({ id: String(r.id), page: String(r.page), publishedAt: iso(r.published_at) ?? "", liveCheck: String(r.live_check), trafficNote: (r.traffic_note as string) ?? null, status: String(r.status), moveId: (r.move_id as string) ?? null, days: Number(r.days), decision: (r.decision as "keep" | "revert" | "reverted") ?? null })),
    log: log.map((r) => ({ id: String(r.id), entryDate: day(r.entry_date), summary: String(r.summary), createdBy: r.created_by as Who })),
    reports: reports.map((r) => ({ id: String(r.id), weekOf: day(r.week_of), verdict: String(r.verdict), moves: json(r.moves, []), checked: json(r.checked, []), agentNote: (r.agent_note as string) ?? null })),
    drive,
    ...deep,
  };
}

function toAnswer(r: DbRow): SeoAnswer {
  return {
    id: String(r.id),
    runId: String(r.run_id),
    question: String(r.question),
    engine: String(r.engine),
    status: r.status as AnswerStatus,
    markdown: (r.markdown as string) ?? null,
    sources: json<AnswerSource[]>(r.sources, []),
    captureMethod: (r.capture_method as string) ?? null,
    capturedFrom: (r.captured_from as string) ?? null,
    capturedAt: iso(r.captured_at),
    country: (r.country as string) ?? null,
    searchedFor: (r.searched_for as string) ?? null,
  };
}

interface ScanAnswer {
  question: string;
  promptType?: string;
  engine: string;
  status: string;
  markdown?: string;
  sources?: AnswerSource[];
  domains?: string[];
  captureMethod?: string;
  capturedFrom?: string;
  capturedAt?: string;
  country?: string;
  searchedFor?: string;
}

const SCAN_ID = /^[a-z0-9]{6,40}$/;
const isNamed = (s: string) => s === "cited" || s === "mentioned";

/**
 * Seeds the App from a free-audit scan: the site and its brand, the questions,
 * one answer run with every captured answer, the site findings, the sites AI
 * cites instead, and a research-log line. Re-importing the same scan replaces
 * that run instead of adding a second one.
 */
export async function importScan(scanId: string): Promise<{ siteId: string; runId: string; answers: number; findings: number }> {
  if (!SCAN_ID.test(scanId)) throw new ImportError(400, "Scan id must be the lowercase id from the audit link.");
  const res = await fetch(`${SCAN_API}/${scanId}`, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000) });
  if (res.status === 404) throw new ImportError(404, "No audit with that id.");
  if (!res.ok) throw new ImportError(502, `The audit service answered ${res.status}.`);
  const scan = (await res.json()) as {
    domain?: string;
    status?: string;
    createdAt?: string;
    stages?: {
      brand?: string; aiAnswers?: ScanAnswer[]; siteResult?: { topFindings?: { id: string; page: string; detail: string; severity: string }[] }; questions?: string[];
      v3?: { category?: string; actionPlan?: AuditFix[] };
    };
  };
  if (scan.status !== "completed") throw new ImportError(409, "That audit hasn't finished yet. Try again in a minute.");
  const domain = String(scan.domain ?? "").toLowerCase().replace(/^www\./, "");
  if (!domain) throw new ImportError(422, "The audit has no site.");
  const stages = scan.stages ?? {};
  const brand = (stages.brand ?? domain.split(".")[0]).trim();
  const category = typeof stages.v3?.category === "string" ? stages.v3.category.trim().slice(0, 300) || null : null;
  const aiAnswers = stages.aiAnswers ?? [];

  const [existing] = await queryRows<DbRow>("SELECT id FROM seo_sites WHERE domain = ?", [domain]);
  const siteId = existing ? String(existing.id) : id();
  if (!existing) {
    await executeQuery(
      "INSERT INTO seo_sites (id, domain, brand_names, market, scan_id, brand_by, category) VALUES (?, ?, ?, 'US', ?, 'audit', ?)",
      [siteId, domain, JSON.stringify([...new Set([brand, domain])]), scanId, category],
    );
  } else {
    await executeQuery("UPDATE seo_sites SET scan_id = ?, category = COALESCE(category, ?), updated_at = now() WHERE id = ?", [scanId, category, siteId]);
  }

  // Questions, one per distinct prompt; the brand question is the one that names the brand.
  const questions = [...new Set(aiAnswers.map((a) => a.question.trim()).concat(stages.questions ?? []))];
  for (const q of questions) {
    const kind = aiAnswers.find((a) => a.question.trim() === q)?.promptType === "brand_accuracy" || q.toLowerCase().includes(brand.toLowerCase()) ? "brand" : "buyer";
    await executeQuery(
      "INSERT INTO seo_questions (id, site_id, text, kind, added_by) VALUES (?, ?, ?, ?, 'audit') ON CONFLICT (site_id, text) DO NOTHING",
      [id(), siteId, q, kind],
    );
  }
  const brandQs = new Set(
    (await queryRows<DbRow>("SELECT text FROM seo_questions WHERE site_id = ? AND kind = 'brand'", [siteId])).map((r) => String(r.text)),
  );

  // The run: replace an earlier import of this same scan.
  await executeQuery("DELETE FROM seo_answer_runs WHERE site_id = ? AND scan_id = ? AND source = 'audit'", [siteId, scanId]);
  const runId = id();
  const buyer = aiAnswers.filter((a) => !brandQs.has(a.question.trim()));
  const answered = (xs: ScanAnswer[]) => xs.filter((a) => a.status !== "error");
  await executeQuery(
    "INSERT INTO seo_answer_runs (id, site_id, source, scan_id, ran_at, answers, named, buyer_answers, buyer_named) VALUES (?, ?, 'audit', ?, ?, ?, ?, ?, ?)",
    [
      runId,
      siteId,
      scanId,
      scan.createdAt ?? new Date().toISOString(),
      answered(aiAnswers).length,
      aiAnswers.filter((a) => isNamed(a.status)).length,
      answered(buyer).length,
      buyer.filter((a) => isNamed(a.status)).length,
    ],
  );
  for (const a of aiAnswers) {
    const status: AnswerStatus = ["cited", "mentioned", "absent", "error"].includes(a.status) ? (a.status as AnswerStatus) : "error";
    await executeQuery(
      "INSERT INTO seo_answers (id, run_id, question, engine, status, markdown, sources, capture_method, captured_from, captured_at, country, searched_for) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [id(), runId, a.question.trim(), a.engine.toLowerCase(), status, a.markdown ?? null, JSON.stringify(a.sources ?? []), a.captureMethod ?? null, a.capturedFrom ?? null, a.capturedAt ?? null, a.country ?? null, a.searchedFor ?? null],
    );
  }

  // Sites AI cites in the answers that leave the brand out: the starting competitor list.
  const cited = new Map<string, number>();
  for (const a of aiAnswers.filter((x) => x.status === "absent")) {
    for (const d of new Set((a.sources ?? []).map((s) => s.domain).concat(a.domains ?? []))) {
      const clean = d.replace(/^www\./, "").toLowerCase();
      if (clean && clean !== domain && !clean.endsWith(`.${domain}`)) cited.set(clean, (cited.get(clean) ?? 0) + 1);
    }
  }
  // A site the answers recommend as a product starts out as a rival; a person can change it.
  const answerTexts = aiAnswers.map((a) => a.markdown ?? "");
  for (const [d, n] of [...cited].sort((x, y) => y[1] - x[1]).slice(0, 6)) {
    const relation: Relation = !isPlatform(d) && !isListingHost(d) && isRecommendedProduct(d, answerTexts) ? "rival" : "unknown";
    const known = await findCompetitor(siteId, d, d);
    if (known) await executeQuery("UPDATE seo_competitors SET cited_in = ?, updated_at = now() WHERE id = ?", [n, String(known.id)]);
    else
      await executeQuery(
        "INSERT INTO seo_competitors (id, site_id, name, domain, cited_in, relation, relation_by, added_by) VALUES (?, ?, ?, ?, ?, ?, ?, 'audit') ON CONFLICT DO NOTHING",
        [id(), siteId, d, d, n, relation, relation === "rival" ? "audit" : null],
      );
  }

  const findings = stages.siteResult?.topFindings ?? [];
  for (const f of findings) {
    await executeQuery(
      `INSERT INTO seo_findings (id, site_id, kind, page, detail, severity) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (site_id, kind, page) DO UPDATE SET detail = EXCLUDED.detail, severity = EXCLUDED.severity, updated_at = now()`,
      [id(), siteId, f.id, f.page, f.detail, f.severity],
    );
  }
  await executeQuery(
    "INSERT INTO seo_key_pages (id, site_id, path, role, target, added_by) VALUES (?, ?, '/', 'home', ?, 'audit') ON CONFLICT (site_id, path) DO NOTHING",
    [id(), siteId, brand],
  );

  const named = aiAnswers.filter((a) => isNamed(a.status)).length;
  const buyerNamed = buyer.filter((a) => isNamed(a.status)).length;
  const [moveCount] = await queryRows<DbRow>("SELECT count(*)::int AS n FROM seo_moves WHERE site_id = ?", [siteId]);
  // Moves belong to the App's one site, the first imported: another domain's audit starts none.
  const [main] = await queryRows<DbRow>("SELECT id FROM seo_sites ORDER BY created_at LIMIT 1");
  if (!Number(moveCount?.n ?? 0) && String(main?.id) === siteId) await seedDrive({ siteId, scanId, brand, domain, category, buyer, buyerNamed, aiAnswers, cited: [...cited].sort((x, y) => y[1] - x[1]), findings, plan: Array.isArray(stages.v3?.actionPlan) ? stages.v3.actionPlan : [] });
  await executeQuery("INSERT INTO seo_research_log (id, site_id, summary, created_by) VALUES (?, ?, ?, 'audit')", [
    id(),
    siteId,
    `Free audit ${scanId}: ${aiAnswers.length} AI answers, named in ${named} (${buyerNamed} of ${buyer.length} on buyer questions); ${findings.length} site findings.`,
  ]);
  return { siteId, runId, answers: aiAnswers.length, findings: findings.length };
}

export class ImportError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Edits from the Strategy page or an agent. Every value written here is marked as set by whoever sent it. */
export async function updateStrategy(input: {
  goal?: string; positioning?: string; brandNames?: string[]; runCapUsd?: number;
  market?: string; locales?: string[]; maxWaiting?: number; category?: string; autoPublishFixes?: boolean; publishVia?: string;
}, by: Who, caller = "") {
  const [site] = await queryRows<DbRow>("SELECT id, publish_target FROM seo_sites ORDER BY created_at LIMIT 1");
  if (!site) throw new ImportError(404, "Import an audit first.");
  if (input.goal !== undefined) await executeQuery("UPDATE seo_sites SET goal = ?, goal_by = ?, updated_at = now() WHERE id = ?", [input.goal.slice(0, 2000), by, String(site.id)]);
  if (input.positioning !== undefined) await executeQuery("UPDATE seo_sites SET positioning = ?, positioning_by = ?, updated_at = now() WHERE id = ?", [input.positioning.slice(0, 2000), by, String(site.id)]);
  if (input.brandNames) await executeQuery("UPDATE seo_sites SET brand_names = ?, brand_by = ?, updated_at = now() WHERE id = ?", [JSON.stringify(input.brandNames.slice(0, 10)), by, String(site.id)]);
  if (input.runCapUsd !== undefined) {
    if (!Number.isFinite(input.runCapUsd) || input.runCapUsd < 0 || input.runCapUsd > 100) throw new ImportError(400, "The cap must be between $0 and $100.");
    await executeQuery("UPDATE seo_sites SET run_cap_usd = ?, updated_at = now() WHERE id = ?", [input.runCapUsd, String(site.id)]);
  }
  if (input.market !== undefined) {
    const market = String(input.market).trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(market)) throw new ImportError(400, "Market must be a two-letter country code such as US, JP or GB.");
    await executeQuery("UPDATE seo_sites SET market = ?, updated_at = now() WHERE id = ?", [market, String(site.id)]);
  }
  if (input.locales !== undefined) {
    const locales = [...new Set((input.locales ?? []).map((l) => String(l).trim().toLowerCase()).filter(Boolean))].slice(0, 12);
    if (!locales.length || locales.some((l) => !LOCALE.test(l))) throw new ImportError(400, "Languages must be codes such as en, ja or pt-br.");
    await executeQuery("UPDATE seo_sites SET locales = ?, updated_at = now() WHERE id = ?", [JSON.stringify(locales), String(site.id)]);
  }
  if (input.maxWaiting !== undefined) {
    if (!Number.isInteger(input.maxWaiting) || input.maxWaiting < 1 || input.maxWaiting > 50) throw new ImportError(400, "The waiting limit must be a whole number from 1 to 50.");
    await executeQuery("UPDATE seo_sites SET max_waiting = ?, updated_at = now() WHERE id = ?", [input.maxWaiting, String(site.id)]);
  }
  if (input.autoPublishFixes !== undefined) {
    if (by !== "you") throw new ImportError(403, "Only a person can let fixes go out without asking, on the Strategy page.");
    await executeQuery("UPDATE seo_sites SET auto_publish_fixes = ?, auto_publish_by = ?, auto_publish_at = now(), updated_at = now() WHERE id = ?", [input.autoPublishFixes, caller.slice(0, 255) || null, String(site.id)]);
  }
  if (input.publishVia !== undefined) {
    if (by !== "you") throw new ImportError(403, "Only a person changes how the site publishes here.");
    if (!PUBLISH_VIA.includes(input.publishVia as PublishVia)) throw new ImportError(400, `publishVia must be one of ${PUBLISH_VIA.join(", ")}.`);
    if (input.publishVia === "kylon_app" && !site.publish_target) throw new ImportError(400, "Publishing through a Kylon App needs the App's id. Ask the agent to set it first.");
    // The change history that was read belongs to the old place.
    await executeQuery("UPDATE seo_sites SET changes_reliable = changes_reliable AND publish_via IS NOT DISTINCT FROM ?::text, publish_via = ?, updated_at = now() WHERE id = ?", [input.publishVia, input.publishVia, String(site.id)]);
  }
  if (input.category !== undefined) await executeQuery("UPDATE seo_sites SET category = ?, updated_at = now() WHERE id = ?", [input.category.trim().slice(0, 300) || null, String(site.id)]);
}

const LOCALE = /^[a-z]{2,3}(-[a-z0-9]{2,8})?$/;

/** Adds questions in bulk (a team's existing tracked list). Existing texts are left as they are. */
export async function addQuestions(items: { text?: string; kind?: string; locale?: string }[], by: Who) {
  const [site] = await queryRows<DbRow>("SELECT id FROM seo_sites ORDER BY created_at LIMIT 1");
  if (!site) throw new ImportError(404, "Import an audit first.");
  // Every tracked question is asked to four apps each week, so an agent's questions wait for a
  // person to track them, unless the "add a question" rule was learned.
  const [rule] = by === "you" ? [] : await queryRows<DbRow>("SELECT id FROM seo_rules WHERE site_id = ? AND kind = 'add:question' AND status = 'active'", [String(site.id)]);
  const tracked = by === "you" || Boolean(rule);
  if (!Array.isArray(items) || !items.length) throw new ImportError(400, "Send questions: [{ text, kind, locale }].");
  if (items.length > 200) throw new ImportError(400, "Up to 200 questions at a time.");
  let added = 0;
  for (const q of items) {
    const text = String(q.text ?? "").trim().slice(0, 500);
    if (!text) continue;
    const kind = q.kind === "brand" ? "brand" : "buyer";
    const loc = String(q.locale ?? "en").trim().toLowerCase();
    if (!LOCALE.test(loc)) throw new ImportError(400, `"${loc}" is not a language code.`);
    const rows = await queryRows<DbRow>(
      "INSERT INTO seo_questions (id, site_id, text, kind, locale, tracked, added_by) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (site_id, text) DO NOTHING RETURNING id",
      [id(), String(site.id), text, kind, loc, tracked, by],
    );
    added += rows.length;
  }
  return { added, skipped: items.length - added, tracked };
}

/** A person tracks or stops tracking questions. */
export async function setTracked(ids: string[], tracked: boolean) {
  if (!Array.isArray(ids) || !ids.length || ids.length > 500) throw new ImportError(400, "Send ids: [...] (1 to 500).");
  const rows = await queryRows<DbRow>(`UPDATE seo_questions SET tracked = ?, updated_at = now() WHERE id IN (${ids.map(() => "?").join(", ")}) RETURNING id`, [tracked, ...ids.map(String)]);
  return { updated: rows.length };
}

/** The row for a site: the one with this domain, else the one with this name. The audit names a site by its domain, people by its brand. */
async function findCompetitor(siteId: string, domain: string | null, name: string): Promise<DbRow | undefined> {
  const [row] = await queryRows<DbRow>(
    "SELECT * FROM seo_competitors WHERE site_id = ? AND (domain = ?::text OR name = ?::text) ORDER BY (domain = ?::text) DESC NULLS LAST LIMIT 1",
    [siteId, domain, name, domain],
  );
  return row;
}

/**
 * Adds a competitor or a listing source, or changes what an existing one is.
 * "rival" sells what you sell: never pitched for a listing. "source" is a list, review site,
 * directory or forum worth being on.
 */
export async function upsertCompetitor(input: { name?: string; domain?: string; relation?: string }, by: Who) {
  const [site] = await queryRows<DbRow>("SELECT id FROM seo_sites ORDER BY created_at LIMIT 1");
  if (!site) throw new ImportError(404, "Import an audit first.");
  const given = (input.domain && cleanDomain(input.domain)) || null;
  const name = String(input.name ?? given ?? "").trim().slice(0, 255);
  // A name typed as a domain ("acme.com") is one, so a later "Acme, acme.com" finds this row.
  const domain = given ?? (HOST.test(name) && cleanDomain(name) === name ? name : null);
  if (!name) throw new ImportError(400, "Send a name or a domain.");
  const relation = (["rival", "source", "unknown"] as const).find((r) => r === input.relation);
  if (input.relation !== undefined && !relation) throw new ImportError(400, "relation must be rival, source or unknown.");
  if (relation === "source" && domain && isPlatform(domain)) throw new ImportError(422, listingBlocker({ domain }) ?? "Not a listing site.");
  if (by !== "you" && (relation === "source" || relation === "unknown"))
    throw new ImportError(403, "An agent can only mark a site as a competitor. A person marks listing sources.");
  const find = () => findCompetitor(String(site.id), domain ?? ((name.includes(".") && cleanDomain(name)) || null), name);
  let existing = await find();
  if (!existing) {
    const rowId = id();
    const added = await queryRows<DbRow>(
      "INSERT INTO seo_competitors (id, site_id, name, domain, cited_in, relation, relation_by, added_by) VALUES (?, ?, ?, ?, 0, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING id",
      [rowId, String(site.id), name, domain, relation ?? "unknown", relation ? by : null, by],
    );
    if (added.length) return { id: rowId, relation: relation ?? "unknown" };
    // Someone added the same site at the same moment: change that row instead.
    existing = await find();
    if (!existing) throw new ImportError(409, "That competitor just changed. Try again.");
  }
  // An agent never re-points a site, and never changes what a person said a site is.
  const newDomain = by === "you" && domain ? domain : ((existing.domain as string) ?? null);
  const personSet = existing.relation_by === "you";
  const newRelation = relation && (by === "you" || !personSet) ? relation : String(existing.relation);
  // A row the audit named by its domain takes the brand name, unless another row has it.
  const [taken] = await queryRows<DbRow>("SELECT id FROM seo_competitors WHERE site_id = ? AND name = ? AND id <> ?", [String(site.id), name, String(existing.id)]);
  const newName = !taken && existing.name === existing.domain ? name : String(existing.name);
  await executeQuery("UPDATE seo_competitors SET name = ?, domain = ?, relation = ?, relation_by = ?, updated_at = now() WHERE id = ?", [
    newName, newDomain, newRelation, newRelation !== existing.relation ? by : ((existing.relation_by as string) ?? null), String(existing.id),
  ]);
  return { id: String(existing.id), relation: newRelation };
}


/** A site's homepage title and description, to tell a list from a rival. Null when it can't be read. */
async function homepageText(domain: string): Promise<string | null> {
  const html = await readPage(`https://${domain}/`);
  return html == null ? null : pageSummary(html);
}

const ENGINE_NAMES: Record<string, string> = { chatgpt: "ChatGPT", gemini: "Gemini", google_ai_mode: "AI Mode", claude: "Claude" };

/**
 * First install only: start the first fix, propose a goal and the other first moves from the
 * audit, and log what was done, so the Self-driving page has something real to show on day one.
 */
/** A seed move that can't be made (the screen or the waiting limit refuses it) is skipped, not fatal. */
async function trySeed(input: MoveInput): Promise<string | null> {
  try {
    return (await createMove(input, "agent", true)).id;
  } catch (error) {
    if (!(error instanceof DriveError)) throw error;
    await logActivity({ kind: "skip", text: `Skipped a first move: ${input.title}`, detail: error.message });
    return null;
  }
}

async function seedDrive(x: {
  siteId: string; scanId: string; brand: string; domain: string; category: string | null; buyer: ScanAnswer[]; buyerNamed: number; aiAnswers: ScanAnswer[];
  cited: [string, number][]; findings: AuditFinding[]; plan: AuditFix[];
}) {
  const total = x.buyer.filter((a) => a.status !== "error").length;
  const target = Math.min(total, Math.max(x.buyerNamed + 4, Math.ceil(total * 0.4)));
  const goalDate = new Date(Date.now() + 70 * 86400_000).toISOString().slice(0, 10);
  await executeQuery(
    "UPDATE seo_sites SET goal_target = ?, goal_of = ?, goal_date = ?::date, goal = ?, goal_by = 'agent' WHERE id = ? AND goal_target IS NULL",
    [target, total, goalDate, `Be named in ${target} of ${total} buyer answers by ${new Date(goalDate + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric" })}`, x.siteId],
  );

  // 1. The first fix, before any setup. It starts in drafting: writing a text changes nothing on the
  // site, and the agent still has to check it on the live page before it becomes the person's turn.
  const first = pickFirstFix(x.plan, x.findings, x.domain);
  const firstId = first && (await trySeed({
    kind: "fix",
    title: first.title,
    why: "A small fix you can paste today, before you set anything up.",
    evidence: first.evidence,
    stage: "drafting",
    pasteText: first.suggestion,
  }));

  // 2. The buyer question lost in the most apps: a page that answers it.
  const lostBy = new Map<string, string[]>();
  for (const a of x.buyer) if (a.status === "absent") lostBy.set(a.question.trim(), [...(lostBy.get(a.question.trim()) ?? []), a.engine]);
  const [q, engines] = [...lostBy].sort((a, b) => b[1].length - a[1].length)[0] ?? [];
  let made = 0;
  if (q) {
    if (await trySeed({
      kind: "page",
      title: `Write or improve a page that answers "${q}"`,
      why: `No app names ${x.brand} for this question today.`,
      evidence: `Not named by ${engines.map((e) => ENGINE_NAMES[e] ?? e).join(", ")} in your audit.`,
      targetQuestions: [q],
      stage: "proposed",
      namedBefore: 0,
    })) made++;
  }
  // 3. The site AI cites most in answers that leave the brand out: get listed there.
  // Only a site that can list you: not a platform (YouTube, LinkedIn), not a product the answers
  // recommend, and one whose own homepage says it covers other businesses. None left: no move.
  const texts = x.aiAnswers.map((a) => a.markdown ?? "");
  let site: string | undefined;
  let n = 0;
  const open = x.cited.slice(0, 10).filter(([d]) => !listingBlocker({ domain: d, answerTexts: texts }));
  const pages = await Promise.all(open.map(([d]) => (isListingHost(d) ? null : homepageText(d))));
  for (const [i, [d, count]] of open.entries()) {
    if (isListingHost(d) || coversOthers(pages[i])) {
      [site, n] = [d, count];
      break;
    }
    if (looksLikeRival(x.category, pages[i]).rival)
      await executeQuery("UPDATE seo_competitors SET relation = 'rival', updated_at = now() WHERE site_id = ? AND domain = ? AND relation = 'unknown'", [x.siteId, d]);
  }
  if (site) {
    if (await trySeed({
      kind: "listing",
      targetDomain: site,
      title: `Get ${x.brand} listed on ${site}`,
      why: `AI apps cite ${site} when they answer your buyer questions without you.`,
      evidence: `Cited in ${n} of the ${x.buyer.length} buyer answers that leave ${x.brand} out.`,
      targetQuestions: [...new Set(x.aiAnswers.filter((a) => a.status === "absent" && (a.sources ?? []).some((s) => s.domain.replace(/^www\./, "") === site)).map((a) => a.question.trim()))],
      stage: "proposed",
    })) made++;
  }
  // 4. Nothing to paste: propose the worst site problem for the daily draft instead.
  const f = [...x.findings].sort((a, b) => a.severity.localeCompare(b.severity))[0];
  if (f && !firstId) {
    if (await trySeed({
      kind: "fix",
      title: `Fix ${f.page}: ${f.detail}`,
      why: "Search engines and AI apps can't read or reach this page well.",
      evidence: `Found by your audit (${f.severity}).`,
      pages: pagePath(f.page, x.domain) ? [f.page] : [],
      stage: "proposed",
    })) made++;
  }
  await logActivity({ kind: "import", text: `Imported your free audit: ${x.aiAnswers.length} answers from 4 apps, ${new Set(x.aiAnswers.map((a) => a.question)).size} questions, ${x.findings.length} site problem${x.findings.length === 1 ? "" : "s"}` });
  if (firstId) await logActivity({ kind: "draft", text: `Started on your first fix: ${first.title}`, detail: "Nothing on your site changes until you say so.", undo: { moveId: firstId } });
  await logActivity({ kind: "propose", text: `Proposed the goal and ${made} first move${made === 1 ? "" : "s"}`, detail: "They wait for you under Your turn." });
  await replacePlan([
    { atLabel: "After you start", text: "Draft the moves you approve into one rolling draft and post it for you to publish." },
    { atLabel: "Daily 9:00", text: "Watch every live change for 14 days: page up, tags intact, traffic not down." },
    { atLabel: "Monday 8:00", text: `Ask the ${new Set(x.aiAnswers.map((a) => a.question)).size} tracked questions to ChatGPT, Gemini, AI Mode and Claude; update the goal.` },
  ]);
}

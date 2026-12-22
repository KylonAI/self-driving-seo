import "server-only";

import { randomUUID } from "node:crypto";
import { executeQuery, queryRows, type DbRow } from "@/lib/db";
import { loadDeep } from "./deep";
import { createMove, loadDrive, logActivity, replacePlan } from "./drive";
import type { AnswerSource, AnswerStatus, SeoAnswer, SeoState, Who } from "./types";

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
    drive: { goal: { target: null, of: null, date: null, startedAt: null, publishVia: null }, moves: [], rules: [], ruleProgress: [], activity: [], plan: [], doneByItselfWeek: 0, tookOverPct: null },
    aio: null, linkCheck: null, costRuns: [],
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
    },
    competitors: competitors.map((r) => ({ id: String(r.id), name: String(r.name), domain: (r.domain as string) ?? null, citedIn: Number(r.cited_in), addedBy: r.added_by as Who, updatedAt: iso(r.updated_at) ?? "" })),
    keyPages: keyPages.map((r) => ({ id: String(r.id), path: String(r.path), role: String(r.role), target: (r.target as string) ?? null, addedBy: r.added_by as Who, updatedAt: iso(r.updated_at) ?? "" })),
    questions: questions.map((r) => ({ id: String(r.id), text: String(r.text), kind: r.kind as "buyer" | "brand", tracked: Boolean(r.tracked), addedBy: r.added_by as Who })),
    runs: runs.map((r) => ({ id: String(r.id), source: String(r.source), scanId: (r.scan_id as string) ?? null, ranAt: iso(r.ran_at) ?? "", answers: Number(r.answers), named: Number(r.named), buyerAnswers: Number(r.buyer_answers), buyerNamed: Number(r.buyer_named) })),
    answers: answers.map(toAnswer),
    findings: findings.map((r) => ({ id: String(r.id), kind: String(r.kind), page: (r.page as string) ?? null, detail: (r.detail as string) ?? null, severity: String(r.severity), status: String(r.status) })),
    fixes: fixes.map((r) => ({ id: String(r.id), title: String(r.title), page: (r.page as string) ?? null, diff: (r.diff as string) ?? null, status: String(r.status), previewUrl: (r.preview_url as string) ?? null, publishedAt: iso(r.published_at), createdAt: iso(r.created_at) ?? "" })),
    watch: watch.map((r) => ({ id: String(r.id), page: String(r.page), publishedAt: iso(r.published_at) ?? "", liveCheck: String(r.live_check), trafficNote: (r.traffic_note as string) ?? null, status: String(r.status) })),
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
    stages?: { brand?: string; aiAnswers?: ScanAnswer[]; siteResult?: { topFindings?: { id: string; page: string; detail: string; severity: string }[] }; questions?: string[] };
  };
  if (scan.status !== "completed") throw new ImportError(409, "That audit hasn't finished yet. Try again in a minute.");
  const domain = String(scan.domain ?? "").toLowerCase().replace(/^www\./, "");
  if (!domain) throw new ImportError(422, "The audit has no site.");
  const stages = scan.stages ?? {};
  const brand = (stages.brand ?? domain.split(".")[0]).trim();
  const aiAnswers = stages.aiAnswers ?? [];

  const [existing] = await queryRows<DbRow>("SELECT id FROM seo_sites WHERE domain = ?", [domain]);
  const siteId = existing ? String(existing.id) : id();
  if (!existing) {
    await executeQuery(
      "INSERT INTO seo_sites (id, domain, brand_names, market, scan_id, brand_by) VALUES (?, ?, ?, 'US', ?, 'audit')",
      [siteId, domain, JSON.stringify([...new Set([brand, domain])]), scanId],
    );
  } else {
    await executeQuery("UPDATE seo_sites SET scan_id = ?, updated_at = now() WHERE id = ?", [scanId, siteId]);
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
  for (const [d, n] of [...cited].sort((x, y) => y[1] - x[1]).slice(0, 6)) {
    await executeQuery(
      `INSERT INTO seo_competitors (id, site_id, name, domain, cited_in, added_by) VALUES (?, ?, ?, ?, ?, 'audit')
       ON CONFLICT (site_id, name) DO UPDATE SET cited_in = EXCLUDED.cited_in, updated_at = now()`,
      [id(), siteId, d, d, n],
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
  if (!Number(moveCount?.n ?? 0)) await seedDrive({ siteId, scanId, brand, domain, buyer, buyerNamed, aiAnswers, cited: [...cited].sort((x, y) => y[1] - x[1]), findings });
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

/** Edits from the Strategy page. Every value written here is marked as set by you. */
export async function updateStrategy(input: { goal?: string; positioning?: string; brandNames?: string[]; runCapUsd?: number }) {
  const [site] = await queryRows<DbRow>("SELECT id FROM seo_sites ORDER BY created_at LIMIT 1");
  if (!site) throw new ImportError(404, "Import an audit first.");
  if (input.goal !== undefined) await executeQuery("UPDATE seo_sites SET goal = ?, goal_by = 'you', updated_at = now() WHERE id = ?", [input.goal.slice(0, 2000), String(site.id)]);
  if (input.positioning !== undefined) await executeQuery("UPDATE seo_sites SET positioning = ?, positioning_by = 'you', updated_at = now() WHERE id = ?", [input.positioning.slice(0, 2000), String(site.id)]);
  if (input.brandNames) await executeQuery("UPDATE seo_sites SET brand_names = ?, brand_by = 'you', updated_at = now() WHERE id = ?", [JSON.stringify(input.brandNames.slice(0, 10)), String(site.id)]);
  if (input.runCapUsd !== undefined) {
    if (!Number.isFinite(input.runCapUsd) || input.runCapUsd < 0 || input.runCapUsd > 100) throw new ImportError(400, "The cap must be between $0 and $100.");
    await executeQuery("UPDATE seo_sites SET run_cap_usd = ?, updated_at = now() WHERE id = ?", [input.runCapUsd, String(site.id)]);
  }
}


const ENGINE_NAMES: Record<string, string> = { chatgpt: "ChatGPT", gemini: "Gemini", google_ai_mode: "AI Mode", claude: "Claude" };

/**
 * First install only: propose a goal and the first three moves from the audit, and log
 * what was done, so the Self-driving page has something real to show on day one.
 */
async function seedDrive(x: {
  siteId: string; scanId: string; brand: string; domain: string; buyer: ScanAnswer[]; buyerNamed: number; aiAnswers: ScanAnswer[];
  cited: [string, number][]; findings: { id: string; page: string; detail: string; severity: string }[];
}) {
  const total = x.buyer.filter((a) => a.status !== "error").length;
  const target = Math.min(total, Math.max(x.buyerNamed + 4, Math.ceil(total * 0.4)));
  const goalDate = new Date(Date.now() + 70 * 86400_000).toISOString().slice(0, 10);
  await executeQuery(
    "UPDATE seo_sites SET goal_target = ?, goal_of = ?, goal_date = ?::date, goal = ?, goal_by = 'agent' WHERE id = ? AND goal_target IS NULL",
    [target, total, goalDate, `Be named in ${target} of ${total} buyer answers by ${new Date(goalDate + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric" })}`, x.siteId],
  );

  // 1. The buyer question lost in the most apps: a page that answers it.
  const lostBy = new Map<string, string[]>();
  for (const a of x.buyer) if (a.status === "absent") lostBy.set(a.question.trim(), [...(lostBy.get(a.question.trim()) ?? []), a.engine]);
  const [q, engines] = [...lostBy].sort((a, b) => b[1].length - a[1].length)[0] ?? [];
  if (q) {
    await createMove({
      kind: "page",
      title: `Publish a page that answers "${q}"`,
      why: `No app names ${x.brand} for this question today.`,
      evidence: `Not named by ${engines.map((e) => ENGINE_NAMES[e] ?? e).join(", ")} in your audit.`,
      targetQuestions: [q],
      stage: "proposed",
      namedBefore: 0,
    });
  }
  // 2. The site AI cites most in answers that leave the brand out: get listed there.
  // Skip sites that are themselves the products AI recommends (their name appears in the answers):
  // you get listed on lists, reviews and forums, not on a competitor.
  const texts = x.buyer.map((a) => (a.markdown ?? "").toLowerCase());
  const isProduct = (d: string) => {
    const stem = d.split(".").slice(0, -1).join(".") || d;
    return stem.length > 2 && texts.filter((t) => t.includes(stem)).length >= 2;
  };
  const [site, n] = x.cited.find(([d]) => !isProduct(d)) ?? x.cited[0] ?? [];
  if (site) {
    await createMove({
      kind: "listing",
      title: `Get ${x.brand} listed on ${site}`,
      why: `AI apps cite ${site} when they answer your buyer questions without you.`,
      evidence: `Cited in ${n} of the ${x.buyer.length} buyer answers that leave ${x.brand} out.`,
      targetQuestions: [...new Set(x.aiAnswers.filter((a) => a.status === "absent" && (a.sources ?? []).some((s) => s.domain.replace(/^www\./, "") === site)).map((a) => a.question.trim()))],
      stage: "proposed",
    });
  }
  // 3. The worst site problem: a fix for the daily draft.
  const f = [...x.findings].sort((a, b) => a.severity.localeCompare(b.severity))[0];
  if (f) {
    await createMove({
      kind: "fix",
      title: `Fix ${f.page}: ${f.detail}`,
      why: "Search engines and AI apps can't read or reach this page well.",
      evidence: `Found by your audit (${f.severity}).`,
      stage: "proposed",
    });
  }
  await logActivity({ kind: "import", text: `Imported your free audit: ${x.aiAnswers.length} answers from 4 apps, ${new Set(x.aiAnswers.map((a) => a.question)).size} questions, ${x.findings.length} site problem${x.findings.length === 1 ? "" : "s"}` });
  await logActivity({ kind: "propose", text: `Proposed the goal and ${[q, site, f].filter(Boolean).length} first moves`, detail: "They wait for you under Your turn." });
  await replacePlan([
    { atLabel: "After you start", text: "Draft the moves you approve into one rolling draft and post it for you to publish." },
    { atLabel: "Daily 9:00", text: "Watch every live change for 14 days: page up, tags intact, traffic not down." },
    { atLabel: "Monday 8:00", text: `Ask the ${new Set(x.aiAnswers.map((a) => a.question)).size} tracked questions to ChatGPT, Gemini, AI Mode and Claude; update the goal.` },
  ]);
}

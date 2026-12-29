import "server-only";

import { randomUUID } from "node:crypto";
import { executeQuery, queryRows, type DbRow } from "@/lib/db";
import { readAutoWatch, type AutoWatchInput } from "./auto";
import { hostOf } from "./citations";
import { DriveError } from "./drive";
import { pagePath } from "./safe";
import { standingOf } from "./standing";
import type { AnswerSource } from "./types";

const id = () => randomUUID().replace(/-/g, "").slice(0, 16);
const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const ENGINES = ["chatgpt", "gemini", "google_ai_mode", "claude"];

async function theSite() {
  const [site] = await queryRows<DbRow>("SELECT id, domain, brand_names FROM seo_sites ORDER BY created_at LIMIT 1");
  if (!site) throw new DriveError(404, "Import an audit first.");
  const names = typeof site.brand_names === "string" ? (JSON.parse(site.brand_names) as unknown) : site.brand_names;
  return { id: String(site.id), domain: String(site.domain), brandNames: Array.isArray(names) ? names.map(String) : [] };
}

interface AnswerInput { question?: string; engine?: string; markdown?: string | null; sources?: Partial<AnswerSource>[]; searchedFor?: string | null; capturedFrom?: string | null; captureMethod?: string | null; capturedAt?: string | null; country?: string | null }

/**
 * Save one weekly check: every tracked question in every app, sent in one or several calls.
 * Calls on the same day (UTC) add to the same check, and sending an answer again replaces it.
 * The App works out each standing and the totals.
 */
export async function saveAnswers(input: { answers?: AnswerInput[] }) {
  const site = await theSite();
  if (!Array.isArray(input.answers) || !input.answers.length) throw new DriveError(400, "Send at least one answer.");
  if (input.answers.length > 200) throw new DriveError(400, "Send at most 200 answers at a time.");
  const questions = await queryRows<DbRow>("SELECT text, kind FROM seo_questions WHERE site_id = ? AND tracked", [site.id]);
  const tracked = new Set(questions.map((q) => String(q.text).trim()));
  const rows = input.answers.map((a) => {
    const question = String(a?.question ?? "").trim();
    const engine = String(a?.engine ?? "").toLowerCase();
    if (!tracked.has(question)) throw new DriveError(400, `Not a tracked question, use its exact text: "${question.slice(0, 120)}".`);
    if (!ENGINES.includes(engine)) throw new DriveError(400, `engine must be one of ${ENGINES.join(", ")}.`);
    const sources = (Array.isArray(a.sources) ? a.sources : []).slice(0, 100).flatMap((s, i) => {
      const url = str(s?.url, 2048);
      if (!url || !/^https?:\/\//.test(url)) return [];
      return [{ position: typeof s.position === "number" ? s.position : i + 1, title: str(s.title, 500) ?? hostOf(url), url, domain: hostOf(url) }];
    });
    const markdown = str(a.markdown, 60000);
    const at = a.capturedAt && !Number.isNaN(Date.parse(a.capturedAt)) ? new Date(a.capturedAt).toISOString() : new Date().toISOString();
    return {
      id: id(), question, engine, markdown, sources, status: standingOf({ markdown, sources }, site.domain, site.brandNames),
      capture_method: str(a.captureMethod, 32), captured_from: str(a.capturedFrom, 255), captured_at: at, country: str(a.country, 8), searched_for: str(a.searchedFor, 4000),
    };
  });
  const unique = [...new Map(rows.map((r) => [`${r.engine} ${r.question}`, r])).values()];
  // The day's check keeps one id, made from the site and the date, so a repeat can't start a second one.
  const [run] = await queryRows<DbRow>(
    `INSERT INTO seo_answer_runs (id, site_id, source, ran_at)
     VALUES (left(md5(?::text || 'weekly' || (now() AT TIME ZONE 'UTC')::date::text), 16), ?::text, 'weekly', now())
     ON CONFLICT (id) DO UPDATE SET updated_at = now() RETURNING id`,
    [site.id, site.id],
  );
  const runId = String(run.id);
  const payload = JSON.stringify(unique);
  await executeQuery("DELETE FROM seo_answers a USING jsonb_to_recordset(?::jsonb) AS x(question text, engine text) WHERE a.run_id = ?::text AND a.question = x.question AND a.engine = x.engine", [payload, runId]);
  await executeQuery(
    `INSERT INTO seo_answers (id, run_id, question, engine, status, markdown, sources, capture_method, captured_from, captured_at, country, searched_for)
     SELECT x.id, ?::text, x.question, x.engine, x.status, x.markdown, x.sources, x.capture_method, x.captured_from, x.captured_at, x.country, x.searched_for
     FROM jsonb_to_recordset(?::jsonb) AS x(id text, question text, engine text, status text, markdown text, sources jsonb, capture_method text, captured_from text, captured_at timestamptz, country text, searched_for text)`,
    [runId, payload],
  );
  const [totals] = await queryRows<DbRow>(
    `UPDATE seo_answer_runs r SET answers = t.answers, named = t.named, buyer_answers = t.buyer_answers, buyer_named = t.buyer_named, updated_at = now()
     FROM (SELECT count(*) FILTER (WHERE a.status <> 'error')::int AS answers, count(*) FILTER (WHERE a.status IN ('cited','mentioned'))::int AS named,
                  count(*) FILTER (WHERE a.status <> 'error' AND q.kind = 'buyer' AND q.added_by = 'audit')::int AS buyer_answers,
                  count(*) FILTER (WHERE a.status IN ('cited','mentioned') AND q.kind = 'buyer' AND q.added_by = 'audit')::int AS buyer_named
           FROM seo_answers a JOIN seo_questions q ON q.text = a.question AND q.site_id = ?::text WHERE a.run_id = ?::text) t
     WHERE r.id = ?::text RETURNING r.answers, r.named, r.buyer_answers, r.buyer_named`,
    [site.id, runId, runId],
  );
  const have = await queryRows<DbRow>("SELECT question, engine FROM seo_answers WHERE run_id = ?", [runId]);
  const saved = new Set(have.map((h) => `${h.engine} ${h.question}`));
  const missing = [...tracked].flatMap((q) => ENGINES.filter((e) => !saved.has(`${e} ${q}`)).map((engine) => ({ question: q, engine })));
  return { runId, saved: unique.map((r) => ({ question: r.question, engine: r.engine, status: r.status })), answers: Number(totals.answers), named: Number(totals.named), buyerAnswers: Number(totals.buyer_answers), buyerNamed: Number(totals.buyer_named), missing };
}

/** One report a week; sending the same week again replaces it. */
export async function saveReport(input: { weekOf?: string; verdict?: string; moves?: { title?: string; detail?: string }[]; checked?: { item?: string; decision?: string }[]; agentNote?: string | null }) {
  const site = await theSite();
  const verdict = str(input.verdict, 2000);
  if (!verdict) throw new DriveError(400, "A report needs a verdict.");
  const week = String(input.weekOf ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week) || Number.isNaN(Date.parse(week))) throw new DriveError(400, "weekOf must be the Monday's date, YYYY-MM-DD.");
  const moves = (Array.isArray(input.moves) ? input.moves : []).slice(0, 3).flatMap((m) => (str(m?.title, 300) ? [{ title: str(m.title, 300), detail: str(m.detail, 1000) ?? "" }] : []));
  const checked = (Array.isArray(input.checked) ? input.checked : []).slice(0, 30).flatMap((c) => (str(c?.item, 300) ? [{ item: str(c.item, 300), decision: str(c.decision, 1000) ?? "" }] : []));
  const reportId = id();
  await executeQuery(
    `WITH old AS (DELETE FROM seo_reports WHERE site_id = ?::text AND week_of = ?::date AND id <> ?::text)
     INSERT INTO seo_reports (id, site_id, week_of, verdict, moves, checked, agent_note) VALUES (?::text, ?::text, ?::date, ?::text, ?::jsonb, ?::jsonb, ?::text)`,
    [site.id, week, reportId, reportId, site.id, week, verdict, JSON.stringify(moves), JSON.stringify(checked), str(input.agentNote, 2000)],
  );
  return { id: reportId };
}

const WATCH = ["watching", "alert", "done"];

/**
 * One row per live page for the 14-day watch; sending the page again updates it. A page that was
 * published without asking is judged by the App instead (auto.ts).
 */
export async function saveWatch(input: { page?: string; publishedAt?: string; liveCheck?: string; trafficNote?: string | null; status?: string } & AutoWatchInput) {
  const site = await theSite();
  const page = str(input.page, 1024);
  if (!page) throw new DriveError(400, "Say which page.");
  const path = pagePath(page, site.domain);
  const auto = (await queryRows<DbRow>("SELECT * FROM seo_watch_items WHERE site_id = ? AND move_id IS NOT NULL", [site.id])).find((w) => pagePath(String(w.page), site.domain) === path);
  if (auto && path && (auto.status !== "done" || !input.publishedAt)) return readAutoWatch(auto, input);
  if (input.status !== undefined && !WATCH.includes(input.status)) throw new DriveError(400, `status must be one of ${WATCH.join(", ")}.`);
  const published = input.publishedAt && !Number.isNaN(Date.parse(input.publishedAt)) ? new Date(input.publishedAt).toISOString() : null;
  const live = str(input.liveCheck, 32);
  // A person published this page again after an automatic fix: from here it is an ordinary watch.
  if (auto) await executeQuery("UPDATE seo_watch_items SET move_id = NULL, days = 14, decision = NULL, decided_by = NULL, alert_kind = NULL, kept = '[]'::jsonb, traffic_note = NULL, status = 'watching', page = ? WHERE id = ?", [page, String(auto.id)]);
  const [row] = await queryRows<DbRow>(
    `UPDATE seo_watch_items SET live_check = COALESCE(?::text, live_check), traffic_note = COALESCE(?::text, traffic_note), status = COALESCE(?::text, status),
       published_at = COALESCE(?::timestamptz, published_at), updated_at = now() WHERE site_id = ?::text AND page = ?::text RETURNING id`,
    [live, str(input.trafficNote, 1000), input.status ?? null, published, site.id, page],
  );
  if (row) return { id: String(row.id) };
  const watchId = id();
  await executeQuery(
    "INSERT INTO seo_watch_items (id, site_id, page, published_at, live_check, traffic_note, status) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [watchId, site.id, page, published ?? new Date().toISOString(), live ?? "not checked yet", str(input.trafficNote, 1000), input.status ?? "watching"],
  );
  return { id: watchId };
}

const FINDING = ["open", "in_draft", "fixed", "ignored"];

/** Move site problems along: in_draft when the day's draft covers them. */
export async function setFindings(input: { ids?: string[]; status?: string }) {
  const site = await theSite();
  if (!FINDING.includes(String(input.status))) throw new DriveError(400, `status must be one of ${FINDING.join(", ")}.`);
  const ids = (Array.isArray(input.ids) ? input.ids : []).filter((x): x is string => typeof x === "string");
  if (!ids.length) throw new DriveError(400, "Send the ids of the site problems.");
  const rows = await queryRows<DbRow>("UPDATE seo_findings SET status = ?::text, updated_at = now() WHERE site_id = ?::text AND id IN (SELECT jsonb_array_elements_text(?::jsonb)) RETURNING id", [String(input.status), site.id, JSON.stringify(ids)]);
  return { updated: rows.length };
}

export async function addLog(input: { summary?: string }) {
  const site = await theSite();
  const summary = str(input.summary, 2000);
  if (!summary) throw new DriveError(400, "Say what was checked and what it showed.");
  await executeQuery("INSERT INTO seo_research_log (id, site_id, summary, created_by) VALUES (?, ?, ?, 'agent')", [id(), site.id, summary]);
}

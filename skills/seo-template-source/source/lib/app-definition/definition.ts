import type { AppDefinition, EntityDefinition, ManifestField } from "@/lib/app-definition/types";

const who: ManifestField = {
  key: "added_by",
  label: "Added by",
  type: "select",
  width: 120,
  config: { options: [{ id: "you", label: "You" }, { id: "agent", label: "Agent" }, { id: "audit", label: "From the audit" }] },
};

function entity(e: { id: string; label: string; pluralLabel: string; description: string; titleField: string; table: string; fields: ManifestField[] }): EntityDefinition {
  return { ...e, createdAtColumn: "created_at", updatedAtColumn: "updated_at", relationships: [] };
}

const text = (key: string, label: string, width = 240): ManifestField => ({ key, label, type: "text", width });
const num = (key: string, label: string): ManifestField => ({ key, label, type: "number", width: 110 });
const select = (key: string, label: string, ids: string[]): ManifestField => ({
  key,
  label,
  type: "select",
  width: 130,
  config: { options: ids.map((id) => ({ id, label: id.replace(/_/g, " ") })) },
});

export const appDefinition: AppDefinition = {
  dataViewer: { mode: "required" },
  app: {
    id: "replace_with_real_kylon_app_id",
    name: "Self-driving SEO",
    description:
      "Keeps a site's SEO strategy, what AI apps answer about it, and the fixes an agent drafts and you publish, starting from the free kylon.io audit.",
    version: "1.1.0",
    baseUrl: "https://replace-with-real-kylon-app-url.invalid",
  },
  entities: [
    entity({
      id: "sites",
      label: "Site",
      pluralLabel: "Sites",
      description: "The site this App works on, with its goal, positioning and brand names. Edits from the Strategy page are marked as set by you.",
      titleField: "domain",
      table: "seo_sites",
      fields: [text("domain", "Domain", 200), text("goal", "Goal", 320), text("positioning", "Positioning", 320), { key: "brand_names", label: "Brand names", type: "json", width: 200 }, text("market", "Market", 100), text("scan_id", "Audit id", 140)],
    }),
    entity({
      id: "competitors",
      label: "Competitor",
      pluralLabel: "Competitors",
      description: "Sites AI apps cite in answers that leave the brand out, and competitors the team adds.",
      titleField: "name",
      table: "seo_competitors",
      fields: [text("name", "Name", 200), text("domain", "Domain", 200), num("cited_in", "Cited in"), who],
    }),
    entity({
      id: "key_pages",
      label: "Key page",
      pluralLabel: "Key pages",
      description: "Pages that matter, with their role and the search they should win.",
      titleField: "path",
      table: "seo_key_pages",
      fields: [text("path", "Page", 260), select("role", "Role", ["home", "money", "guide", "page"]), text("target", "Target", 240), who],
    }),
    entity({
      id: "questions",
      label: "Question",
      pluralLabel: "Questions",
      description: "Buyer questions and brand questions asked to ChatGPT, Gemini, Google AI Mode and Claude.",
      titleField: "text",
      table: "seo_questions",
      fields: [text("text", "Question", 420), select("kind", "Kind", ["buyer", "brand"]), { key: "tracked", label: "Tracked", type: "checkbox", width: 90 }, who],
    }),
    entity({
      id: "answer_runs",
      label: "Answer check",
      pluralLabel: "Answer checks",
      description: "One check of every tracked question in every app: from the free audit or the weekly Automation.",
      titleField: "ran_at",
      table: "seo_answer_runs",
      fields: [{ key: "ran_at", label: "Checked", type: "date", width: 160, config: { include_time: true } }, select("source", "Source", ["audit", "weekly"]), text("scan_id", "Audit id", 140), num("answers", "Answers"), num("named", "Naming you"), num("buyer_answers", "Buyer answers"), num("buyer_named", "Buyer, naming you")],
    }),
    entity({
      id: "answers",
      label: "AI answer",
      pluralLabel: "AI answers",
      description: "One app's answer to one question, as captured: full text, sources, and whether it names or cites the brand.",
      titleField: "question",
      table: "seo_answers",
      fields: [text("question", "Question", 360), select("engine", "App", ["chatgpt", "gemini", "google_ai_mode", "claude"]), select("status", "Standing", ["cited", "mentioned", "absent", "error"]), text("captured_from", "Captured from", 200), { key: "captured_at", label: "Captured", type: "date", width: 160, config: { include_time: true } }, text("markdown", "Answer", 360), { key: "sources", label: "Sources", type: "json", width: 200 }],
    }),
    entity({
      id: "findings",
      label: "Site problem",
      pluralLabel: "Site problems",
      description: "Problems found on the site's pages; open ones go into the daily draft.",
      titleField: "detail",
      table: "seo_findings",
      fields: [text("detail", "Problem", 280), text("page", "Page", 240), text("kind", "Check", 180), select("severity", "Priority", ["P1", "P2", "P3"]), select("status", "Status", ["open", "in_draft", "fixed", "ignored"])],
    }),
    entity({
      id: "fixes",
      label: "Fix",
      pluralLabel: "Fixes",
      description: "Changes the agent drafts into one rolling draft a day; a person publishes.",
      titleField: "title",
      table: "seo_fixes",
      fields: [text("title", "Fix", 320), text("page", "Page", 220), select("status", "Status", ["draft", "published", "reverted"]), { key: "preview_url", label: "Preview", type: "url", width: 200 }, { key: "published_at", label: "Published", type: "date", width: 140 }, text("diff", "Change", 320)],
    }),
    entity({
      id: "watch_items",
      label: "Watched page",
      pluralLabel: "Watched pages",
      description: "Published pages checked daily for 14 days: still live, tags intact, traffic not down more than 25%.",
      titleField: "page",
      table: "seo_watch_items",
      fields: [text("page", "Page", 260), { key: "published_at", label: "Published", type: "date", width: 140 }, text("live_check", "Live check", 140), text("traffic_note", "Traffic", 260), select("status", "Status", ["watching", "alert", "done"])],
    }),
    entity({
      id: "research_log",
      label: "Research log entry",
      pluralLabel: "Research log",
      description: "What was checked or bought and what it showed, so nothing is re-run within 30 days.",
      titleField: "summary",
      table: "seo_research_log",
      fields: [{ key: "entry_date", label: "Date", type: "date", width: 120 }, text("summary", "Summary", 480), select("created_by", "By", ["you", "agent", "audit"])],
    }),
    entity({
      id: "reports",
      label: "Weekly report",
      pluralLabel: "Weekly reports",
      description: "One report a week: the verdict, up to three moves, and what else was checked.",
      titleField: "verdict",
      table: "seo_reports",
      fields: [{ key: "week_of", label: "Week of", type: "date", width: 120 }, text("verdict", "Verdict", 420), { key: "moves", label: "Moves", type: "json", width: 240 }, { key: "checked", label: "Also checked", type: "json", width: 240 }, text("agent_note", "Agent note", 260)],
    }),
    entity({
      id: "moves",
      label: "Move",
      pluralLabel: "Moves",
      description: "One piece of work toward the goal (a page, a listing, a fix): proposed, drafting, your turn, live, measured. Keeps the evidence and the measured result.",
      titleField: "title",
      table: "seo_moves",
      fields: [text("title", "Move", 360), select("kind", "Kind", ["page", "listing", "fix", "other"]), select("stage", "Stage", ["proposed", "drafting", "your_turn", "live", "measured", "dropped"]), text("evidence", "Evidence", 320), text("ask", "Ask", 240), { key: "action_url", label: "Link", type: "url", width: 200 }, text("result", "Result", 260), who],
    }),
    entity({
      id: "decisions",
      label: "Decision",
      pluralLabel: "Decisions",
      description: "Each decision a person made on a move; the source of the takeover number and of learned rules.",
      titleField: "kind",
      table: "seo_decisions",
      fields: [text("kind", "Kind", 180), select("decision", "Decision", ["approved", "not_now", "undone"]), text("decided_by", "By", 180)],
    }),
    entity({
      id: "rules",
      label: "Learned rule",
      pluralLabel: "Learned rules",
      description: "What the agent now does without asking, learned from three same approvals in a row.",
      titleField: "rule",
      table: "seo_rules",
      fields: [text("rule", "Rule", 420), text("kind", "Kind", 160), select("status", "Status", ["active", "dropped"]), text("learned_by", "From", 160)],
    }),
    entity({
      id: "activity",
      label: "Done by itself",
      pluralLabel: "Done by itself",
      description: "What the agent did without asking, with undo where it applies.",
      titleField: "text",
      table: "seo_activity",
      fields: [text("text", "What", 420), text("kind", "Kind", 140), text("detail", "Detail", 260)],
    }),
    entity({
      id: "ai_overview_pulls",
      label: "AI Overview check",
      pluralLabel: "AI Overview checks",
      description: "Per weekly check and site: how many non-brand Google searches show an AI Overview that cites it.",
      titleField: "domain",
      table: "seo_aio_pulls",
      fields: [text("domain", "Site", 200), { key: "own", label: "Own site", type: "checkbox", width: 90 }, num("total", "Searches citing it"), num("pulled", "Searches saved")],
    }),
    entity({
      id: "ai_overview_citations",
      label: "AI Overview citation",
      pluralLabel: "AI Overview citations",
      description: "One Google search whose AI Overview cites a page of the site or a competitor, from the newest check.",
      titleField: "keyword",
      table: "seo_aio_citations",
      fields: [text("keyword", "Search", 280), text("domain", "Cited site", 180), num("volume", "Searches a month"), { key: "url", label: "Cited page", type: "url", width: 280 }, text("passage", "Passage", 320), { key: "seen_at", label: "Seen", type: "date", width: 140 }],
    }),
    entity({
      id: "link_checks",
      label: "Link check",
      pluralLabel: "Link checks",
      description: "The weekly read of the site's own links. Its problems are in Site problems.",
      titleField: "note",
      table: "seo_link_checks",
      fields: [num("pages", "Pages read"), num("links", "Links"), { key: "complete", label: "Every page read", type: "checkbox", width: 120 }, num("problems", "Problems"), text("note", "Note", 320)],
    }),
    entity({
      id: "cost_runs",
      label: "Run cost",
      pluralLabel: "Run costs",
      description: "What one Automation spent on paid data in one day, against the cap a person set.",
      titleField: "automation",
      table: "seo_cost_runs",
      fields: [select("automation", "Run", ["check", "plan", "drive", "report", "manual"]), { key: "run_date", label: "Date", type: "date", width: 120 }, num("cap_usd", "Cap, USD"), num("committed_usd", "Spent, USD"), num("refused", "Skipped calls")],
    }),
  ],
  openapi: {
    paths: {
      "/api/moves": { post: { summary: "Propose a move", description: "Agent: { kind: page|listing|fix|other, title, why?, evidence?, targetQuestions?: string[], stage?: proposed|drafting|your_turn }. Proposed moves show under Your turn with Go ahead / Not now.", requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["title"], properties: { kind: { type: "string" }, title: { type: "string" }, why: { type: "string" }, evidence: { type: "string" }, targetQuestions: { type: "array", items: { type: "string" } }, stage: { type: "string" } } } } } }, responses: { "201": { description: "{ id }" } } } },
      "/api/moves/{moveId}": { patch: { summary: "Update a move", description: "Agent: move it along. Set stage your_turn with ask, actionLabel and actionUrl (the draft or email to review); live when a person published; measured with namedAfter and result after a Monday check.", parameters: [{ name: "moveId", in: "path", required: true, schema: { type: "string" } }], requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } }, responses: { "200": { description: "Saved" } } } },
      "/api/moves/{moveId}/decide": { post: { summary: "A person decides on a move", description: "{ decision: approved | not_now }. Three same approvals in a row on a learnable kind become a rule.", parameters: [{ name: "moveId", in: "path", required: true, schema: { type: "string" } }], requestBody: { required: true, content: { "application/json": { schema: { type: "object", properties: { decision: { type: "string" } } } } } }, responses: { "200": { description: "Saved" } } } },
      "/api/activity": { post: { summary: "Log something done by itself", description: "Agent: { kind, text, detail?, undo?: { moveId } }. Shown under Done by itself; undo drops the move and any rule of that kind.", requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["kind", "text"] } } } }, responses: { "201": { description: "Logged" } } } },
      "/api/plan": { put: { summary: "Replace the Next 24 hours plan", description: "Agent: { items: [{ atLabel, text }] }, at most 8.", requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } }, responses: { "200": { description: "Saved" } } } },
      "/api/start": { post: { summary: "Start self-driving with the start card's answers", description: "{ goal?, goalTarget?, goalOf?, goalDate?: YYYY-MM-DD, brandNames?: string[], publishVia?: github|cms|manual }. Marks the site as started.", requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } }, responses: { "200": { description: "Started" } } } },
      "/api/costs": { post: { summary: "Reserve the cost of a paid call", description: "Agent, before every paid data or model call: { automation: check|plan|drive|report|manual, what, estimateUsd } with the most the call can cost. One Automation's calls on one day (UTC) share the site's cap. 409 means it doesn't fit: skip the call and log that.", requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["automation", "what", "estimateUsd"] } } } }, responses: { "201": { description: "{ id, runId }" }, "409": { description: "Over the run's cost cap" } } } },
      "/api/costs/{costId}": { patch: { summary: "Settle a reservation", description: "Agent, after the call: { actualUsd }, the reported cost, or 0 when it failed and wasn't charged.", parameters: [{ name: "costId", in: "path", required: true, schema: { type: "string" } }], requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["actualUsd"] } } } }, responses: { "200": { description: "Settled" }, "409": { description: "No open reservation with that id" } } } },
      "/api/ai-overviews": { get: { summary: "The newest AI Overview check", description: "{ check: null } before the first one. Totals per site with the previous total, gap (searches that cite a competitor and not the site, most searched first) and cited (searches that cite the site).", parameters: [{ name: "limit", in: "query", required: false, schema: { type: "integer", description: "Rows in gap and in cited, 1 to 100. 20 is enough for a plan." } }], responses: { "200": { description: "{ check }" } } }, post: { summary: "Save the weekly AI Overview citations", description: "Agent: { domains: [{ domain, total, rows: [{ keyword, volume, url, title, passage, position, seenAt }] }] }, the site itself and up to three competitors, as printed by the skill's scripts/ai_overviews.py. Replaces the previous check's rows; totals stay for the trend.", requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["domains"] } } } }, responses: { "201": { description: "{ batchId, saved }" } } } },
      "/api/link-check": { post: { summary: "Save the weekly link check", description: "Agent: { pages, links, complete, note, findings: [{ kind: broken_link|redirected_link|orphan_page, page, detail }] }, as printed by the skill's scripts/link_check.py. Problems become open Site problems; after a complete check, ones no longer found become fixed.", requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["pages", "findings"] } } } }, responses: { "201": { description: "{ problems, new, fixed }" } } } },
      "/api/import-scan": {
        post: {
          summary: "Seed the App from a free SEO audit",
          description: "Imports a kylon.io free audit (the id at the end of /use-cases/seo-geo-audit/report/<id>): site, brand, questions, every captured AI answer, sites AI cites instead, site problems and a research-log line. Repeating the same scan replaces its earlier import.",
          requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["scanId"], properties: { scanId: { type: "string", description: "Audit id, lowercase letters and digits" } } } } } },
          responses: { "201": { description: "Imported: { siteId, runId, answers, findings }" }, "404": { description: "No audit with that id" }, "409": { description: "Audit not finished" } },
        },
      },
      "/api/seo": {
        get: { summary: "Everything the pages show", description: "Site and strategy, competitors, key pages, questions, answer checks, the latest check's answers, site problems, fixes, watched pages, research log and reports.", responses: { "200": { description: "SeoState" } } },
      },
      "/api/strategy": {
        patch: {
          summary: "Edit the strategy",
          description: "Sets goal, positioning or brand names; marked as set by you. runCapUsd, the most one Automation run may spend in a day, can only be set by a person.",
          requestBody: { required: true, content: { "application/json": { schema: { type: "object", properties: { goal: { type: "string" }, positioning: { type: "string" }, brandNames: { type: "array", items: { type: "string" } }, runCapUsd: { type: "number" } } } } } },
          responses: { "200": { description: "Saved" }, "403": { description: "An Agent tried to change the cost cap" } },
        },
      },
    },
  },
  automations: [
    {
      key: "seo-check",
      name: "SEO: Monday check",
      description: "Asks every tracked question to ChatGPT, Gemini, Google AI Mode and Claude, saves each answer, measures live moves, and checks Google AI Overview citations and the site's links.",
      trigger: { kind: "cron", expr: "0 8 * * 1" },
      target: {
        kind: "prompt",
        message:
          "Use the self-driving-seo skill. In the Self-driving SEO App, ask every tracked Question to ChatGPT and Gemini (consumer pages: treg.ai-search.chatgpt.scrape, treg.ai-search.gemini.scrape), Google AI Mode (cloro.google.serp.ai_mode) and Claude (API with web search). Save one Answer check and every AI answer with full text, sources, standing and, when the app shows them, the searches it ran (searched_for, one per line). Then check Google AI Overview citations and the site's links as references/deeper-checks.md in the skill says. Reserve every paid call first (POST /api/costs, automation check) and settle it after; skip and log what the cap refuses. For each live move, count how many of its target questions now name the brand, set namedAfter and a one-line result, and move it to measured once two checks have passed. Log what you did with POST /api/activity.",
      },
      delivery: { publish: false },
    },
    {
      key: "seo-plan",
      name: "SEO: Monday plan",
      description: "Proposes up to three moves toward the goal from the latest answers, site problems and Search Console.",
      trigger: { kind: "cron", expr: "0 9 * * 1" },
      target: {
        kind: "prompt",
        message:
          "Use the self-driving-seo skill. Read the Self-driving SEO App's goal, latest answers, searches where an AI Overview cites a competitor but not the site (GET /api/ai-overviews?limit=20), open site problems, rules and Search Console (if connected). Propose at most three new moves (POST /api/moves) that most help the goal, each with evidence and target questions; put link problems of one kind together in one fix move; keep at most three waiting for a person. Follow learned rules: what a rule covers, do by itself and log it with undo. Reserve every paid call first (POST /api/costs, automation plan). Replace the Next 24 hours plan (PUT /api/plan).",
      },
      delivery: { publish: false },
    },
    {
      key: "seo-drive",
      name: "SEO: daily drive",
      description: "Drafts approved moves into one rolling draft, posts what needs a person, and watches live moves for 14 days.",
      trigger: { kind: "cron", expr: "0 9 * * *" },
      target: {
        kind: "prompt",
        message:
          "Use the self-driving-seo skill. For moves in drafting, write the change into today's single rolling draft (GitHub PR, CMS draft, or a paste-ready file, as the site's publish setting says; never robots.txt, deleting pages or tracking), set the Site problems it covers to in_draft, draft listing outreach as an email Draft Card, then set the move to your_turn with ask, actionLabel and actionUrl. Watch live moves daily for 14 days (page up, tags intact, Search Console not down over 25%); alert with Revert or Keep watching only on a confirmed break. Reserve every paid call first (POST /api/costs, automation drive). Log what you did by itself and refresh the plan.",
      },
      delivery: { publish: true },
    },
    {
      key: "seo-report",
      name: "SEO: Monday report",
      description: "The week's report: verdict, moves, what else was checked, what it learned.",
      trigger: { kind: "cron", expr: "0 10 * * 1" },
      target: {
        kind: "prompt",
        message:
          "Use the self-driving-seo skill. Write one Weekly report in the Self-driving SEO App: a one-sentence verdict on progress toward the goal with the deciding numbers, how AI Overview citations moved against the competitors, what the week's runs cost, up to three moves in order, what else was checked and why it lost, and any rule learned or dropped this week. Post the verdict and moves in the Room.",
      },
      delivery: { publish: true },
    },
  ],
};

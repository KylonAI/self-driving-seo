# Self-driving SEO

<p align="center">
  <img src="docs/images/non-brand-clicks-8x.jpg" width="800" alt="Bar chart: non-brand Google clicks to kylon.io grew 8x in 4 weeks, Nov 9 to Dec 6, 2026 (Google Search Console)">
</p>

An open-source SEO loop run by AI agents, packaged as Skills, scripts, and Automation templates for [Kylon](https://kylon.io/use-cases/seo-geo-audit), Claude Code, or Codex.

See how it runs at Kylon: [kylon.io/use-cases/seo-geo-audit](https://kylon.io/use-cases/seo-geo-audit)

Run a free live V3 SEO & AI visibility audit first (no sign-up): [kylon.io/use-cases/seo-geo-audit](https://kylon.io/use-cases/seo-geo-audit)

One-click workspace setup in Kylon: [app.kylon.io/launch/seo-geo-audit](https://app.kylon.io/launch/seo-geo-audit)

This is the SEO system we built and run on `kylon.io` (8x non-brand Google Search Console clicks over 4 weeks, Nov 9 to Dec 6, 2026, linear scale, with non-brand queries driving clicks expanding from 9 to 51). People stay in charge of publishing, unless you let link fixes that change no wording go out on their own (off by default): agents audit Search Console, group fixes into one daily rolling draft, and watch live pages for 14 days after release. A person clicks Publish once.

Nothing in this repository holds customer data, workspace IDs, or API keys. All fixtures and examples use synthetic `example.com` data.

## The App: see what it's doing and what needs you

<p align="center">
  <img src="docs/images/self-driving-seo-app.png" width="800" alt="Self-driving SEO App front page with demo data: goal progress, moves from proposed to measured, the next 24 hours, two decisions waiting for a person, and work done by itself">
</p>
<p align="center"><sub>Demo data for a made-up company.</sub></p>

The repo includes a Kylon App that runs the loop toward a goal you set, such as being named in 12 of 24 AI answers to buyer questions. Its front page shows each move from proposed to measured, what the agent plans next, and what is waiting for you. Agents draft pages, fixes and outreach emails. You publish and send. On its Strategy page you can also let it publish link fixes that change no wording. It watches each of those pages for 7 days and asks you only if traffic drops or the page breaks.

To install it in Kylon, run the [free audit](https://kylon.io/use-cases/seo-geo-audit) and click **Fix all in Kylon**. To build it from source, give your agent [skills/seo-template-source](skills/seo-template-source/). Either way, the [install-seo](skills/install-seo/SKILL.md) skill first hands you one fix from your audit, checked on your live page and ready to paste, then sets up the rest on one card.

## Start with a live V3 diagnosis

Before setting up the recurring loop, you can run a free live V3 audit on [kylon.io/use-cases/seo-geo-audit](https://kylon.io/use-cases/seo-geo-audit) (or the standalone checker at [kylon.io/lp/seo-geo-check](https://kylon.io/lp/seo-geo-check)):

- **Unblended scores.** Technical **SEO health** and **AI visibility readiness** are scored separately so a clean technical crawl never hides zero AI citations.
- **Live crawler HTTP probes.** Checks both `robots.txt` and live responses for `Googlebot`, `Bingbot`, `OAI-SearchBot`, `Claude-SearchBot`, and `PerplexityBot` to catch WAF or edge blocks.
- **12 live AI answers.** Queries search-grounded ChatGPT and Gemini on buyer questions derived from your site, separating **cited with a link** from **named without a link**.
- **One-click handoff into this loop.** Clicking **Fix all in Kylon** (or any individual fix) launches `app.kylon.io/launch/seo-diagnosis:<scanId>` with the validated domain, unblended scores, crawler status, and priority findings pre-loaded so the agent starts directly from your audit.

## The four-step loop

1. **Find.** Pull Search Console queries and pages, filter out brand variations, surface position 4 to 15 pages with rising impressions, and log gaps in the SEO Keyword Desk.
2. **Draft.** Consolidate safe mechanical fixes (title/meta alignment, canonical tags, FAQ/Breadcrumb JSON-LD, internal links) into **one daily rolling draft** instead of piling up dozens of separate PRs.
3. **You publish.** One human reviews the combined diff and clicks Publish once. Agents never touch `robots.txt`, delete live pages, or ship untested tracking changes.
4. **Watch.** Automatically inspect every shipped page for 14 days: verify live HTTP 200 and tags, compare post-publish Search Console clicks and impressions against the baseline, and raise a rollback alert if traffic drops.

## Four parallel SEO tracks

To see what actually moves non-brand search instead of mixing everything together, the weekly scoreboard tracks four distinct lanes on the same Search Console numbers:

| Track | Focus | Primary metric |
| --- | --- | --- |
| Track 1: Category & competitor | Comparison, alternatives, category landing pages (`/alternatives/`, `/vs/`, category hubs) | Non-brand clicks, impressions, CTR |
| Track 2: Template & task pages | Actionable workflow/template pages that match job-to-be-done searches | Live pages, organic clicks, template launches |
| Track 3: Named elsewhere | Third-party citations, referring domains, AI answer engine visibility | AI answer visibility, referring domains, DR |
| Track 4: Pages already ranking | Existing pages sitting at average Google position 4 to 15 | Clicks, impressions, CTR lift after auto-fixes |

## Repository layout

| Path | What it contains |
| --- | --- |
| [skills/self-driving-seo](skills/self-driving-seo/) | Installable Agent Skill (`SKILL.md`), four-track rules, and portable SEO Keyword Desk schema |
| [skills/install-seo](skills/install-seo/) | Skill that sets up the App from your free audit on one card |
| [skills/seo-template-source](skills/seo-template-source/) | Source code of the Self-driving SEO App, with the steps to build it |
| [scripts/weekly_scoreboard.py](scripts/weekly_scoreboard.py) | Parameterized Python script that filters brand queries, classifies Tracks 1/2/4, and computes 4-week non-brand multipliers from Search Console data |
| [scripts/watch_guardrail.py](scripts/watch_guardrail.py) | 14-day post-publish live page verifier (HTTP 200, title, meta description, canonical, JSON-LD) and traffic regression detector |
| [skills/self-driving-seo/scripts/recent_changes.py](skills/self-driving-seo/scripts/recent_changes.py) | Lists the pages that changed lately, from the sitemap, and says what is wrong with its dates. The agent adds the site's own change history; without it no fix goes out by itself |
| [automations](automations/) | Portable Automation templates for the daily rolling auto-fix draft and the weekly four-track scoreboard |
| [tests/test_seo_engine.py](tests/test_seo_engine.py) | Runnable unit test suite covering brand filtering, linear curve math, track classification, and regression alerts |

Related open-source modules from Kylon:
- [KylonAI/self-driving-growth/search-and-ai-answers](https://github.com/KylonAI/self-driving-growth/tree/main/search-and-ai-answers): daily IndexNow sitemap push, site health monitoring, and competitor keyword planning
- [KylonAI/self-driving-business/seo-geo-audit](https://github.com/KylonAI/self-driving-business/tree/main/seo-geo-audit): weekly SEO and AI answer engine audit
- [KylonAI/self-driving-crm](https://github.com/KylonAI/self-driving-crm): self-updating CRM built on the same Skills pattern

## Quick start

### Option 1: Install as a Skill in Kylon, Claude Code, or Codex

1. In Claude Code or Codex, run `npx skills add KylonAI/self-driving-seo --skill self-driving-seo` (or install it in a Kylon workspace via [app.kylon.io/launch/seo-geo-audit](https://app.kylon.io/launch/seo-geo-audit) or from a live scan report).
2. Let the agent infer your primary domain, brand regex (including misspellings), and Track 1 / Track 2 URL patterns from your pre-loaded V3 diagnosis or live sitemap, then confirm or correct its guesses on one card.
3. Run the initial read-only baseline check (unblended SEO health, AI crawler/readiness checks, live AI answers, and Search Console scoreboard when connected) and review the proposed Keyword Desk schema and Automation schedules before enabling them.

### Option 2: Run the Python scripts locally

Requires Python 3.10+ (standard library only, zero third-party packages required):

```bash
# Run the test suite
python3 -m unittest discover -s tests -v

# Compute a multi-week non-brand linear curve from weekly Search Console JSON exports
python3 scripts/weekly_scoreboard.py \
  --brand-regex "acme|akme" \
  --weeks tests/fixtures/weeks_sample.json

# Run a 14-day regression check on shipped pages
python3 scripts/watch_guardrail.py \
  --baseline tests/fixtures/watch_sample.json \
  --dry-run
```

## AI search numbers (AI Overviews and AI Mode)

Since December 2026 the Search Console API can return your traffic from Google's AI Overviews and AI Mode on their own. Add `"scope": "generativeAi"` to a `searchanalytics.query` request ([announcement](https://developers.google.com/search/blog/2026/12/search-console-api-ai-platforms), [API reference](https://developers.google.com/webmaster-tools/v1/searchanalytics/query)). Both scripts read these numbers when you pass them and behave exactly as before when you don't.

What Google gives you through the API:
- Clicks, impressions and CTR for AI Overviews and AI Mode, grouped by page, country, device or date (or not grouped at all). Data starts on 2026-05-18.
- No query breakdown and no position. So AI numbers include brand searches and can't be split into brand and non-brand. Every AI block says so (`includes_brand_searches`, and a note on the trend and AI tracks).
- No rows for a window means the site had no AI impressions. The scripts report that as a real zero with a note. A failed request is reported as `data_error`, never as zero.
- AI rows never carry `position`. If they do, the request ran without the AI scope (some API connectors drop fields they don't know) and you are looking at overall numbers. The scoreboard rejects such rows as `data_error` instead of reporting overall traffic as AI traffic.
- Google rejects `scope: generativeAi` with a 400 when you group or filter by `query`, use `searchAppearance` or `brandedClassification`, or ask for `type: image`. Pass Google's error through as `{"ok": false, "error": "..."}`.

What it does not give you: the AI query groups and "impression share" per query group in the Search Console generative AI report ([announcement](https://developers.google.com/search/blog/2026/12/search-generative-ai-insights)). Those are only in the UI, so they are not in this repo. Instead the scoreboard computes AI impressions as a share of the site's total impressions for the same week.

Run three queries per week:

```json
{"startDate": "2026-12-01", "endDate": "2026-12-07", "type": "web", "scope": "generativeAi"}
{"startDate": "2026-12-01", "endDate": "2026-12-07", "type": "web", "scope": "generativeAi", "dimensions": ["page"], "rowLimit": 25000}
{"startDate": "2026-12-01", "endDate": "2026-12-07", "type": "web"}
```

1. AI totals, no dimensions (`ai_totals`). Use this for AI clicks and impressions. Google counts a site impression once even when several of its pages show up in the same AI answer, so adding up page rows overcounts ([how impressions are counted](https://support.google.com/webmasters/answer/16984139)).
2. AI pages (`ai`, and `ai_pages` for the track split). Only used for top pages and tracks. The API returns top rows only, so page through with `startRow` until a call returns fewer than `rowLimit` rows.
3. Site totals for the same window, no dimensions (`site_totals`), for the AI share.

Totals and share cover the whole Search Console property. `allowed_hosts` filters only the page rows (top pages and tracks), so on a domain property with several hosts the totals can be larger than the pages listed.

The examples use `type: web`. AI traffic from image and Lens searches is reported under `webMultimodal`; run the same queries with that type if it matters for your site.

Where the numbers go:
- `scripts/weekly_scoreboard.py`: in each week put `"ai_totals"`, `"ai"` and `"site_totals"`. Raw API responses work as they are; a failed request goes in as `{"ok": false, "error": "..."}`. Each week then gets an `ai_search` block: AI clicks, impressions, CTR, share of site impressions, top AI pages. The output gets an `ai_search_trend` (first vs last full week; a week that starts before 2026-05-18 is marked `partial_window` and never used as either end; if the latest week failed the trend says `stale`) and an `ai_errors` list when any AI source failed. AI errors don't change the exit code, because the main non-brand curve is still valid. A top-level `"ai_pages"` list adds `tracks_ai`, the four-track split for AI traffic. Track 4 uses the position from the overall `pages` rows, since AI rows have none, and is marked `partial` if some AI pages have no position there. Without `ai_totals` the week falls back to adding up page rows, says `totals_basis: "page_rows"`, and gives no share.
- `scripts/watch_guardrail.py`: add `baseline_ai_clicks_7d`, `current_ai_clicks_7d`, `baseline_ai_impr_7d`, `current_ai_impr_7d` (or `ai_gsc_error`) to a watch item and it gets an `ai_traffic_check` with the same window, lag and 25% drop rule as the main traffic check. Alerts start with "AI ". A failed AI request makes the run `ok: false`.

## Guardrails built in

- **One daily rolling draft**: never opens multiple parallel auto-fix drafts for the same site.
- **Human-gated publish**: agents build, verify, and preview; a person clicks Publish. The one exception is off by default and only a person can turn it on: a link that goes through a permanent redirect may be replaced with the address it ends at. The App checks that nothing else changes, watches the page for 7 days, and offers Undo.
- **No work on stale evidence**: the App refuses a page or fix proposal until the agent has recorded what recently changed on the site, and refuses one for a page that changed after the agent read it.
- **No pitching a site twice**: the App refuses a listing proposal until the agent has searched sent email and the CRM for earlier contact. It then refuses a site that was contacted in the last 90 days, declined in the last year, already lists you, or that a person said Not now to lately.
- **No silent zeroes**: missing Search Console counts or incomplete post-publish traffic windows (accounting for Google's 2 to 3 day reporting lag) report `waiting_for_data` while live page checks keep running; confirmed zeros on a complete window still trigger rollback alerts, and failed fetches return `ok: false` with the error rather than writing `0`.
- **Real user data before speed edits**: never defer analytics or ad pixels to chase synthetic lab scores without checking Chrome User Experience Report (CrUX) field metrics first.

## What has been tested

| Component | How it was verified | Result |
| --- | --- | --- |
| `scripts/weekly_scoreboard.py` | Unit tests in `tests/test_seo_engine.py` on synthetic `example.com` Search Console fixtures (brand regex filtering, linear week-over-week multipliers, Track 1/2/4 classification) + CLI smoke run. AI search numbers tested in `tests/test_ai_search.py` (property totals vs page rows, share, trend, partial and failed weeks, AI tracks, host filter, raw and empty API responses, failed or malformed sources, dates before 2026-05-18, and output without AI input matching the previous release) + live end-to-end run against a real Search Console domain property with `scope=generativeAi` | Pass on fixtures and live `scope=generativeAi` Search Console data |
| `scripts/watch_guardrail.py` | Unit tests for HTML tag & JSON-LD syntax extraction (`<title>`, `<meta name="description">`, canonical, JSON-LD), missing/incomplete Search Console window handling (`waiting_for_data` vs confirmed-zero rollback alerts and `data_error`), and `--dry-run` CLI smoke run. AI traffic check tested for drops, missing counts, failed AI requests, window lag, and live end-to-end verification with real `scope=generativeAi` traffic | Pass on fixtures and live `scope=generativeAi` Search Console data |
| `scripts/recent_changes.py` (in the skill) | Unit tests in `tests/test_recent_changes.py`: date formats, missing dates, build dates stamped on every page, sitemap indexes, an unreachable site | Pass |
| Automatic link fixes in the App | Unit tests in `lib/seo/safe.test.ts` for what counts as a link-only change, redirects, which change history counts and the traffic comparison, plus an end-to-end run of the App (settings, clearing, publishing, alert, keep, undo, put back, refusals for agents) against a made-up site and a local Postgres-compatible database | Pass. Not yet run on a live site |
| Earlier contact check in the App | Unit tests in `lib/seo/screen.test.ts` for how long each outcome keeps a site out, plus the same end-to-end run (no check, contacted, declined, a second move for one site, a person's Not now, handing over an email) | Pass. Not yet run on a live site |
| `automations/*.md` & `skills/self-driving-seo` | Adapted from the live Kylon production automations with all workspace IDs, domains, and keys parameterized | Template only (not executed live from this fresh repo) |

## Bring Antigravity CLI (`agy`) or your own coding agent

Every workflow in this repository works with hosted Kylon agents and with local CLI agents you already run, including [Google Antigravity CLI (`agy`)](https://kylon.io/bring-your-own-agent/antigravity-cli), Claude Code, and Codex. Connect your local agent through `Invite your agent` to keep your local files and provider subscription on your machine while teammates `@mention` and approve its work in shared Kylon rooms. See the [Antigravity CLI setup docs](https://docs.kylon.io/agents/antigravity-cli), [Bring Your Own Agent](https://kylon.io/bring-your-own-agent), and the live [SEO and AI Visibility audit tool](https://kylon.io/use-cases/seo-geo-audit).

## License

[MIT](LICENSE)

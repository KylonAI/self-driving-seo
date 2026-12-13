# Self-driving SEO

An open-source SEO loop run by AI agents, packaged as Skills, scripts, and Automation templates for [Kylon](https://kylon.link/gh-sdseo), Claude Code, or Codex.

See how it runs at Kylon: [kylon.link/gh-sdseo](https://kylon.link/gh-sdseo)

One-click workspace setup in Kylon: [app.kylon.io/launch/seo-geo-audit](https://app.kylon.io/launch/seo-geo-audit)

This is the SEO system we built and run on `kylon.io` (8x non-brand Google Search Console clicks over 4 weeks, Nov 9 to Dec 6, 2026, linear scale, with non-brand queries driving clicks expanding from 9 to 51). People stay in charge of publishing: agents audit Search Console, group fixes into one daily rolling draft, and watch live pages for 14 days after release. A person clicks Publish once.

Nothing in this repository holds customer data, workspace IDs, or API keys. All fixtures and examples use synthetic `example.com` data.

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
| [scripts/weekly_scoreboard.py](scripts/weekly_scoreboard.py) | Parameterized Python script that filters brand queries, classifies Tracks 1/2/4, and computes 4-week non-brand multipliers from Search Console data |
| [scripts/watch_guardrail.py](scripts/watch_guardrail.py) | 14-day post-publish live page verifier (HTTP 200, title, meta description, canonical, JSON-LD) and traffic regression detector |
| [automations](automations/) | Portable Automation templates for the daily rolling auto-fix draft and the weekly four-track scoreboard |
| [tests/test_seo_engine.py](tests/test_seo_engine.py) | Runnable unit test suite covering brand filtering, linear curve math, track classification, and regression alerts |

Related open-source modules from Kylon:
- [KylonAI/self-driving-growth/search-and-ai-answers](https://github.com/KylonAI/self-driving-growth/tree/main/search-and-ai-answers): daily IndexNow sitemap push, site health monitoring, and competitor keyword planning
- [KylonAI/self-driving-business/seo-geo-audit](https://github.com/KylonAI/self-driving-business/tree/main/seo-geo-audit): weekly SEO and AI answer engine audit
- [KylonAI/self-driving-crm](https://github.com/KylonAI/self-driving-crm): self-updating CRM built on the same Skills pattern

## Quick start

### Option 1: Install as a Skill in Kylon, Claude Code, or Codex

1. Copy `skills/self-driving-seo` into your agent skills folder (or install it in a Kylon workspace).
2. Point your agent at the skill and give it your domain, brand regex (including misspellings), and Search Console export or connection.
3. Review the proposed Keyword Desk schema and Automation schedules before enabling them.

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
- Clicks, impressions and CTR for AI Overviews and AI Mode, by page, country, device and date. Data starts on 2026-05-18.
- No query breakdown and no position. So AI numbers include brand searches and can't be split into brand and non-brand. The scoreboard says so next to every AI number.
- No rows for a window means the site had no AI impressions. The scripts report that as a real zero with a note. A failed request is reported as `data_error`, never as zero.

What it does not give you: the "AI impression share" bands in the Search Console Insights report ([help page](https://support.google.com/webmasters/answer/16984139)). Those are only in the UI, so they are not in this repo. Instead the scoreboard computes AI impressions as a share of the site's total impressions for the same week.

Request for one week, page level:

```json
{"startDate": "2026-12-01", "endDate": "2026-12-07", "type": "web", "scope": "generativeAi", "dimensions": ["page"], "rowLimit": 25000}
```

Where the numbers go:
- `scripts/weekly_scoreboard.py`: put the rows in each week as `"ai"` (a list of rows, raw API rows are fine, or `{"ok": false, "error": "..."}` when the request failed) and the site's overall totals as `"site_totals": {"clicks": N, "impressions": N}`. Each week then gets an `ai_search` block (AI clicks, impressions, CTR, share of site impressions, top AI pages) and the output gets an `ai_search_trend`. A top-level `"ai_pages"` list adds `tracks_ai`, the same four-track split for AI traffic. Track 4 uses the position from the overall `pages` rows, since AI rows have none.
- `scripts/watch_guardrail.py`: add `baseline_ai_clicks_7d`, `current_ai_clicks_7d`, `baseline_ai_impr_7d`, `current_ai_impr_7d` (or `ai_gsc_error`) to a watch item and it gets an `ai_traffic_check` with the same window, lag and 25% drop rule as the main traffic check. Alerts start with "AI ". A failed AI request makes the run `ok: false`.

## Guardrails built in

- **One daily rolling draft**: never opens multiple parallel auto-fix drafts for the same site.
- **Human-gated publish**: agents build, verify, and preview; a person clicks Publish.
- **No silent zeroes**: missing Search Console counts or incomplete post-publish traffic windows (accounting for Google's 2 to 3 day reporting lag) report `waiting_for_data` while live page checks keep running; confirmed zeros on a complete window still trigger rollback alerts, and failed fetches return `ok: false` with the error rather than writing `0`.
- **Real user data before speed edits**: never defer analytics or ad pixels to chase synthetic lab scores without checking Chrome User Experience Report (CrUX) field metrics first.

## What has been tested

| Component | How it was verified | Result |
| --- | --- | --- |
| `scripts/weekly_scoreboard.py` | Unit tests in `tests/test_seo_engine.py` on synthetic `example.com` Search Console fixtures (brand regex filtering, linear week-over-week multipliers, Track 1/2/4 classification) + CLI smoke run. AI search numbers tested in `tests/test_ai_search.py` (weekly totals, share, trend, AI tracks, host filter, failed or malformed sources, empty windows, dates before 2026-05-18) | Pass on fixtures. Not yet run against a live Search Console property with `scope=generativeAi` |
| `scripts/watch_guardrail.py` | Unit tests for HTML tag & JSON-LD syntax extraction (`<title>`, `<meta name="description">`, canonical, JSON-LD), missing/incomplete Search Console window handling (`waiting_for_data` vs confirmed-zero rollback alerts and `data_error`), and `--dry-run` CLI smoke run. AI traffic check tested for drops, missing counts, failed AI requests and window lag | Pass |
| `automations/*.md` & `skills/self-driving-seo` | Adapted from the live Kylon production automations with all workspace IDs, domains, and keys parameterized | Template only (not executed live from this fresh repo) |

## License

[MIT](LICENSE)

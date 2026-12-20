---
name: self-driving-seo
description: Set up and run a four-step self-driving SEO loop (Find, Draft, You publish, Watch) with four parallel SEO tracks, one daily rolling auto-fix draft, a weekly Search Console scoreboard, and 14-day post-publish regression monitoring.
---

# Self-driving SEO

Use this skill to stand up a human-in-the-loop SEO system for a website using Google Search Console, a Keyword Desk tracker, one daily rolling draft, and automated 14-day regression watch.

## Operating rules

1. **Separate brand from non-brand.** Always maintain an explicit brand regex covering the company name, domain, common typos, and founder/product names so non-brand numbers stay honest.
2. **One daily rolling draft.** Bundle all safe mechanical and copy updates into a single open draft per day so the human owner reviews once and clicks Publish once.
3. **Hard human boundaries.** Never modify `robots.txt`, delete live URLs, alter localized copy owned by another editor, or defer analytics/ad tracking scripts without explicit human approval and real-user CrUX verification.
4. **Never write silent zeroes.** Missing Search Console counts or incomplete post-publish windows (Google Search Console lags 2 to 3 days) report `waiting_for_data` rather than `0`, while failed data sources return `ok: false` with their error reason. Confirmed `0` counts on a complete window still trigger regression alerts.
5. **14-day post-publish watch.** Every shipped batch logs its live date, target pages, and baseline clicks/impressions, then runs automated daily tag and traffic checks for 14 days.
6. **Report AI search separately and honestly.** Pull Google AI Overviews and AI Mode numbers with Search Console `scope=generativeAi` (data from 2026-05-18; groups by page, country, device or date, never by query). Take AI totals from a query with no dimensions, not by adding up pages. Say that AI numbers include brand searches, because Google gives no query breakdown for them. AI query groups and their impression share are only in the Search Console UI, so never present them as coming from the API.
7. **Keep V3 SEO health and AI visibility unblended.** During baseline and recurring audits, report technical SEO health, live crawler access (`robots.txt` plus live HTTP probes for `Googlebot`, `Bingbot`, `OAI-SearchBot`, `Claude-SearchBot`, and `PerplexityBot`), and AI answer visibility (separating cited-with-link from named-without-link) as distinct metrics so clean technical SEO never masks missing AI citations.

## Setup sequence

1. **Infer first, confirm on one card.** Before asking the user anything, work out your best guesses from any pre-loaded V3 diagnosis (`seo-diagnosis:<scanId>`) or the site's live sitemap and pages:
   - Primary site domain (e.g., `https://example.com`)
   - Brand exclusion regex (brand name + common misspellings)
   - Track 1 path rules (category, comparison, alternatives pages)
   - Track 2 path rules (template or task pages)
   Present all guesses on **one prefilled card** marked as guesses so the user only corrects what is wrong. Defer asking how they publish until after the baseline check.
2. **Run a read-only V3 baseline check.** Reuse the pre-loaded V3 diagnosis if launched from a live scan; otherwise check technical SEO health, live search/AI crawler access, and an initial batch of search-grounded AI answers before asking for tool connections. When Google Search Console is connected, also run a read-only baseline with `scripts/weekly_scoreboard.py`.
3. **Provision the Keyword Desk** using `references/keyword-desk-schema.json`, seeded with 3 to 5 real or clearly marked example findings from the baseline check.
4. **Configure recurring automations and publishing boundaries.** Set up the two automations from `automations/` (wait for explicit approval before enabling schedules):
   - Daily rolling auto-fix + 14-day watch (`automations/daily-autofix-rolling-draft.md`)
   - Weekly four-track scoreboard (`automations/weekly-four-track-scoreboard.md`)
   Confirm the publishing workflow (Git PR, CMS draft, or preview deploy) and keep every live change behind human Publish approval.

## References

- `references/four-tracks.md`: exact classification criteria and safe auto-fix lanes.
- `references/search-news.md`: the weekly check of official Google and Bing search news. Read it for every Monday plan.
- `references/customer-call-questions.md`: buyer questions from the person's own customer calls. Optional; read it only when they ask.

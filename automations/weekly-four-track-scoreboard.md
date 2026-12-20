# Automation Template: Weekly Four-Track SEO Scoreboard

- **Schedule**: Every Monday at 09:00 local time (`0 9 * * 1`)
- **Mode**: Strictly read-only (edits nothing on the site, sends nothing outside the workspace)

## Process

1. **Windows.** Account for the ~3-day Search Console finalization lag: `cur = (today - 9d) .. (today - 3d)`, `prior = (today - 16d) .. (today - 10d)`.
2. **Pull AI search numbers too.** For each week run three more Search Console queries (see README, "AI search numbers"): `scope=generativeAi` with no dimensions (`ai_totals`), `scope=generativeAi` with `dimensions=["page"]`, paged with `startRow` (`ai`, and the current week as `ai_pages`), and the default scope with no dimensions (`site_totals`). If a request fails, pass `{"ok": false, "error": "<reason>"}` for it.
3. **Run deterministic script.** Feed Search Console exports or API results into `scripts/weekly_scoreboard.py` with your explicit `--brand-regex` and Track 1/2 path rules.
4. **Fail loud, never write zero.** If any data source returns `ok: false`, display `failed: <reason>` instead of `0`.
5. **Check search news.** Follow `skills/self-driving-seo/references/search-news.md` and add one line to the card: what applies to this site, with its source link, or which source couldn't be read.
6. **Post one compact scoreboard card.**
   - Top sentence naming which of the four tracks moved most vs prior week and baseline.
   - Four-row comparison table (Track 1 Category/Competitor, Track 2 Template/Task Pages, Track 3 Named Elsewhere, Track 4 Pages Already Ranking).
   - Short list of what actually shipped that week (excluding unshipped drafts or plans).
   - One line for AI Overviews and AI Mode: AI clicks, AI impressions, AI share of site impressions, and change vs the first full week with data. Add "includes brand searches" since Google gives no query breakdown for AI. Show `failed: <reason>` for anything in `ai_errors`, and say the trend is out of date if it is marked `stale`.

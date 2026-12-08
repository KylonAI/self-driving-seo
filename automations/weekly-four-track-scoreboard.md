# Automation Template: Weekly Four-Track SEO Scoreboard

- **Schedule**: Every Monday at 09:00 local time (`0 9 * * 1`)
- **Mode**: Strictly read-only (edits nothing on the site, sends nothing outside the workspace)

## Process

1. **Windows.** Account for the ~3-day Search Console finalization lag: `cur = (today - 9d) .. (today - 3d)`, `prior = (today - 16d) .. (today - 10d)`.
2. **Run deterministic script.** Feed Search Console exports or API results into `scripts/weekly_scoreboard.py` with your explicit `--brand-regex` and Track 1/2 path rules.
3. **Fail loud, never write zero.** If any data source returns `ok: false`, display `failed: <reason>` instead of `0`.
4. **Post one compact scoreboard card.**
   - Top sentence naming which of the four tracks moved most vs prior week and baseline.
   - Four-row comparison table (Track 1 Category/Competitor, Track 2 Template/Task Pages, Track 3 Named Elsewhere, Track 4 Pages Already Ranking).
   - Short list of what actually shipped that week (excluding unshipped drafts or plans).

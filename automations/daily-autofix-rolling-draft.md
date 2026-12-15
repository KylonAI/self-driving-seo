# Automation Template: Daily SEO Auto-Fix Rolling Draft + 14-Day Watch

- **Schedule**: Daily at 09:00 local time (`0 9 * * *`)
- **Output**: One summary card in your SEO room (alerts mention the page owner only on confirmed anomalies)

## Process

1. **Check active rolling draft first.**
   - If yesterday's single rolling draft was published by a person, run live HTTP 200 + tag verification on every changed URL, mark those Keyword Desk rows `done`, and record their 7-day pre-publish Search Console baseline.
   - If yesterday's rolling draft is still open, reuse that same draft branch instead of creating a second draft.
2. **Pick safe open actions.**
   - Pull open Lane A (mechanical) and Lane B (copy alignment for pages at Google position 4 to 15) items from the SEO Keyword Desk.
   - Never touch `robots.txt`, delete live pages, or defer analytics/ad scripts without explicit approval and CrUX field data.
3. **Commit to the single rolling draft and verify preview.**
   - Build preview and verify status 200, `<title>`, `<meta name="description">`, canonical link, and JSON-LD syntax.
   - Revert any broken commit immediately; never hand over a failing preview.
4. **Surface one Publish link.**
   - Present the single rolling draft link so the human owner reviews once and clicks Publish once.
5. **Run 14-day watch on recently shipped fixes.**
   - Execute `scripts/watch_guardrail.py` against every action shipped in the last 14 days.
   - Keep live HTTP 200 and HTML tag checks running every day from day 1, but account for the 2 to 3 day Google Search Console reporting lag: while current Search Console counts are missing or the post-publish traffic window is incomplete, report `waiting_for_data` instead of coercing missing values to `0`.
   - If a live tag broke or finalized Search Console clicks/impressions (including confirmed zeros on a complete window) dropped more than 25% vs baseline, post an alert card offering `Revert` or `Keep watching`.
   - Also pass each action's 7-day AI clicks and impressions (Search Console `scope=generativeAi`, filtered to the page) as `baseline_ai_*` and `current_ai_*`, or `ai_gsc_error` if that request failed. A drop of more than 25% in AI traffic gets its own alert, labelled "AI".

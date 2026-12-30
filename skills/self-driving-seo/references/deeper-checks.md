# Deeper checks in the Monday check

Two checks that run once a week after the tracked questions, and the cost cap that covers every paid call. Paths are relative to the self-driving-seo skill folder. `app` below means calling the Self-driving SEO App's API.

## Cost cap: reserve, call, settle

The site has one cap per Automation run (`site.runCapUsd` in `GET /api/seo`, $2.00 unless a person changed it on the Strategy page). All calls of one Automation on one day share it.

1. Before a paid call: `POST /api/costs { "automation": "check", "what": "ChatGPT, 6 questions", "estimateUsd": 0.02 }`. For tracked questions, use the table below. For anything else, use the most the call can cost; if the catalog gives only a typical price, double it. One reservation can cover a batch of the same call. That includes test calls.
2. **201**: make the call. Then `PATCH /api/costs/<id> { "actualUsd": <reported cost> }`. Send the real cost even when it is above the reservation, and `0` if the call failed and wasn't charged. If no cost was reported, send the estimate.
3. **409**: it doesn't fit. Don't make the call. Do the cheaper checks that still fit, and log what was skipped with `POST /api/activity`. Never split a call or use another Automation's name to get around the cap. Only a person can raise it.
4. **Anything else**, such as a 403 or a 5xx, says nothing about the cap. Wait a few seconds and try again, up to three times, here and for every other call to the App. If a reservation still fails, don't make the paid call, and log why.

What to reserve for each question, from prices checked in December 2026 (look at the catalog again if a call is refused or costs more):

| App | Call | Reserve per question |
| --- | --- | --- |
| ChatGPT | `treg.ai-search.chatgpt.scrape` | $0.01 |
| Gemini | `treg.ai-search.gemini.scrape` | $0.01 |
| Google AI Mode | `cloro.google.serp.ai_mode` | $0.002 |
| Claude | `dataforseo.ai-optimization-claude-llm-responses-live` | $0.10 |

Real charges often come in above the catalog price, so reserve these amounts, not the catalog's. Claude's call searches the web by itself, so don't add a separate search call. Its body is `[{"user_prompt": "<question>", "model_name": "claude-sonnet-5-5", "web_search": true, "max_output_tokens": 2048}]`; `user_prompt` takes at most 500 characters. The answer's `markdown` is the text of the sections in the result's `items` of type `message`, joined in order. Leave out `reasoning` items and opening lines that only say it will search. Its `sources` are the links in those sections' `annotations`.

Reserve in this order, so the goal's numbers come first: tracked questions, your own site's AI Overviews, competitors' AI Overviews.

## Saving what you found

Raw answers in a file don't reach the App. Save each part through its own call:

- **AI answers**: `POST /api/answers { "answers": [{ "question", "engine", "markdown", "sources", "searchedFor", "capturedFrom" }] }`, with `engine` one of `chatgpt`, `gemini`, `google_ai_mode`, `claude`, and `question` the tracked question's exact text. Send every answer from the check in one call: the goal's number is recounted from what you send. For a call that failed, send the entry without `markdown`; it is left out of the count. The App works out named / not named itself.
- **Problems**: `PATCH /api/findings { "ids": [], "status" }` with `open`, `in_draft`, `fixed` or `ignored`.
- **Watched pages**: `POST /api/watch { "page", "publishedAt", "liveCheck", "status" }`. A page with a `moveId` went out without asking and is read differently: see `automatic-fixes.md`.
- **What changed on the site**: `POST /api/site-changes`, described in `automatic-fixes.md` step 1.
- **The week's report**: `POST /api/reports { "weekOf": "<Monday, YYYY-MM-DD>", "verdict", "moves", "checked" }`.

## Google AI Overview citations

Which Google searches show an AI Overview that cites the site, and which cite competitors instead. United States, English. Searches with a brand name are left out.

1. **Pick up to three competitors.** Use the ones in `check.domains` from `GET /api/ai-overviews?limit=20`, so the trend stays comparable. The first time, take the competitors from the start card, or the products the captured answers recommend most. Not review sites, shops that sell everything, or forums. If several are tied, prefer those named in more of the four apps, then those that sell the same main product at a similar price. Take each one's domain from the answers' sources, or open its site to confirm it. Log who you picked and why.
2. For each site: `python3 scripts/ai_overviews.py request --domain <domain> --brand "<name>" --limit <n>`. Repeat `--brand` for each spelling, and for product line names only that company sells: a search for "cyme mini" is a brand search too. Use `--limit 1000` and no `--about` for the person's own site, so the gap is complete. For a competitor use `--limit 300` and `--about "<phrase>"`, repeated for each phrase buyers use for what the site sells, taken from its category and tracked questions (for a team AI workspace: "ai agent", "ai assistant", "team chat", "slack alternative"). Without it, a competitor with a big blog fills the gap with its most searched topics, which have nothing to do with the site. Keep phrases to two words or more where one word is common, use the same ones for every competitor each week so the trend stays comparable (the last ones are in `check.domains[].about`), and at most 8 brand names and phrases together.
3. Reserve its `estimateUsd`, then send its `body` to `dataforseo.google.domain.ranked_keywords` with the treg skill and save the response to a file. Settle with the reported cost. All four sites cost at most about $0.28.
4. `python3 scripts/ai_overviews.py payload example.com=own.json rival.com=rival.json > pull.json`, then `POST /api/ai-overviews` with that file. If a competitor's call failed, leave it out. If the site's own call failed, save nothing: the last check stays.

Reading it: `GET /api/ai-overviews?limit=20` returns `gap`, the searches that cite a competitor and not the site, and `cited`. Each row is a search as Google showed it on its `seenAt` date, which can be weeks old, so never call it today's result. A search that cites a competitor and not the site is evidence for a page move when it fits what the site sells. Name the search, its monthly volume and the cited page in the move's evidence.

## Link check

Free, so it needs no reservation.

1. `python3 scripts/link_check.py --site <domain> > link-check.json`. It reads only the site's own pages, follows robots.txt, slows down when the site asks, and stops after 8 minutes. Run it in the background while you do the rest.
2. `POST /api/link-check` with that file. Broken links, links through a permanent redirect, and sitemap pages nothing links to become open Site problems. A problem a complete check no longer finds becomes fixed by itself.
3. On a big or slow site the check stops early with `complete: false`. Save it anyway: what it found is real, the App shows it as partial, and older problems stay open. Say it was partial, and don't run it again the same day.
4. If the command fails, the site couldn't be read. Log that and save nothing: a failed check is not a clean site.

Link problems go into the daily draft through one fix move per kind (for example "Fix 4 broken links"), with `pages` set to the pages that hold the links, not the pages they point to. Links through a permanent redirect may go out without asking when a person turned that on; broken links always need a person. Change the link in the page that holds it. Never delete a page, and don't add redirects unless the person asked for that.

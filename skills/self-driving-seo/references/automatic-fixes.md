# Fixes that go out without asking

Off until a person turns on **Publish small fixes without asking** on the Strategy page (`site.autoPublishFixes` in `GET /api/seo`). It covers one thing: a link from one page of the site to another that goes through a permanent redirect now points straight to where it ends. Old address, new address and every step between have to be on the site's own domain, with or without `www`. New pages, titles, copy, structured data, broken links and links to other sites or subdomains still wait for a person. `app` below means calling the Self-driving SEO App's API.

The daily drive works in this order. Steps 1 to 3 run even when the setting is off; skip step 4 then.

## 1. Record what changed on the site

1. `python3 scripts/recent_changes.py --site <domain> > site-changes.json` reads the dates in the sitemap. They can be out of date, so they never let a fix go out by themselves.
2. Read the change history of the place the site is published from (`publishVia`), back at least 14 days: merged pull requests or commits on the live branch, the CMS's update times, or the Kylon App's published versions. Use the day a change went live, which can be later than the day it was written, and check that a copy of the repository isn't cut short. Name each page a change touched, with `source` and a short `summary`. A change to a shared template or menu touches every page that uses it.
3. `POST /api/site-changes` with both. Once you have read that history, add `"siteHistory": { "readFrom": "github", "since": "<the day you read back to>" }`, with `readFrom` the same as `publishVia`, and set `reliable` to `true` if it covers every publish since then. If some pages also change from somewhere else, such as a product feed, read that too. If you couldn't read the history, it doesn't go back that far (the site moved last week, say), or you aren't sure, send no `siteHistory`, leave `reliable` `false` and say why in `note`: work can still be proposed, but no fix goes out by itself, so skip step 4.
4. If the command fails and there is no other history, send nothing. An unread site isn't an unchanged one.

The Monday plan does this too, before it proposes anything. The App refuses a page or fix move without a check from the last 36 hours, and refuses one for a page that changed after you read it. Then read the page again; propose it only if it is still needed, with `evidenceAt` set to when you read it.

## 2. Put back what a person took back

For each `watch` row with `decision: "revert"`: take its move's `safeChanges`, restore each `before` where the `after` is now, publish only that, then `POST /api/watch { "page", "reverted": true }`. The App reads the live page and answers 409 until the old link is back; wait for the site's cache and send it again. If the line has changed since, don't overwrite it: tell the person what is there now. They can settle the page in the App with **Leave it as it is**; you can't. Do this before you publish anything: a fix cleared earlier can't go live on a page a person is taking back.

## 3. Read the watched pages

For each `watch` row with a `moveId` that isn't `done`:

1. Open the live page: 200, title, description and canonical in place, the new links there. That is `pageOk`. Say what is wrong in `liveCheck` (up to 32 characters). If you couldn't reach the page from here, try again later in the run; don't send `false` for your own network problem.
2. Read the page's Search Console clicks and impressions by day, final data only, from three weeks before publishing to the newest final day. Send every day Google returned in `daily`, and the range you asked for as `dataFrom` and `dataThrough`. A day missing inside that range counts as zero, so never send a range you didn't read. If the request failed or Search Console isn't connected, leave all three out.
3. `POST /api/watch { "page", "pageOk", "liveCheck", "daily", "dataFrom", "dataThrough" }`. The App compares the days since publishing with the same weekdays in the two weeks before, once three full days are in and the page had enough traffic to compare. A fall counts from 25%, and only when it is larger than the ups and downs normal for that much traffic. Falling to nothing always counts.
4. Only when the answer has `newAlert: true`, send one card in the Room to the person who turned the setting on (`site.autoPublishBy`): the page, the App's `note`, and a link to the App, where Revert and Keep watching wait under Your turn. Only a person can answer there; never answer for them. Say nothing about pages that are fine.

## 4. Clear and publish

Only when `site.autoPublishFixes` is `true`, for fix moves in `proposed` or `drafting` whose whole change is link addresses. Search the site's source for the old address first; a link in a shared menu or footer changes every page, so leave that one to a person.

1. `POST /api/moves/<id>/auto-publish { "changes": [{ "page", "before", "after" }] }` with the source lines as they are and as they will be.
2. **Any refusal means a person publishes it.** Leave a proposed move where it is, or put a drafted one in the rolling draft. Never reword the request, split a fix or change the source lines to get it through. For a link in an object, `{ label, href }`, send the whole object. A link inside a quoted string, such as JSON text or a `title`, is a person's to change. A page where a person said **Not now** to a fix, or took one back, always needs a person.
3. **Cleared**: make exactly those changes in their own pull request or draft, separate from the rolling draft and holding nothing else. Compare its full diff with `changes` line by line. Run the site's own checks.
4. Publish it. If the platform or the repository asks a person to approve, that is their rule and this setting doesn't change it: set the move to `your_turn` with the link.
5. When it is live: `PATCH /api/moves/<id> { "stage": "live" }`. The App counts the links on the live pages itself: fewer old ones and more new ones than when it cleared the fix. Then it starts the 7-day watch and logs the fix with Undo. If the answer has `newAlert: true`, the fix went live too late or after the setting was turned off: send the card from step 3.4. On a 409, wait a few minutes for the site's cache and send it again. If it still isn't live after that, or only some of its pages are, put your change back on every page and tell the person. From then on the App keeps the move's stage, pages and result; the Monday check doesn't measure it.

While any automatic fix waits for a decision or is being put back, the App clears nothing new.

# Installing Self-driving SEO

This App starts empty. An Agent in the Room follows the `install-seo` skill (in KylonAI/self-driving-seo, `skills/install-seo`):

1. Import the person's free audit: `POST /api/import-scan { "scanId": "<id>" }`. That creates the site, the questions, every captured AI answer, the sites AI cites instead, the site problems, a proposed goal and up to three first moves. One of them, a small fix, starts in drafting.
2. Check that fix on the live page, write the exact text to paste, and hand it over. This needs no setup.
3. Post the start card (goal, brand names, competitors, how they publish).
4. On Start: `POST /api/start` with the card's answers, then turn on the four Automations (SEO: Monday check, Monday plan, daily drive, Monday report).

The Monday check also reads which Google AI Overviews cite the site and up to three competitors, and checks the site's links. Every paid call is reserved against a cost cap per run ($2.00 at first; a person changes it on the Strategy page).

Everything that changes the site or sends an email waits for a person: moves reach them under Your turn. The one exception is off until a person turns it on, on the Strategy page: links between pages of the site that go through a permanent redirect are replaced with the address they end at, without asking, and each page is watched for 7 days.

## Updating an App installed before 1.4.0

Migration `0008_safe_fixes.sql` runs with the update; publishing without asking stays off. Automations keep the message they were created with, so also give the Monday plan and the daily drive their new messages (`seo-plan` and `seo-drive` in the App's Automation templates). Until then, page and fix moves they propose are refused with 409, because this version first asks what recently changed on the site.

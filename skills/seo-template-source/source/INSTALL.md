# Installing Self-driving SEO

This App starts empty. An Agent in the Room follows the `install-seo` skill (in KylonAI/self-driving-seo, `skills/install-seo`):

1. Import the person's free audit: `POST /api/import-scan { "scanId": "<id>" }`. That creates the site, the questions, every captured AI answer, the sites AI cites instead, the site problems, a proposed goal and up to three first moves. One of them, a small fix, starts in drafting.
2. Check that fix on the live page, write the exact text to paste, and hand it over. This needs no setup.
3. Post the start card (goal, brand names, competitors, how they publish).
4. On Start: `POST /api/start` with the card's answers, then turn on the four Automations (SEO: Monday check, Monday plan, daily drive, Monday report).

The Monday check also reads which Google AI Overviews cite the site and up to three competitors, and checks the site's links. Every paid call is reserved against a cost cap per run ($2.00 at first; a person changes it on the Strategy page).

Everything that changes the site or sends an email waits for a person: moves reach them under Your turn.

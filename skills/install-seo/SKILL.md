---
name: install-seo
description: Start the Self-driving SEO App for a site, in one card. Imports the person's free kylon.io audit (or runs one), proposes a goal and the first moves, asks for the goal, brand names, competitors and how they publish on one prefilled card, then starts the four Automations. Use right after the App is installed from the self-driving-seo template, from a free audit's "Fix all in Kylon", or when someone asks to set up self-driving SEO.
human_description: Gets your Self-driving SEO App started from your free audit with one card.
---

# Install Self-driving SEO

The App is installed. This skill gets it driving. Keep it to one card and one confirmation.

## 1. Import the audit

- If the launch brief names an audit id (a free audit's "Fix all in Kylon" link carries it), call the App: `POST /api/import-scan { "scanId": "<id>" }` (`app api post <app_id> /api/import-scan`). It is safe to repeat.
- No audit yet: ask for the site on the start card instead, run a free audit at https://kylon.io/use-cases/seo-geo-audit, then import its id.
- Read `GET /api/seo` afterwards: the proposed goal (`drive.goal`, `site.goal`), the first moves, the brand names and the sites AI cites instead.

## 2. One start card

Send one `ui send` card in the Room, prefilled from the import. Say they are guesses.

- **Goal** (text, prefilled): "Be named in N of M buyer answers by <date>" from `site.goal`.
- **Brand names** (text, prefilled from `site.brandNames`, comma separated).
- **Competitors to beat** (text): the products the answers recommend most. Read the captured answers; do not list review sites or forums here. On Start, mark each one `POST /api/competitors { name, domain, relation: "rival" }` so no listing ever pitches them.
- **How do you publish changes?** (radio): GitHub pull request (recommended when the site is in a repo you can reach), CMS draft, Kylon App draft (when the site is itself a Kylon App: prefill its App id), I'll paste changes myself.
- **Search Console** (radio): Connect now, Later.
- Button **Start self-driving**. Say on the card that it turns on four Automations and that publishing and emails still wait for them. Add that paid data is capped at $2 a run, and that they can change the cap on the Strategy page.

## 3. On Start

1. `POST /api/start` with `{ goal, goalTarget, goalOf, goalDate, brandNames, publishVia, publishTarget }` from the card. For a Kylon App site, `publishVia: "kylon_app"` and `publishTarget` is the site's App id.
2. Turn on the four Automations the App declares (SEO: Monday check, Monday plan, daily drive, Monday report).
3. Run the Monday plan once now, so the first moves are drafted today. Skip its search news check this once, so the person isn't kept waiting.
4. If they chose Search Console now, start that connection with the connections skill.
5. Reply in one line: the goal, the first move it will draft, and where they see it (the App's Self-driving page). Add one optional line: the tracked questions were worked out from their site, and they can say "add questions from our customer calls" whenever they like. Don't put it on the start card or wait for an answer.

## A team that already does SEO

When a team already runs SEO by hand (its own tracked questions, competitor list, owners per line of work), bring that in instead of starting from the audit alone. Do it before turning on the Automations:

- **Questions**: `POST /api/questions { questions: [{ text, kind, locale }] }`, up to 200 at a time, in the languages they track. Set the site's languages and market with `PATCH /api/strategy { locales, market }`.
- **Competitors and listing sources**: `POST /api/competitors` with `relation: "rival"` for every product they compete with. Only a person marks `source` (a list, review site, directory or forum), on the Strategy page.
- **Owners**: put `owner` (a person's name) and `lane` (their own name for the line of work) on every move. The waiting limit (Strategy page, 3 by default) then applies per owner, so nobody gets more asks than they set.
- **Brand misspellings**: run `scripts/brand_variants.py --weeks <weeks.json> --brand <name> --brand-regex <current>` on their Search Console queries and show the person the suggestions; misspelled brand searches otherwise count as non-brand.
- **Overlap**: list the Automations they already run for the same checks. Turn the App's ones on only for what nothing else covers, and never turn off someone else's Automation without its owner.

## Rules

- Never change the site or send anything outside Kylon without the person: moves wait under Your turn.
- Follow learned rules only for what they cover (`drive.rules`); everything else asks.
- Read customer calls only when the person asks, only from the source they name, and follow `references/customer-call-questions.md` in the self-driving-seo skill.
- Never invent numbers: every figure comes from the App or the captured answers.

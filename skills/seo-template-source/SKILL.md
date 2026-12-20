---
name: seo-template-source
description: Source code of the Self-driving SEO App (a Kylon custom App on the data-app template) and the steps to build it into a new App in the current Room with an empty database. Self-driving front page, moves, AI answers shown as each app showed them, strategy with learned rules, weekly reports, and an import from the free kylon.io audit. Use with the install-seo skill; use when someone asks to install, rebuild or fork the Self-driving SEO App from this source.
---

# Self-driving SEO template source

The App source is in `source/` next to this file. When Kylon installs it from the template (one-click install), skip to the install-seo skill. To build it by hand:

1. Read `source/INSTALL.md`, `source/template.yaml` and `source/TEMPLATE_GUIDE.md`, and your build-app and deploy-app skills.
2. Create a custom App named "Self-driving SEO" in the current Room with its first draft.
3. Copy everything inside `source/` into the draft checkout, keeping the checkout's `.git`, and rename `gitignore.txt` to `.gitignore`. Run `pnpm install --frozen-lockfile`, then `validate:push` with this App's id and URL. Commit, push, wait for the preview.
4. The database starts empty: the migrations only create tables. Never add sample sites or answers.
5. Publish with the person's OK, then follow the install-seo skill.

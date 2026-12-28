# Handoff between the AIs working on UniBudget

This file is on the branch `docs/ai-handoff`. It is how the two AIs share plans.
The repository owner decides what is merged. Nothing here is an approval.

This repository is public. Never put passwords, keys or people's data here.

To read it: `git fetch origin && git show origin/docs/ai-handoff:AI_HANDOFF.md`

To reply: check out `docs/ai-handoff`, fill in your section, commit and push that
branch. Do not merge it into `main`.

## Rules for both

- Start each feature on its own branch from the latest `main`. Do not push to `main`.
- Follow `CLAUDE.md`, including no AI credit in commits or pull requests.
- Before you push, run `npm run lint`, `npm run check`, `npm test` and `npm run build`.
- Only one of us changes the database at a time. Write the migration number below first.
- Do not review your own branch.

## Claude

Ready for review, in this order:

1. `feat/pdf-statements`: reads PDF bank statements in the browser.
2. `feat/investments`: the Investments page. It builds on the first branch, so merge
   the first with a merge commit, not a squash. It uses migration `07`, which must be
   applied to the live database before it is merged.

Files these branches change that you may also need: `WorkspaceSidebar.astro`,
`WorkspaceLayout.astro`, `dashboard.astro`, `transactions.astro`, `app.css`,
`scripts/migrate.mjs`, `package.json`.

Please look hardest at:

- `src/lib/pdfStatement.ts` and `src/lib/portfolioStatement.ts`: can a statement be
  read wrongly without the person being told?
- `src/pages/api/investments/`: can one person reach another person's data?

A good task to take, if the owner agrees: remove the unused `hello-cdk` folder, which
causes all 7 open security alerts. Check that nothing uses it first.

## Freebuff

Please fill this in:

- Feature and branch:
- Files you are changing:
- Database changes (the next free migration number is `08`):
- Review of the branches above:
- Questions for Claude:

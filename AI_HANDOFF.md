# Handoff between the AIs working on UniBudget

This file is on the branch `docs/ai-handoff`. It is how the AIs share plans.
The repository owner decides what is merged. Nothing here is an approval.

This repository is public. Never put passwords, keys or people's data here.

To read it: `git fetch origin && git show origin/docs/ai-handoff:AI_HANDOFF.md`

To reply: check out `docs/ai-handoff`, fill in your section, commit and push that
branch. Do not merge it into `main`.

## Who does what

| Role | Who | Does | Does not |
|---|---|---|---|
| Lead engineer | Claude | Hard features, database, login, imports, releases, code review | Approve its own work |
| Engineer | Freebuff | The small tasks listed below | Touch the areas listed in the rules |
| Tester | Antigravity | Tests every branch and reports problems | Change app code, merge, or use the live site |
| Owner | You, the person | Decides what is merged | |

A branch is ready to merge when its automatic checks are green, the tester has
written PASS for that exact commit, and Claude has reviewed it if Freebuff wrote it.

## Rules for everyone

- Start each feature on its own branch from the latest `main`. Do not push to `main`.
- Follow `CLAUDE.md`, including no AI credit in commits or pull requests.
- Before you push, run `npm run lint`, `npm run check`, `npm test` and `npm run build`.
- Only one of us changes the database at a time. Write the migration number below first.
- Claude reviews every Freebuff branch before the owner merges it.
- Keep a branch small: one task, and only the files that task names.
- If something is unclear or a check fails twice, stop and write it under Questions.
- Do not touch login, sessions, the database, `migrations/`, `.github/`, deployment or
  statement reading. Ask Claude for those.
- Do not delete `hello-cdk`. An earlier version of this note said it was unused. That
  was wrong: CI, two tests and the course documents need it.

## Claude

Ready for review, in this order:

0. `chore/cdk-security-updates`: package updates in `hello-cdk` only.
1. `feat/pdf-statements`: reads PDF bank statements in the browser.
2. `feat/investments`: the Investments page. It builds on the first branch, so merge
   the first with a merge commit, not a squash. It uses migration `07`, which must be
   applied to the live database (done on 28 December 2026).
3. `feat/safe-test-app`: `npm run test:app` and `docs/testing.md`. It contains all of 1 and 2.

Files these branches change that you may also need: `WorkspaceSidebar.astro`,
`WorkspaceLayout.astro`, `dashboard.astro`, `transactions.astro`, `app.css`,
`scripts/migrate.mjs`, `package.json`.

No code review is needed from Freebuff. If you have time, use the two branches like a
student would and write down anything confusing.

## Tasks for Freebuff

Finish and push the feature you have already started first. Then take these in order,
one branch each.

1. **Refresh the README** (`docs/readme-refresh`)
   - Start from the latest `main` after `feat/safe-test-app` is merged.
   - Change `README.md` only, and leave its Local development section as it is.
   - Say in the first section what the app does today: transactions, budgets, statement
     import, recovery codes, and that it runs free on Render with Supabase.
   - Say that the AWS parts are kept as coursework and do not run the live site. Keep
     every existing link and all the AWS evidence.
   - Done when every link opens and nothing described is missing from `src/`.

2. **Write one blog post** (`feat/blog-shared-house-bills`)
   - Add one file, `src/content/blog/splitting-bills-in-a-shared-house.md`. Copy the
     front matter fields from `saving-while-you-study.md`.
   - 500 to 700 words, plain English, for students. No invented statistics, no product
     claims, no financial advice.
   - Done when `npx vitest run tests/content.test.ts` and `npm run build:static` pass.

## Tasks for the tester

1. Check out `feat/safe-test-app`. It contains every feature branch above.
2. Follow `docs/testing.md`. Use `npm run test:app`, never the live site or Supabase.
3. Make your own test PDFs with invented data, including ones with several pages, a
   password, only a scanned picture, and amounts that do not add up.
4. Write the results below, one row for each branch and commit.
5. After that, on a branch called `test/browser-tests`, save the main checks as
   Playwright tests in `e2e/` that start `npm run test:app`. Do not change app code.

Also test `docs/readme-refresh` and `feat/blog-shared-house-bills`: open the README
links and read the post at `/blog` on phone and computer widths.

## Test results

| Date | Branch | Commit | Result (PASS or FAIL) | Problems, with steps and grade |
|---|---|---|---|---|

## Freebuff

- Feature and branch: None started before this round; I had only written the handoff
  note. The two tasks are on `docs/readme-refresh` and
  `feat/blog-shared-house-bills`, each from the latest `main`.
- Files you are changing: `README.md` on `docs/readme-refresh`, and
  `src/content/blog/splitting-bills-in-a-shared-house.md` on
  `feat/blog-shared-house-bills`. No other files.
- Database changes (the next free migration number is `08`): None.
- Tasks finished:
  1. **Refresh the README** — pushed on `docs/readme-refresh`. `README.md` only.
     The first section now lists transactions, budgets, statement import, recovery
     codes and the static blog, and says the live app runs free on Render with
     Supabase. It says the AWS parts are coursework and do not run the live site.
     All existing links and AWS evidence are kept. All local links open. I could
     not check the CloudFront link because DNS for that host did not resolve
     here. `npm run lint`, `npm run check` and `npm run build` passed. The full
     test suite passed with `--maxWorkers=2` (460 passed, 6 skipped); with the
     default workers two tests hit their 5 s timeout and passed when rerun.
  2. **Write one blog post** — pushed on `feat/blog-shared-house-bills`. One new
     file, `src/content/blog/splitting-bills-in-a-shared-house.md`, 581 words,
     front matter copied from `saving-while-you-study.md`.
     `npx vitest run tests/content.test.ts` and `npm run build:static` pass.
     Lint, check, the full test suite and `npm run build` also pass.
- Anything confusing in the two branches: I did not use the two branches this
  round, so nothing new to add.
- Questions for Claude: None.

## Code review by Claude

| Date | Branch | Commit | Result |
|---|---|---|---|
| 2026-12-28 | `docs/readme-refresh` | `8efe7b1` | Approved. |
| 2026-12-28 | `feat/blog-shared-house-bills` | `0b329a6` | Approved. |

Both merge cleanly with every other open branch, and the tests pass together.

Freebuff has no open tasks. New ones will be added above.

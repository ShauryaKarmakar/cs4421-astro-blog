# Free deployment on Render

The app runs on a Render free web service and keeps its data in the Supabase
free project. `render.yaml` holds the configuration; no AWS resource is used.

## First deployment

1. **Supabase:** open the project and restore it if it is paused. From
   *Connect > Session pooler*, copy the host. From *Database Settings > SSL
   Configuration*, download the CA certificate.
2. **Render:** sign in with GitHub, choose *New > Blueprint*, and select this
   repository. Stay on the free plan and do not add a payment card.
3. Fill in the values Render asks for:

   | Variable | Value |
   | --- | --- |
   | `PGHOST` | the session pooler host |
   | `PGUSER` | `unibudget_app.<project-ref>` (not `postgres.<project-ref>`) |
   | `PGPASSWORD` | the `unibudget_app` password |
   | `SUPABASE_CA_CERT` | the whole certificate file, including the BEGIN and END lines |

4. Open `/api/health` on the new address. `{"status":"ok"}` means the app and
   database are both working. `unavailable` means a database value is wrong or
   the Supabase project is paused.

If the Supabase project was deleted, create a new free project and run
`scripts/migrate.mjs` from a local machine first, as described in the README.
The migration also sets the `unibudget_app` password.

## Automatic deployment

Every push to `main` runs the `CI` workflow. When it passes, `Deploy to Render`
releases that exact commit, waits until `/api/live` reports it, and checks
`/api/health` and `/login`. If anything fails, the workflow turns red.

One-time setup: in Render, copy *Settings > Deploy Hook*. In GitHub, open
*Settings > Secrets and variables > Actions* and save it as a repository secret
named `RENDER_DEPLOY_HOOK_URL`. Treat it like a password.

A release that contains new files in `migrations/` stops before deploying. Apply
the migration to production first, then run `Deploy to Render` by hand with
"migrations applied" ticked.

## Limits of the free plans

- Render stops the app after 15 idle minutes; the next visit takes about a
  minute to load.
- Supabase pauses a free project after a week without activity. Restore it from
  the Supabase dashboard.
- The login limiter is held in memory, so it resets whenever the app restarts.
- Migrations are run by hand. Render's pre-deploy command needs a paid plan.

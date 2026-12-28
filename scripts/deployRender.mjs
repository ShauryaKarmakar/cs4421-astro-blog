// Deploys one tested commit to Render, then proves that the live site runs it.
// The deploy hook URL is a credential: it must never appear in output or errors.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const SHA = /^[0-9a-f]{40}$/;

function defaultMigrationsBetween(from, to) {
  return execFileSync('git', ['diff', '--name-only', from, to, '--', 'migrations/'], {
    encoding: 'utf8',
  })
    .split('\n')
    .filter(Boolean);
}

export async function deployRender({
  hookUrl,
  sha,
  siteUrl,
  migrationsApplied = false,
  fetchFn = fetch,
  migrationsBetween = defaultMigrationsBetween,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log = (message) => process.stdout.write(`${message}\n`),
  attempts = 80,
  intervalMs = 15_000,
}) {
  if (!hookUrl) {
    throw new Error(
      'The RENDER_DEPLOY_HOOK_URL secret is missing. Copy the deploy hook from the Render service settings into GitHub: Settings > Secrets and variables > Actions.',
    );
  }
  let hook;
  try {
    hook = new URL(hookUrl.trim());
  } catch {
    throw new Error('RENDER_DEPLOY_HOOK_URL is not a valid URL.');
  }
  if (hook.origin !== 'https://api.render.com') {
    throw new Error('RENDER_DEPLOY_HOOK_URL must be a https://api.render.com address.');
  }
  if (!SHA.test(sha ?? '')) throw new Error('DEPLOY_SHA must be a full commit SHA.');

  const get = (path) =>
    fetchFn(new URL(path, siteUrl), { redirect: 'manual', signal: AbortSignal.timeout(90_000) });
  const liveCommit = async () => {
    try {
      const response = await get('/api/live');
      const { commit } = await response.json();
      return SHA.test(commit ?? '') ? commit : null;
    } catch {
      // Asleep, restarting, or a version that does not report its commit yet.
      return null;
    }
  };

  const previous = await liveCommit();
  log(`Live version: ${previous ?? 'unknown'}`);

  if (previous && !migrationsApplied) {
    let changed;
    try {
      changed = migrationsBetween(previous, sha);
    } catch {
      throw new Error('Could not compare database migrations with the live version.');
    }
    if (changed.length > 0) {
      throw new Error(
        `Database migrations changed since the live version (${changed.join(', ')}). Apply them to production, then run this workflow by hand with "migrations applied" ticked.`,
      );
    }
  }

  if (previous !== sha) {
    hook.searchParams.set('ref', sha);
    let status;
    try {
      status = (await fetchFn(hook, { method: 'POST', signal: AbortSignal.timeout(60_000) })).status;
    } catch {
      throw new Error('Could not reach Render to start the deployment.');
    }
    if (status !== 200 && status !== 201 && status !== 202) {
      throw new Error(`Render refused the deployment (HTTP ${status}). Check the deploy hook secret.`);
    }
    log(`Deployment of ${sha} started.`);
  }

  let live = previous;
  for (let attempt = 0; attempt < attempts && live !== sha; attempt += 1) {
    await sleep(intervalMs);
    live = await liveCommit();
  }
  if (live !== sha) {
    throw new Error(
      `The live site did not switch to ${sha} in time. Render keeps the previous version running; check the deploy logs there.`,
    );
  }

  for (const path of ['/api/health', '/login']) {
    let status = 'no response';
    try {
      status = (await get(path)).status;
    } catch {
      // Reported below without the underlying error.
    }
    if (status !== 200) throw new Error(`${path} is not working on the new version (${status}).`);
  }
  log(`Live and healthy: ${sha}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await deployRender({
      hookUrl: process.env.RENDER_DEPLOY_HOOK_URL,
      sha: process.env.DEPLOY_SHA,
      siteUrl: process.env.SITE_URL,
      migrationsApplied: process.env.MIGRATIONS_APPLIED === 'true',
    });
  } catch (error) {
    process.stdout.write(`::error::${error.message}\n`);
    process.exitCode = 1;
  }
}

// Runs UniBudget with an empty, throwaway database on this computer.
// It ignores every database setting in the environment and in .env, so it can
// never reach the live database. Everything is deleted when it stops.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import { runMigrations } from './migrate.mjs';

const say = (text) => process.stdout.write(`${text}\n`);

if (!existsSync('dist/server/entry.mjs')) {
  say('Build the app first: npm run build');
  process.exit(1);
}

/** A port nothing else is using. */
const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });

const sitePort = Number(process.env.TEST_APP_PORT ?? 4400);
const databasePort = await freePort();
const adminPassword = randomBytes(16).toString('hex');
const appPassword = randomBytes(16).toString('hex');
const directory = mkdtempSync(join(tmpdir(), 'unibudget-test-'));
// Run as root, for example in a container, the database uses its own account.
if (process.getuid?.() === 0) chmodSync(directory, 0o711);
const database = new EmbeddedPostgres({
  databaseDir: join(directory, 'data'),
  port: databasePort,
  user: 'postgres',
  password: adminPassword,
  persistent: false,
  createPostgresUser: process.getuid?.() === 0,
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
  onLog: () => {},
});

let site;
let stopping = false;
async function stop(code) {
  if (stopping) return;
  stopping = true;
  if (site && site.exitCode === null) {
    const ended = new Promise((resolve) => site.once('exit', resolve));
    site.kill('SIGKILL');
    await ended;
  }
  await database.stop().catch(() => {});
  // Windows can hold on to the files for a moment.
  rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  say('Stopped. The test data is deleted.');
  process.exitCode = code;
}
// The database library would otherwise end the process before the clean-up is done.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.removeAllListeners(signal);
  process.once(signal, () => void stop(0));
}

try {
  say('Starting an empty test database…');
  await database.initialise();
  await database.start();
  await database.createDatabase('unibudget_test');
  const migrationPool = new pg.Pool({
    host: '127.0.0.1', port: databasePort, user: 'postgres', password: adminPassword, database: 'unibudget_test',
  });
  await runMigrations(migrationPool, appPassword, { applicationRole: 'unibudget_app' });
  await migrationPool.end();

  // Only what the app needs. Nothing else from this computer's settings is passed on.
  const kept = Object.fromEntries(
    ['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP', 'HOME'].flatMap((name) => (process.env[name] ? [[name, process.env[name]]] : [])),
  );
  site = spawn(process.execPath, ['scripts/start.mjs'], {
    env: {
      ...kept,
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: String(sitePort),
      PGHOST: '127.0.0.1',
      PGPORT: String(databasePort),
      PGUSER: 'unibudget_app',
      PGPASSWORD: appPassword,
      PGDATABASE: 'unibudget_test',
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  site.once('exit', (code) => void stop(code ?? 1));

  const url = `http://localhost:${sitePort}`;
  for (let attempt = 0; ; attempt += 1) {
    const ready = await fetch(`http://127.0.0.1:${sitePort}/api/health`).then((response) => response.ok, () => false);
    if (ready) break;
    if (attempt > 60) throw new Error('The app did not start.');
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  say(`UniBudget is running at ${url} with an empty test database.`);
  say('Press Ctrl+C to stop it and delete the test data.');
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : error}\n`);
  await stop(1);
}

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error The deployment script is plain JavaScript without types.
import { deployRender } from '../scripts/deployRender.mjs';

const OLD = 'a'.repeat(40);
const NEW = 'b'.repeat(40);
const HOOK = 'https://api.render.com/deploy/srv-test?key=top-secret';

function setup({ live = [OLD, null, NEW] as (string | null)[], hookStatus = 200, health = 200 } = {}) {
  const versions = [...live];
  const fetchFn = vi.fn(async (input: URL) => {
    if (input.origin === 'https://api.render.com') return new Response('{}', { status: hookStatus });
    if (input.pathname === '/api/live') {
      const commit = versions.length > 1 ? versions.shift() : versions[0];
      if (!commit) throw new Error('asleep');
      return Response.json({ status: 'ok', commit });
    }
    return new Response('', { status: input.pathname === '/api/health' ? health : 200 });
  });
  const log = vi.fn();
  const options = {
    hookUrl: HOOK,
    sha: NEW,
    siteUrl: 'https://site.test',
    fetchFn,
    migrationsBetween: vi.fn(() => [] as string[]),
    sleep: async () => {},
    log,
    attempts: 5,
  };
  const hookCalls = () => fetchFn.mock.calls.filter(([url]) => url.origin === 'https://api.render.com');
  return { options, log, hookCalls };
}

describe('deployRender', () => {
  it('deploys the tested commit and waits until it is live', async () => {
    const { options, log, hookCalls } = setup();
    await deployRender(options);
    expect(hookCalls()).toHaveLength(1);
    expect(hookCalls()[0][0].searchParams.get('ref')).toBe(NEW);
    expect(hookCalls()[0][0].searchParams.get('key')).toBe('top-secret');
    expect(log).toHaveBeenLastCalledWith(`Live and healthy: ${NEW}`);
    expect(JSON.stringify(log.mock.calls)).not.toContain('top-secret');
  });

  it('stops before deploying when a migration is not confirmed', async () => {
    const { options, hookCalls } = setup();
    options.migrationsBetween.mockReturnValue(['migrations/06_new.sql']);
    await expect(deployRender(options)).rejects.toThrow('06_new.sql');
    expect(hookCalls()).toHaveLength(0);
    await deployRender({ ...setup().options, migrationsApplied: true });
  });

  it('fails when the new version never appears or is unhealthy', async () => {
    await expect(deployRender(setup({ live: [OLD] }).options)).rejects.toThrow('did not switch');
    await expect(deployRender(setup({ health: 503 }).options)).rejects.toThrow('/api/health');
  });

  it('rejects a missing, foreign or refused hook without revealing it', async () => {
    const { options, hookCalls } = setup();
    await expect(deployRender({ ...options, hookUrl: '' })).rejects.toThrow('secret is missing');
    await expect(
      deployRender({ ...options, hookUrl: 'https://evil.test/?key=top-secret' }),
    ).rejects.toThrow(/^(?!.*top-secret).*api\.render\.com/);
    expect(hookCalls()).toHaveLength(0);
    await expect(deployRender(setup({ hookStatus: 404 }).options)).rejects.toThrow(
      /^(?!.*top-secret).*HTTP 404/,
    );
  });

  it('does not redeploy a version that is already live', async () => {
    const { options, hookCalls } = setup({ live: [NEW] });
    await deployRender(options);
    expect(hookCalls()).toHaveLength(0);
  });
});

describe('Render deployment workflow', () => {
  const workflow = readFileSync(
    fileURLToPath(new URL('../.github/workflows/deploy-render.yml', import.meta.url)),
    'utf8',
  );

  it('only releases commits that passed CI on main', () => {
    expect(workflow).toContain('workflows: [CI]');
    expect(workflow).toContain("workflow_run.conclusion == 'success'");
    expect(workflow).toContain("workflow_run.event == 'push'");
    expect(workflow).toContain("workflow_run.head_branch == 'main'");
    expect(workflow).not.toContain('pull_request');
  });
});

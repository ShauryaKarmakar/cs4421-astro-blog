import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { APIRoute } from 'astro';
import { hashPassword, verifyPassword } from '../src/lib/auth';
import { pool } from '../src/lib/db';
import { authLimiter } from '../src/lib/rateLimiter';
import { hashRecoveryCode } from '../src/lib/recoveryCode';
import { hashSessionToken, validateSession } from '../src/lib/session';
import { POST as changePassword } from '../src/pages/api/auth/password';
import { POST as createCode } from '../src/pages/api/auth/recovery-code';
import { POST as resetPassword } from '../src/pages/api/auth/reset-password';

vi.mock('../src/lib/db', () => ({ pool: { query: vi.fn(), connect: vi.fn() } }));
vi.mock('../src/lib/auth', () => ({ hashPassword: vi.fn(), verifyPassword: vi.fn() }));
vi.mock('../src/lib/serverLogger', () => ({ logServerError: vi.fn() }));
vi.mock('../src/lib/session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/session')>()),
  validateSession: vi.fn(),
}));

const code = '2345-6789-ABCD-EFGH-JKMN';
const details = { email: ' Person@Example.test ', recoveryCode: code, password: 'new-password' };

function call(handler: APIRoute, body: unknown, cookie = ''): Promise<Response> {
  const request = new Request('https://example.test/api/auth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie },
    body: JSON.stringify(body),
  });
  return Promise.resolve(handler({ request } as Parameters<APIRoute>[0])) as Promise<Response>;
}

function mockClient(updatedRows: number) {
  const query = vi.fn(async (sql: string) => ({ rowCount: sql.includes('UPDATE') ? updatedRows : 0 }));
  vi.mocked(pool.connect).mockResolvedValue({ query, release: vi.fn() } as never);
  return query;
}

beforeEach(() => {
  vi.resetAllMocks();
  authLimiter.clear();
  vi.mocked(hashPassword).mockResolvedValue('new-hash');
});

describe('reset password', () => {
  it('changes the password, replaces the code and signs out every device', async () => {
    vi.mocked(pool.query).mockResolvedValue({ rows: [{ id: 'user-1' }] } as never);
    const query = mockClient(1);
    const response = await call(resetPassword, details);
    const { recoveryCode } = (await response.json()) as { recoveryCode: string };

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(recoveryCode).not.toBe(code);
    expect(vi.mocked(pool.query).mock.calls[0][1]).toEqual([
      'person@example.test',
      hashRecoveryCode(code),
    ]);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('UPDATE users'), [
      'new-hash',
      hashRecoveryCode(recoveryCode),
      'user-1',
      hashRecoveryCode(code),
    ]);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('DELETE FROM sessions'), ['user-1']);
    expect(query).toHaveBeenLastCalledWith('COMMIT');
  });

  it('gives the same answer for an unknown account and a malformed code', async () => {
    vi.mocked(pool.query).mockResolvedValue({ rows: [] } as never);
    const unknown = await call(resetPassword, details);
    const malformed = await call(resetPassword, { ...details, recoveryCode: 'nope' });
    expect([unknown.status, malformed.status]).toEqual([400, 400]);
    expect(await unknown.text()).toBe(await malformed.text());
    expect(hashPassword).not.toHaveBeenCalled();
  });

  it('refuses a code that another request has just used', async () => {
    vi.mocked(pool.query).mockResolvedValue({ rows: [{ id: 'user-1' }] } as never);
    const query = mockClient(0);
    expect((await call(resetPassword, details)).status).toBe(400);
    expect(query).toHaveBeenLastCalledWith('ROLLBACK');
  });

  it('refuses a weak password and limits repeated attempts', async () => {
    vi.mocked(pool.query).mockResolvedValue({ rows: [] } as never);
    const statuses = [];
    for (let attempt = 0; attempt < 6; attempt += 1) {
      statuses.push((await call(resetPassword, { ...details, password: 'short' })).status);
    }
    expect(statuses).toEqual([400, 400, 400, 400, 400, 429]);
    expect(pool.query).not.toHaveBeenCalled();
  });
});

describe('create recovery code', () => {
  it('requires a session', async () => {
    expect((await call(createCode, { password: 'x' })).status).toBe(401);
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('requires the current password', async () => {
    vi.mocked(validateSession).mockResolvedValue('user-1');
    vi.mocked(pool.query).mockResolvedValue({ rows: [{ password_hash: 'hash' }] } as never);
    vi.mocked(verifyPassword).mockResolvedValue(false);
    expect((await call(createCode, { password: 'wrong' }, 'session=abc')).status).toBe(400);
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  it('stores only the hash of the new code', async () => {
    vi.mocked(validateSession).mockResolvedValue('user-1');
    vi.mocked(pool.query).mockResolvedValue({ rows: [{ password_hash: 'hash' }] } as never);
    vi.mocked(verifyPassword).mockResolvedValue(true);
    const response = await call(createCode, { password: 'right' }, 'session=abc');
    const { recoveryCode } = (await response.json()) as { recoveryCode: string };
    expect(vi.mocked(pool.query).mock.calls[1][1]).toEqual([hashRecoveryCode(recoveryCode), 'user-1']);
  });
});

describe('change password', () => {
  const change = { currentPassword: 'old-password', newPassword: 'new-password' };

  it('requires a session and an acceptable new password', async () => {
    expect((await call(changePassword, change)).status).toBe(401);
    vi.mocked(validateSession).mockResolvedValue('user-1');
    const weak = await call(changePassword, { ...change, newPassword: 'short' }, 'session=abc');
    expect(weak.status).toBe(400);
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('refuses a wrong current password', async () => {
    vi.mocked(validateSession).mockResolvedValue('user-1');
    vi.mocked(pool.query).mockResolvedValue({ rows: [{ password_hash: 'hash' }] } as never);
    vi.mocked(verifyPassword).mockResolvedValue(false);
    expect((await call(changePassword, change, 'session=abc')).status).toBe(400);
    expect(hashPassword).not.toHaveBeenCalled();
  });

  it('changes the password and removes only the other sessions', async () => {
    vi.mocked(validateSession).mockResolvedValue('user-1');
    vi.mocked(pool.query).mockResolvedValue({ rows: [{ password_hash: 'hash' }] } as never);
    vi.mocked(verifyPassword).mockResolvedValue(true);
    expect((await call(changePassword, change, 'session=abc')).status).toBe(200);
    const [sql, values] = vi.mocked(pool.query).mock.calls[1];
    expect(sql).toContain('sessions.token_hash <> $3');
    expect(values).toEqual(['new-hash', 'user-1', await hashSessionToken('abc')]);
  });
});

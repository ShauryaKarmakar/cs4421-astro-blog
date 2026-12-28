import { beforeEach, expect, it, vi } from 'vitest';
import { pool } from '../src/lib/db';
import { getSessionCookie, validateSession } from '../src/lib/session';
import { PUT as saveProfile } from '../src/pages/api/profile';

vi.mock('../src/lib/db', () => ({ pool: { query: vi.fn() } }));
vi.mock('../src/lib/session', () => ({ getSessionCookie: vi.fn(), validateSession: vi.fn() }));

const userId = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';
const save = (body: string) =>
  saveProfile({
    request: new Request('http://localhost/api/profile', { method: 'PUT', body }),
  } as Parameters<typeof saveProfile>[0]) as Promise<Response>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSessionCookie).mockReturnValue('session');
  vi.mocked(validateSession).mockResolvedValue(userId);
});

it('changes the currency of the logged-in person only', async () => {
  vi.mocked(pool.query).mockResolvedValueOnce({ rows: [], rowCount: 1 } as never);
  const response = await save('{"currency":"GBP"}');
  expect(await response.json()).toEqual({ currency: 'GBP' });
  expect(pool.query).toHaveBeenCalledWith(expect.stringContaining('WHERE user_id = $1'), [userId, 'GBP']);
});

it.each(['{"currency":"XXX"}', '{"currency":"GBP","city":"x"}', '{', 'null'])('refuses %s', async (body) => {
  expect((await save(body)).status).toBe(400);
  expect(pool.query).not.toHaveBeenCalled();
});

it('requires a session', async () => {
  vi.mocked(getSessionCookie).mockReturnValue(undefined);
  expect((await save('{"currency":"GBP"}')).status).toBe(401);
});

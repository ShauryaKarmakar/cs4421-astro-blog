import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pool } from '../src/lib/db';
import { getSessionCookie, validateSession } from '../src/lib/session';
import { POST } from '../src/pages/api/investments/import';

vi.mock('../src/lib/db', () => ({ pool: { query: vi.fn() } }));
vi.mock('../src/lib/session', () => ({ getSessionCookie: vi.fn(), validateSession: vi.fn() }));

const userId = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';
const item = { name: 'World fund', type: 'Funds and ETFs', invested: '100.00', value: '112.50' };
const send = (body: unknown) =>
  POST({
    request: new Request('http://localhost/api/investments/import', { method: 'POST', body: JSON.stringify(body) }),
  } as Parameters<typeof POST>[0]) as Promise<Response>;

describe('importing investments', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSessionCookie).mockReturnValue('session');
    vi.mocked(validateSession).mockResolvedValue(userId);
  });

  it('saves them all in one go, for the logged-in person', async () => {
    vi.mocked(pool.query).mockResolvedValueOnce({ rows: [{}, {}], rowCount: 2 } as never);
    const response = await send({ date: '2026-12-01', investments: [item, { ...item, name: ' Acme ' }] });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ saved: 2 });
    expect(pool.query).toHaveBeenCalledTimes(1);
    expect(vi.mocked(pool.query).mock.calls[0][1]).toEqual([
      userId, '2026-12-01', JSON.stringify([item, { ...item, name: 'Acme' }]),
    ]);
  });

  it.each([
    [{ date: '2026-12-01', investments: [] }],
    [{ date: '2026-12-01', investments: Array.from({ length: 201 }, (_, index) => ({ ...item, name: `n${index}` })) }],
    [{ date: '2026-12-01', investments: [item, { ...item, name: 'WORLD FUND' }] }],
    [{ date: '2026-12-01', investments: [{ ...item, value: '' }] }],
    [{ date: '2999-12-01', investments: [item] }],
    [{ investments: [item] }],
    [null],
  ])('refuses a bad request', async (body) => {
    expect((await send(body)).status).toBe(400);
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('needs a session', async () => {
    vi.mocked(getSessionCookie).mockReturnValue(undefined);
    expect((await send({ date: '2026-12-01', investments: [item] })).status).toBe(401);
  });
});

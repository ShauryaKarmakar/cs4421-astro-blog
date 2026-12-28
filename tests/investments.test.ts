import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pool } from '../src/lib/db';
import {
  gainOf,
  parseInvestmentInput,
  summariseInvestments,
  valueOverTime,
  type Investment,
} from '../src/lib/investments';
import { getSessionCookie, validateSession } from '../src/lib/session';
import { DELETE as remove, PUT as update } from '../src/pages/api/investments/[id]';
import { GET as list, POST as create } from '../src/pages/api/investments/index';

vi.mock('../src/lib/db', () => ({ pool: { query: vi.fn() } }));
vi.mock('../src/lib/session', () => ({ getSessionCookie: vi.fn(), validateSession: vi.fn() }));

const userId = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';
const id = '11111111-2222-4333-8444-555555555555';
const input = { name: 'World fund', type: 'Funds and ETFs', invested: '100.00', value: '112.50', date: '2026-12-01' };

const holding = (type: string, ...history: [string, string, string][]): Investment => ({
  id, name: 'x', type, history: history.map(([date, invested, value]) => ({ date, invested, value })),
});

describe('checking what was typed', () => {
  it('accepts an investment and trims its name', () => {
    expect(parseInvestmentInput({ ...input, name: '  World fund ' })).toEqual({ valid: true, value: input });
  });
  it('accepts one that is now worth nothing, or cost nothing', () => {
    expect(parseInvestmentInput({ ...input, value: '0' }).valid).toBe(true);
    expect(parseInvestmentInput({ ...input, invested: '0' }).valid).toBe(true);
  });
  it.each([
    [{ ...input, name: ' ' }],
    [{ ...input, name: 'x'.repeat(101) }],
    [{ ...input, type: 'Lottery' }],
    [{ ...input, value: '-1' }],
    [{ ...input, value: '1.234' }],
    [{ ...input, value: 5 }],
    [{ ...input, date: '2026-02-30' }],
    [{ ...input, date: '2999-01-01' }],
    [{ ...input, account: '123' }],
    [{ name: 'x' }],
    [null],
    [[]],
  ])('refuses %j', (body) => {
    expect(parseInvestmentInput(body).valid).toBe(false);
  });
});

describe('the figures', () => {
  it('uses the latest values for the totals and groups them by type, largest first', () => {
    const summary = summariseInvestments([
      holding('Shares', ['2026-11-01', '100.00', '90.00'], ['2026-12-01', '150.00', '180.10']),
      holding('Crypto', ['2026-12-05', '50.00', '20.00']),
      holding('Shares', ['2026-12-05', '10.00', '10.00']),
    ]);
    expect(summary).toEqual({
      investedCents: 21000n,
      valueCents: 21010n,
      byType: [
        { type: 'Shares', cents: 19010n },
        { type: 'Crypto', cents: 2000n },
      ],
    });
  });

  it('works out a gain or a loss, and no percentage when nothing was put in', () => {
    expect(gainOf(20000n, 21010n)).toEqual({ cents: 1010n, percent: '5.1' });
    expect(gainOf(5000n, 2000n)).toEqual({ cents: -3000n, percent: '60.0' });
    expect(gainOf(0n, 500n)).toEqual({ cents: 500n, percent: null });
  });

  it('carries each value forward until it is next updated', () => {
    expect(
      valueOverTime([
        holding('Shares', ['2026-10-01', '100.00', '100.00'], ['2026-12-01', '100.00', '130.00']),
        holding('Crypto', ['2026-11-01', '50.00', '40.00']),
      ]),
    ).toEqual([
      { date: '2026-10-01', investedCents: 10000n, valueCents: 10000n },
      { date: '2026-11-01', investedCents: 15000n, valueCents: 14000n },
      { date: '2026-12-01', investedCents: 15000n, valueCents: 17000n },
    ]);
  });
});

type Handler = typeof list;
const call = (handler: Handler, method: string, { body, params = {}, query = '' }: { body?: unknown; params?: object; query?: string } = {}) =>
  handler({
    request: new Request(`http://localhost/api/investments${query}`, {
      method,
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    }),
    params,
  } as Parameters<Handler>[0]) as Promise<Response>;
const answer = (rows: unknown[]) => vi.mocked(pool.query).mockResolvedValueOnce({ rows, rowCount: rows.length } as never);

describe('the API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSessionCookie).mockReturnValue('session');
    vi.mocked(validateSession).mockResolvedValue(userId);
  });

  it.each([
    ['list', list, 'GET'],
    ['create', create, 'POST'],
    ['update', update, 'PUT'],
    ['remove', remove, 'DELETE'],
  ] as const)('needs a session to %s', async (_name, handler, method) => {
    vi.mocked(getSessionCookie).mockReturnValue(undefined);
    expect((await call(handler, method, { params: { id } })).status).toBe(401);
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('lists only the logged-in person’s investments', async () => {
    answer([holding('Shares')]);
    expect(await (await call(list, 'GET')).json()).toEqual({ investments: [holding('Shares')] });
    expect(pool.query).toHaveBeenCalledWith(expect.stringContaining('user_id = $1'), [userId]);
  });

  it('creates one with its first value', async () => {
    answer([{ id }]);
    const response = await call(create, 'POST', { body: input });
    expect(response.status).toBe(201);
    expect(vi.mocked(pool.query).mock.calls[0][1]).toEqual([
      userId, 'World fund', 'Funds and ETFs', '2026-12-01', '100.00', '112.50',
    ]);
  });

  it.each(['{', { ...input, value: 'x' }])('refuses to save %j', async (body) => {
    expect((await call(create, 'POST', { body })).status).toBe(400);
    expect((await call(update, 'PUT', { body, params: { id } })).status).toBe(400);
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('answers 404 for an investment that is not theirs', async () => {
    for (const [handler, method] of [[update, 'PUT'], [remove, 'DELETE']] as const) {
      answer([]);
      const response = await call(handler, method, { body: method === 'PUT' ? input : undefined, params: { id } });
      expect(response.status).toBe(404);
      const [sql, values] = vi.mocked(pool.query).mock.lastCall as unknown as [string, unknown[]];
      expect(sql).toContain('user_id = $1');
      expect(values.slice(0, 2)).toEqual([userId, id]);
    }
  });

  it('removes one past value, or refuses a bad date or id', async () => {
    answer([{ id }]);
    expect((await call(remove, 'DELETE', { params: { id }, query: '?date=2026-12-01' })).status).toBe(200);
    expect(vi.mocked(pool.query).mock.lastCall?.[1]).toEqual([userId, id, '2026-12-01']);
    expect((await call(remove, 'DELETE', { params: { id }, query: '?date=never' })).status).toBe(400);
    expect((await call(remove, 'DELETE', { params: { id: '1' } })).status).toBe(400);
    expect(pool.query).toHaveBeenCalledTimes(1);
  });
});

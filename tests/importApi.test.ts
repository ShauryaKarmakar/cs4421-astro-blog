import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pool } from '../src/lib/db';
import { getSessionCookie, validateSession } from '../src/lib/session';
import { DELETE as undoImport, POST as importTransactions } from '../src/pages/api/transactions/import';
import { DELETE as removeBalance, GET as getBalance, PUT as saveBalance } from '../src/pages/api/balance';

vi.mock('../src/lib/db', () => ({ pool: { query: vi.fn() } }));
vi.mock('../src/lib/session', () => ({ getSessionCookie: vi.fn(), validateSession: vi.fn() }));

const userId = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';
const id = '11111111-2222-4333-8444-555555555555';
const row = {
  type: 'expense', amount: '12.50', category: 'Groceries', description: 'Tesco', transactionDate: '2026-12-01',
};

type Handler = typeof importTransactions;
const call = (handler: Handler, method: string, body?: unknown) =>
  handler({
    request: new Request('http://localhost/api', {
      method,
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    }),
    params: {},
  } as Parameters<Handler>[0]) as Promise<Response>;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSessionCookie).mockReturnValue('session');
  vi.mocked(validateSession).mockResolvedValue(userId);
});

describe('session', () => {
  it.each([
    ['import', importTransactions, 'POST'],
    ['undo', undoImport, 'DELETE'],
    ['read balance', getBalance, 'GET'],
    ['save balance', saveBalance, 'PUT'],
    ['remove balance', removeBalance, 'DELETE'],
  ] as const)('is required to %s', async (_name, handler, method) => {
    vi.mocked(getSessionCookie).mockReturnValue(undefined);
    expect((await call(handler, method)).status).toBe(401);
    expect(pool.query).not.toHaveBeenCalled();
  });
});

describe('importing', () => {
  it('saves every row for the logged-in person in one statement', async () => {
    vi.mocked(pool.query).mockResolvedValueOnce({ rows: [{ id }, { id }] } as never);
    const response = await call(importTransactions, 'POST', { transactions: [row, { ...row, amount: '1.00' }] });
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ ids: [id, id] });
    expect(pool.query).toHaveBeenCalledTimes(1);
    expect(vi.mocked(pool.query).mock.calls[0][1]).toEqual([
      userId,
      ['expense', 'expense'],
      ['12.50', '1.00'],
      ['Groceries', 'Groceries'],
      ['Tesco', 'Tesco'],
      ['2026-12-01', '2026-12-01'],
    ]);
  });

  it.each([
    ['not JSON', '{'],
    ['no list', {}],
    ['an empty list', { transactions: [] }],
    ['too many rows', { transactions: Array(501).fill(row) }],
    ['one bad row', { transactions: [row, { ...row, amount: '-5' }] }],
    ['an unexpected field', { transactions: [{ ...row, iban: 'x' }] }],
  ])('refuses %s and saves nothing', async (_name, body) => {
    expect((await call(importTransactions, 'POST', body)).status).toBe(400);
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('undoes only the logged-in person’s rows', async () => {
    vi.mocked(pool.query).mockResolvedValueOnce({ rowCount: 1, rows: [] } as never);
    const response = await call(undoImport, 'DELETE', { ids: [id] });
    expect(await response.json()).toEqual({ deleted: 1 });
    expect(pool.query).toHaveBeenCalledWith(expect.stringContaining('user_id = $1'), [userId, [id]]);
  });

  it('refuses invalid ids', async () => {
    expect((await call(undoImport, 'DELETE', { ids: ['1 OR 1=1'] })).status).toBe(400);
    expect(pool.query).not.toHaveBeenCalled();
  });
});

describe('bank balance', () => {
  it('returns nothing until one is saved', async () => {
    vi.mocked(pool.query).mockResolvedValueOnce({ rows: [{ amount: null, date: null }] } as never);
    expect(await (await call(getBalance, 'GET')).json()).toEqual({ balance: null });
  });

  it('saves an overdrawn balance', async () => {
    vi.mocked(pool.query).mockResolvedValueOnce({ rowCount: 1, rows: [] } as never);
    const balance = { amount: '-120.50', date: '2026-12-01' };
    const response = await call(saveBalance, 'PUT', balance);
    expect(await response.json()).toEqual({ balance });
    expect(pool.query).toHaveBeenCalledWith(expect.stringContaining('WHERE id = $1'), [
      userId, '-120.50', '2026-12-01',
    ]);
  });

  it.each([
    { amount: '1.234', date: '2026-12-01' },
    { amount: '1', date: '2026-02-31' },
    { amount: '99999999999', date: '2026-12-01' },
    { amount: '1', date: '2026-12-01', iban: 'x' },
    null,
  ])('refuses %j', async (body) => {
    expect((await call(saveBalance, 'PUT', body)).status).toBe(400);
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('can be removed', async () => {
    vi.mocked(pool.query).mockResolvedValueOnce({ rowCount: 1, rows: [] } as never);
    expect(await (await call(removeBalance, 'DELETE')).json()).toEqual({ balance: null });
  });
});

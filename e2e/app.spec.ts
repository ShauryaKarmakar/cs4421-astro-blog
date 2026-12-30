import { expect, test, type Browser, type Page } from '@playwright/test';

const PASSWORD = 'Invented-Pass-1';
const PRIVATE_PAGES = [
  '/dashboard', '/transactions', '/transactions/import', '/budgets', '/investments', '/investments/import', '/account',
];

let first: Page;
let second: Page;
const errors: string[] = [];

async function register(browser: Browser, email: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/register');
  await page.fill('#email', email);
  await page.fill('#password', PASSWORD);
  await page.click('.auth-form button[type=submit]');
  await expect(page.locator('#recovery-box')).toBeVisible();
  return page;
}

async function choose(page: Page, name: string): Promise<void> {
  await expect(page.locator('#file-label')).toHaveText('Choose file');
  await page.setInputFiles('#statement-file', `e2e/fixtures/${name}.pdf`);
}

async function addInvestment(page: Page, name: string, value: string, invested: string, date: string): Promise<void> {
  await page.click('#open-form');
  await page.fill('[name=name]', name);
  await page.fill('[name=value]', value);
  await page.fill('[name=invested]', invested);
  await page.fill('[name=date]', date);
  await page.click('#save');
  await expect(page.locator('#investment-dialog')).toBeHidden();
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  first = await register(browser, 'first@example.com');
  second = await register(browser, 'second@example.com');
});

test.afterAll(() => {
  expect(errors, 'errors in the pages').toEqual([]);
});

test('every private page needs a login', async ({ page }) => {
  for (const path of PRIVATE_PAGES) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/login$/);
  }
  for (const path of ['/api/transactions', '/api/budgets?month=2026-12', '/api/investments']) {
    expect((await page.request.get(path)).status(), path).toBe(401);
  }
});

test('log out, then log in with the right password only', async () => {
  await first.goto('/dashboard');
  await first.locator('#workspace-signout-form button').click();
  // Opening the next page sooner would cancel the log-out.
  await expect(first).toHaveURL(/\/login$/);
  await first.goto('/dashboard');
  await expect(first).toHaveURL(/\/login$/);
  await first.fill('#email', 'first@example.com');
  await first.fill('#password', 'Wrong-Pass-1');
  await first.click('.auth-form button[type=submit]');
  await expect(first.locator('#auth-error')).not.toBeEmpty();
  await first.fill('#password', PASSWORD);
  await first.click('.auth-form button[type=submit]');
  await expect(first).toHaveURL(/\/dashboard$/);
});

test('add and change a transaction', async () => {
  await first.goto('/transactions');
  await first.click('#open-form');
  await first.fill('#transaction-amount', '12.50');
  await first.selectOption('#transaction-category', 'Groceries');
  await first.fill('#transaction-store', '<b>Corner</b> shop');
  await first.click('#submit-transaction');
  const row = first.locator('#transaction-rows tr');
  await expect(row).toContainText('<b>Corner</b> shop');
  await expect(row).toContainText('€12.50');
  await row.locator('.name-button').click();
  await first.fill('#transaction-amount', '20');
  await first.click('#submit-transaction');
  await expect(row).toContainText('€20.00');
  await first.goto('/dashboard');
  await expect(first.locator('#total-expenses')).toContainText('20.00');
});

test('import a bank PDF, with every amount and the balance', async () => {
  await first.goto('/transactions/import');
  const sent: string[] = [];
  first.on('request', (request) => {
    if (request.method() === 'POST') sent.push(request.postData() ?? '');
  });
  await choose(first, 'bank-date-once-a-day');
  await expect(first.locator('#review-notes')).toContainText('The amounts add up');
  await first.click('[data-view=all]');
  await expect(first.locator('#review-rows .amount')).toHaveText(['−€25.50', '−€4.50', '+€1,200.00', '−€650.00']);
  expect(sent, 'nothing is sent before Add is clicked').toEqual([]);
  await first.click('#import');
  await expect(first.locator('#done-title')).toHaveText('4 transactions added');
  await expect(first.locator('#balance-amount')).toHaveValue('1020.00');
  expect(sent.join()).not.toContain('Statement date');

  await choose(first, 'bank-date-once-a-day');
  await expect(first.locator('#review-notes')).toContainText('4 transactions already in UniBudget');
  await expect(first.locator('#import')).toBeDisabled();
  await first.click('#cancel');
});

test('leave out payments that did not happen', async () => {
  await choose(first, 'bank-with-sections');
  await first.click('[data-view=all]');
  await expect(first.locator('#review-rows .amount')).toHaveText(['−€4.03', '+€20.00']);
  await expect(first.locator('#review-notes')).toContainText('1 line left out');
  await first.click('#cancel');
});

test('warn about a statement that does not add up', async () => {
  await choose(first, 'bank-does-not-add-up');
  await expect(first.locator('#review-notes')).toContainText('do not add up');
  await first.click('#cancel');
});

test('explain a locked PDF and one that is only a picture', async () => {
  await choose(first, 'bank-with-password');
  await first.fill('#statement-password', 'wrong');
  await first.click('#password-form button');
  await expect(first.locator('#file-error')).toContainText('did not open');
  await first.fill('#statement-password', 'secret1');
  await first.click('#password-form button');
  await expect(first.locator('#review')).toBeVisible();
  await first.click('#cancel');
  await choose(first, 'picture-only');
  await expect(first.locator('#file-error')).toContainText('scan or a photo');
});

test('follow an investment over time', async () => {
  await first.goto('/investments');
  await addInvestment(first, 'World fund', '1000', '1000', '2026-09-01');
  await expect(first.locator('#chart-block')).toBeHidden();
  await first.locator('.holding').click();
  await first.fill('[name=value]', '900.50');
  await first.fill('[name=invested]', '1100');
  await first.fill('[name=date]', '2026-10-01');
  await first.click('#save');
  await expect(first.locator('#total-value')).toHaveText('€900.50');
  await expect(first.locator('#total-gain')).toHaveText('−€199.50 (−18.1%)');
  await expect(first.locator('#chart-block svg')).toBeVisible();
});

test('import investments, in dollars and with what was paid', async () => {
  await first.goto('/investments/import');
  await choose(first, 'bank-date-once-a-day');
  await expect(first.locator('#file-error')).toContainText('list of what you own');
  await choose(first, 'holdings-in-dollars');
  await expect(first.locator('#review-rows li')).toHaveCount(2);
  await expect(first.locator('#import')).toBeDisabled();
  await first.fill('#rates input', '0.9');
  await first.locator('.paid input').first().fill('250');
  await first.click('#use-value');
  await expect(first.locator('#review-total')).toContainText('€360.09');
  await first.click('#import');
  await expect(first.locator('#done-title')).toHaveText('2 investments saved');

  await first.goto('/investments/import');
  await choose(first, 'holdings-with-cost');
  await expect(first.locator('.paid input').first()).toHaveValue('1000.00');
  await first.click('#import');
  await expect(first.locator('#done-title')).toHaveText('2 investments saved');
  await first.goto('/investments');
  await expect(first.locator('.holding')).toHaveCount(5);
});

test('one person cannot see or change another person’s data', async () => {
  const investment = (await (await first.request.get('/api/investments')).json()).investments[0];
  const transaction = (await (await first.request.get('/api/transactions')).json()).transactions[0];
  expect((await (await second.request.get('/api/investments')).json()).investments).toEqual([]);
  expect((await (await second.request.get('/api/transactions')).json()).transactions).toEqual([]);

  const headers = { origin: 'http://localhost:4400' };
  const data = { name: 'Taken', type: 'Other', invested: '1', value: '1', date: '2026-12-01' };
  const statuses = [
    await second.request.put(`/api/investments/${investment.id}`, { headers, data }),
    await second.request.delete(`/api/investments/${investment.id}?date=${investment.history[0].date}`, { headers }),
    await second.request.delete(`/api/investments/${investment.id}`, { headers }),
    await second.request.delete(`/api/transactions/${transaction.id}`, { headers }),
  ].map((response) => response.status());
  expect(statuses).toEqual([404, 404, 404, 404]);
  expect((await (await first.request.get('/api/investments')).json()).investments).toHaveLength(5);
});

test('nothing scrolls sideways on a phone', async () => {
  for (const width of [375, 320]) {
    await first.setViewportSize({ width, height: 780 });
    for (const path of PRIVATE_PAGES) {
      await first.goto(path, { waitUntil: 'networkidle' });
      expect(await first.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${path} at ${width}`).toBe(true);
    }
  }
});

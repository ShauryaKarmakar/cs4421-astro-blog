import { expect, test, type Page } from '@playwright/test';

const errors: string[] = [];

async function open(page: Page): Promise<void> {
  page.on('pageerror', (error) => errors.push(error.message));
  await page.clock.setFixedTime(new Date('2027-01-04T10:00:00Z'));
  await page.goto('/planner', { waitUntil: 'networkidle' });
}

test.afterAll(() => {
  expect(errors, 'errors in the page').toEqual([]);
});

test('plan a semester without an account, sending nothing', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Plan your semester' }).click();
  await expect(page).toHaveURL(/\/planner$/);
  await open(page);
  await expect(page.getByRole('link', { name: 'Planner' })).toHaveAttribute('aria-current', 'page');

  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await page.fill('#now', '1000');
  await expect(page.locator('#answer')).toBeHidden();
  await page.fill('#last-day', '2027-01-31');
  await expect(page.locator('#amount')).toHaveText('€250.00 a week');
  await expect(page.locator('#period')).toHaveText('28 days, until 31 January 2027. €1,000.00 is left after your costs.');

  await page.fill('#income .amount', '600');
  await page.fill('#costs .name', 'Rent');
  await page.fill('#costs .amount', '700');
  await page.click('#costs .add');
  await page.fill('#costs li:nth-child(2) .amount', '100');
  await expect(page.locator('#amount')).toHaveText('€200.00 a week');

  await page.fill('#usual', '220');
  await expect(page.locator('#usual-result')).toHaveText('If you spend €220.00 a week, you will be €80.00 short.');
  await page.fill('#usual', '150');
  await expect(page.locator('#usual-result')).toHaveText('If you spend €150.00 a week, you will have €200.00 left.');

  await page.fill('#price', '80');
  await expect(page.locator('#price-result')).toHaveText('If you buy something for €80.00, you can spend €180.00 a week.');
  await page.fill('#price', '900');
  await expect(page.locator('#price-result')).toHaveText('You cannot afford €900.00. You would be €100.00 short.');

  await page.locator('#costs li').nth(1).getByRole('button', { name: 'Remove' }).click();
  await expect(page.locator('#costs li')).toHaveCount(1);
  await expect(page.locator('#amount')).toHaveText('€225.00 a week');
  await page.selectOption('#currency', 'USD');
  await expect(page.locator('#amount')).toHaveText('$225.00 a week');
  expect(requests).toEqual([]);
});

test('the planner explains wrong input and a shortage', async ({ page }) => {
  await open(page);
  await page.fill('#now', '100');
  await page.fill('#last-day', '2027-01-03');
  await expect(page.locator('#form-error')).toContainText('today or later');
  await expect(page.locator('#answer')).toBeHidden();
  await page.fill('#last-day', '2027-01-04');
  await expect(page.locator('#form-error')).toBeEmpty();
  await expect(page.locator('#amount')).toHaveText('€100.00');
  await expect(page.locator('#period')).toContainText('1 day, until');
  await page.fill('#costs .amount', '-5');
  await expect(page.locator('#form-error')).toContainText('zero or more');
  await expect(page.locator('#costs .amount')).toHaveAttribute('aria-invalid', 'true');
  await page.fill('#costs .amount', '150.50');
  await expect(page.locator('#lead')).toHaveText('You are short by');
  await expect(page.locator('#amount')).toHaveText('€50.50');
});

test('the planner and the menu fit on a phone', async ({ page, context }) => {
  await open(page);
  await page.fill('#now', '9999999999.99');
  await page.fill('#last-day', '2027-01-04');
  // The menu is widest for someone who is logged in. Any session cookie changes the label.
  for (const label of ['Log in', 'Dashboard']) {
    if (label === 'Dashboard') {
      await context.addCookies([{ name: 'session', value: 'invented', url: 'http://localhost:4400' }]);
      await page.reload();
    }
    await expect(page.locator('header .button-primary')).toHaveText(label);
    for (const width of [600, 561, 560, 481, 480, 421, 420, 375, 320]) {
      await page.setViewportSize({ width, height: 780 });
      const fits = await page.evaluate(() => {
        const boxes = [...document.querySelectorAll('header nav a')].map((link) => link.getBoundingClientRect()).filter((box) => box.width > 0);
        const apart = boxes.every((box, index) => index === 0 || box.left >= boxes[index - 1].right);
        return apart && boxes.every((box) => box.right <= window.innerWidth - 16 && box.height <= 44)
          && document.documentElement.scrollWidth <= window.innerWidth;
      });
      expect(fits, `${label} at ${width}`).toBe(true);
    }
  }
});

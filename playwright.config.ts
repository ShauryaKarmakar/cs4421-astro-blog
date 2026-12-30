import { defineConfig } from '@playwright/test';

const url = 'http://localhost:4400';

// Runs the built app with an empty, throwaway database. See docs/testing.md.
export default defineConfig({
  testDir: './e2e',
  // One browser at a time: the tests share two accounts, and the app limits sign-ups.
  workers: 1,
  timeout: 60_000,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: url,
    locale: 'en-IE',
    timezoneId: 'Europe/Dublin',
    actionTimeout: 10_000,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] } : {},
  },
  webServer: {
    command: 'node scripts/testApp.mjs',
    url: `${url}/api/health`,
    timeout: 60_000,
    reuseExistingServer: false,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
  },
});

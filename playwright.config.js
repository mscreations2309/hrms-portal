import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    timezoneId: 'Asia/Kolkata',
    locale: 'en-IN',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 860 } } }],
  // Each spec file gets its own server and empty database so they cannot affect each other.
  webServer: [
    { command: 'node scripts/e2e-server.js 4173', url: 'http://localhost:4173/healthz', reuseExistingServer: false, timeout: 60_000 },
    { command: 'node scripts/e2e-server.js 4174', url: 'http://localhost:4174/healthz', reuseExistingServer: false, timeout: 60_000 },
  ],
});

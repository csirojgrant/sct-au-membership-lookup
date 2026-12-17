import { defineConfig } from '@playwright/test';

// Smoke tests run against `vite preview` serving a build with the fixture index. No live calls.
// Set PW_CHANNEL=msedge (or chrome) to use an installed browser instead of Playwright's Chromium.
export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:4173/',
    channel: process.env.PW_CHANNEL || undefined,
  },
  webServer: {
    command: 'pnpm fixtures:data && pnpm build && pnpm preview --port 4173 --strictPort',
    url: 'http://localhost:4173/',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});

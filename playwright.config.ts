import { defineConfig } from '@playwright/test';

// Each worker has a panel, a database and two servers of its own.
export default defineConfig({
  testDir: 'e2e', globalSetup: './e2e/setup.ts', fullyParallel: true, workers: process.env.CI ? 3 : 6, timeout: 60_000,
  use: { viewport: { width: 1440, height: 900 }, trace: 'retain-on-failure' },
});

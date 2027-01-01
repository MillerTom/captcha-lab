import { defineConfig } from '@playwright/test';

// Playwright is only the test runner here; the browser under test is the machine's real Safari.
export default defineConfig({
  testDir: '.',
  timeout: 12 * 60_000,
  retries: 1,
  workers: 1,
  reporter: [['list'], ['junit', { outputFile: '../../reports/safari-page.xml' }]],
});

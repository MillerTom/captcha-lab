import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './installer',
  timeout: 240_000,
  reporter: process.env.CI ? [['list'], ['junit', { outputFile: '../reports/installer.xml' }], ['html', { outputFolder: '../reports/installer-html', open: 'never' }]] : 'list',
  use: { trace: 'retain-on-failure', screenshot: 'only-on-failure' },
});

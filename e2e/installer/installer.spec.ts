// Drives the graphical installer the way a person does: tick boxes, press Install, read the result.
// It writes launcher apps to ~/Applications, so it is meant for CI's throwaway Macs.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from '@playwright/test';

// The folder to test: an unzipped release in CI, this checkout otherwise.
const root = resolve(process.env.RELEASE_DIR ?? '..');
const ids = ['captcha-solver-ex', 'capguru'];
const browsers = { chrome: 'Google Chrome', firefox: 'Firefox' };

let server: ChildProcess;
let url = '';
test.beforeAll(async () => {
  server = spawn(process.execPath, ['src/gui/server.ts', '--no-open'], { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] });
  url = await new Promise<string>((done, fail) => {
    server.stdout!.on('data', (d) => { const m = /http:\/\/\S+/.exec(String(d)); if (m) done(m[0]); });
    server.on('exit', (code) => fail(new Error(`installer exited ${code}`)));
  });
});
test.afterAll(() => { server.kill(); });

test.skip(!process.env.CI, 'writes to ~/Applications; CI only');

test('installs two extensions into Chrome and Firefox', async ({ page }) => {
  await page.goto(url);
  for (const id of Object.keys(browsers)) await expect(page.locator(`[data-browser="${id}"]`)).toBeChecked();
  await expect(page.locator('[data-browser="safari"]')).not.toBeChecked();
  for (const id of ids) await page.locator(`[data-ext="${id}"] > label input`).check();

  await page.getByRole('button', { name: 'Install selected' }).click();
  await expect(page.locator('#log')).toContainText('Finished.', { timeout: 200_000 });
  await expect(page.locator('#log .bad')).toHaveCount(0);

  for (const name of Object.values(browsers)) {
    expect(existsSync(join(homedir(), 'Applications', 'CAPTCHA Lab', `${name} with CAPTCHA Lab.app`))).toBe(true);
  }
});

test('shows what is installed and removes it', async ({ page }) => {
  await page.goto(url);
  const row = page.locator('[data-ext="capguru"]');
  await row.getByRole('button', { name: 'Remove' }).click();
  await expect(page.locator('#log')).toContainText('Removed capguru from Google Chrome.');
  await expect(row.locator('.installed')).toHaveCount(0);

  // Put it back: the later browser checks load both.
  for (const id of ids) await page.locator(`[data-ext="${id}"] > label input`).check();
  await page.getByRole('button', { name: 'Install selected' }).click();
  await expect(page.locator('#log')).toContainText('Finished.', { timeout: 200_000 });
  await expect(page.locator('#log .bad')).toHaveCount(0);
});

test('refuses to install with nothing selected', async ({ page }) => {
  await page.goto(url);
  await page.getByRole('button', { name: 'Install selected' }).click();
  await expect(page.locator('#log')).toHaveText('Pick at least one browser and one extension.');
});

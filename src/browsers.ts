// Where each browser lives on this Mac. Environment variables override the guesses.
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Browser } from './types.ts';

export const NAMES: Record<Browser, string> = {
  safari: 'Safari', chrome: 'Google Chrome', chromium: 'Chromium', firefox: 'Firefox', iztok: 'Iztok',
};

export function binaryFor(b: Browser): string | null {
  const own = join(process.env.CAPTCHA_LAB_HOME ?? join(homedir(), '.captcha-lab'), 'browsers');
  const apps = ['/Applications', join(homedir(), 'Applications')];
  const inApps = (path: string) => apps.map((a) => join(a, path));
  const testing = 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';
  const candidates: Record<Browser, (string | undefined)[]> = {
    safari: ['/Applications/Safari.app/Contents/MacOS/Safari'],
    chrome: [process.env.CAPTCHA_LAB_CHROME, ...inApps('Google Chrome.app/Contents/MacOS/Google Chrome')],
    chromium: [process.env.CAPTCHA_LAB_CHROMIUM, ...inApps('Chromium.app/Contents/MacOS/Chromium'), join(own, 'chrome-mac-x64', testing), ...inApps(testing)],
    firefox: [process.env.CAPTCHA_LAB_FIREFOX, ...inApps('Firefox.app/Contents/MacOS/firefox'), join(own, 'Firefox.app/Contents/MacOS/firefox')],
    iztok: [process.env.CAPTCHA_LAB_IZTOK, ...inApps('Iztok.app/Contents/MacOS/firefox')],
  };
  return candidates[b].find((path) => path && existsSync(path)) ?? null;
}

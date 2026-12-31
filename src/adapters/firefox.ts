import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { binaryFor } from '../browsers.ts';
import type { Adapter, Browser, Entry, Paths, Step } from '../types.ts';
import { removeSteps } from './chromium.ts';

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

const LOADER = fileURLToPath(new URL('../bidi.ts', import.meta.url));

function load(browser: 'firefox' | 'iztok', e: Entry, p: Paths): Step {
  return {
    description: `Open ${browser} with a dedicated profile and load ${e.id} (runs until you quit that window)`,
    command: {
      file: process.execPath,
      args: [LOADER, '--binary', binaryFor(browser) ?? browser, '--extension', resolve(p.output(e, browser)), '--profile', resolve(p.profile(e, browser))],
    },
  };
}

function adapter(browser: 'firefox' | 'iztok'): Adapter {
  return {
    browser: browser as Browser,
    // The build step swaps a service worker for a background script, so only the version is checked.
    blocker(manifest) {
      if (manifest.manifest_version !== 2 && manifest.manifest_version !== 3) {
        return 'manifest.json has no supported manifest_version (expected 2 or 3).';
      }
      const background = record(manifest.background);
      if (background?.service_worker && !background.scripts && !background.page) {
        return 'This build still has only background.service_worker; rebuild it for this browser.';
      }
      return null;
    },
    install: (e, p) => [load(browser, e, p)],
    launch: (e, p) => [load(browser, e, p)],
    remove(e, p) {
      return [
        { description: `Close the dedicated ${browser} profile`, manual: `Quit the window started for ${e.id} before removing it.` },
        ...removeSteps(p, [
          { path: p.output(e, browser), description: 'Delete the built extension' },
          { path: p.profile(e, browser), description: 'Delete the dedicated browser profile' },
        ]),
      ];
    },
  };
}

export const firefox = adapter('firefox');
export const iztok = adapter('iztok');

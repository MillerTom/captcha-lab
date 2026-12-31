import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Adapter, Entry, Paths, Step } from '../types.ts';
import { chromeFamilyBlocker, removeSteps } from './chromium.ts';

// Branded Chrome 137+ ignores --load-extension; src/chrome-pipe.ts loads it over the DevTools pipe instead.
const LAUNCHER = fileURLToPath(new URL('../chrome-pipe.ts', import.meta.url));

function load(e: Entry, p: Paths): Step {
  return {
    description: `Open Google Chrome with the dedicated profile and load ${e.id} (runs until you quit that Chrome)`,
    command: { file: process.execPath, args: [LAUNCHER, '--extension', resolve(p.output(e, 'chrome')), '--profile', resolve(p.profile(e, 'chrome'))] },
  };
}

export const chrome: Adapter = {
  browser: 'chrome',
  blocker: chromeFamilyBlocker,
  install(e, p) {
    return [load(e, p)];
  },
  launch(e, p) {
    return [load(e, p)];
  },
  remove(e, p) {
    return [
      { description: 'Close the dedicated Chrome profile', manual: `Quit the Chrome window that uses ${resolve(p.profile(e, 'chrome'))} before removing it.` },
      ...removeSteps(p, [
        { path: p.output(e, 'chrome'), description: 'Delete the built extension' },
        { path: p.profile(e, 'chrome'), description: 'Delete the dedicated browser profile' },
      ]),
    ];
  },
};

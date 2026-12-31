import { resolve } from 'node:path';
import type { Adapter, Entry, Paths, Step } from '../types.ts';
import { chromeFamilyBlocker, profileArgs, removeSteps } from './chromium.ts';

// Branded Chrome 137+ ignores --load-extension, so loading is done by hand, once per profile.
function open(e: Entry, p: Paths): Step {
  return {
    description: `Open Google Chrome with the dedicated profile for ${e.id}`,
    command: { file: '/usr/bin/open', args: ['-na', 'Google Chrome', '--args', ...profileArgs(p.profile(e, 'chrome'))] },
  };
}

export const chrome: Adapter = {
  browser: 'chrome',
  blocker: chromeFamilyBlocker,
  install(e, p) {
    return [
      open(e, p),
      {
        description: 'Load the unpacked extension',
        manual: `In the Chrome window that just opened (not your usual one): type chrome://extensions in the address bar, turn on Developer mode, click "Load unpacked" and choose ${resolve(p.output(e, 'chrome'))} (press Cmd+Shift+G in the file dialog to paste the path).`,
      },
    ];
  },
  launch(e, p) {
    return [open(e, p)];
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

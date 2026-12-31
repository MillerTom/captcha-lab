import { isAbsolute, relative, resolve, sep } from 'node:path';
import type { Adapter, Entry, Paths, Step } from '../types.ts';

// Shared by the other adapters.

/** manifest_version check for Chrome-family browsers, which no longer run Manifest V2. */
export function chromeFamilyBlocker(manifest: Record<string, unknown>): string | null {
  if (manifest.manifest_version === 3) return null;
  if (manifest.manifest_version === 2) return 'Manifest V2 extension: current Chrome and Chromium no longer run Manifest V2.';
  return 'manifest.json has no supported manifest_version (expected 3).';
}

/** Removal steps for the given paths. Throws unless each one is strictly inside p.home. */
export function removeSteps(p: Paths, targets: { path: string; description: string }[]): Step[] {
  const home = resolve(p.home);
  return targets.map(({ path, description }) => {
    const target = resolve(path);
    const rel = relative(home, target);
    if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
      throw new Error(`Refusing to remove ${target}: it is not inside ${home}`);
    }
    return { description, command: { file: '/bin/rm', args: ['-rf', '--', target] } };
  });
}

export function profileArgs(profile: string): string[] {
  return [`--user-data-dir=${resolve(profile)}`, '--no-first-run', '--no-default-browser-check'];
}

/** App name or .app path for `open -a`. Chrome for Testing users set CAPTCHA_LAB_CHROMIUM. */
function chromiumApp(): string {
  return process.env.CAPTCHA_LAB_CHROMIUM || 'Chromium';
}

export const chromium: Adapter = {
  browser: 'chromium',
  blocker: chromeFamilyBlocker,
  install(e) {
    return [{
      description: `Prepare ${e.id} for Chromium`,
      manual: 'Needs Chromium or Chrome for Testing (not installed by this tool). For Chrome for Testing, set CAPTCHA_LAB_CHROMIUM to the full path of "Google Chrome for Testing.app". Nothing is registered now: the extension is loaded each time you use launch.',
    }];
  },
  launch(e, p) {
    const output = resolve(p.output(e, 'chromium'));
    // --load-extension takes a comma-separated list.
    if (output.includes(',')) throw new Error(`Extension path must not contain a comma: ${output}`);
    const app = chromiumApp();
    return [
      { description: 'Check the profile is closed', manual: 'If a window for this profile is already open, quit it first; otherwise the extension flag is ignored.' },
      {
        description: `Open ${app} with ${e.id} in its own profile`,
        command: { file: '/usr/bin/open', args: ['-na', app, '--args', ...profileArgs(p.profile(e, 'chromium')), `--load-extension=${output}`] },
      },
    ];
  },
  remove(e, p) {
    return [
      { description: 'Close the dedicated Chromium profile', manual: `Quit the browser window that uses ${resolve(p.profile(e, 'chromium'))} before removing it.` },
      ...removeSteps(p, [
        { path: p.output(e, 'chromium'), description: 'Delete the built extension' },
        { path: p.profile(e, 'chromium'), description: 'Delete the dedicated browser profile' },
      ]),
    ];
  },
};

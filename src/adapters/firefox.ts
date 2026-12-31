import { resolve } from 'node:path';
import type { Adapter, Entry, Paths, Step } from '../types.ts';
import { removeSteps } from './chromium.ts';

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

function makeProfile(e: Entry, p: Paths): Step {
  return { description: 'Create the dedicated profile folder', command: { file: '/bin/mkdir', args: ['-p', '--', resolve(p.profile(e, 'firefox'))] } };
}

export const firefox: Adapter = {
  browser: 'firefox',
  blocker(manifest) {
    if (manifest.manifest_version !== 2 && manifest.manifest_version !== 3) {
      return 'manifest.json has no supported manifest_version (expected 2 or 3).';
    }
    const background = record(manifest.background);
    if (background?.service_worker && !background.scripts && !background.page) {
      return 'Firefox does not support background.service_worker, and the manifest has no background.scripts or background.page fallback. It needs a Firefox port.';
    }
    return null;
  },
  install(e, p) {
    return [
      makeProfile(e, p),
      {
        description: 'Check the Firefox prerequisites',
        manual: `Needs Firefox and Mozilla's web-ext tool, neither installed by this tool (for example: npm install --global web-ext). Release Firefox permanently installs only Mozilla-signed extensions, so ${e.id} is loaded temporarily each time you use launch and is gone when Firefox closes.`,
      },
    ];
  },
  launch(e, p) {
    return [
      makeProfile(e, p),
      {
        description: `Run Firefox with ${e.id} loaded temporarily (keeps running until Firefox is closed)`,
        command: {
          file: 'web-ext',
          args: [
            'run',
            '--no-config-discovery', // a config file can execute code
            `--source-dir=${resolve(p.output(e, 'firefox'))}`,
            `--firefox-profile=${resolve(p.profile(e, 'firefox'))}`,
            '--profile-create-if-missing',
            '--keep-profile-changes',
            '--no-reload',
          ],
        },
      },
    ];
  },
  remove(e, p) {
    return [
      { description: 'Close the dedicated Firefox profile', manual: `Quit the Firefox window started by launch for ${e.id} before removing it.` },
      ...removeSteps(p, [
        { path: p.output(e, 'firefox'), description: 'Delete the built extension' },
        { path: p.profile(e, 'firefox'), description: 'Delete the dedicated browser profile' },
      ]),
    ];
  },
};

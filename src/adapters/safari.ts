import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Adapter, Entry, Paths, Step } from '../types.ts';
import { removeSteps } from './chromium.ts';

/** Generated Xcode project and build products. */
function workDir(e: Entry, p: Paths): string {
  return resolve(join(p.home, 'safari', e.id));
}

function appPath(e: Entry, p: Paths): string {
  return join(workDir(e, p), 'build', 'Build', 'Products', 'Debug', `${e.id}.app`);
}

/** With CAPTCHA_LAB_TEAM_ID set, sign with that team's Developer ID; otherwise sign locally. */
function signing(): string[] {
  const team = process.env.CAPTCHA_LAB_TEAM_ID;
  return team
    ? ['CODE_SIGN_STYLE=Manual', 'CODE_SIGN_IDENTITY=Developer ID Application', `DEVELOPMENT_TEAM=${team}`, 'ENABLE_HARDENED_RUNTIME=YES', 'OTHER_CODE_SIGN_FLAGS=--timestamp']
    : ['CODE_SIGN_STYLE=Manual', 'CODE_SIGN_IDENTITY=-', 'DEVELOPMENT_TEAM='];
}

const NOT_ISOLATED: Step = {
  description: 'Safari is not isolated',
  manual: 'Safari cannot be given a separate profile directory by this tool. The extension is added to your own Safari and is not isolated from your browsing data. Only continue if you accept that; Safari\'s own Profiles setting can limit which profile has the extension enabled.',
};

const SCRIPT = fileURLToPath(new URL('../../scripts/safari-allow-unsigned.applescript', import.meta.url));

const allow = (e: Entry): Step => ({
  description: 'Allow unsigned extensions (enter your password if Safari asks; needs Accessibility access)',
  command: { file: '/usr/bin/osascript', args: [SCRIPT] },
});

const ENABLE: Step = {
  description: 'Turn the extension on yourself',
  manual: 'In Safari > Settings > Extensions, tick the extension (Safari blocks software from doing this). If the step above failed, first turn on "Allow unsigned extensions" under Settings > Developer.',
};

export const safari: Adapter = {
  browser: 'safari',
  blocker(manifest) {
    return manifest.manifest_version === 2 || manifest.manifest_version === 3
      ? null
      : 'manifest.json has no supported manifest_version (expected 2 or 3).';
  },
  install(e, p) {
    const dir = workDir(e, p);
    return [
      NOT_ISOLATED,
      {
        description: 'Package the extension as an Xcode project',
        command: {
          file: '/usr/bin/xcrun',
          args: [
            'safari-web-extension-packager', resolve(p.output(e, 'safari')),
            '--project-location', dir,
            '--app-name', e.id,
            '--bundle-identifier', `local.captcha-lab.${e.id}`,
            '--swift', '--macos-only', '--copy-resources', '--no-open', '--no-prompt', '--force',
          ],
        },
      },
      {
        description: 'Build the containing app, signed locally (ad hoc)',
        command: {
          file: '/usr/bin/xcodebuild',
          args: [
            '-project', join(dir, e.id, `${e.id}.xcodeproj`),
            '-scheme', e.id,
            '-configuration', 'Debug',
            '-derivedDataPath', join(dir, 'build'),
            ...signing(),
            'build',
          ],
        },
      },
      { description: 'Register the extension by opening its app', command: { file: '/usr/bin/open', args: [appPath(e, p)] } },
      allow(e),
      ENABLE,
    ];
  },
  launch(e, p) {
    return [
      NOT_ISOLATED,
      { description: 'Open the containing app', command: { file: '/usr/bin/open', args: [appPath(e, p)] } },
      { description: 'Open Safari', command: { file: '/usr/bin/open', args: ['-a', 'Safari'] } },
      allow(e),
      ENABLE,
    ];
  },
  remove(e, p) {
    return [
      { description: 'Turn the extension off in Safari', manual: `In Safari > Settings > Extensions, disable ${e.id}, then quit Safari and the ${e.id} app. Turn "Allow unsigned extensions" off if you no longer need it.` },
      ...removeSteps(p, [
        { path: p.output(e, 'safari'), description: 'Delete the built extension' },
        { path: workDir(e, p), description: 'Delete the Xcode project and built app' },
      ]),
    ];
  },
};

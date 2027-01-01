// Wraps a built extension in a Mac app with Apple's own tools, which is the only way Safari takes one.
import { join, resolve } from 'node:path';
import type { Entry, Paths } from './types.ts';

export const safariDir = (e: Entry, p: Paths) => resolve(join(p.home, 'safari', e.id));

/** With CAPTCHA_LAB_TEAM_ID set, sign with that team's Developer ID; otherwise sign locally. */
function signing(): string[] {
  const team = process.env.CAPTCHA_LAB_TEAM_ID;
  return team
    ? ['CODE_SIGN_STYLE=Manual', 'CODE_SIGN_IDENTITY=Developer ID Application', `DEVELOPMENT_TEAM=${team}`, 'ENABLE_HARDENED_RUNTIME=YES', 'OTHER_CODE_SIGN_FLAGS=--timestamp']
    : ['CODE_SIGN_STYLE=Manual', 'CODE_SIGN_IDENTITY=-', 'DEVELOPMENT_TEAM='];
}

/** Package, build and register. Turning the extension on is left to the person. */
export function safariCommands(e: Entry, p: Paths): [string, string[]][] {
  const dir = safariDir(e, p);
  return [
    ['/usr/bin/xcrun', ['safari-web-extension-packager', resolve(p.output(e, 'safari')), '--project-location', dir, '--app-name', e.id,
      '--bundle-identifier', `local.captcha-lab.${e.id}`, '--swift', '--macos-only', '--copy-resources', '--no-open', '--no-prompt', '--force']],
    ['/usr/bin/xcodebuild', ['-project', join(dir, e.id, `${e.id}.xcodeproj`), '-scheme', e.id, '-configuration', 'Debug',
      '-derivedDataPath', join(dir, 'build'), ...signing(), 'build']],
    ['/usr/bin/open', [join(dir, 'build', 'Build', 'Products', 'Debug', `${e.id}.app`)]],
  ];
}

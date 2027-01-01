// What the installer needs to know from an untrusted extension's manifest. Reads one file; runs nothing.
import { readFileSync, realpathSync } from 'node:fs';
import { join, sep } from 'node:path';
import type { Browser } from './types.ts';

type Manifest = Record<string, any>;

export function readManifest(dir: string): Manifest {
  const root = realpathSync(dir);
  const file = realpathSync(join(root, 'manifest.json'));
  if (!file.startsWith(root + sep)) throw new Error('manifest.json is a symlink that leaves the extension folder');
  // Chrome accepts comments in manifest.json, so drop the ones outside strings.
  const text = readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_m, quoted) => quoted ?? '');
  return JSON.parse(text);
}

const everywhere = (pattern: unknown) => typeof pattern === 'string' && (pattern === '<all_urls>' || /^(\*|https?):\/\/\*\/\*?/.test(pattern));

export function readsAllSites(m: Manifest): boolean {
  return [m.permissions, m.host_permissions, m.optional_host_permissions, ...(m.content_scripts ?? []).map((s: Manifest) => s.matches)]
    .flat().some(everywhere);
}

/** Why this build cannot run in this browser, or null. */
export function blocker(b: Browser, m: Manifest): string | null {
  const version = m.manifest_version;
  if (version !== 2 && version !== 3) return 'manifest.json has no supported manifest_version (expected 2 or 3).';
  if ((b === 'chrome' || b === 'chromium') && version === 2) return 'Manifest V2 extension: current Chrome and Chromium no longer run it.';
  // The build swaps a service worker for a background script in Firefox-based browsers.
  if ((b === 'firefox' || b === 'iztok') && m.background?.service_worker && !m.background.scripts && !m.background.page) {
    return 'This build still has only background.service_worker; rebuild it for this browser.';
  }
  return null;
}

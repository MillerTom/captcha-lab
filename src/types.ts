// Shared contract. Node 24 type stripping: no enums, namespaces or parameter properties; import with .ts suffix.
export const BROWSERS = ['chromium', 'chrome', 'firefox', 'iztok', 'safari'] as const;
export type Browser = (typeof BROWSERS)[number];
export type Support = 'works' | 'untested' | 'needs-port' | 'unsupported';

export interface Target {
  support: Support;
  /** Folder holding manifest.json, relative to the source root (or to the build output root if build is set). */
  dir: string;
  build?: { image: string; commands: string[] };
  /** Patch files under patches/, applied to a copy of the source before building. */
  patches?: string[];
}

export interface Entry {
  id: string;              // unique, [a-z0-9-]
  repo: string;            // "owner/name" on GitHub
  commit: string;          // full 40-hex SHA
  license: string;         // SPDX id or "none"
  solving: 'local' | 'paid-api' | 'speech-service' | 'other';
  targets: Partial<Record<Browser, Target>>;
  notes?: string;
}

export interface Catalog { version: 1; entries: Entry[] }

/** All state lives under one home directory (CAPTCHA_LAB_HOME or ~/.captcha-lab). */
export interface Paths {
  home: string;
  source(e: Entry): string;                    // home/sources/<id>/<commit>
  output(e: Entry, b: Browser): string;        // home/extensions/<id>/<browser>  (ready to load)
  profile(e: Entry, b: Browser): string;       // home/profiles/<id>/<browser>
}

export interface Command { file: string; args: string[] }
export interface Step { description: string; command?: Command; manual?: string }

export interface Adapter {
  browser: Browser;
  /** Why this extension cannot be installed here, or null. manifest is the parsed manifest.json. */
  blocker(manifest: Record<string, unknown>): string | null;
  /** Pure planning: return steps, run nothing. */
  install(e: Entry, p: Paths): Step[];
  launch(e: Entry, p: Paths): Step[];
  remove(e: Entry, p: Paths): Step[];
}

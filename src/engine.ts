// What the graphical installer does: list what can be installed, build it, and write launchers.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { Area, Extra, Values } from './adapt.ts';
import { binaryFor, NAMES } from './browsers.ts';
import { buildTarget } from './build.ts';
import { findEntry, loadCatalog } from './catalog.ts';
import { fetchSource } from './fetch.ts';
import { blocker, readManifest, readsAllSites } from './manifest.ts';
import { makePaths } from './paths.ts';
import { safariCommands, safariDir } from './safari.ts';
import { BROWSERS, type Browser, type Entry, type Paths } from './types.ts';

const exec = promisify(execFile);
const src = (name: string) => fileURLToPath(new URL(name, import.meta.url));

export interface Field { key: string; type: 'boolean' | 'string' | 'number' | 'select'; label: string; default: unknown; choices?: unknown[]; secret?: boolean }
export interface Options extends Extra { area: Area; fields: Field[]; note?: string; warning?: string; automatic?: { values: Values; grant?: string[] } }

export function optionsFor(id: string): Options {
  const file = src(`../options/${id}.json`);
  if (!existsSync(file)) return { area: 'none', fields: [], note: 'No options have been mapped for this extension.' };
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** Keep only known keys with the right type; the values come from a web page. */
export function checkValues(options: Options, raw: Record<string, unknown>): Values {
  const values: Values = {};
  for (const [key, value] of Object.entries(raw)) {
    const field = options.fields.find((f) => f.key === key);
    if (!field) throw new Error(`unknown option: ${key}`);
    const ok = field.type === 'select' ? field.choices?.includes(value) : typeof value === field.type;
    if (!ok) throw new Error(`wrong value for option ${key}`);
    values[key] = value as Values[string];
  }
  return values;
}

function selectedDeveloperDir(): string {
  try {
    return readlinkSync('/var/db/xcode_select_link');
  } catch {
    return '/Applications/Xcode.app/Contents/Developer';
  }
}

/** What this Mac can do without installing anything else. Checked by file, so nothing pops up. */
export function tools() {
  const has = (...paths: string[]) => paths.some((path) => existsSync(path));
  const onPath = (name: string) => (process.env.PATH ?? '').split(':').some((dir) => dir && existsSync(join(dir, name)));
  return {
    builder: onPath('podman') || has('/run/current-system/sw/bin/podman'),
    // The selected developer folder, wherever Xcode is installed; reading the link shows no dialog.
    xcode: has(join(selectedDeveloperDir(), 'usr/bin/xcodebuild'), '/Applications/Xcode.app/Contents/Developer/usr/bin/xcodebuild'),
  };
}

export function state() {
  return {
    tools: tools(),
    browsers: BROWSERS.map((id) => ({ id, name: NAMES[id], found: binaryFor(id) !== null })),
    extensions: loadCatalog().entries.map((e) => ({
      id: e.id, repo: e.repo, license: e.license, solving: e.solving, notes: e.notes ?? '',
      needsBuild: Object.values(e.targets).some((t) => t.build),
      installedIn: BROWSERS.filter((b) => installed()[b]?.[e.id]),
      support: Object.fromEntries(BROWSERS.map((b) => [b, e.targets[b]?.support ?? 'unsupported'])),
      options: optionsFor(e.id),
    })).filter((e) => Object.values(e.support).some((s) => s !== 'unsupported')),
  };
}

export interface Request { browsers: Browser[]; extensions: Record<string, Record<string, unknown>> }
export interface Result { browser: Browser; id: string; ok: boolean; message: string }

/** Everything a built copy depends on, so an unchanged one is not built again. */
export function buildStamp(e: Entry, b: Browser, raw: Record<string, unknown>): string {
  const code = ['./adapt.ts', './build.ts'].map((file) => readFileSync(src(file), 'utf8'));
  return createHash('sha256').update(JSON.stringify([e.commit, e.targets[b], optionsFor(e.id), raw, code])).digest('hex');
}

export function isCurrent(e: Entry, b: Browser, raw: Record<string, unknown>, p: Paths): boolean {
  const file = join(p.home, 'stamps', `${b}-${e.id}`);
  return existsSync(join(p.output(e, b), 'manifest.json')) && existsSync(file) && readFileSync(file, 'utf8') === buildStamp(e, b, raw);
}

/** Fetches and builds one extension with the chosen options. Automatic solving is on unless turned off. */
export async function prepare(e: Entry, b: Browser, raw: Record<string, unknown>, p: Paths): Promise<string> {
  const options = optionsFor(e.id);
  const { automatic = true, ...chosen } = checkValues(options, raw);
  // Never in Safari: that is the person's everyday browser, not a separate profile.
  const auto = automatic && b !== 'safari' ? options.automatic : undefined;
  if (isCurrent(e, b, raw, p)) return p.output(e, b);
  await fetchSource(e, p);
  const output = await buildTarget(e, b, p, { area: options.area, values: { ...auto?.values, ...chosen }, extra: { ...options, grant: auto?.grant } });
  mkdirSync(join(p.home, 'stamps'), { recursive: true });
  writeFileSync(join(p.home, 'stamps', `${b}-${e.id}`), buildStamp(e, b, raw));
  return output;
}

async function installSafari(e: Entry, p: Paths): Promise<string> {
  for (const [file, args] of safariCommands(e, p)) await exec(file, args, { maxBuffer: 64 * 1024 * 1024 });
  return `Built. In Safari, turn on Developer > Allow unsigned extensions, then tick it under Settings > Extensions.`;
}

/** A double-clickable app that opens one browser with everything installed for it. */
async function writeLauncher(b: Browser, ids: string[], p: Paths, appsDir: string): Promise<string> {
  const binary = binaryFor(b)!;
  const chromeFamily = b === 'chrome' || b === 'chromium';
  const profile = join(p.home, 'profiles', '_lab', b);
  const args = [
    ...(chromeFamily ? [src('./chrome-pipe.ts')] : [src('./bidi.ts'), '--binary', binary]),
    ...ids.flatMap((id) => ['--extension', resolve(p.output(findEntry(loadCatalog(), id), b))]),
    '--profile', profile,
  ];
  const quote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;
  const env = chromeFamily ? `CAPTCHA_LAB_CHROME=${quote(binary)} ` : '';
  const script = join(p.home, 'launchers', `${b}.sh`);
  mkdirSync(join(p.home, 'launchers'), { recursive: true });
  writeFileSync(script, `#!/bin/sh\nexec env ${env}${[process.execPath, ...args].map(quote).join(' ')}\n`);
  chmodSync(script, 0o700);
  mkdirSync(appsDir, { recursive: true });
  const app = join(appsDir, `${NAMES[b]} with CAPTCHA Lab.app`);
  const shell = `${quote(script)} > ${quote(script + '.log')} 2>&1 &`;
  await exec('/usr/bin/osacompile', ['-o', app, '-e', `do shell script ${JSON.stringify(shell)}`]);
  return app;
}

type Installed = Partial<Record<Browser, Request['extensions']>>;
const record = (p: Paths) => join(p.home, 'installed.json');

export function installed(p: Paths = makePaths()): Installed {
  return existsSync(record(p)) ? JSON.parse(readFileSync(record(p), 'utf8')) : {};
}

// Option values can include API keys, so only the owner may read the file.
function save(p: Paths, all: Installed): void {
  mkdirSync(p.home, { recursive: true });
  writeFileSync(record(p), JSON.stringify(all, null, 2), { mode: 0o600 });
}

export function forget(b: Browser, id: string, p: Paths = makePaths()): void {
  const all = installed(p);
  if (!all[b]?.[id]) return;
  delete all[b][id];
  save(p, all);
}

/** Reinstall everything recorded, with the same options, from this version's pinned commits. */
export async function upgrade(progress: (r: Result) => void, p: Paths = makePaths(), appsDir?: string): Promise<void> {
  for (const [b, extensions] of Object.entries(installed(p))) {
    if (Object.keys(extensions).length) await install({ browsers: [b as Browser], extensions }, progress, p, appsDir);
  }
}

/** Takes an extension out of every browser it was installed in, and rewrites their launchers. */
export async function remove(id: string, p: Paths = makePaths(), appsDir = join(homedir(), 'Applications', 'CAPTCHA Lab')): Promise<string[]> {
  const e = findEntry(loadCatalog(), id);
  const done: string[] = [];
  for (const b of BROWSERS) {
    if (!installed(p)[b]?.[id]) continue;
    forget(b, id, p);
    rmSync(p.output(e, b), { recursive: true, force: true });
    rmSync(join(p.home, 'stamps', `${b}-${id}`), { force: true });
    const left = Object.keys(installed(p)[b] ?? {});
    if (b === 'safari') rmSync(safariDir(e, p), { recursive: true, force: true });
    else if (left.length && binaryFor(b)) await writeLauncher(b, left, p, appsDir);
    else rmSync(join(appsDir, `${NAMES[b]} with CAPTCHA Lab.app`), { recursive: true, force: true });
    done.push(`Removed ${id} from ${NAMES[b]}.${b === 'safari' ? ' Also untick it in Safari > Settings > Extensions.' : ''}`);
  }
  return done.length ? done : [`${id} was not installed by the installer.`];
}

export async function install(request: Request, progress: (r: Result) => void, p: Paths = makePaths(), appsDir = join(homedir(), 'Applications', 'CAPTCHA Lab')): Promise<void> {
  const catalog = loadCatalog();
  for (const b of request.browsers) {
    if (!BROWSERS.includes(b)) throw new Error(`unknown browser: ${b}`);
    const done: string[] = [];
    for (const [id, raw] of Object.entries(request.extensions)) {
      try {
        const e = findEntry(catalog, id);
        if (b !== 'safari' && !binaryFor(b)) throw new Error(`${NAMES[b]} is not installed`);
        const output = await prepare(e, b, raw, p);
        const manifest = readManifest(output);
        const reason = blocker(b, manifest);
        if (reason) throw new Error(reason);
        const access = readsAllSites(manifest) ? ' It can read every site you visit in this browser.' : '';
        const message = b === 'safari' ? await installSafari(e, p) : 'Built.';
        done.push(id);
        const all = installed(p);
        all[b] = { ...all[b], [id]: raw };
        save(p, all);
        progress({ browser: b, id, ok: true, message: message + access });
      } catch (error) {
        progress({ browser: b, id, ok: false, message: (error as Error).message.slice(-600) });
      }
    }
    if (b !== 'safari' && done.length) {
      const app = await writeLauncher(b, Object.keys(installed(p)[b] ?? {}), p, appsDir);
      progress({ browser: b, id: '', ok: true, message: `Open "${app}" to start ${NAMES[b]} with ${done.length} extension(s).` });
    }
  }
}

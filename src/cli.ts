#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { getAdapter } from './adapters/index.ts';
import { buildTarget } from './build.ts';
import { forget, upgrade } from './engine.ts';
import { findEntry, loadCatalog } from './catalog.ts';
import { fetchSource } from './fetch.ts';
import { inspect, readManifest, type Report } from './inspect.ts';
import { makePaths } from './paths.ts';
import { BROWSERS, type Browser, type Catalog, type Command, type Entry, type Paths, type Step, type Target } from './types.ts';

const USAGE = `usage: captcha-lab <command>
  list
  gui                                    open the graphical installer
  upgrade                                reinstall what the installer set up, at this version's pins
  fetch <id>                             download the pinned source
  inspect <id> [--browser b]             report permissions and bundled binaries
  build <id> --browser b                 fetch, then produce a loadable extension
  install <id> --browser b [--run]       show the report and the install steps
  launch <id> --browser b [--run]        show how to open the browser with it
  remove <id> --browser b [--run]        show how to delete it
Browsers: ${BROWSERS.join(', ')}. Without --run, install, launch and remove only print their steps.`;

export interface Deps {
  catalog: Catalog;
  paths: Paths;
  out: (line: string) => void;
  fetchSource: typeof fetchSource;
  buildTarget: typeof buildTarget;
  getAdapter: typeof getAdapter;
  run: (command: Command) => Promise<void>;
  /** Wait until a by-hand step is done; false stops the run. */
  confirm: () => Promise<boolean>;
}

const runCommand = (command: Command) =>
  new Promise<void>((resolve, reject) => {
    const child = spawn(command.file, command.args, { stdio: 'inherit' });
    child.on('error', (error) => reject(new Error(`could not run ${command.file}: ${error.message}`)));
    child.on('close', (code, signal) => (code === 0 ? resolve() : reject(new Error(`${command.file} failed (${signal ?? `exit ${code}`})`))));
  });

async function askContinue(): Promise<boolean> {
  if (!process.stdin.isTTY) return false;
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return /^y(es)?$/i.test((await prompt.question('   Done with that step? Continue [y/N] ')).trim());
  } finally {
    prompt.close();
  }
}

/** Strings from third-party files must not be able to drive the terminal or forge lines. */
export const clean = (value: string) => value.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, '?');

const quote = (arg: string) => (/^[A-Za-z0-9_\/.:=@%+,-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", `'\\''`)}'`);

export function formatReport(r: Report): string[] {
  const list = (values: string[], max = 30) =>
    values.length === 0 ? 'none' : clean(values.slice(0, max).join(', ')) + (values.length > max ? ` (+${values.length - max} more)` : '');
  const lines = r.hasManifest
    ? [
        `name: ${clean(r.name ?? '?')}  version: ${clean(r.version ?? '?')}  manifest version: ${r.manifestVersion ?? '?'}`,
        `ALL-SITES ACCESS: ${r.allSites.length ? clean(r.allSites.join('; ')) : 'no'}`,
        `permissions: ${list(r.permissions)}`,
        `optional permissions: ${list(r.optionalPermissions)}`,
        `host permissions: ${list(r.hostPermissions)}`,
        `optional host permissions: ${list(r.optionalHostPermissions)}`,
        `content scripts run on: ${list(r.contentScriptMatches)}`,
      ]
    : ['no manifest.json here; permissions are unknown until it is built'];
  lines.push(`bundled binaries: ${r.binaries.length}`);
  for (const b of r.binaries.slice(0, 20)) lines.push(`  ${clean(b.path)} (${b.kind}, ${b.size} bytes)`);
  if (r.binaries.length > 20) lines.push(`  (+${r.binaries.length - 20} more)`);
  if (r.symlinks.length) lines.push(`symlinks (not followed): ${list(r.symlinks, 10)}`);
  if (r.truncated) lines.push('WARNING: too many files; the binary and symlink lists are incomplete');
  return lines;
}

function targetOf(e: Entry, b: Browser): Target {
  const target = e.targets[b];
  if (!target) throw new Error(`${e.id} has no ${b} target${e.notes ? `: ${e.notes}` : ''}`);
  if (target.support === 'unsupported') throw new Error(`${e.id} does not support ${b}`);
  return target;
}

function header(e: Entry, out: Deps['out']): void {
  out(`${e.id}  ${e.repo}@${e.commit.slice(0, 12)}  license: ${e.license}  solving: ${e.solving}`);
  if (e.notes) out(`note: ${e.notes}`);
}

function showInspect(e: Entry, b: Browser | undefined, { paths, out }: Deps): void {
  const browsers = b ? [b] : BROWSERS.filter((name) => e.targets[name]);
  const built = browsers.find((name) => existsSync(paths.output(e, name)));
  header(e, out);
  let dir: string;
  if (built) {
    dir = paths.output(e, built);
    out(`inspecting the built ${built} extension: ${dir}`);
  } else {
    const source = paths.source(e);
    if (!existsSync(source)) throw new Error(`source not fetched; run: fetch ${e.id}`);
    dir = source;
    const target = browsers[0] ? e.targets[browsers[0]] : undefined;
    if (target && !target.build && existsSync(join(source, target.dir))) {
      dir = realpathSync(join(source, target.dir));
      const root = realpathSync(source);
      if (dir !== root && !dir.startsWith(root + sep)) throw new Error('target.dir leaves the source tree');
    }
    out(`inspecting the fetched source: ${dir}`);
  }
  for (const line of formatReport(inspect(dir))) out(line);
}

async function runSteps(steps: Step[], run: boolean, deps: Deps): Promise<void> {
  for (const [index, step] of steps.entries()) {
    deps.out(`${index + 1}. ${clean(step.description)}`);
    if (step.command) deps.out(`   $ ${clean([step.command.file, ...step.command.args].map(quote).join(' '))}`);
    if (step.manual) deps.out(`   by hand: ${clean(step.manual)}`);
    if (!run) continue;
    if (step.manual && steps.slice(index).some((s) => s.command) && !(await deps.confirm())) {
      throw new Error('stopped at a by-hand step; later commands were not run');
    }
    if (step.command) await deps.run(step.command);
  }
  if (!run && steps.some((step) => step.command)) deps.out('Nothing was run. Add --run to execute the commands above.');
}

export async function main(argv: string[], overrides: Partial<Deps> = {}): Promise<void> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: { browser: { type: 'string' }, run: { type: 'boolean', default: false }, help: { type: 'boolean', short: 'h' } },
  });
  const deps: Deps = {
    out: (line) => console.log(line),
    fetchSource,
    buildTarget,
    getAdapter,
    run: runCommand,
    confirm: askContinue,
    ...overrides,
    catalog: overrides.catalog ?? loadCatalog(),
    paths: overrides.paths ?? makePaths(),
  };
  const { out, paths, catalog } = deps;
  const [command, id, ...extra] = positionals;
  if (values.help || command === undefined) return out(USAGE);
  if (command === 'gui' || command === 'upgrade') {
    if (id !== undefined) throw new Error(`too many arguments\n${USAGE}`);
    if (command === 'gui') return deps.run({ file: process.execPath, args: [fileURLToPath(new URL('./gui/server.ts', import.meta.url))] });
    const failed: string[] = [];
    await upgrade((r) => {
      out(`${r.ok ? 'ok    ' : 'FAILED'} ${r.browser} ${r.id} ${clean(r.message)}`);
      if (!r.ok) failed.push(`${r.browser} ${r.id}`);
    }, paths);
    if (failed.length) throw new Error(`could not upgrade: ${failed.join(', ')}`);
    return;
  }
  if (!['list', 'fetch', 'inspect', 'build', 'install', 'launch', 'remove'].includes(command)) {
    throw new Error(`unknown command: ${command}\n${USAGE}`);
  }
  if (extra.length || (command === 'list' && id !== undefined)) throw new Error(`too many arguments\n${USAGE}`);
  if (values.run && !['install', 'launch', 'remove'].includes(command)) throw new Error(`--run does not apply to ${command}`);

  if (command === 'list') {
    for (const e of catalog.entries) {
      const targets = BROWSERS.filter((b) => e.targets[b]).map((b) => `${b}:${e.targets[b]!.support}`);
      out(`${e.id.padEnd(28)} ${e.solving.padEnd(15)} ${e.license.padEnd(13)} ${targets.join(' ') || 'no automated target'}`);
    }
    return;
  }

  if (id === undefined) throw new Error(`${command} needs an <id>\n${USAGE}`);
  const e = findEntry(catalog, id);
  const browser = values.browser as Browser | undefined;
  if (browser !== undefined && !BROWSERS.includes(browser)) throw new Error(`unknown browser: ${browser} (${BROWSERS.join(', ')})`);

  if (command === 'fetch') return out(await deps.fetchSource(e, paths));
  if (command === 'inspect') return showInspect(e, browser, deps);
  if (browser === undefined) throw new Error(`${command} needs --browser (${BROWSERS.join(', ')})`);
  const adapter = deps.getAdapter(browser);
  // remove must work even for an entry whose targets have since changed.
  if (command === 'remove') {
    await runSteps(adapter.remove(e, paths), values.run, deps);
    if (values.run) forget(browser, e.id, paths);
    return;
  }

  const target = targetOf(e, browser);
  if (target.support !== 'works') out(`support for ${browser} is "${target.support}"${target.support === 'needs-port' ? ': expect it not to work as published' : ''}`);

  if (command === 'build') {
    await deps.fetchSource(e, paths);
    const output = await deps.buildTarget(e, browser, paths);
    out(`built: ${output}`);
    return showInspect(e, browser, deps);
  }

  const output = paths.output(e, browser);
  const manifest = existsSync(output) ? readManifest(output) : null;
  if (!manifest) throw new Error(`not built; run: build ${e.id} --browser ${browser}`);
  if (command === 'install') showInspect(e, browser, deps);
  const blocker = adapter.blocker(manifest);
  if (blocker) throw new Error(`cannot ${command} in ${browser}: ${clean(blocker)}`);
  await runSteps(command === 'install' ? adapter.install(e, paths) : adapter.launch(e, paths), values.run, deps);
}

if (import.meta.main) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`error: ${message.split('\n').map(clean).join('\n')}`);
    process.exitCode = 1;
  });
}

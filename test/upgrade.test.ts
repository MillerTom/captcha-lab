import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, vi } from 'vitest';
import { findEntry, loadCatalog } from '../src/catalog.ts';
import { buildStamp, forget, install, installed, isCurrent, remove, upgrade, type Result } from '../src/engine.ts';

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  const execFile = ((file: string, ...rest: unknown[]) => {
    if (file === '/usr/bin/osacompile') {
      (rest.at(-1) as (error: null, stdout: string, stderr: string) => void)(null, '', '');
      return undefined;
    }
    return (actual.execFile as (...args: unknown[]) => unknown)(file, ...rest);
  }) as typeof actual.execFile;
  return { ...actual, execFile };
});
import { makePaths } from '../src/paths.ts';

function home(record?: object) {
  const dir = mkdtempSync(join(tmpdir(), 'cl-upgrade-'));
  if (record) writeFileSync(join(dir, 'installed.json'), JSON.stringify(record));
  return { paths: makePaths(dir), dir, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test('upgrade with nothing recorded does nothing', async () => {
  const { paths, done } = home();
  const results: Result[] = [];
  await upgrade((r) => results.push(r), paths);
  assert.deepEqual(results, []);
  done();
});

test('upgrade reports a recorded extension that can no longer be installed', async () => {
  const { paths, done } = home({ chrome: { 'no-such-extension': {} } });
  const results: Result[] = [];
  await upgrade((r) => results.push(r), paths);
  assert.equal(results.length, 1);
  assert.equal(results[0]!.ok, false);
  done();
});

test('remove says so when nothing was installed', async () => {
  const { paths, dir, done } = home();
  assert.match((await remove('local-captcha-solver', paths, dir))[0]!, /was not installed/);
  done();
});

test('forget removes one entry and keeps the file private', () => {
  const { paths, dir, done } = home();
  writeFileSync(join(dir, 'installed.json'), JSON.stringify({ chrome: { a: {}, b: {} } }), { mode: 0o600 });
  forget('chrome', 'a', paths);
  assert.deepEqual(installed(paths), { chrome: { b: {} } });
  assert.equal(statSync(join(dir, 'installed.json')).mode & 0o077, 0);
  done();
});

test('a build is current only while its inputs are unchanged', () => {
  const { paths, dir, done } = home();
  const entry = findEntry(loadCatalog(), 'local-captcha-solver');
  assert.equal(isCurrent(entry, 'chrome', {}, paths), false);
  mkdirSync(paths.output(entry, 'chrome'), { recursive: true });
  writeFileSync(join(paths.output(entry, 'chrome'), 'manifest.json'), '{}');
  mkdirSync(join(dir, 'stamps'));
  writeFileSync(join(dir, 'stamps', 'chrome-local-captcha-solver'), buildStamp(entry, 'chrome', {}));
  assert.equal(isCurrent(entry, 'chrome', {}, paths), true);
  assert.equal(isCurrent(entry, 'chrome', { automatic: false }, paths), false);
  assert.equal(isCurrent({ ...entry, commit: '0'.repeat(40) }, 'chrome', {}, paths), false);
  done();
});

test('a second install keeps earlier extensions in the launcher', async () => {
  const { paths, dir, done } = home();
  const chrome = process.env.CAPTCHA_LAB_CHROME;
  process.env.CAPTCHA_LAB_CHROME = process.execPath;
  try {
    const catalog = loadCatalog();
    const first = findEntry(catalog, 'local-captcha-solver');
    const second = findEntry(catalog, 'captcha-solver-ex');
    for (const e of [first, second]) {
      mkdirSync(paths.output(e, 'chrome'), { recursive: true });
      writeFileSync(join(paths.output(e, 'chrome'), 'manifest.json'), '{"manifest_version":3}');
      mkdirSync(join(dir, 'stamps'), { recursive: true });
      writeFileSync(join(dir, 'stamps', `chrome-${e.id}`), buildStamp(e, 'chrome', {}));
    }
    await install({ browsers: ['chrome'], extensions: { [first.id]: {} } }, () => {}, paths, join(dir, 'apps'));
    await install({ browsers: ['chrome'], extensions: { [second.id]: {} } }, () => {}, paths, join(dir, 'apps'));
    const launcher = readFileSync(join(paths.home, 'launchers', 'chrome.sh'), 'utf8');
    assert.ok(launcher.includes(`'${paths.output(first, 'chrome')}'`));
    assert.ok(launcher.includes(`'${paths.output(second, 'chrome')}'`));
  } finally {
    if (chrome === undefined) delete process.env.CAPTCHA_LAB_CHROME;
    else process.env.CAPTCHA_LAB_CHROME = chrome;
    done();
  }
});

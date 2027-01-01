import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'vitest';
import { findEntry, loadCatalog } from '../src/catalog.ts';
import { buildStamp, forget, installed, isCurrent, remove, upgrade, type Result } from '../src/engine.ts';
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

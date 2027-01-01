import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'vitest';
import { forget, installed, upgrade, type Result } from '../src/engine.ts';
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

test('forget removes one entry and keeps the file private', () => {
  const { paths, dir, done } = home();
  writeFileSync(join(dir, 'installed.json'), JSON.stringify({ chrome: { a: {}, b: {} } }), { mode: 0o600 });
  forget('chrome', 'a', paths);
  assert.deepEqual(installed(paths), { chrome: { b: {} } });
  assert.equal(statSync(join(dir, 'installed.json')).mode & 0o077, 0);
  done();
});

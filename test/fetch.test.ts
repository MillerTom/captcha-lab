import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, test } from 'vitest';
import { fetchSource } from '../src/fetch.ts';
import { makePaths } from '../src/paths.ts';
import type { Entry } from '../src/types.ts';

const tmp = mkdtempSync(join(tmpdir(), 'cl-fetch-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const origin = join(tmp, 'origin');
const git = (...args: string[]) =>
  execFileSync('git', ['-C', origin, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { encoding: 'utf8' }).trim();
execFileSync('git', ['init', '--quiet', origin]);
git('config', 'uploadpack.allowAnySHA1InWant', 'true');
const commit = (text: string) => {
  writeFileSync(join(origin, 'file.txt'), text);
  git('add', '.');
  git('commit', '--quiet', '-m', text);
  return git('rev-parse', 'HEAD');
};
const first = commit('one');
commit('two');

const paths = makePaths(join(tmp, 'home'));
const entry = (sha: string): Entry => ({ id: 'x', repo: 'o/n', commit: sha, license: 'none', solving: 'other', targets: {} });

test('fetches the pinned commit, not the latest, and repairs local changes', async () => {
  const dir = await fetchSource(entry(first), paths, { url: origin });
  assert.equal(dir, paths.source(entry(first)));
  assert.equal(readFileSync(join(dir, 'file.txt'), 'utf8'), 'one');

  // Idempotent: a pristine checkout needs no remote at all.
  assert.equal(await fetchSource(entry(first), paths, { url: join(tmp, 'gone') }), dir);

  writeFileSync(join(dir, 'file.txt'), 'tampered');
  writeFileSync(join(dir, 'extra'), 'x');
  await fetchSource(entry(first), paths, { url: origin });
  assert.equal(readFileSync(join(dir, 'file.txt'), 'utf8'), 'one');
  assert.equal(existsSync(join(dir, 'extra')), false);
});

test('leaves nothing behind on failure', async () => {
  const missing = entry('0'.repeat(40));
  await assert.rejects(fetchSource(missing, paths, { url: origin }), /git fetch failed/);
  assert.equal(existsSync(paths.source(missing)), false);
  assert.deepEqual(readdirSync(dirname(paths.source(missing))).filter((n) => n.startsWith('.')), []);
});

test('refuses anything but a full SHA', async () => {
  await assert.rejects(fetchSource(entry('HEAD'), paths, { url: origin }), /full SHA/);
});

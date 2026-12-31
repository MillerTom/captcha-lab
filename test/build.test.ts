import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { lstat, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { buildTarget } from '../src/build.ts';
import type { Runner } from '../src/build.ts';
import { makePaths } from '../src/paths.ts';
import type { Entry, Paths, Target } from '../src/types.ts';

let root: string;
let p: Paths;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'captcha-lab-test-'));
  p = makePaths(join(root, 'home'));
});
afterEach(() => rm(root, { recursive: true, force: true }));

const entry = (target: Partial<Target> = {}): Entry => ({
  id: 'demo', repo: 'o/n', commit: 'a'.repeat(40), license: 'MIT', solving: 'local',
  targets: { chromium: { support: 'works', dir: 'ext', ...target } },
});

async function put(base: string, path: string, content: string): Promise<void> {
  await mkdir(dirname(join(base, path)), { recursive: true });
  await writeFile(join(base, path), content);
}

async function fixture(e = entry()): Promise<string> {
  const source = p.source(e);
  await put(source, 'ext/manifest.json', '{"manifest_version":3}');
  await put(source, 'ext/js/a.js', 'one\n');
  return source;
}

const noRun: Runner = async () => assert.fail('nothing should be run');
const read = (path: string) => readFile(path, 'utf8');

test('copies target.dir without running anything', async () => {
  const e = entry();
  const source = await fixture();
  await put(source, 'outside.txt', 'x');
  await put(source, 'ext/.git/config', 'x');
  const out = await buildTarget(e, 'chromium', p, { run: noRun });
  assert.equal(out, p.output(e, 'chromium'));
  assert.deepEqual((await readdir(out)).sort(), ['js', 'manifest.json']);
  assert.deepEqual(await readdir(join(p.home, 'tmp')), []);
  assert.deepEqual(await readdir(dirname(out)), ['chromium']);
});

test('replaces old output, and keeps it when a rebuild fails', async () => {
  const source = await fixture();
  const out = await buildTarget(entry(), 'chromium', p, { run: noRun });
  await put(out, 'stale.js', 'x');
  await buildTarget(entry(), 'chromium', p, { run: noRun });
  await assert.rejects(lstat(join(out, 'stale.js')));

  await rm(join(source, 'ext/manifest.json'));
  await assert.rejects(buildTarget(entry(), 'chromium', p, { run: noRun }), /no manifest\.json/);
  assert.equal(await read(join(out, 'js/a.js')), 'one\n');
  assert.deepEqual(await readdir(dirname(out)), ['chromium']);
});

test('follows symlinks that stay inside the source', async () => {
  const source = await fixture();
  await put(source, 'shared/lib.js', 'lib');
  await symlink('../shared', join(source, 'ext/shared'));
  const out = await buildTarget(entry(), 'chromium', p, { run: noRun });
  assert.ok((await lstat(join(out, 'shared'))).isDirectory());
  assert.equal(await read(join(out, 'shared/lib.js')), 'lib');
});

test('rejects symlinks that escape, break or cycle', async () => {
  const secret = join(root, 'secret');
  await put(root, 'secret/key', 's');
  const cases: [string, string, RegExp][] = [
    ['ext/file', join(secret, 'key'), /escapes/],
    ['ext/dir', secret, /escapes/],
    ['ext/broken', 'nope', /broken/],
    ['ext/js/loop', '..', /cycle/],
    ['ext/manifest2', '/etc/hosts', /escapes/],
  ];
  const source = await fixture();
  for (const [link, to, expected] of cases) {
    await symlink(to, join(source, link));
    await assert.rejects(buildTarget(entry(), 'chromium', p, { run: noRun }), expected, link);
    await rm(join(source, link));
  }
  await assert.rejects(lstat(p.output(entry(), 'chromium')));
});

test('rejects target.dir traversal, including through a symlink', async () => {
  const source = await fixture();
  await put(root, 'elsewhere/manifest.json', '{}');
  await symlink(join(root, 'elsewhere'), join(source, 'link'));
  for (const [dir, expected] of [['../x', /relative/], ['/etc', /relative/], ['link', /escapes/]] as const) {
    await assert.rejects(buildTarget(entry({ dir }), 'chromium', p, { run: noRun }), expected, dir);
  }
});

test('rejects unsupported browsers and missing source', async () => {
  await assert.rejects(buildTarget(entry(), 'firefox', p, { run: noRun }), /does not support/);
  await assert.rejects(buildTarget(entry(), 'chromium', p, { run: noRun }), /not fetched/);
});

test('applies patches to the copy only, even inside an enclosing git repository', async () => {
  const source = await fixture();
  execFileSync('git', ['init', '-q', root]);
  const patchesDir = join(root, 'patches');
  await put(patchesDir, 'demo.patch', '--- a/ext/js/a.js\n+++ b/ext/js/a.js\n@@ -1 +1 @@\n-one\n+two\n');
  const out = await buildTarget(entry({ patches: ['demo.patch'] }), 'chromium', p, { patchesDir });
  assert.equal(await read(join(out, 'js/a.js')), 'two\n');
  assert.equal(await read(join(source, 'ext/js/a.js')), 'one\n');
  await assert.rejects(buildTarget(entry({ patches: ['../x'] }), 'chromium', p, { run: noRun, patchesDir }), /relative/);
});

const build = { image: 'docker.io/library/node:24', commands: ['npm ci', 'npm run build'] };

test('builds in a locked-down container and copies from the work copy', async () => {
  const source = await fixture();
  const calls: string[][] = [];
  const run: Runner = async (file, args) => {
    assert.match(file, /podman$/);
    calls.push(args);
    const mount = args[args.indexOf('--mount') + 1]!;
    const work = /src=([^,]+),dst=\/work$/.exec(mount)![1]!;
    await put(work, 'dist/manifest.json', '{}');
  };
  const out = await buildTarget(entry({ dir: 'dist', build }), 'chromium', p, { run });
  assert.deepEqual(await readdir(out), ['manifest.json']);
  await assert.rejects(lstat(join(source, 'dist')));

  assert.equal(calls.length, 1);
  const args = calls[0]!;
  for (const flag of ['--rm', '--cap-drop=all', '--security-opt=no-new-privileges', '--http-proxy=false', '--memory=4g']) {
    assert.ok(args.includes(flag), flag);
  }
  assert.equal(args.filter((a) => a === '--mount' || a === '-v' || a.startsWith('--volume')).length, 1);
  assert.deepEqual(args.slice(-3), [build.image, '-c', 'set -eu\nnpm ci\nnpm run build']);
});

test('removes the container and leaves no output when the build fails', async () => {
  await fixture();
  const calls: string[] = [];
  const run: Runner = async (_file, args) => {
    calls.push(args[0]!);
    if (args[0] === 'run') throw new Error('boom');
  };
  await assert.rejects(buildTarget(entry({ build }), 'chromium', p, { run }), /boom/);
  assert.deepEqual(calls, ['run', 'rm']);
  await assert.rejects(lstat(p.output(entry(), 'chromium')));
  assert.deepEqual(await readdir(join(p.home, 'tmp')), []);
});

test('does not let build output point at host files', async () => {
  await fixture();
  const run: Runner = async (_file, args) => {
    const work = /src=([^,]+),/.exec(args[args.indexOf('--mount') + 1]!)![1]!;
    await symlink('/etc/hosts', join(work, 'ext/hosts'));
  };
  await assert.rejects(buildTarget(entry({ build }), 'chromium', p, { run }), /escapes/);
});

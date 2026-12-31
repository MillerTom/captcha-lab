import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getAdapter } from '../src/adapters/index.ts';
import { makePaths } from '../src/paths.ts';
import { BROWSERS, type Entry, type Step } from '../src/types.ts';

const entry: Entry = { id: 'demo-entry', repo: 'o/n', commit: 'a'.repeat(40), license: 'MIT', solving: 'local', targets: {} };
const home = '/tmp/lab home';
const p = makePaths(home);
const commands = (steps: Step[]) => steps.flatMap((s) => (s.command ? [s.command] : []));
const manuals = (steps: Step[]) => steps.flatMap((s) => s.manual ?? []).join('\n');

test('every adapter returns well-formed steps without shells', () => {
  for (const b of BROWSERS) {
    const a = getAdapter(b);
    assert.equal(a.browser, b);
    for (const step of [...a.install(entry, p), ...a.launch(entry, p), ...a.remove(entry, p)]) {
      assert.notEqual(Boolean(step.command), Boolean(step.manual));
      if (step.command) assert.doesNotMatch(step.command.file, /(^|\/)(ba|z)?sh$/);
    }
  }
});

test('remove only deletes paths inside home', () => {
  for (const b of BROWSERS) {
    const removals = commands(getAdapter(b).remove(entry, p));
    assert.equal(removals.length, 2);
    for (const c of removals) {
      assert.equal(c.file, '/bin/rm');
      assert.ok(c.args.at(-1)!.startsWith(`${home}/`), c.args.join(' '));
    }
  }
});

test('remove refuses paths that escape home', () => {
  for (const bad of ['/etc', home, `${home}/../other`, `${home}-sibling/x`]) {
    const evil = { ...p, output: () => bad, profile: () => bad };
    for (const b of BROWSERS) assert.throws(() => getAdapter(b).remove(entry, evil), /Refusing/);
  }
});

test('branded Chrome never uses --load-extension and uses a dedicated profile', () => {
  const a = getAdapter('chrome');
  for (const steps of [a.install(entry, p), a.launch(entry, p)]) {
    for (const c of commands(steps)) {
      assert.ok(!c.args.some((x) => x.startsWith('--load-extension')));
      assert.equal(c.args[c.args.indexOf('--profile') + 1], p.profile(entry, 'chrome'));
      assert.equal(c.args[c.args.indexOf('--extension') + 1], p.output(entry, 'chrome'));
    }
    assert.equal(manuals(steps), '');
  }
});

test('chromium loads the built extension into a dedicated profile', () => {
  const [c] = commands(getAdapter('chromium').launch(entry, p));
  assert.ok(c.args.includes(`--load-extension=${p.output(entry, 'chromium')}`));
  assert.ok(c.args.includes(`--user-data-dir=${p.profile(entry, 'chromium')}`));
  assert.throws(() => getAdapter('chromium').launch(entry, makePaths('/tmp/a,b')), /comma/);
});

test('firefox runs web-ext with a dedicated profile and no config discovery', () => {
  const c = commands(getAdapter('firefox').launch(entry, p)).find((x) => x.file === 'web-ext')!;
  assert.ok(c.args.includes(`--firefox-profile=${p.profile(entry, 'firefox')}`));
  assert.ok(c.args.includes(`--source-dir=${p.output(entry, 'firefox')}`));
  assert.ok(c.args.includes('--no-config-discovery'));
});

test('safari states that it is not isolated and keeps its files under home', () => {
  const a = getAdapter('safari');
  assert.match(manuals(a.install(entry, p)), /not isolated/);
  assert.match(manuals(a.launch(entry, p)), /not isolated/);
  const [pack, build] = commands(a.install(entry, p));
  assert.equal(pack.args[0], 'safari-web-extension-packager');
  assert.ok(pack.args.includes(`${home}/safari/demo-entry`));
  assert.ok(build.args.includes(`${home}/safari/demo-entry/build`));
});

test('blockers', () => {
  const v2 = { manifest_version: 2 };
  const v3 = { manifest_version: 3 };
  const worker = { ...v3, background: { service_worker: 'bg.js' } };
  for (const b of BROWSERS) {
    assert.equal(getAdapter(b).blocker(v3), null);
    assert.ok(getAdapter(b).blocker({}));
  }
  assert.ok(getAdapter('chrome').blocker(v2));
  assert.ok(getAdapter('chromium').blocker(v2));
  assert.equal(getAdapter('firefox').blocker(v2), null);
  assert.equal(getAdapter('safari').blocker(v2), null);
  assert.ok(getAdapter('firefox').blocker(worker));
  assert.equal(getAdapter('firefox').blocker({ ...v3, background: { service_worker: 'bg.js', scripts: ['bg.js'] } }), null);
  assert.equal(getAdapter('chrome').blocker(worker), null);
});

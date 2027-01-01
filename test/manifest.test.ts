import assert from 'node:assert/strict';
import { mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'vitest';
import { blocker, readManifest, readsAllSites } from '../src/manifest.ts';
import { safariCommands } from '../src/safari.ts';
import { makePaths } from '../src/paths.ts';
import type { Entry } from '../src/types.ts';

const folder = () => mkdtempSync(join(tmpdir(), 'cl-manifest-'));

test('reads a manifest with comments and spots access to every site', () => {
  const dir = folder();
  writeFileSync(join(dir, 'manifest.json'), `{ // allowed by Chrome
    "manifest_version": 3, "name": "a // b", "content_scripts": [{ "matches": ["https://*/*"] }] }`);
  const manifest = readManifest(dir);
  assert.equal(manifest.name, 'a // b');
  assert.equal(readsAllSites(manifest), true);
  assert.equal(readsAllSites({ host_permissions: ['https://a.test/*'] }), false);
});

test('refuses a manifest that is a symlink out of the folder', () => {
  const outside = folder();
  writeFileSync(join(outside, 'manifest.json'), '{}');
  const dir = folder();
  symlinkSync(join(outside, 'manifest.json'), join(dir, 'manifest.json'));
  assert.throws(() => readManifest(dir), /leaves the extension folder/);
});

test('blocks builds a browser cannot run', () => {
  const worker = { manifest_version: 3, background: { service_worker: 'bg.js' } };
  assert.equal(blocker('chrome', worker), null);
  assert.ok(blocker('chrome', { manifest_version: 2 }));
  assert.equal(blocker('firefox', { manifest_version: 2 }), null);
  assert.ok(blocker('iztok', worker));
  assert.ok(blocker('safari', {}));
});

test('safari keeps its files under home', () => {
  const [pack, build] = safariCommands({ id: 'demo' } as Entry, makePaths('/tmp/lab'));
  assert.ok(pack![1].includes('/tmp/lab/safari/demo'));
  assert.ok(build![1].includes('/tmp/lab/safari/demo/build'));
});

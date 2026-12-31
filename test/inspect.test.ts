import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, test } from 'vitest';
import { inspect } from '../src/inspect.ts';

const tmp = mkdtempSync(join(tmpdir(), 'cl-inspect-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

function fixture(name: string, manifest?: string): string {
  const dir = join(tmp, name);
  mkdirSync(dir);
  if (manifest !== undefined) writeFileSync(join(dir, 'manifest.json'), manifest);
  return dir;
}

test('reports permissions, hosts, all-sites access and binaries', () => {
  const dir = fixture('mv3', `{
    // Chrome allows comments
    "manifest_version": 3, "name": "n", "version": "1",
    "permissions": ["storage"], "host_permissions": ["https://example.com/*"],
    "optional_host_permissions": ["<all_urls>"],
    "content_scripts": [{"matches": ["https://*/*"]}, {"matches": ["https://*.example.org/*"]}]
  }`);
  mkdirSync(join(dir, 'lib'));
  writeFileSync(join(dir, 'lib', 'a.dat'), Buffer.from([0, 0x61, 0x73, 0x6d, 1]));
  writeFileSync(join(dir, 'lib', 'm.onnx'), 'weights');
  writeFileSync(join(dir, 'lib', 'plain.js'), '1');
  const r = inspect(dir);
  assert.equal(r.manifestVersion, 3);
  assert.deepEqual(r.permissions, ['storage']);
  assert.deepEqual(r.hostPermissions, ['https://example.com/*']);
  assert.deepEqual(r.contentScriptMatches, ['https://*/*', 'https://*.example.org/*']);
  assert.equal(r.allSites.length, 2);
  assert.deepEqual(r.binaries.map((b) => [b.path, b.kind]), [['lib/a.dat', 'wasm'], ['lib/m.onnx', 'onnx']]);
});

test('finds host patterns among Manifest V2 permissions', () => {
  const r = inspect(fixture('mv2', '{"manifest_version":2,"permissions":["tabs","<all_urls>"]}'));
  assert.deepEqual(r.permissions, ['tabs']);
  assert.deepEqual(r.hostPermissions, ['<all_urls>']);
  assert.equal(r.allSites.length, 1);
});

test('does not follow symlinks out of the folder', () => {
  const outside = fixture('outside', '{"manifest_version":3,"name":"secret"}');
  writeFileSync(join(outside, 'x.wasm'), 'x');
  const dir = fixture('links');
  symlinkSync(join(outside, 'manifest.json'), join(dir, 'manifest.json'));
  assert.throws(() => inspect(dir), /leaves the extension folder/);
  rmSync(join(dir, 'manifest.json'));
  symlinkSync(outside, join(dir, 'd'));
  const r = inspect(dir);
  assert.equal(r.hasManifest, false);
  assert.deepEqual(r.binaries, []);
  assert.deepEqual(r.symlinks, ['d']);
});

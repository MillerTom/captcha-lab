import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'vitest';
import { adapt, seedScript } from '../src/adapt.ts';

function extension(manifest: object): string {
  const dir = mkdtempSync(join(tmpdir(), 'adapt-'));
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest));
  return dir;
}
const read = (dir: string) => JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));

test('firefox family gets a background script and an id', () => {
  const dir = extension({ manifest_version: 3, background: { service_worker: 'bg.js' } });
  adapt(dir, 'demo', 'iztok');
  assert.deepEqual(read(dir).background, { scripts: ['bg.js'] });
  assert.equal(read(dir).browser_specific_settings.gecko.id, 'demo@captcha-lab.local');
});

test('firefox drops an unused service worker so options reach the scripts', () => {
  const dir = extension({ manifest_version: 3, background: { service_worker: 'bg.js', scripts: ['bg.js'] } });
  adapt(dir, 'demo', 'firefox', 'local', { key: 'v' });
  assert.deepEqual(read(dir).background, { scripts: ['captcha-lab-seed.js', 'bg.js'] });
});

test('options wrap the service worker and keep it next to the original', () => {
  const dir = extension({ manifest_version: 3, background: { service_worker: 'bg.js' } });
  adapt(dir, 'demo', 'chrome', 'local', { key: 'a</script>' });
  assert.equal(read(dir).background.service_worker, 'captcha-lab-worker.js');
  assert.match(readFileSync(join(dir, 'captcha-lab-worker.js'), 'utf8'), /captcha-lab-seed\.js.*\.\/bg\.js/);
  assert.ok(read(dir).permissions.includes('storage'));
  assert.ok(!readFileSync(join(dir, 'captcha-lab-seed.js'), 'utf8').includes('</script>'));
});

test('the seed writes nested keys once and keeps sibling values', async () => {
  const stored: Record<string, any> = { settings: { keep: 1 } };
  const chrome = { storage: { local: {
    get: async (keys: string | string[]) => Object.fromEntries([keys].flat().filter((k) => k in stored).map((k) => [k, structuredClone(stored[k])])),
    set: async (values: object) => void Object.assign(stored, values),
  } } };
  const run = () => new Function('globalThis', 'setTimeout', seedScript('local', { 'settings.apiKey': 'k' }))({ chrome }, (f: () => void) => f());
  run();
  await new Promise((done) => setImmediate(done));
  assert.deepEqual(stored.settings, { keep: 1, apiKey: 'k' });
  stored.settings.apiKey = 'changed by the user';
  run();
  await new Promise((done) => setImmediate(done));
  assert.equal(stored.settings.apiKey, 'changed by the user');
});

test('grants only the site access that was asked for', () => {
  const dir = extension({ manifest_version: 3, name: 'x', version: '1', host_permissions: ['https://a.test/*'] });
  adapt(dir, 'x', 'chrome', 'none', {}, { grant: ['<all_urls>'] });
  assert.deepEqual(read(dir).host_permissions, ['https://a.test/*', '<all_urls>']);
});

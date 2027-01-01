// Every catalogued extension loads. EXTENSIONS=id,id picks entries (builds included); without it, all
// that need no build. CHECK_OPTIONS=1 also presets test values and reads them back from storage.
// CAPTCHA_LAB_HOME with PREINSTALLED=1 tests what the installer already put there.
import { writeFileSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { browser, expect } from '@wdio/globals';
import { isFirefoxFamily } from '../../src/adapt.ts';
import { buildTarget } from '../../src/build.ts';
import { loadCatalog } from '../../src/catalog.ts';
import { optionsFor, type Field } from '../../src/engine.ts';
import { fetchSource } from '../../src/fetch.ts';
import { makePaths } from '../../src/paths.ts';
import type { Browser } from '../../src/types.ts';
import { browserName } from '../wdio.conf.ts';

// Nightly takes the same builds as Firefox.
const target = (browserName === 'firefox-nightly' ? 'firefox' : browserName) as Browser;
const wanted = process.env.EXTENSIONS?.split(',').filter(Boolean) ?? [];
const paths = makePaths();
const entries = loadCatalog().entries.filter((e) => {
  const t = e.targets[target];
  return t && t.support !== 'unsupported' && (wanted.length ? wanted.includes(e.id) : !t.build);
});

/** A value different from the default, so a pass cannot come from the extension's own defaults. */
function testValue(f: Field): string | number | boolean {
  if (f.type === 'boolean') return f.default !== true;
  if (f.type === 'number') return Number(f.default ?? 0) + 1;
  if (f.type === 'select') return (f.choices!.find((c) => c !== f.default) ?? f.choices![0]) as string;
  return 'captcha-lab-test';
}

describe(`catalog extensions in ${browserName}`, () => {
  const server = createServer((_, res) => res.end('<!doctype html><title>check</title>'));
  before(async () => { await new Promise<void>((done) => server.listen(0, '127.0.0.1', done)); });
  after(() => { server.close(); server.closeAllConnections(); });

  // Each entry is tested alone: extensions left installed interfere with the ones after them.
  let installed: string | undefined;
  afterEach(async () => {
    if (installed && target !== 'safari') await browser.uninstallExtension(installed);
    installed = undefined;
  });

  /** WebdriverIO cannot do this in Safari, so call safaridriver's extension command directly. */
  async function install(dir: string): Promise<string> {
    if (target !== 'safari') return String(await browser.installExtension(dir));
    const { hostname = '127.0.0.1', port } = browser.options;
    const res = await fetch(`http://${hostname}:${port}/session/${browser.sessionId}/webextension`, {
      method: 'POST', body: JSON.stringify({ type: 'path', path: dir }),
    });
    const { value } = (await res.json()) as { value: { extension: string; message?: string } };
    if (!res.ok) throw new Error(value.message);
    return value.extension;
  }

  for (const entry of entries) {
    const all = optionsFor(entry.id);
    // `automatic` is the installer's own switch, not something the extension stores.
    const options = { ...all, fields: all.fields.filter((f) => f.key !== 'automatic') };
    const check = Boolean(process.env.CHECK_OPTIONS) && target !== 'safari' && options.fields.length > 0;
    const values = Object.fromEntries(options.fields.map((f) => [f.key, testValue(f)]));

    it(`${entry.id} loads${check ? ' and keeps preset options' : ''}`, async function () {
      // A first build pulls a container image and dependencies, which can take many minutes.
      if (entry.targets[target]!.build) this.timeout(25 * 60_000);
      let dir = paths.output(entry, target);
      if (!process.env.PREINSTALLED) {
        await fetchSource(entry, paths);
        dir = await buildTarget(entry, target, paths, check ? { area: options.area, values, extra: options } : undefined);
      }
      if (check && !isFirefoxFamily(target)) writeFileSync(join(dir, 'captcha-lab-verify.html'), '<!doctype html><title>verify</title>');
      // Firefox forbids automating extension pages, so a test-only content script reports storage instead.
      if (check && isFirefoxFamily(target)) {
        const file = join(dir, 'manifest.json');
        const manifest = JSON.parse(readFileSync(file, 'utf8'));
        manifest.content_scripts = [...(manifest.content_scripts ?? []), { matches: ['http://127.0.0.1/*'], js: ['captcha-lab-verify.js'] }];
        writeFileSync(file, JSON.stringify(manifest));
        writeFileSync(join(dir, 'captcha-lab-verify.js'), `browser.storage.${options.area}.get(null).then((v) => { document.documentElement.dataset.stored = JSON.stringify(v); });`);
      }

      const id = await install(dir);
      installed = id;
      expect(id).toBeTruthy();
      if (!check) return;

      let stored: Record<string, any> = {};
      const mismatched = () => Object.entries(values).filter(([path, value]) => {
        const [top, ...rest] = path.split('.');
        let at: any = stored[top!];
        if (options.area === 'localStorage') {
          if (!rest.length) return at !== String(value);
          try { at = JSON.parse(at); } catch { return true; }
        }
        for (const key of rest) at = at?.[key];
        return at !== value;
      }).map(([key]) => key);

      // Some extensions open their own page when installed, which can stall navigation in the first tab.
      const { handle } = await browser.createWindow('tab');
      await browser.switchToWindow(handle);
      // The preset is written a few seconds after the first run, so read until it arrives.
      await browser.waitUntil(async () => {
        if (isFirefoxFamily(target)) {
          await browser.url(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
          const text = await browser.$('html').getAttribute('data-stored');
          if (!text) return false;
          stored = JSON.parse(text);
        } else {
          await browser.url(`chrome-extension://${id}/captcha-lab-verify.html`);
          stored = await browser.execute((area) => area === 'localStorage'
            ? Object.fromEntries(Object.entries(localStorage))
            : new Promise<Record<string, unknown>>((done) => (globalThis as any).chrome.storage[area].get(null, done)), options.area);
        }
        return mismatched().length === 0;
      }, { timeout: 45_000, interval: 3000, timeoutMsg: 'preset options never reached storage' })
        .catch((error) => { throw new Error(`${error.message}: ${mismatched().join(', ')}`); });
    });
  }
});

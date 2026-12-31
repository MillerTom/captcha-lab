// Does the local solver actually solve? Serves the solver's own two sample CAPTCHAs from this machine.
// Runs only when EXTENSIONS includes local-captcha-solver.
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { basename, join } from 'node:path';
import { browser, expect } from '@wdio/globals';
import { adapt } from '../../src/adapt.ts';
import { buildTarget } from '../../src/build.ts';
import { findEntry, loadCatalog } from '../../src/catalog.ts';
import { optionsFor } from '../../src/engine.ts';
import { fetchSource } from '../../src/fetch.ts';
import { makePaths } from '../../src/paths.ts';
import type { Browser } from '../../src/types.ts';
import { browserName } from '../wdio.conf.ts';

const ID = 'local-captcha-solver';
const run = process.env.EXTENSIONS?.split(',').includes(ID) && browserName !== 'safari';

(run ? describe : describe.skip)(`local solver in ${browserName}`, () => {
  const paths = makePaths();
  const entry = findEntry(loadCatalog(), ID);
  let source = '';
  const server = createServer((req, res) => {
    const name = basename(new URL(req.url!, 'http://x').pathname);
    const image = name.endsWith('.png');
    try {
      const body = readFileSync(join(source, image ? 'benchmark/fixtures/generated' : 'tests/e2e/fixtures', name));
      res.writeHead(200, { 'content-type': image ? 'image/png' : 'text/html' }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  after(() => { server.close(); server.closeAllConnections(); });

  it('reads both sample images', async function () {
    this.timeout(25 * 60_000); // includes the build
    source = await fetchSource(entry, paths);
    const dir = await buildTarget(entry, (browserName === 'firefox-nightly' ? 'firefox' : browserName) as Browser, paths);
    const file = join(dir, 'manifest.json');
    const manifest = JSON.parse(readFileSync(file, 'utf8'));
    // Test copy only: in normal use the person grants site access, which no script may do.
    manifest.host_permissions = ['<all_urls>'];
    writeFileSync(file, JSON.stringify(manifest));
    const options = optionsFor(ID);
    adapt(dir, ID, (browserName === 'firefox-nightly' ? 'firefox' : browserName) as Browser, options.area, { 'captcha-settings.accessMode': 'all', 'captcha-settings.autoFill': true }, options);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));

    await browser.installExtension(dir);
    await browser.pause(6000); // first-run setup, then the preset settings
    await browser.url(`http://127.0.0.1:${(server.address() as AddressInfo).port}/dynamic.html`);
    // The values the solver's own tests expect.
    await expect(browser.$('#captcha-answer')).toHaveValue('14975', { wait: 45_000 });
    await browser.$('#refresh').click();
    await expect(browser.$('#captcha-answer')).toHaveValue('99067', { wait: 45_000 });
  });
});

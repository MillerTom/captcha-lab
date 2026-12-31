// The browser can load an extension and run its content script on a page.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { browser, expect } from '@wdio/globals';
import { browserName } from '../wdio.conf.ts';

const fixture = fileURLToPath(new URL('../fixture', import.meta.url));

describe(`test extension in ${browserName}`, () => {
  const server = createServer((_, res) => res.end('<!doctype html><title>demo</title><p>demo page'));
  before(async function () {
    // Safari gives automation no way to grant site access, so nothing can run on a page there.
    if (browserName === 'safari') this.skip();
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  });
  after(() => { server.close(); });

  it('runs its content script', async () => {
    await browser.installExtension(fixture);
    await browser.url(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
    await expect(browser.$('html')).toHaveAttribute('data-captcha-lab', 'loaded');
  });
});

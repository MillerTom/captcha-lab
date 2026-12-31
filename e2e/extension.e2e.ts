// Browser tests. E2E_BROWSER = chrome (installed Google Chrome) | chromium (downloaded Chrome for
// Testing) | firefox | safari. E2E_EXTENSION = a built extension folder to install as well.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { remote } from 'webdriverio';

const target = process.env.E2E_BROWSER ?? 'chrome';
const fixture = fileURLToPath(new URL('./fixture', import.meta.url));
const chromeFlags = ['--headless=new', '--enable-unsafe-extension-debugging', '--remote-debugging-pipe'];
const capabilities: Record<string, WebdriverIO.Capabilities> = {
  chrome: {
    browserName: 'chrome',
    'goog:chromeOptions': { binary: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args: chromeFlags },
  },
  chromium: { browserName: 'chrome', browserVersion: 'stable', 'goog:chromeOptions': { args: chromeFlags } },
  firefox: { browserName: 'firefox', 'moz:firefoxOptions': { args: ['-headless'] } },
};
const skip = target === 'safari'
  ? 'Safari has no WebDriver BiDi, so WebdriverIO cannot install extensions there; use the adapter script and check by hand'
  : false;

describe(`extension loading in ${target}`, { skip }, () => {
  let browser: WebdriverIO.Browser;
  const server = createServer((_, res) => res.end('<!doctype html><title>demo</title><p>demo page'));
  let url = '';

  before(async () => {
    assert.ok(capabilities[target], `unknown E2E_BROWSER: ${target}`);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    browser = await remote({ logLevel: 'error', capabilities: capabilities[target]! });
  });
  after(async () => {
    await browser?.deleteSession();
    server.close();
  });

  test('fixture extension acts on the demo page', async () => {
    await browser.installExtension(fixture);
    await browser.url(url);
    await browser.waitUntil(async () => (await browser.$('html').getAttribute('data-captcha-lab')) === 'loaded', {
      timeout: 10_000, timeoutMsg: 'content script never ran',
    });
  });

  test('the chosen extension installs', { skip: !process.env.E2E_EXTENSION }, async () => {
    assert.ok(await browser.installExtension(process.env.E2E_EXTENSION!));
    await browser.url(url);
  });
});

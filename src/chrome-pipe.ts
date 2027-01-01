// Starts branded Chrome and loads unpacked extensions with Puppeteer over the DevTools pipe,
// since Chrome 137+ ignores --load-extension.
// The pipe must stay open, so this runs until Chrome is closed.
import { parseArgs } from 'node:util';
import puppeteer from 'puppeteer-core';

const CHROME = process.env.CAPTCHA_LAB_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const { values } = parseArgs({ options: { extension: { type: 'string', multiple: true }, profile: { type: 'string' }, check: { type: 'boolean', default: false } } });
if (!values.extension?.length || !values.profile) throw new Error('usage: chrome-pipe.ts --extension <dir> --profile <dir> [--check]');

// Chromium and Chrome for Testing would otherwise ask for the login Keychain. The mock one means
// anything saved in this lab profile is not really encrypted. Google Chrome keeps using the real one.
const keychain = /Chromium|for Testing|chrome-linux/.test(CHROME) ? ['--use-mock-keychain', '--password-store=basic'] : [];
try {
  // Only the listed flags, and no attaching to pages: this is a browser for a person, not a test run.
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    pipe: true,
    ignoreDefaultArgs: true,
    defaultViewport: null,
    waitForInitialPage: false,
    targetFilter: (target) => target.type() !== 'page',
    protocolTimeout: 60_000,
    args: [
      ...keychain,
      `--user-data-dir=${values.profile}`, '--remote-debugging-pipe', '--enable-unsafe-extension-debugging',
      '--no-first-run', '--no-default-browser-check', ...(values.check ? ['--headless=new'] : []), 'about:blank',
    ],
  });
  const loaded: string[] = [];
  for (const dir of values.extension) {
    const { id } = await browser.installExtension(dir);
    console.log(`Loaded extension ${id}.`);
    loaded.push(id);
  }
  if (values.check) {
    // An id alone does not prove an extension runs, so report whether its background started.
    await new Promise((done) => setTimeout(done, 3000));
    for (const id of loaded) {
      const running = browser.targets().some((t) => t.url().startsWith(`chrome-extension://${id}/`) && /worker|background/.test(t.type()));
      console.log(`Background: ${running ? 'running' : 'not seen'}.`);
    }
    await browser.close();
  } else {
    console.log('Chrome stays open until you quit it.');
    await new Promise((done) => browser.once('disconnected', done));
  }
} catch (error) {
  console.error(`error: Chrome did not load the extensions. Is this profile already open? ${(error as Error).message}`);
  process.exit(1);
}

// Starts branded Chrome and loads an unpacked extension over the DevTools pipe
// (CDP Extensions.loadUnpacked), since Chrome 137+ ignores --load-extension.
// The pipe must stay open, so this runs until Chrome is closed.
import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';

const CHROME = process.env.CAPTCHA_LAB_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const { values } = parseArgs({ options: { extension: { type: 'string', multiple: true }, profile: { type: 'string' }, check: { type: 'boolean', default: false } } });
if (!values.extension?.length || !values.profile) throw new Error('usage: chrome-pipe.ts --extension <dir> --profile <dir> [--check]');

// Chromium and Chrome for Testing would otherwise ask for the login Keychain. The mock one means
// anything saved in this lab profile is not really encrypted. Google Chrome keeps using the real one.
const keychain = /Chromium|for Testing|chrome-linux/.test(CHROME) ? ['--use-mock-keychain', '--password-store=basic'] : [];
const chrome = spawn(CHROME, [
  ...keychain,
  `--user-data-dir=${values.profile}`, '--remote-debugging-pipe', '--enable-unsafe-extension-debugging',
  '--no-first-run', '--no-default-browser-check', ...(values.check ? ['--headless=new'] : []), 'about:blank',
], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });

function fail(message: string): void {
  console.error(`error: ${message}`);
  process.exitCode = 1;
  chrome.kill();
}

const send = (id: number, method: string, params: object) =>
  (chrome.stdio[3] as NodeJS.WritableStream).write(`${JSON.stringify({ id, method, params })}\0`);
// Request 1..n loads the extensions; request 0 asks which background pages came up.
const wanted = values.extension;
const loaded: string[] = [];
const load = (n: number) => send(n + 1, 'Extensions.loadUnpacked', { path: wanted[n] });
const timer = setTimeout(() => fail('Chrome did not answer. Is this profile already open?'), 60_000);
let buffer = '';
const incoming = chrome.stdio[4] as NodeJS.ReadableStream;
incoming.setEncoding('utf8');
incoming.on('data', (chunk: string) => {
  const parts = (buffer + chunk).split('\0');
  buffer = parts.pop()!;
  for (const part of parts) {
    const message = JSON.parse(part);
    if (message.id === 0) {
      // An id alone does not prove an extension runs, so report whether its background started.
      for (const id of loaded) {
        const running = message.result.targetInfos.some(
          (t: { type: string; url: string }) => t.url.startsWith(`chrome-extension://${id}/`) && /worker|background/.test(t.type),
        );
        console.log(`Background: ${running ? 'running' : 'not seen'}.`);
      }
      chrome.kill();
    }
    if (!(message.id >= 1)) continue;
    if (message.error) return fail(`Chrome refused the extension: ${JSON.stringify(message.error.message)}`);
    console.log(`Loaded extension ${message.result.id}.`);
    loaded.push(message.result.id);
    if (loaded.length < wanted.length) { load(loaded.length); continue; }
    clearTimeout(timer);
    if (values.check) setTimeout(() => send(0, 'Target.getTargets', {}), 3000);
    else console.log('Chrome stays open until you quit it.');
  }
});
chrome.on('error', (error) => fail(error.message));
chrome.on('exit', () => {
  clearTimeout(timer);
  process.exit(process.exitCode ?? 0);
});
load(0);

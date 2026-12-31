// Starts branded Chrome and loads an unpacked extension over the DevTools pipe
// (CDP Extensions.loadUnpacked), since Chrome 137+ ignores --load-extension.
// The pipe must stay open, so this runs until Chrome is closed.
import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';

const CHROME = process.env.CAPTCHA_LAB_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const { values } = parseArgs({ options: { extension: { type: 'string' }, profile: { type: 'string' }, check: { type: 'boolean', default: false } } });
if (!values.extension || !values.profile) throw new Error('usage: chrome-pipe.ts --extension <dir> --profile <dir> [--check]');

const chrome = spawn(CHROME, [
  `--user-data-dir=${values.profile}`, '--remote-debugging-pipe', '--enable-unsafe-extension-debugging',
  '--no-first-run', '--no-default-browser-check', ...(values.check ? ['--headless=new'] : []), 'about:blank',
], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });

function fail(message: string): void {
  console.error(`error: ${message}`);
  process.exitCode = 1;
  chrome.kill();
}

const timer = setTimeout(() => fail('Chrome did not answer. Is this profile already open?'), 30_000);
let buffer = '';
const incoming = chrome.stdio[4] as NodeJS.ReadableStream;
incoming.setEncoding('utf8');
incoming.on('data', (chunk: string) => {
  const parts = (buffer + chunk).split('\0');
  buffer = parts.pop()!;
  for (const part of parts) {
    const message = JSON.parse(part);
    if (message.id !== 1) continue;
    clearTimeout(timer);
    if (message.error) return fail(`Chrome refused the extension: ${JSON.stringify(message.error.message)}`);
    console.log(`Loaded extension ${message.result.id}.`);
    if (values.check) chrome.kill();
    else console.log('Chrome stays open until you quit it.');
  }
});
chrome.on('error', (error) => fail(error.message));
chrome.on('exit', () => {
  clearTimeout(timer);
  process.exit(process.exitCode ?? 0);
});
(chrome.stdio[3] as NodeJS.WritableStream).write(
  `${JSON.stringify({ id: 1, method: 'Extensions.loadUnpacked', params: { path: values.extension } })}\0`,
);

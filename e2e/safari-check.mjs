// Checks in your real Safari that the test extension acts on a page. Needs the "captcha-lab fixture"
// extension ticked, allowed on 127.0.0.1, and Safari's "Allow JavaScript from Apple Events".
// It opens one window of its own and closes only that window.
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { promisify } from 'node:util';

const osa = async (script) => (await promisify(execFile)('/usr/bin/osascript', ['-e', script], { timeout: 30_000 })).stdout.trim();
const server = createServer((_, res) => res.end('<!doctype html><title>captcha-lab check</title><p>demo page'));
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const url = `http://127.0.0.1:${server.address().port}/`;
let ok = false;
try {
  await osa(`tell application "Safari" to make new document with properties {URL:"${url}"}`);
  const page = `(first document whose URL is "${url}")`;
  for (let i = 0; i < 20 && !ok; i++) {
    await new Promise((done) => setTimeout(done, 500));
    ok = (await osa(`tell application "Safari" to do JavaScript "document.documentElement.dataset.captchaLab || ''" in ${page}`)) === 'loaded';
  }
  await osa(`tell application "Safari" to close (every window whose name is "captcha-lab check")`);
} finally {
  server.close();
  server.closeAllConnections();
}
console.log(ok ? 'PASS: the extension ran on the page in Safari.'
  : 'FAIL: the extension did not run. Tick "captcha-lab fixture" in Safari > Settings > Extensions and allow it on 127.0.0.1.');
process.exitCode = ok ? 0 : 1;

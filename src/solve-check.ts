// Does the local solver actually solve? Loads a built copy of local-captcha-solver into a browser
// (Safari excluded: automation cannot grant it site access) and serves the solver's own sample CAPTCHA page from this Mac. No other site is used.
//   node src/solve-check.ts --browser=iztok <folder built for that browser> <fetched source folder>
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';
import { adapt } from './adapt.ts';
import { binaryFor } from './browsers.ts';
import { optionsFor } from './engine.ts';
import type { Browser } from './types.ts';

const { values, positionals: [built, source] } = parseArgs({ allowPositionals: true, options: { browser: { type: 'string', default: 'iztok' } } });
const browser = values.browser as Browser;
const binary = binaryFor(browser);
if (!built || !source || !binary || browser === 'safari') throw new Error('usage: solve-check.ts --browser=chrome|chromium|firefox|iztok <built dir> <source dir>');
const firefoxFamily = browser === 'firefox' || browser === 'iztok';
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

const work = mkdtempSync(join(tmpdir(), 'cl-solve-'));
const extension = join(work, 'extension');
cpSync(built, extension, { recursive: true });
const file = join(extension, 'manifest.json');
const manifest = JSON.parse(readFileSync(file, 'utf8'));
manifest.content_scripts = (manifest.content_scripts ?? []).filter((c: { js: string[] }) => !c.js.includes('captcha-lab-verify.js'));
// Test copy only: the person grants site access in normal use, which no script may do.
manifest.host_permissions = ['<all_urls>'];
writeFileSync(file, JSON.stringify(manifest));
const options = optionsFor('local-captcha-solver');
adapt(extension, 'local-captcha-solver', browser, options.area, { 'captcha-settings.accessMode': 'all', 'captcha-settings.autoFill': true }, options);

const server = createServer((req, res) => {
  const name = basename(new URL(req.url!, 'http://x').pathname);
  const image = name.endsWith('.png');
  try {
    const body = readFileSync(join(source, image ? 'benchmark/fixtures/generated' : 'tests/e2e/fixtures', name));
    res.writeHead(200, { 'content-type': image ? 'image/png' : 'text/html' }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));

const profile = mkdtempSync(join(work, 'profile-'));
const child = firefoxFamily
  ? spawn(binary, ['--headless', '--no-remote', '--profile', profile, '--remote-debugging-port', '0'], { stdio: ['ignore', 'pipe', 'pipe'] })
  : spawn(binary, [`--user-data-dir=${profile}`, '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', '--headless=new', '--no-first-run', '--use-mock-keychain', '--password-store=basic', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
const kill = setTimeout(() => child.kill('SIGKILL'), 200_000);
// The sample images read 14975 and 99067, the values the solver's own tests expect.
const wanted = ['14975', '99067'];
const answers: string[] = [];
try {
  let next = 0;
  const waiting = new Map<number, (m: any) => void>();
  const receive = (text: string) => { const m = JSON.parse(text); waiting.get(m.id)?.(m); };
  let write: (text: string) => void;
  if (firefoxFamily) {
    const address = await new Promise<string>((done, error) => {
      child.on('exit', () => error(new Error('browser exited')));
      for (const stream of [child.stdout!, child.stderr!]) stream.on('data', (d) => { const m = /listening on (ws:\/\/\S+)/.exec(String(d)); if (m) done(m[1]!); });
    });
    const socket = new WebSocket(`${address}/session`);
    await new Promise((done, error) => { socket.onopen = done; socket.onerror = error; });
    socket.onmessage = (e) => receive(String(e.data));
    write = (t) => socket.send(t);
  } else {
    let buffer = '';
    (child.stdio[4] as NodeJS.ReadableStream).on('data', (d) => {
      const parts = (buffer + d).split('\0'); buffer = parts.pop()!; parts.forEach(receive);
    });
    write = (t) => (child.stdio[3] as NodeJS.WritableStream).write(`${t}\0`);
  }
  const send = (method: string, params: object, sessionId?: string) => new Promise<any>((done, error) => {
    waiting.set(++next, (m) => (m.error ? error(new Error(`${method}: ${m.message ?? m.error.message}`)) : done(m.result)));
    write(JSON.stringify({ id: next, method, params, sessionId }));
  });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/dynamic.html`;
  let run: (expression: string) => Promise<string>;
  if (firefoxFamily) {
    await send('session.new', { capabilities: {} });
    await send('webExtension.install', { extensionData: { type: 'path', path: extension } });
    await sleep(6000); // first-run setup, then the preset settings
    const { context } = await send('browsingContext.create', { type: 'tab' });
    await send('browsingContext.navigate', { context, url, wait: 'complete' });
    run = async (expression) => (await send('script.evaluate', { expression, target: { context }, awaitPromise: true })).result.value;
  } else {
    await send('Extensions.loadUnpacked', { path: extension });
    await sleep(6000);
    const { targetId } = await send('Target.createTarget', { url });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    run = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true }, sessionId)).result.value;
  }
  for (const want of wanted) {
    let answer = '';
    for (let i = 0; i < 45 && answer !== want; i++) {
      await sleep(1000);
      answer = await run("document.querySelector('#captcha-answer')?.value ?? ''");
    }
    answers.push(answer);
    // Swaps in the second image; the extension has to notice and solve it by itself.
    await run("document.querySelector('#refresh').click(); ''");
  }
} finally {
  clearTimeout(kill);
  child.kill();
  server.close();
  server.closeAllConnections();
}
await sleep(1500);
rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
const passed = wanted.every((want, i) => answers[i] === want);
console.log(`${passed ? 'PASS' : 'FAIL'}: ${browser} expected ${wanted.join(' then ')}, the field held "${answers.join('" then "')}".`);
process.exitCode = passed ? 0 : 1;

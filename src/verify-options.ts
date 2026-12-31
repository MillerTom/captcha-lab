// Builds each extension that has presettable options with test values, loads it in a real browser, and
// reads its storage back from one of its own pages. Proves the values arrive, not that anything solves.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { binaryFor } from './browsers.ts';
import { buildTarget } from './build.ts';
import { loadCatalog } from './catalog.ts';
import { optionsFor, type Field } from './engine.ts';
import { fetchSource } from './fetch.ts';
import { makePaths } from './paths.ts';
import type { Browser } from './types.ts';

const flag = process.argv.find((a) => a.startsWith('--browser='));
const browser = (flag?.slice('--browser='.length) ?? 'chrome') as Browser;
const firefoxFamily = browser === 'firefox' || browser === 'iztok';
const binary = binaryFor(browser);
if (!binary || browser === 'safari') throw new Error(`cannot verify ${browser}`);
const only = process.argv.slice(2).filter((a) => a !== flag);
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** A value different from the default, so a pass cannot come from the extension's own defaults. */
function testValue(f: Field): string | number | boolean {
  if (f.type === 'boolean') return f.default !== true;
  if (f.type === 'number') return Number(f.default ?? 0) + 1;
  if (f.type === 'select') return (f.choices!.find((c) => c !== f.default) ?? f.choices![0]) as string;
  return 'captcha-lab-test';
}

async function readStorage(dir: string, area: string, profile: string): Promise<Record<string, any>> {
  if (!firefoxFamily) writeFileSync(join(dir, 'captcha-lab-verify.html'), '<!doctype html><title>verify</title>');
  const expression = area === 'localStorage'
    ? 'JSON.stringify(Object.fromEntries(Object.entries(localStorage)))'
    : `new Promise((done) => chrome.storage.${area}.get(null, (v) => done(JSON.stringify(v))))`;
  const chromeFamily = !firefoxFamily;
  const child = chromeFamily
    ? spawn(binary!, [`--user-data-dir=${profile}`, '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', '--headless=new', '--no-first-run', '--use-mock-keychain', '--password-store=basic', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] })
    : spawn(binary!, ['--headless', '--no-remote', '--profile', profile, '--remote-debugging-port', '0'], { stdio: ['ignore', 'pipe', 'pipe'] });
  const kill = setTimeout(() => child.kill('SIGKILL'), 60_000);
  try {
    let next = 0;
    const waiting = new Map<number, (m: any) => void>();
    const receive = (text: string) => { const m = JSON.parse(text); waiting.get(m.id)?.(m); };
    let write: (text: string) => void;
    if (chromeFamily) {
      let buffer = '';
      (child.stdio[4] as NodeJS.ReadableStream).on('data', (d) => {
        const parts = (buffer + d).split('\0'); buffer = parts.pop()!; parts.forEach(receive);
      });
      write = (t) => (child.stdio[3] as NodeJS.WritableStream).write(`${t}\0`);
    } else {
      const address = await new Promise<string>((done, error) => {
        child.on('exit', () => error(new Error('browser exited')));
        for (const stream of [child.stdout!, child.stderr!]) stream.on('data', (d) => { const m = /listening on (ws:\/\/\S+)/.exec(String(d)); if (m) done(m[1]!); });
      });
      const socket = new WebSocket(`${address}/session`);
      await new Promise((done, error) => { socket.onopen = done; socket.onerror = error; });
      socket.onmessage = (e) => receive(String(e.data));
      write = (t) => socket.send(t);
    }
    const send = (method: string, params: object, sessionId?: string) => new Promise<any>((done, error) => {
      waiting.set(++next, (m) => (m.error ? error(new Error(`${method}: ${m.message ?? m.error.message}`)) : done(m.result)));
      child.once('exit', () => error(new Error('browser exited')));
      write(JSON.stringify({ id: next, method, params, sessionId }));
    });

    if (chromeFamily) {
      const { id: extensionId } = await send('Extensions.loadUnpacked', { path: dir });
      await sleep(5000); // the extension's first-run code, then the preset
      const { targetId } = await send('Target.createTarget', { url: `chrome-extension://${extensionId}/captcha-lab-verify.html` });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      await sleep(2500);
      const { result } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
      return JSON.parse(result.value);
    }
    await send('session.new', { capabilities: {} });
    // Firefox forbids automating extension pages, so a test-only content script reports the storage instead.
    const manifestFile = join(dir, 'manifest.json');
    const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
    manifest.content_scripts = [...(manifest.content_scripts ?? []), { matches: ['http://127.0.0.1/*'], js: ['captcha-lab-verify.js'] }];
    writeFileSync(manifestFile, JSON.stringify(manifest));
    writeFileSync(join(dir, 'captcha-lab-verify.js'), `browser.storage.${area}.get(null).then((v) => { document.documentElement.dataset.stored = JSON.stringify(v); });`);
    await send('webExtension.install', { extensionData: { type: 'path', path: dir } });
    await sleep(5000);
    const { context } = await send('browsingContext.create', { type: 'tab' });
    const server = createServer((_, res) => res.end('<!doctype html><title>verify</title>'));
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    let result: { value?: string };
    try {
      await send('browsingContext.navigate', { context, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, wait: 'complete' });
      await sleep(2500);
      ({ result } = await send('script.evaluate', { expression: 'document.documentElement.dataset.stored', target: { context }, awaitPromise: true }));
    } finally {
      server.close();
      server.closeAllConnections();
    }
    if (!result.value) throw new Error('the extension reported no storage');
    return JSON.parse(result.value);
  } finally {
    clearTimeout(kill);
    child.kill();
  }
}

const paths = makePaths();
let failures = 0;
for (const entry of loadCatalog().entries) {
  const options = optionsFor(entry.id);
  const target = entry.targets[browser];
  if (!options.fields.length || !target || target.support === 'unsupported' || (only.length && !only.includes(entry.id))) continue;
  const values = Object.fromEntries(options.fields.map((f) => [f.key, testValue(f)]));
  const profile = mkdtempSync(join(tmpdir(), 'cl-verify-'));
  let line: string;
  try {
    const prebuilt = process.env.CAPTCHA_LAB_PREBUILT;
    if (!prebuilt) await fetchSource(entry, paths);
    // A prebuilt folder must come from a run of this script, which builds in the same test values.
    const dir = prebuilt ? join(prebuilt, entry.id) : await buildTarget(entry, browser, paths, { area: options.area, values, extra: options });
    const stored = await readStorage(dir, options.area, profile);
    const wrong = Object.entries(values).filter(([path, value]) => {
      const [top, ...rest] = path.split('.');
      let at: any = stored[top!];
      if (options.area === 'localStorage') {
        if (!rest.length) return at !== String(value);
        try { at = JSON.parse(at); } catch { return true; }
      }
      for (const key of rest) at = at?.[key];
      return at !== value;
    });
    line = wrong.length ? `FAIL ${wrong.length}/${options.fields.length} not stored: ${wrong.map(([k]) => k).join(', ')}` : `ok ${options.fields.length} option(s) stored`;
    if (wrong.length) failures++;
  } catch (error) {
    failures++;
    line = `FAIL ${(error as Error).message.split('\n')[0]!.slice(0, 150)}`;
  } finally {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  console.log(`${entry.id.padEnd(28)} ${line}`);
}
process.exitCode = failures ? 1 : 0;

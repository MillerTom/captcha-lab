// Starts Firefox or a Firefox-based browser (Iztok) with its own profile and loads extensions as
// temporary add-ons over WebDriver BiDi. They last until that browser is closed.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    binary: { type: 'string' },
    extension: { type: 'string', multiple: true },
    profile: { type: 'string' },
    url: { type: 'string' },
    check: { type: 'boolean', default: false },
  },
});
if (!values.binary || !values.extension?.length || !values.profile) {
  throw new Error('usage: bidi.ts --binary <path> --extension <dir>... --profile <dir> [--url u] [--check]');
}

const profile = resolve(values.profile);
mkdirSync(profile, { recursive: true });
// Internal ids derived from the add-on id, so its storage and pages are stable between launches.
const uuids: Record<string, string> = {};
const ids = values.extension.map((dir) => {
  const id: string = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')).browser_specific_settings.gecko.id;
  const h = createHash('sha256').update(id).digest('hex');
  uuids[id] = `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
  return id;
});
const prefs: Record<string, unknown> = {
  'extensions.webextensions.keepStorageOnUninstall': true,
  'extensions.webextensions.keepUuidOnUninstall': true,
  'extensions.webextensions.uuids': JSON.stringify(uuids),
  'browser.shell.checkDefaultBrowser': false,
};
writeFileSync(join(profile, 'user.js'), Object.entries(prefs).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});\n`).join(''));

const browser = spawn(values.binary, [
  '--no-remote', '--profile', profile, '--remote-debugging-port', '0', ...(values.check ? ['--headless'] : []),
], { stdio: ['ignore', 'pipe', 'pipe'] });
function fail(message: string): void {
  console.error(`error: ${message}`);
  process.exitCode = 1;
  browser.kill();
}
browser.on('error', (error) => fail(error.message));
browser.on('exit', () => process.exit(process.exitCode ?? 0));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => browser.kill());

const timer = setTimeout(() => fail('the browser did not answer. Is this profile already open?'), 60_000);
const address = await new Promise<string>((done) => {
  const look = (data: Buffer) => {
    const match = /WebDriver BiDi listening on (ws:\/\/\S+)/.exec(String(data));
    if (match) done(match[1]!);
  };
  browser.stdout.on('data', look);
  browser.stderr.on('data', look);
});
const socket = new WebSocket(`${address}/session`);
await new Promise((done, error) => { socket.onopen = done; socket.onerror = error; });
let next = 0;
const waiting = new Map<number, (message: any) => void>();
socket.onmessage = (event) => {
  const message = JSON.parse(String(event.data));
  const reply = waiting.get(Number(message.id));
  if (typeof reply === 'function') reply(message);
};
const send = (method: string, params: object) =>
  new Promise<any>((done, error) => {
    waiting.set(++next, (m) => (m.type === 'error' ? error(new Error(`${method}: ${m.message}`)) : done(m.result)));
    socket.send(JSON.stringify({ id: next, method, params }));
  });

try {
  await send('session.new', { capabilities: {} });
  for (const dir of values.extension) {
    const result = await send('webExtension.install', { extensionData: { type: 'path', path: resolve(dir) } });
    console.log(`Loaded extension ${result.extension}.`);
  }
  clearTimeout(timer);
  if (values.url) {
    const { contexts } = await send('browsingContext.getTree', {});
    await send('browsingContext.navigate', { context: contexts[0].context, url: values.url, wait: 'complete' });
  }
  if (values.check) browser.kill();
  else console.log(`The browser stays open until you quit it (${ids.length} extension(s)).`);
} catch (error) {
  fail((error as Error).message);
}

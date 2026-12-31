// Loads extensions into Safari 26+ through safaridriver, with no clicks. They live only in the
// automation window, so this is for testing, not for installing into someone's everyday Safari.
// Run `safaridriver --enable` once first (CI runners allow it through sudo without a password).
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { buildTarget } from './build.ts';
import { loadCatalog } from './catalog.ts';
import { fetchSource } from './fetch.ts';
import { makePaths } from './paths.ts';

const PORT = 4723;
const base = `http://127.0.0.1:${PORT}`;
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
async function call(method: string, path: string, body?: object): Promise<any> {
  const res = await fetch(base + path, { method, body: body && JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
  const { value } = (await res.json()) as { value: any };
  if (!res.ok) throw new Error(`${path}: ${value?.error}: ${value?.message}`);
  return value;
}

const driver = spawn('/usr/bin/safaridriver', ['--port', String(PORT)], { stdio: 'inherit' });
const server = createServer((_, res) => res.end('<!doctype html><title>demo</title><p>demo page'));
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const page = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
let failures = 0;
try {
  await sleep(3000);
  const { sessionId, capabilities } = await call('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'safari' } } });
  console.log(`Safari ${capabilities.browserVersion}`);
  const session = `/session/${sessionId}`;
  const load = (path: string) => call('POST', `${session}/webextension`, { type: 'path', path });
  const unload = (id: string) => call('DELETE', `${session}/webextension/${encodeURIComponent(id)}`).catch(() => {});

  // First the harmless test extension: it must run on a page, not merely load.
  try {
    const fixture = await load(fileURLToPath(new URL('../e2e/fixture', import.meta.url)));
    await call('POST', `${session}/url`, { url: page });
    let ran = '';
    for (let i = 0; i < 20 && ran !== 'loaded'; i++) {
      await sleep(500);
      ran = await call('POST', `${session}/execute/sync`, { script: "return document.documentElement.dataset.captchaLab || ''", args: [] });
    }
    console.log(`fixture                      ${ran === 'loaded' ? 'ran on the page' : 'loaded, but did not run on the page'}`);
    if (ran !== 'loaded') failures++;
    await unload(fixture.extension);
  } catch (error) {
    failures++;
    console.log(`fixture                      FAIL ${(error as Error).message}`);
  }

  const paths = makePaths();
  for (const entry of loadCatalog().entries) {
    const target = entry.targets.safari;
    if (!target || target.support === 'unsupported' || target.build) continue;
    try {
      await fetchSource(entry, paths);
      const result = await load(await buildTarget(entry, 'safari', paths));
      console.log(`${entry.id.padEnd(28)} loads`);
      await unload(result.extension);
    } catch (error) {
      failures++;
      console.log(`${entry.id.padEnd(28)} FAIL ${(error as Error).message.split('\n')[0]!.slice(0, 160)}`);
    }
  }
  await call('DELETE', session);
} finally {
  server.close();
  server.closeAllConnections();
  driver.kill();
}
process.exitCode = failures ? 1 : 0;

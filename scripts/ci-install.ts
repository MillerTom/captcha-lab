// End-to-end check of a packaged release on a Mac: start the graphical installer, install through its
// API, then start each browser with what was installed. Run from the unzipped release folder.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { binaryFor, NAMES } from '../src/browsers.ts';
import { findEntry, loadCatalog } from '../src/catalog.ts';
import { makePaths } from '../src/paths.ts';
import type { Browser } from '../src/types.ts';

const browsers: Browser[] = ['chrome', 'firefox'];
// Both need no build and are openly licensed.
const ids = ['captcha-solver-ex', 'capguru'];
for (const b of browsers) assert.ok(binaryFor(b), `${NAMES[b]} is not on this machine`);

const server = spawn(process.execPath, ['src/gui/server.ts', '--no-open'], { stdio: ['ignore', 'pipe', 'inherit'] });
try {
  const url = await new Promise<string>((done, fail) => {
    server.stdout.on('data', (d) => { const m = /http:\/\/\S+/.exec(String(d)); if (m) done(m[0]); });
    server.on('exit', (code) => fail(new Error(`installer exited ${code}`)));
  });
  const [base, token] = url.split('#') as [string, string];
  const headers = { 'x-token': token };
  assert.equal((await fetch(base)).status, 200);
  assert.equal((await fetch(`${base}api/state`, { headers })).status, 200);
  const res = await fetch(`${base}api/install`, {
    method: 'POST', headers, body: JSON.stringify({ browsers, extensions: Object.fromEntries(ids.map((id) => [id, {}])) }),
  });
  const results = (await res.text()).trim().split('\n').map((line) => JSON.parse(line));
  console.log(results);
  assert.ok(results.every((r) => r.ok), 'an install step failed');
  assert.equal(results.length, browsers.length * (ids.length + 1));
} finally {
  server.kill();
}

const paths = makePaths();
for (const b of browsers) {
  assert.ok(existsSync(join(homedir(), 'Applications', 'CAPTCHA Lab', `${NAMES[b]} with CAPTCHA Lab.app`)), `no launcher for ${b}`);
  const extensions = ids.flatMap((id) => ['--extension', paths.output(findEntry(loadCatalog(), id), b)]);
  const loader = b === 'chrome' ? ['src/chrome-pipe.ts'] : ['src/bidi.ts', '--binary', binaryFor(b)!];
  execFileSync(process.execPath, [...loader, '--check', ...extensions, '--profile', join(paths.home, 'ci-check', b)], {
    stdio: 'inherit', timeout: 180_000, env: { ...process.env, CAPTCHA_LAB_CHROME: binaryFor('chrome')! },
  });
  console.log(`${NAMES[b]}: started with ${ids.length} installed extensions`);
}

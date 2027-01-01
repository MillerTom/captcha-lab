// Does an extension installed by this project run on a page in real Safari? CI only: see grant.py.
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, cpSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { getAdapter } from '../../src/adapters/index.ts';
import { makePaths } from '../../src/paths.ts';
import type { Entry } from '../../src/types.ts';

const hosted = process.env.GITHUB_ACTIONS === 'true' && process.env.RUNNER_ENVIRONMENT === 'github-hosted';
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const run = (file: string, args: string[]) => execFileSync(file, args, { encoding: 'utf8', timeout: 8 * 60_000, maxBuffer: 64 * 1024 * 1024 });
const osascript = (script: string) => run('/usr/bin/osascript', ['-e', script]).trim();

/**
 * Safari's password sheet asks for the account password. GitHub's Macs log in automatically, and macOS
 * keeps that password in /etc/kcpassword, obscured with a fixed, publicly known XOR key. It stays in
 * memory: never printed, never on a command line.
 */
function runnerPassword(): string {
  const key = [125, 137, 82, 35, 210, 188, 221, 234, 163, 185, 31];
  const stored = execFileSync('/usr/bin/sudo', ['/bin/cat', '/etc/kcpassword']);
  return Buffer.from(stored.map((byte, i) => byte ^ key[i % key.length]!)).toString('utf8').split('\0')[0]!;
}
let password = '';

/** Runs the product's own "Allow unsigned extensions" script, answering the password sheet. */
async function allowUnsigned(): Promise<void> {
  const child = spawn('/usr/bin/osascript', [here('../../scripts/safari-allow-unsigned.applescript')], { stdio: 'inherit' });
  const done = new Promise<number | null>((resolve) => child.on('close', resolve));
  let code: number | null | undefined;
  void done.then((c) => { code = c; });
  for (let i = 0; i < 90 && code === undefined; i++) {
    await sleep(2000);
    try {
      execFileSync('/usr/bin/osascript', ['-e', `tell application "System Events" to tell process "Safari"
        if exists sheet 1 of window 1 then
          keystroke (system attribute "CI_PASSWORD")
          keystroke return
        end if
      end tell`], { env: { ...process.env, CI_PASSWORD: password }, timeout: 20_000 });
    } catch { /* the window changes while it is being read */ }
  }
  if (code === undefined) child.kill();
  expect(code, 'could not turn on "Allow unsigned extensions"').toBe(0);
}

const quitSafari = async () => {
  osascript('tell application "Safari" to quit');
  for (let i = 0; i < 30; i++) {
    try { run('/usr/bin/pgrep', ['-x', 'Safari']); } catch { return; }
    await sleep(1000);
  }
  run('/usr/bin/killall', ['Safari']);
};

test.skip(!hosted, 'only on a disposable GitHub-hosted Mac');

// biome-ignore lint/correctness/noEmptyPattern: Playwright requires a destructuring pattern to pass testInfo.
test('the installed test extension runs on a local page', async ({}, info) => {
  let ran = false;
  const server = createServer((req, res) => {
    if (req.url === '/ran') ran = true;
    res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' }).end('<!doctype html><title>demo</title><p>demo page');
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  try {
    password = runnerPassword();
    expect(password.length, 'no auto-login password on this runner').toBeGreaterThan(0);

    const paths = makePaths(mkdtempSync(join(tmpdir(), 'cl-safari-')));
    const entry = { id: 'fixture' } as Entry;
    const built = paths.output(entry, 'safari');
    rmSync(built, { recursive: true, force: true });
    cpSync(here('../fixture'), built, { recursive: true });
    // The content script reports back, so the test can see that it ran.
    appendFileSync(join(built, 'content.js'), "new Image().src = '/ran';\n");
    // Package, build and register with the same steps the product uses.
    for (const step of getAdapter('safari').install(entry, paths)) {
      if (!step.command || step.command.file.endsWith('osascript')) continue;
      run(step.command.file, step.command.args);
    }

    run('/usr/bin/open', ['-a', 'Safari']);
    await sleep(5000);
    await allowUnsigned();
    await sleep(5000);
    await quitSafari();
    console.log(run('/usr/bin/python3', [here('grant.py')]));

    run('/usr/bin/open', ['-a', 'Safari']);
    await sleep(5000);
    await allowUnsigned(); // the setting resets every time Safari quits
    await sleep(5000);
    for (let i = 0; i < 20 && !ran; i++) {
      run('/usr/bin/open', ['-a', 'Safari', `${url}?try=${i}`]);
      await sleep(4000);
    }
    expect(ran, 'the content script never ran').toBe(true);
  } finally {
    const shot = info.outputPath('screen.png');
    try { run('/usr/sbin/screencapture', ['-x', shot]); await info.attach('screen', { path: shot, contentType: 'image/png' }); } catch { /* no display */ }
    server.close();
    server.closeAllConnections();
  }
});

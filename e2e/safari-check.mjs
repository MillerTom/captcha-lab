// Checks in your real Safari that the test extension acts on a page and receives a preset option.
// First run once with --build, which packages the test extension for Safari. Then it needs the "captcha-lab fixture"
// extension ticked, allowed on 127.0.0.1, and Safari's "Allow JavaScript from Apple Events".
// It opens one window of its own and closes only that window.
import { execFile, execFileSync } from 'node:child_process';
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { adapt } from '../src/adapt.ts';

const work = join(homedir(), '.captcha-lab', 'safari', 'fixture');

if (process.argv.includes('--build')) {
  const copy = join(work, 'extension');
  rmSync(copy, { recursive: true, force: true });
  cpSync(new URL('./fixture', import.meta.url).pathname, copy, { recursive: true });
  // The same preset path the installer uses, plus a reader that reports what arrived.
  adapt(copy, 'fixture', 'safari', 'local', { probe: 'preset-ok' });
  const file = join(copy, 'manifest.json');
  const manifest = JSON.parse(readFileSync(file, 'utf8'));
  manifest.content_scripts[0].js.push('report.js');
  writeFileSync(file, JSON.stringify(manifest));
  writeFileSync(join(copy, 'report.js'), "const read = async () => { const { probe } = await (globalThis.browser ?? globalThis.chrome).storage.local.get('probe'); if (probe) document.documentElement.dataset.probe = probe; else setTimeout(read, 500); }; read();");
  const name = 'captcha-lab-fixture';
  const run = (args) => execFileSync('/usr/bin/xcrun', args, { stdio: 'pipe', maxBuffer: 1 << 26 });
  run(['safari-web-extension-packager', copy, '--project-location', work, '--app-name', name, '--bundle-identifier', `local.captcha-lab.${name}`, '--swift', '--macos-only', '--copy-resources', '--no-open', '--no-prompt', '--force']);
  run(['xcodebuild', '-project', join(work, name, `${name}.xcodeproj`), '-scheme', name, '-configuration', 'Debug', '-derivedDataPath', join(work, 'build'), 'CODE_SIGN_STYLE=Manual', 'CODE_SIGN_IDENTITY=-', 'DEVELOPMENT_TEAM=', 'build']);
  execFileSync('/usr/bin/open', [join(work, 'build', 'Build', 'Products', 'Debug', `${name}.app`)]);
  console.log('Built. Tick "captcha-lab fixture" in Safari, allow it on 127.0.0.1, then run without --build.');
  process.exit(0);
}

const osa = async (script) => (await promisify(execFile)('/usr/bin/osascript', ['-e', script], { timeout: 30_000 })).stdout.trim();
const server = createServer((_, res) => res.end('<!doctype html><title>captcha-lab check</title><p>demo page'));
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const url = `http://127.0.0.1:${server.address().port}/`;
let ok = false;
let preset = '';
try {
  await osa(`tell application "Safari" to make new document with properties {URL:"${url}"}`);
  const page = `(first document whose URL is "${url}")`;
  for (let i = 0; i < 20 && !ok; i++) {
    await new Promise((done) => setTimeout(done, 500));
    ok = (await osa(`tell application "Safari" to do JavaScript "document.documentElement.dataset.captchaLab || ''" in ${page}`)) === 'loaded';
  }
  for (let i = 0; ok && i < 20 && !preset; i++) {
    await new Promise((done) => setTimeout(done, 500));
    preset = await osa(`tell application "Safari" to do JavaScript "document.documentElement.dataset.probe || ''" in ${page}`);
  }
  await osa(`tell application "Safari" to close (every window whose name is "captcha-lab check")`);
} finally {
  server.close();
  server.closeAllConnections();
}
console.log(ok ? 'PASS: the extension ran on the page in Safari.'
  : 'FAIL: the extension did not run. Tick "captcha-lab fixture" in Safari > Settings > Extensions and allow it on 127.0.0.1.');
if (ok) console.log(preset === 'preset-ok' ? 'PASS: the preset option reached its storage.' : 'FAIL: the preset option did not arrive.');
process.exitCode = ok && preset === 'preset-ok' ? 0 : 1;

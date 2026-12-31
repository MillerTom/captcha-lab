// Loads every no-build Chrome target (or the ids given as arguments, builds included) into headless Chrome with a throwaway profile and records
// whether it loads and its background starts. This does not show that anything solves a CAPTCHA.
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { binaryFor } from './browsers.ts';
import { buildTarget } from './build.ts';
import { loadCatalog } from './catalog.ts';
import { fetchSource } from './fetch.ts';
import { makePaths } from './paths.ts';
import type { Browser } from './types.ts';

const run = promisify(execFile);
const PIPE = fileURLToPath(new URL('./chrome-pipe.ts', import.meta.url));
const paths = makePaths();
const results: { id: string; commit: string; result: string }[] = [];

// --browser=chrome (default), chromium, firefox or iztok.
const flag = process.argv.find((a) => a.startsWith('--browser='));
const browser = (flag?.slice('--browser='.length) ?? 'chrome') as Browser;
const binary = binaryFor(browser);
if (!binary || browser === 'safari') throw new Error(`${browser} cannot be smoke tested here`);
const firefoxFamily = browser === 'firefox' || browser === 'iztok';
const BIDI = fileURLToPath(new URL('./bidi.ts', import.meta.url));
const ids = process.argv.slice(2).filter((a) => a !== flag);
let failures = 0;

for (const entry of loadCatalog().entries) {
  const target = entry.targets[browser];
  if (!target || target.support === 'unsupported' || (ids.length ? !ids.includes(entry.id) : target.build)) continue;
  const profile = mkdtempSync(join(tmpdir(), 'cl-smoke-'));
  let result: string;
  try {
    // CAPTCHA_LAB_PREBUILT holds <id>/ folders built elsewhere, e.g. downloaded from CI.
    const prebuilt = process.env.CAPTCHA_LAB_PREBUILT;
    if (!prebuilt) await fetchSource(entry, paths);
    const extension = prebuilt ? join(prebuilt, entry.id) : await buildTarget(entry, browser, paths);
    const manifest = JSON.parse(readFileSync(join(extension, 'manifest.json'), 'utf8'));
    const { stdout } = await run(process.execPath,
      [...(firefoxFamily ? [BIDI, '--binary', binary] : [PIPE]), '--check', '--extension', extension, '--profile', profile],
      { timeout: 90_000, env: { ...process.env, CAPTCHA_LAB_CHROME: binary } });
    const hasBackground = Boolean(manifest.background);
    result = firefoxFamily ? 'loads' : stdout.includes('Background: running') ? 'loads, background running'
      : hasBackground ? 'loads, background not seen' : 'loads, has no background';
  } catch (error) {
    const detail = (error as { stderr?: string }).stderr || (error as Error).message;
    failures++;
    console.error(detail.trim().split('\n').slice(-25).join('\n').replace(/[^\P{Cc}\n]/gu, '?').replace(/^::/gm, ' ::'));
    result = `failed: ${detail.trim().split('\n')[0]!.replace(/\p{Cc}/gu, '?').slice(0, 160)}`;
  } finally {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  results.push({ id: entry.id, commit: entry.commit, result });
  console.log(`${entry.id.padEnd(28)} ${result}`);
}

mkdirSync(paths.home, { recursive: true });
writeFileSync(join(paths.home, `smoke-${browser}.json`), `${JSON.stringify(results, null, 2)}\n`);
// An id that has no usable target for this browser is skipped, not failed.
const expected = loadCatalog().entries.filter((e) => ids.includes(e.id) && e.targets[browser] && e.targets[browser]!.support !== 'unsupported').length;
if (ids.length && (failures || results.length !== expected)) process.exitCode = 1;

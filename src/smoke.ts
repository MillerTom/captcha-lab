// Loads every no-build Chrome target (or the ids given as arguments, builds included) into headless Chrome with a throwaway profile and records
// whether it loads and its background starts. This does not show that anything solves a CAPTCHA.
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { buildTarget } from './build.ts';
import { loadCatalog } from './catalog.ts';
import { fetchSource } from './fetch.ts';
import { makePaths } from './paths.ts';

const run = promisify(execFile);
const PIPE = fileURLToPath(new URL('./chrome-pipe.ts', import.meta.url));
const paths = makePaths();
const results: { id: string; commit: string; result: string }[] = [];

const ids = process.argv.slice(2);
let failures = 0;

for (const entry of loadCatalog().entries) {
  const target = entry.targets.chrome;
  if (!target || target.support === 'unsupported' || (ids.length ? !ids.includes(entry.id) : target.build)) continue;
  const profile = mkdtempSync(join(tmpdir(), 'cl-smoke-'));
  let result: string;
  try {
    await fetchSource(entry, paths);
    const extension = await buildTarget(entry, 'chrome', paths);
    const manifest = JSON.parse(readFileSync(join(extension, 'manifest.json'), 'utf8'));
    const { stdout } = await run(process.execPath, [PIPE, '--check', '--extension', extension, '--profile', profile], { timeout: 60_000 });
    const hasBackground = Boolean(manifest.background);
    result = stdout.includes('Background: running') ? 'loads, background running'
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

writeFileSync(join(paths.home, 'smoke.json'), `${JSON.stringify(results, null, 2)}\n`);
if (ids.length && (failures || results.length !== ids.length)) process.exitCode = 1;

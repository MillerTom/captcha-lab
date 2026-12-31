import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, test } from 'vitest';
import { main, type Deps } from '../src/cli.ts';
import { makePaths } from '../src/paths.ts';
import type { Adapter, Catalog, Command, Step } from '../src/types.ts';

const tmp = mkdtempSync(join(tmpdir(), 'cl-cli-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
const paths = makePaths(tmp);
const catalog: Catalog = {
  version: 1,
  entries: [{
    id: 'demo', repo: 'o/n', commit: 'a'.repeat(40), license: 'MIT', solving: 'local',
    targets: { chromium: { support: 'untested', dir: '.' }, firefox: { support: 'unsupported', dir: '.' } },
  }],
};
const steps: Step[] = [{ description: 'do', command: { file: '/bin/x', args: ['a b'] } }, { description: 'then', manual: 'click it' }];
const adapter: Adapter = { browser: 'chromium', blocker: () => null, install: () => steps, launch: () => steps, remove: () => steps };

async function cli(args: string[], extra: Partial<Deps> = {}) {
  const lines: string[] = [];
  const ran: Command[] = [];
  await main(args, {
    catalog, paths, out: (l) => lines.push(l), getAdapter: () => adapter, run: async (c) => void ran.push(c),
    fetchSource: async () => { throw new Error('no network in tests'); },
    ...extra,
  });
  return { text: lines.join('\n'), ran };
}

test('list shows entries', async () => {
  assert.match((await cli(['list'])).text, /demo .*chromium:untested/);
});

test('install needs a build first', async () => {
  await assert.rejects(cli(['install', 'demo', '--browser', 'chromium']), /not built/);
});

test('install shows the report first and runs only with --run', async () => {
  const output = paths.output(catalog.entries[0]!, 'chromium');
  mkdirSync(output, { recursive: true });
  writeFileSync(join(output, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'evil\u001b[2J', host_permissions: ['<all_urls>'] }));

  const dry = await cli(['install', 'demo', '--browser', 'chromium']);
  assert.deepEqual(dry.ran, []);
  assert.ok(dry.text.indexOf('ALL-SITES ACCESS') < dry.text.indexOf('1. do'));
  assert.match(dry.text, /\$ \/bin\/x 'a b'/);
  assert.match(dry.text, /by hand: click it/);
  assert.ok(!dry.text.includes('\u001b'));

  const real = await cli(['install', 'demo', '--browser', 'chromium', '--run']);
  assert.deepEqual(real.ran, [steps[0]!.command]);
  assert.match(real.text, /by hand: click it/);
});

test('a blocker stops install before any step', async () => {
  const blocked = { getAdapter: () => ({ ...adapter, blocker: () => 'nope' }) };
  await assert.rejects(cli(['install', 'demo', '--browser', 'chromium', '--run'], blocked), /nope/);
});

test('rejects bad input', async () => {
  await assert.rejects(cli(['install', 'demo', '--browser', 'firefox']), /does not support/);
  await assert.rejects(cli(['install', 'demo', '--browser', 'opera']), /unknown browser/);
  await assert.rejects(cli(['fetch', 'nope']), /unknown id/);
  await assert.rejects(cli(['frobnicate']), /unknown command/);
});

test('--run waits at a by-hand step before later commands', async () => {
  const command = { file: '/bin/rm', args: ['x'] };
  const getAdapter = () => ({ ...adapter, remove: (): Step[] => [{ description: 'quit', manual: 'quit the browser' }, { description: 'delete', command }] });
  const args = ['remove', 'demo', '--browser', 'chromium', '--run'];
  const ran: Command[] = [];
  const run = async (c: Command) => void ran.push(c);
  await assert.rejects(cli(args, { getAdapter, run, confirm: async () => false }), /later commands were not run/);
  assert.deepEqual(ran, []);
  await cli(args, { getAdapter, run, confirm: async () => true });
  assert.deepEqual(ran, [command]);
});

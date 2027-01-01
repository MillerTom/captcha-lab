#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadCatalog } from './catalog.ts';
import { remove, upgrade } from './engine.ts';
import { BROWSERS } from './types.ts';

const USAGE = `usage: captcha-lab <command>
  list           show the catalog
  gui            open the graphical installer
  upgrade        bring what the installer set up to this version
  remove <id>    remove an installed extension from every browser`;

/** Strings from third-party files must not be able to drive the terminal or forge lines. */
export const clean = (value: string) => value.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, '?');

export async function main(argv: string[], out: (line: string) => void = console.log): Promise<void> {
  const [command, id, ...extra] = argv;
  if (command === undefined || command === '--help' || command === '-h') return out(USAGE);
  if (extra.length || (command !== 'remove' && id !== undefined)) throw new Error(`too many arguments\n${USAGE}`);

  if (command === 'list') {
    for (const e of loadCatalog().entries) {
      const targets = BROWSERS.filter((b) => e.targets[b]).map((b) => `${b}:${e.targets[b]!.support}`);
      out(`${e.id.padEnd(28)} ${e.solving.padEnd(15)} ${e.license.padEnd(13)} ${targets.join(' ') || 'no automated target'}`);
    }
  } else if (command === 'gui') {
    spawn(process.execPath, [fileURLToPath(new URL('./gui/server.ts', import.meta.url))], { stdio: 'inherit' });
  } else if (command === 'upgrade') {
    const failed: string[] = [];
    await upgrade((r) => {
      out(`${r.ok ? 'ok    ' : 'FAILED'} ${r.browser} ${r.id} ${clean(r.message)}`);
      if (!r.ok) failed.push(`${r.browser} ${r.id}`);
    });
    if (failed.length) throw new Error(`could not upgrade: ${failed.join(', ')}`);
  } else if (command === 'remove') {
    if (id === undefined) throw new Error(`remove needs an <id>\n${USAGE}`);
    for (const line of await remove(id)) out(line);
  } else {
    throw new Error(`unknown command: ${command}\n${USAGE}`);
  }
}

if (import.meta.main) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`error: ${message.split('\n').map(clean).join('\n')}`);
    process.exitCode = 1;
  });
}

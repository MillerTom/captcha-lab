import assert from 'node:assert/strict';
import { test } from 'vitest';
import { main } from '../src/cli.ts';

test('lists the catalog', async () => {
  const lines: string[] = [];
  await main(['list'], (line) => lines.push(line));
  assert.ok(lines.some((line) => line.startsWith('local-captcha-solver')));
});

test('rejects bad input', async () => {
  await assert.rejects(main(['frobnicate']), /unknown command/);
  await assert.rejects(main(['list', 'extra']), /too many arguments/);
  await assert.rejects(main(['remove']), /needs an <id>/);
});

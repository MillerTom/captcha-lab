import assert from 'node:assert/strict';
import { request } from 'node:http';
import { afterAll, test } from 'vitest';
import { checkValues } from '../src/engine.ts';
import { start } from '../src/gui/server.ts';

const seen: unknown[] = [];
const { server, url, token } = await start(undefined, async (r, progress) => { seen.push(r); progress({ browser: 'chrome', id: 'x', ok: true, message: 'Built.' }); });
const base = url.split('#')[0]!;
afterAll(() => server.close());

test('the API needs the token and the local Host header', async () => {
  assert.equal((await fetch(`${base}api/state`)).status, 403);
  assert.equal((await fetch(`${base}api/state`, { headers: { 'x-token': 'x'.repeat(token.length) } })).status, 403);
  const status = await new Promise((done) => request(base, { headers: { host: 'evil.example' } }, (res) => done(res.statusCode)).end());
  assert.equal(status, 403);
  assert.equal((await fetch(base)).status, 200);
});

test('install streams one line per result', async () => {
  const res = await fetch(`${base}api/install`, { method: 'POST', headers: { 'x-token': token }, body: '{"browsers":["chrome"],"extensions":{}}' });
  assert.equal(JSON.parse((await res.text()).trim()).message, 'Built.');
  assert.equal(seen.length, 1);
});

test('option values from the page are checked against the schema', () => {
  const options = { area: 'local' as const, fields: [{ key: 'on', type: 'boolean' as const, label: 'On', default: false }] };
  assert.deepEqual(checkValues(options, { on: true }), { on: true });
  assert.throws(() => checkValues(options, { on: 'true' }), /wrong value/);
  assert.throws(() => checkValues(options, { other: 1 }), /unknown option/);
});

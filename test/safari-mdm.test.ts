import assert from 'node:assert/strict';
import { test } from 'node:test';
import { declaration } from '../src/safari-mdm.ts';

test('the declaration names each extension with its team and only the given domains', () => {
  const d = declaration('ABCDE12345', ['descaptcha'], ['example.com']);
  assert.deepEqual(d.Payload.ManagedExtensions['local.captcha-lab.descaptcha.Extension (ABCDE12345)'], {
    State: 'AlwaysOn', PrivateBrowsing: 'AlwaysOff', AllowedDomains: ['example.com'],
  });
  assert.throws(() => declaration('short', ['descaptcha'], ['example.com']), /Team ID/);
  assert.throws(() => declaration('ABCDE12345', ['descaptcha'], []), /domain/);
  assert.throws(() => declaration('ABCDE12345', ['nope'], ['example.com']), /unknown id/);
});

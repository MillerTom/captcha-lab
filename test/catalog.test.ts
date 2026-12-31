import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findEntry, loadCatalog, validate } from '../src/catalog.ts';

const entry = () => ({
  id: 'a-1', repo: 'owner/name', commit: 'a'.repeat(40), license: 'MIT', solving: 'local',
  targets: { chromium: { support: 'untested', dir: '.', build: { image: 'node:24', commands: ['npm ci'] }, patches: ['a.patch'] } },
});
const catalog = (...entries: unknown[]) => ({ version: 1, entries });
const withTarget = (change: object) => {
  const e = entry();
  Object.assign(e.targets.chromium, change);
  return catalog(e);
};

test('the shipped catalog is valid and claims nothing works', () => {
  const c = loadCatalog();
  assert.ok(c.entries.length > 0);
  for (const e of c.entries) for (const t of Object.values(e.targets)) assert.notEqual(t.support, 'works', e.id);
  for (const id of ['buster', 'local-captcha-solver', 'deathbycaptcha-chrome']) assert.ok(findEntry(c, id).targets.chromium);
});

test('accepts a good entry and one with no targets', () => {
  assert.equal(validate(catalog(entry(), { ...entry(), id: 'b', targets: {} })).entries.length, 2);
});

test('rejects bad entries', () => {
  const bad: [string, unknown][] = [
    ['duplicate id', catalog(entry(), entry())],
    ['id', catalog({ ...entry(), id: '../x' })],
    ['short sha', catalog({ ...entry(), commit: 'abc123' })],
    ['ref name', catalog({ ...entry(), commit: 'main' })],
    ['url repo', catalog({ ...entry(), repo: 'https://example.com/x' })],
    ['dot repo', catalog({ ...entry(), repo: 'owner/..' })],
    ['option repo', catalog({ ...entry(), repo: '-o/name' })],
    ['solving', catalog({ ...entry(), solving: 'magic' })],
    ['browser', catalog({ ...entry(), targets: { opera: { support: 'untested', dir: '.' } } })],
    ['dir traversal', withTarget({ dir: 'a/../../b' })],
    ['absolute dir', withTarget({ dir: '/etc' })],
    ['patch traversal', withTarget({ patches: ['../x.patch'] })],
    ['absolute patch', withTarget({ patches: ['/x.patch'] })],
    ['option image', withTarget({ build: { image: '--privileged', commands: ['x'] } })],
    ['no commands', withTarget({ build: { image: 'node', commands: [] } })],
    ['support', withTarget({ support: 'yes' })],
    ['version', { version: 2, entries: [] }],
  ];
  for (const [name, data] of bad) assert.throws(() => validate(data), /catalog:/, name);
});

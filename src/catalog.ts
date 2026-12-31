// Loads and validates catalog.json. Everything in it ends up in paths, git arguments or container commands.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BROWSERS, type Catalog, type Entry } from './types.ts';

export const CATALOG_PATH = fileURLToPath(new URL('../catalog.json', import.meta.url));

const SUPPORT = ['works', 'untested', 'needs-port', 'unsupported'];
const SOLVING = ['local', 'paid-api', 'speech-service', 'other'];

function fail(where: string, why: string): never {
  throw new Error(`catalog: ${where}: ${why}`);
}

function object(value: unknown, where: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(where, 'must be an object');
  return value as Record<string, unknown>;
}

function string(value: unknown, where: string): string {
  if (typeof value !== 'string' || value === '' || value.includes('\0')) fail(where, 'must be a non-empty string');
  return value;
}

function relativePath(value: unknown, where: string): void {
  const path = string(value, where);
  if (/^([\\/]|[A-Za-z]:)/.test(path) || path.split(/[\\/]/).includes('..')) {
    fail(where, `must be a relative path without "..": ${JSON.stringify(path)}`);
  }
}

function target(value: unknown, where: string): void {
  const t = object(value, where);
  if (!SUPPORT.includes(t.support as string)) fail(where, 'invalid support');
  relativePath(t.dir, `${where}.dir`);
  if (t.build !== undefined) {
    const build = object(t.build, `${where}.build`);
    if (string(build.image, `${where}.build.image`).startsWith('-')) fail(where, 'image may not start with "-"');
    if (!Array.isArray(build.commands) || build.commands.length === 0) fail(where, 'build.commands must be a non-empty list');
    for (const command of build.commands) string(command, `${where}.build.commands`);
  }
  if (t.patches !== undefined) {
    if (!Array.isArray(t.patches)) fail(where, 'patches must be a list');
    for (const patch of t.patches) relativePath(patch, `${where}.patches`);
  }
}

export function validate(data: unknown): Catalog {
  const root = object(data, 'root');
  if (root.version !== 1) fail('root', 'version must be 1');
  if (!Array.isArray(root.entries)) fail('root', 'entries must be a list');
  const ids = new Set<string>();
  for (const [index, raw] of root.entries.entries()) {
    const e = object(raw, `entries[${index}]`);
    const id = string(e.id, `entries[${index}].id`);
    if (!/^[a-z0-9-]+$/.test(id)) fail(id, 'id must match [a-z0-9-]+');
    if (ids.has(id)) fail(id, 'duplicate id');
    ids.add(id);
    const repo = string(e.repo, `${id}.repo`);
    const match = /^[A-Za-z0-9][A-Za-z0-9-]*\/([A-Za-z0-9._-]+)$/.exec(repo);
    if (!match || match[1] === '.' || match[1] === '..') fail(id, 'repo must be "owner/name"');
    if (!/^[0-9a-f]{40}$/.test(string(e.commit, `${id}.commit`))) fail(id, 'commit must be a full 40-hex SHA');
    string(e.license, `${id}.license`);
    if (!SOLVING.includes(e.solving as string)) fail(id, 'invalid solving');
    if (e.notes !== undefined) string(e.notes, `${id}.notes`);
    for (const [browser, value] of Object.entries(object(e.targets, `${id}.targets`))) {
      if (!(BROWSERS as readonly string[]).includes(browser)) fail(id, `unknown browser ${JSON.stringify(browser)}`);
      target(value, `${id}.targets.${browser}`);
    }
    // Iztok is a Firefox build, so it takes the Firefox target unless the catalog says otherwise.
    const targets = e.targets as Record<string, unknown>;
    if (targets.firefox && !targets.iztok) targets.iztok = targets.firefox;
  }
  return root as unknown as Catalog;
}

export function loadCatalog(path = CATALOG_PATH): Catalog {
  return validate(JSON.parse(readFileSync(path, 'utf8')));
}

export function findEntry(catalog: Catalog, id: string): Entry {
  const entry = catalog.entries.find((e) => e.id === id);
  if (!entry) throw new Error(`unknown id: ${JSON.stringify(id)} (see "list")`);
  return entry;
}

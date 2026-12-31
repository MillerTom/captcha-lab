// Static report on an untrusted extension folder. Reads files; runs nothing and follows no symlink out of it.
import { closeSync, lstatSync, openSync, readdirSync, readFileSync, readSync, realpathSync, fstatSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

export interface Binary { path: string; kind: string; size: number }

export interface Report {
  /** False if there is no manifest.json at the top of dir; the manifest fields are then empty. */
  hasManifest: boolean;
  name: string | null;
  version: string | null;
  manifestVersion: number | null;
  permissions: string[];
  optionalPermissions: string[];
  hostPermissions: string[];
  optionalHostPermissions: string[];
  contentScriptMatches: string[];
  /** Why the extension can reach every site, one line per source. Empty if it cannot. */
  allSites: string[];
  binaries: Binary[];
  symlinks: string[];
  /** True if the file walk stopped early, so binaries and symlinks may be incomplete. */
  truncated: boolean;
}

const MAX_MANIFEST = 1024 * 1024;
const MAX_ENTRIES = 50_000;
const BINARY_EXTENSIONS = /\.(wasm|onnx|ort|tflite|traineddata|so|dylib|dll|exe|node|bin|jar|class|pyc|zip|crx|xpi)$/i;
const MAGIC: [string, number[]][] = [
  ['wasm', [0x00, 0x61, 0x73, 0x6d]],
  ['elf', [0x7f, 0x45, 0x4c, 0x46]],
  ['mach-o', [0xcf, 0xfa, 0xed, 0xfe]],
  ['mach-o', [0xce, 0xfa, 0xed, 0xfe]],
  ['mach-o', [0xca, 0xfe, 0xba, 0xbe]],
  ['windows-executable', [0x4d, 0x5a]],
  ['zip', [0x50, 0x4b, 0x03, 0x04]],
];

const isAllSites = (pattern: string) => pattern === '<all_urls>' || /^(\*|https?):\/\/\*\/\*?/.test(pattern);
const isHostPattern = (value: string) => value === '<all_urls>' || value.includes('://');
const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v) => typeof v === 'string') : []);
const unique = (values: string[]) => [...new Set(values)];

/** Chrome accepts // and block comments in manifest.json, so drop them outside strings. */
function stripComments(text: string): string {
  return text.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_match, quoted) => quoted ?? '');
}

export function readManifest(dir: string): Record<string, unknown> | null {
  const root = realpathSync(dir);
  const path = join(root, 'manifest.json');
  if (!lstatSync(path, { throwIfNoEntry: false })) return null;
  const real = realpathSync(path);
  if (!real.startsWith(root + sep)) throw new Error('manifest.json is a symlink that leaves the extension folder');
  // Checked and read through one handle, so the file cannot be swapped in between.
  const fd = openSync(real, 'r');
  let text: string;
  try {
    const info = fstatSync(fd);
    if (!info.isFile()) throw new Error('manifest.json is not a regular file');
    if (info.size > MAX_MANIFEST) throw new Error('manifest.json is implausibly large');
    text = readFileSync(fd, 'utf8');
  } finally {
    closeSync(fd);
  }
  const parsed: unknown = JSON.parse(stripComments(text.replace(/^\uFEFF/, '')));
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('manifest.json is not an object');
  return parsed as Record<string, unknown>;
}

function binaryKind(path: string): string | null {
  const head = Buffer.alloc(4);
  const fd = openSync(path, 'r');
  let length: number;
  try {
    length = readSync(fd, head, 0, 4, 0);
  } finally {
    closeSync(fd);
  }
  const magic = MAGIC.find(([, bytes]) => length >= bytes.length && bytes.every((byte, i) => head[i] === byte));
  return magic?.[0] ?? BINARY_EXTENSIONS.exec(path)?.[1].toLowerCase() ?? null;
}

function scan(root: string): Pick<Report, 'binaries' | 'symlinks' | 'truncated'> {
  const binaries: Binary[] = [];
  const symlinks: string[] = [];
  const pending = [root];
  let entries = 0;
  let dir: string | undefined;
  for (dir = pending.pop(); dir !== undefined; dir = pending.pop()) {
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      if (item.name === '.git') continue;
      if (++entries > MAX_ENTRIES) return { binaries, symlinks, truncated: true };
      const path = join(dir, item.name);
      if (item.isSymbolicLink()) symlinks.push(relative(root, path));
      else if (item.isDirectory()) pending.push(path);
      else if (item.isFile()) {
        const kind = binaryKind(path);
        if (kind) binaries.push({ path: relative(root, path), kind, size: lstatSync(path).size });
      }
    }
  }
  binaries.sort((a, b) => a.path.localeCompare(b.path));
  return { binaries, symlinks: symlinks.sort(), truncated: false };
}

export function inspect(dir: string): Report {
  const manifest = readManifest(dir);
  const m = manifest ?? {};
  const version = typeof m.manifest_version === 'number' ? m.manifest_version : null;
  // Manifest V2 lists host patterns among the permissions.
  const declared = strings(m.permissions);
  const optional = strings(m.optional_permissions);
  const hostPermissions = unique([...strings(m.host_permissions), ...declared.filter(isHostPattern)]);
  const optionalHostPermissions = unique([...strings(m.optional_host_permissions), ...optional.filter(isHostPattern)]);
  const scripts = Array.isArray(m.content_scripts) ? m.content_scripts : [];
  const contentScriptMatches = unique(scripts.flatMap((s) => strings((s as { matches?: unknown } | null)?.matches)));
  const allSites = [
    ...hostPermissions.filter(isAllSites).map((p) => `host permission ${p}`),
    ...contentScriptMatches.filter(isAllSites).map((p) => `content script on ${p}`),
    ...optionalHostPermissions.filter(isAllSites).map((p) => `optional host permission ${p} (granted on request)`),
  ];
  return {
    hasManifest: manifest !== null,
    name: typeof m.name === 'string' ? m.name : null,
    version: typeof m.version === 'string' ? m.version : null,
    manifestVersion: version,
    permissions: declared.filter((p) => !isHostPattern(p)),
    optionalPermissions: optional.filter((p) => !isHostPattern(p)),
    hostPermissions,
    optionalHostPermissions,
    contentScriptMatches,
    allSites,
    ...scan(realpathSync(dir)),
  };
}

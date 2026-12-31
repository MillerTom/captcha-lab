// Turns fetched third-party source into a loadable extension folder. The source and anything a build
// produces are untrusted: builds run only in a container, and the host copy never leaves the work copy.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chmod, copyFile, cp, lstat, mkdir, mkdtemp, readdir, realpath, rename, rm, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { adapt, type Area, type Extra, type Values } from './adapt.ts';
import type { Browser, Entry, Paths, Target } from './types.ts';

export interface RunOptions { cwd?: string; env?: NodeJS.ProcessEnv; timeout?: number }
export type Runner = (file: string, args: string[], options?: RunOptions) => Promise<void>;
export interface BuildOptions { run?: Runner; patchesDir?: string; area?: Area; values?: Values; extra?: Extra }

const PODMAN = '/run/current-system/sw/bin/podman';
const PATCHES = fileURLToPath(new URL('../patches/', import.meta.url));
const BUILD_SECONDS = 20 * 60;
const MAX_ENTRIES = 50_000;
const MAX_BYTES = 512 * 1024 * 1024;

const execRunner: Runner = (file, args, options = {}) =>
  new Promise((resolve, reject) => {
    execFile(file, args, { ...options, maxBuffer: 64 * 1024 * 1024 }, (error, _stdout, stderr) => {
      if (!error) return resolve();
      reject(new Error(`${basename(file)} ${args[0]} failed: ${stderr.trim().slice(-4000) || error.message}`));
    });
  });

/** A relative path with no '..' segments. */
function checkRelative(path: string, what: string): void {
  if (!path || isAbsolute(path) || path.includes('\0') || path.split(/[\\/]/).includes('..')) {
    throw new Error(`${what} must be a relative path without "..": ${JSON.stringify(path)}`);
  }
}

const inside = (root: string, path: string) => path === root || path.startsWith(root + sep);

async function applyPatches(work: string, patches: string[], patchesDir: string, run: Runner): Promise<void> {
  for (const name of patches) {
    checkRelative(name, 'patch');
    const file = join(patchesDir, name);
    if (!(await lstat(file)).isFile()) throw new Error(`patch is not a regular file: ${name}`);
    // The ceiling stops git from finding an enclosing repository, in which case it would silently skip hunks.
    await run('git', ['apply', '--whitespace=nowarn', '--', file], {
      cwd: work,
      env: {
        PATH: process.env.PATH,
        GIT_CEILING_DIRECTORIES: dirname(work),
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: '/dev/null',
      },
    });
  }
}

async function containerBuild(work: string, build: NonNullable<Target['build']>, run: Runner): Promise<void> {
  const { image, commands } = build;
  if (!image || image.startsWith('-')) throw new Error(`invalid build image: ${JSON.stringify(image)}`);
  if (commands.length === 0) throw new Error('build.commands is empty');
  // --mount takes a comma-separated list, so a comma in the path could add mount options.
  if (work.includes(',')) throw new Error(`work directory path may not contain a comma: ${work}`);

  const podman = existsSync(PODMAN) ? PODMAN : 'podman';
  const name = `captcha-lab-${basename(work).toLowerCase()}`;
  const args = [
    'run', '--rm', `--name=${name}`,
    '--cap-drop=all', '--security-opt=no-new-privileges',
    '--memory=4g', '--memory-swap=4g', '--cpus=2', '--pids-limit=1024',
    `--timeout=${BUILD_SECONDS}`,
    '--http-proxy=false', // podman otherwise forwards host proxy variables, which can hold credentials
    '--image-volume=ignore',
    '--mount', `type=bind,src=${work},dst=/work`,
    '--workdir=/work',
    '--env=HOME=/tmp',
    '--entrypoint=/bin/sh',
    image,
    '-c', ['set -eu', ...commands].join('\n'),
  ];
  try {
    await run(podman, args, { timeout: (BUILD_SECONDS + 60) * 1000 });
  } catch (error) {
    // Killing the client does not necessarily stop the container.
    await run(podman, ['rm', '--force', '--ignore', name]).catch(() => {});
    throw error;
  }
}

/**
 * Copy a directory of untrusted files. Symlinks are replaced by what they point to, and only if that is
 * inside root; special files are refused. Modes are normalised. Nothing may be modifying root meanwhile.
 */
async function copyContained(root: string, from: string, to: string): Promise<void> {
  let entries = 0;
  let bytes = 0;
  const walk = async (dir: string, dest: string, ancestors: Set<string>): Promise<void> => {
    ancestors.add(dir);
    for (const name of await readdir(dir)) {
      if (name.toLowerCase() === '.git') continue;
      if (++entries > MAX_ENTRIES) throw new Error(`extension has more than ${MAX_ENTRIES} files`);
      let path = join(dir, name);
      let info = await lstat(path);
      if (info.isSymbolicLink()) {
        const target = await realpath(path).catch(() => {
          throw new Error(`broken or looping symlink: ${path.slice(root.length + 1)}`);
        });
        if (!inside(root, target)) throw new Error(`symlink escapes the source tree: ${path.slice(root.length + 1)}`);
        path = target;
        info = await stat(path);
      }
      const out = join(dest, name);
      if (info.isDirectory()) {
        if (ancestors.has(path)) throw new Error(`symlink cycle at ${path.slice(root.length + 1)}`);
        await mkdir(out);
        await walk(path, out, ancestors);
      } else if (info.isFile()) {
        bytes += info.size;
        if (bytes > MAX_BYTES) throw new Error(`extension is larger than ${MAX_BYTES} bytes`);
        await copyFile(path, out);
        await chmod(out, 0o644);
      } else {
        throw new Error(`not a regular file or directory: ${path.slice(root.length + 1)}`);
      }
    }
    ancestors.delete(dir);
  };
  await walk(from, to, new Set());
}

/** Swap staged into place. Two renames, so the old output is restored if the second one fails. */
async function replaceDir(staged: string, output: string, trash: string): Promise<void> {
  let hadOld = true;
  try {
    await rename(output, trash);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    hadOld = false;
  }
  try {
    await rename(staged, output);
  } catch (error) {
    if (hadOld) await rename(trash, output);
    throw error;
  }
}

export async function buildTarget(e: Entry, b: Browser, p: Paths, options: BuildOptions = {}): Promise<string> {
  const run = options.run ?? execRunner;
  const target = e.targets[b];
  if (!target || target.support === 'unsupported') throw new Error(`${e.id} does not support ${b}`);
  if (!/^[a-z0-9-]+$/.test(e.id)) throw new Error(`invalid entry id: ${JSON.stringify(e.id)}`);
  checkRelative(target.dir, 'target.dir');

  const source = p.source(e);
  if (!(await lstat(source).catch(() => null))?.isDirectory()) throw new Error(`source not fetched: ${source}`);

  // Under home rather than the system temp dir: on macOS the podman VM shares /Users.
  const tmp = join(p.home, 'tmp');
  await mkdir(tmp, { recursive: true, mode: 0o700 });
  const scratch = await realpath(await mkdtemp(join(tmp, 'build-')));
  const output = p.output(e, b);
  let staging: string | undefined;
  try {
    const work = join(scratch, basename(scratch));
    await cp(source, work, {
      recursive: true,
      verbatimSymlinks: true,
      filter: (path) => basename(path).toLowerCase() !== '.git',
    });
    await applyPatches(work, target.patches ?? [], options.patchesDir ?? PATCHES, run);
    if (target.build) await containerBuild(work, target.build, run);

    const from = await realpath(join(work, target.dir)).catch(() => {
      throw new Error(`target.dir not found: ${target.dir}`);
    });
    if (!inside(work, from)) throw new Error(`target.dir escapes the source tree: ${target.dir}`);

    await mkdir(dirname(output), { recursive: true });
    staging = await mkdtemp(join(dirname(output), '.staging-'));
    const staged = join(staging, 'new');
    await mkdir(staged);
    await copyContained(work, from, staged);
    if (!(await lstat(join(staged, 'manifest.json')).catch(() => null))?.isFile()) {
      throw new Error(`no manifest.json in ${target.dir}`);
    }
    adapt(staged, e.id, b, options.area, options.values, options.extra);
    await replaceDir(staged, output, join(staging, 'old'));
    return output;
  } finally {
    // Best effort: a cleanup failure must not hide the build result or error.
    for (const dir of [staging, scratch]) {
      if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

// Downloads exactly the pinned commit. The result is untrusted: nothing in it is run here.
import { execFile } from 'node:child_process';
import { lstat, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Entry, Paths } from './types.ts';

export interface FetchOptions {
  /** Repository to clone from. Only tests set this; the default is GitHub over https. */
  url?: string;
}

// No user or system git config (so no filters, credential helpers or URL rewrites), no hooks, no LFS downloads.
function git(cwd: string, args: string[]): Promise<string> {
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_TERMINAL_PROMPT: '0',
    GIT_LFS_SKIP_SMUDGE: '1',
    GIT_CEILING_DIRECTORIES: dirname(cwd),
  };
  // Proxy and CA settings are needed to reach the network at all on some machines.
  for (const name of ['https_proxy', 'HTTPS_PROXY', 'no_proxy', 'NO_PROXY', 'GIT_SSL_CAINFO', 'SSL_CERT_FILE']) {
    if (process.env[name]) env[name] = process.env[name];
  }
  const all = ['-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', ...args];
  return new Promise((resolve, reject) => {
    execFile('git', all, { cwd, env, timeout: 10 * 60 * 1000, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) reject(new Error(`git ${args[0]} failed: ${stderr.trim().slice(-2000) || error.message}`));
      else resolve(stdout.trim());
    });
  });
}

/** True if dir is a checkout of exactly this commit with no local changes. */
async function isPristine(dir: string, commit: string): Promise<boolean> {
  try {
    if (!(await lstat(join(dir, '.git'))).isDirectory()) return false;
    if ((await git(dir, ['rev-parse', '--verify', 'HEAD'])) !== commit) return false;
    return (await git(dir, ['status', '--porcelain', '--untracked-files=all', '--ignored'])) === '';
  } catch {
    return false;
  }
}

export async function fetchSource(e: Entry, p: Paths, options: FetchOptions = {}): Promise<string> {
  if (!/^[0-9a-f]{40}$/.test(e.commit)) throw new Error(`commit is not a full SHA: ${JSON.stringify(e.commit)}`);
  const dest = p.source(e);
  if (await isPristine(dest, e.commit)) return dest;

  await mkdir(dirname(dest), { recursive: true });
  const staging = await mkdtemp(join(dirname(dest), '.fetch-'));
  try {
    const work = join(staging, 'new');
    await mkdir(work);
    const url = options.url ?? `https://github.com/${e.repo}.git`;
    await git(work, ['init', '--quiet', '--template=']);
    await git(work, ['fetch', '--quiet', '--depth=1', '--no-tags', '--no-recurse-submodules', '--', url, e.commit]);
    await git(work, ['checkout', '--quiet', '--detach', e.commit]);
    const head = await git(work, ['rev-parse', '--verify', 'HEAD']);
    if (head !== e.commit) throw new Error(`fetched ${head}, expected ${e.commit}`);

    // Anything already at dest failed the check above; move it aside so it is replaced whole.
    await rename(dest, join(staging, 'old')).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
    await rename(work, dest);
    return dest;
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => {});
  }
}

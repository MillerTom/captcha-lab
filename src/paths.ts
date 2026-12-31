import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Paths } from './types.ts';

export function makePaths(home = process.env.CAPTCHA_LAB_HOME ?? join(homedir(), '.captcha-lab')): Paths {
  return {
    home,
    source: (e) => join(home, 'sources', e.id, e.commit),
    output: (e, b) => join(home, 'extensions', e.id, b),
    profile: (e, b) => join(home, 'profiles', e.id, b),
  };
}

// Adapts the *built copy* of an extension for one browser and presets the user's options.
// Fetched source is never touched; a rebuild starts from the pinned commit again.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import type { Browser } from './types.ts';

export type Area = 'local' | 'sync' | 'localStorage' | 'none';
export type Values = Record<string, string | number | boolean>;
/** companions: values an extension requires beside a preset one. after: a key its first run writes. */
export interface Extra { companions?: Record<string, unknown>; after?: string; grant?: string[] }

type Manifest = Record<string, any>;

export const isFirefoxFamily = (b: Browser) => b === 'firefox' || b === 'iztok';

const ESCAPES: Record<string, string> = { '<': '\\u003c', '>': '\\u003e', '/': '\\u002F', '\u2028': '\\u2028', '\u2029': '\\u2029' };
/** A value written into generated script as a literal that cannot end the script or the line. */
const literal = (value: unknown) => JSON.stringify(value).replace(/[<>/\u2028\u2029]/g, (c) => ESCAPES[c]!);

/** The script that writes the chosen options once per distinct set of values. */
export function seedScript(area: Area, values: Values, extra: Extra = {}): string {
  const stamp = createHash('sha256').update(JSON.stringify([area, values])).digest('hex').slice(0, 16);
  const data = literal(values);
  const merge = `const put = (root, path, value) => { const keys = path.split('.'); let at = root; for (const k of keys.slice(0, -1)) at = at[k] = typeof at[k] === 'object' && at[k] ? at[k] : {}; at[keys.at(-1)] = value; };`;
  if (area === 'localStorage') {
    return `(() => { ${merge}
  if (localStorage.getItem('__captchaLab') === '${stamp}') return;
  for (const [path, value] of Object.entries(${data})) {
    const [top, ...rest] = path.split('.');
    if (!rest.length) { localStorage.setItem(top, String(value)); continue; }
    let current = {}; try { current = JSON.parse(localStorage.getItem(top)) || {}; } catch {}
    put(current, rest.join('.'), value); localStorage.setItem(top, JSON.stringify(current));
  }
  localStorage.setItem('__captchaLab', '${stamp}');
})();
`;
  }
  // The delay lets the extension write its own first-run defaults before ours replace them.
  return `(() => { ${merge}
  const store = (globalThis.browser ?? globalThis.chrome).storage.${area};
  setTimeout(async () => {
    if ((await store.get('__captchaLab')).__captchaLab === '${stamp}') return;
    // Wait up to 15 seconds for the extension's own first-run migration.
    const after = ${literal(extra.after ?? null)};
    for (let i = 0; after && i < 30 && (await store.get(after))[after] === undefined; i++) await new Promise((r) => globalThis.setTimeout(r, 500));
    const values = ${data};
    const tops = [...new Set(Object.keys(values).map((k) => k.split('.')[0]))];
    const current = await store.get(tops);
    for (const [path, value] of Object.entries(values)) put(current, path, value);
    // Companions only fill gaps, and only inside an object that is being preset.
    for (const [path, value] of Object.entries(${literal(extra.companions ?? {})})) {
      const keys = path.split('.');
      if (tops.includes(keys[0]) && keys.reduce((at, k) => at?.[k], current) === undefined) put(current, path, value);
    }
    await store.set({ ...current, __captchaLab: '${stamp}' });
  }, 1500);
})();
`;
}

function addScriptTag(file: string, src: string): void {
  const html = readFileSync(file, 'utf8');
  const tag = `<script src="${src}"></script>`;
  if (html.includes(tag)) return;
  const at = /<head[^>]*>/i.exec(html);
  writeFileSync(file, at ? html.slice(0, at.index + at[0].length) + tag + html.slice(at.index + at[0].length) : tag + html);
}

function htmlFiles(dir: string): string[] {
  return (readdirSync(dir, { recursive: true }) as string[]).filter((f) => /\.html?$/i.test(f));
}

const local = (path: string) => posix.normalize(path).replace(/^(\.\.\/|\/)+/, '');

export function adapt(dir: string, id: string, browser: Browser, area: Area = 'none', values: Values = {}, extra: Extra = {}): string[] {
  const file = join(dir, 'manifest.json');
  // Some manifests carry a byte-order mark or full-line comments, which browsers accept.
  const manifest: Manifest = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/^\s*\/\/.*$/gm, ''));
  const changes: string[] = [];
  const background: Manifest = manifest.background ?? {};

  if (isFirefoxFamily(browser)) {
    if (background.service_worker && !background.scripts && !background.page) {
      background.scripts = [background.service_worker];
      delete background.service_worker;
      manifest.background = background;
      changes.push('added a Firefox background script in place of the service worker');
    }
    // With both declared, Firefox runs only the scripts, so the worker must not receive the preset.
    if (background.service_worker && background.scripts) delete background.service_worker;
    manifest.browser_specific_settings ??= {};
    manifest.browser_specific_settings.gecko ??= {};
    manifest.browser_specific_settings.gecko.id ??= `${id}@captcha-lab.local`;
  }

  // Safari lists a missing description as an error on the extension.
  if (browser === 'safari' && !manifest.description) {
    manifest.description = manifest.name ?? id;
    changes.push('added the missing description');
  }

  // Site access the person asked for by choosing automatic solving.
  if (extra.grant?.length) {
    manifest.host_permissions = [...new Set([...(manifest.host_permissions ?? []), ...extra.grant])];
    changes.push(`granted access to ${extra.grant.join(', ')}`);
  }

  if (area !== 'none' && Object.keys(values).length) {
    if (area === 'localStorage') {
      writeFileSync(join(dir, 'captcha-lab-seed.js'), seedScript(area, values));
      for (const page of htmlFiles(dir)) addScriptTag(join(dir, page), '/captcha-lab-seed.js');
    } else {
      manifest.permissions = [...new Set([...(manifest.permissions ?? []), 'storage'])];
      writeFileSync(join(dir, 'captcha-lab-seed.js'), seedScript(area, values, extra));
      if (background.service_worker) {
        const worker = local(background.service_worker);
        const folder = posix.dirname(worker);
        const wrapper = posix.join(folder, 'captcha-lab-worker.js');
        const own = `./${posix.basename(worker)}`;
        writeFileSync(join(dir, wrapper), background.type === 'module'
          ? `import '/captcha-lab-seed.js';\nimport ${JSON.stringify(own)};\n`
          : `importScripts('/captcha-lab-seed.js', ${JSON.stringify(own)});\n`);
        background.service_worker = wrapper;
      } else if (background.scripts) {
        background.scripts = ['captcha-lab-seed.js', ...background.scripts.filter((s: string) => s !== 'captcha-lab-seed.js')];
      } else if (background.page) {
        const page = local(background.page);
        if (existsSync(join(dir, dirname(page)))) addScriptTag(join(dir, page), '/captcha-lab-seed.js');
      } else if (isFirefoxFamily(browser)) {
        background.scripts = ['captcha-lab-seed.js'];
      } else {
        background.service_worker = 'captcha-lab-seed.js';
      }
      manifest.background = background;
    }
    changes.push(`preset ${Object.keys(values).length} option(s)`);
  }

  writeFileSync(file, JSON.stringify(manifest, null, 2));
  return changes;
}

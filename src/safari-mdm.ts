// Writes Apple's Safari extension declaration, which switches extensions on with no clicks on a
// supervised Mac (macOS 15+). It only prints a file for an administrator; it sends nothing anywhere.
import { parseArgs } from 'node:util';
import { findEntry, loadCatalog } from './catalog.ts';

export function declaration(teamId: string, ids: string[], domains: string[]) {
  if (!/^[A-Z0-9]{10}$/.test(teamId)) throw new Error('--team must be a 10-character Apple Team ID');
  if (!ids.length) throw new Error('name at least one extension id');
  // Required, so that access to every site is only ever something an administrator types on purpose.
  if (!domains.length) throw new Error('give at least one --domain the extensions may use');
  const catalog = loadCatalog();
  const managed = Object.fromEntries(ids.map((id) => {
    findEntry(catalog, id);
    return [`local.captcha-lab.${id}.Extension (${teamId})`, { State: 'AlwaysOn', PrivateBrowsing: 'AlwaysOff', AllowedDomains: domains }];
  }));
  return {
    Type: 'com.apple.configuration.safari.extensions.settings',
    Identifier: 'local.captcha-lab.safari-extensions',
    Payload: { ManagedExtensions: managed },
  };
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { team: { type: 'string' }, domain: { type: 'string', multiple: true } } });
  console.log(JSON.stringify(declaration(values.team ?? '', positionals, values.domain ?? []), null, 2));
}

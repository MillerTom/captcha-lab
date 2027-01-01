// The graphical installer: a page served on this Mac only, guarded by a one-time token.
import { execFile } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { install, remove, state } from '../engine.ts';

export function start(token = randomBytes(24).toString('hex'), run = install, uninstall = remove) {
  let busy = false;
  const page = readFileSync(fileURLToPath(new URL('./page.html', import.meta.url)), 'utf8');
  const allowed = (req: IncomingMessage) => {
    const given = Buffer.from(String(req.headers['x-token'] ?? ''));
    return given.length === token.length && timingSafeEqual(given, Buffer.from(token));
  };
  const server = createServer(async (req, res) => {
    const reply = (status: number, type: string, body: string) => res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }).end(body);
    // A foreign Host header means another site is reaching this server through DNS rebinding.
    const port = (server.address() as AddressInfo).port;
    if (req.headers.host !== `127.0.0.1:${port}`) return reply(403, 'text/plain', 'forbidden');
    if (req.method === 'GET' && req.url === '/') return reply(200, 'text/html; charset=utf-8', page);
    if (!allowed(req)) return reply(403, 'text/plain', 'forbidden');
    try {
      if (req.method === 'GET' && req.url === '/api/state') return reply(200, 'application/json', JSON.stringify(state()));
      if (req.method === 'POST' && req.url === '/api/install') {
        if (busy) return reply(409, 'text/plain', 'an install is already running');
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 100_000) return reply(413, 'text/plain', 'too large');
        }
        busy = true;
        res.writeHead(200, { 'content-type': 'application/x-ndjson' });
        try {
          await run(JSON.parse(body), (r) => res.write(JSON.stringify(r) + '\n'));
        } catch (error) {
          res.write(JSON.stringify({ ok: false, id: '', browser: '', message: (error as Error).message }) + '\n');
        } finally {
          busy = false;
        }
        return res.end();
      }
      if (req.method === 'POST' && req.url === '/api/remove') {
        if (busy) return reply(409, 'text/plain', 'an install is already running');
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 1000) return reply(413, 'text/plain', 'too large');
        }
        busy = true;
        try {
          return reply(200, 'application/json', JSON.stringify(await uninstall(String(JSON.parse(body).id))));
        } finally {
          busy = false;
        }
      }
      reply(404, 'text/plain', 'not found');
    } catch (error) {
      reply(500, 'text/plain', (error as Error).message);
    }
  });
  // Started from an app there is no terminal to stop it from, so it closes itself when left idle.
  let idle: NodeJS.Timeout;
  const rest = () => { clearTimeout(idle); idle = setTimeout(() => (busy ? rest() : server.close()), 30 * 60_000).unref(); };
  server.on('request', rest);
  return new Promise<{ server: typeof server; url: string; token: string }>((done) =>
    server.listen(0, '127.0.0.1', () => done({ server, token, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/#${token}` })),
  );
}

if (import.meta.main) {
  const { url } = await start();
  console.log(`CAPTCHA Lab installer: ${url}\nPress Ctrl-C to close it.`);
  if (!process.argv.includes('--no-open')) execFile('/usr/bin/open', [url]);
}

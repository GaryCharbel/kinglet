/**
 * Serves the hand-written fixture pages that stand in for the real sites.
 * `twitch.localhost`, `youtube.localhost` and `github.localhost` each get
 * their own folder; browsers resolve every `*.localhost` name to this PC.
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { resolvePort } from './port.mjs';

const PORT = resolvePort().port;

export const SITES = ['twitch', 'youtube', 'github'];

const root = resolve(fileURLToPath(new URL('../fixtures', import.meta.url)));
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
};

function fileFor(host, pathname) {
  const site = host.split('.')[0];
  if (pathname === '/health') return null;
  const relative = pathname.startsWith('/shared/')
    ? pathname.slice(1)
    : SITES.includes(site)
      ? join(site, pathname === '/' ? 'index.html' : pathname.slice(1))
      : undefined;
  if (relative === undefined) return undefined;
  const path = normalize(join(root, relative));
  return path.startsWith(root + sep) ? path : undefined;
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', 'http://localhost');
  const path = fileFor(request.headers.host ?? '', url.pathname);
  if (path === null) {
    response.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
    return;
  }
  try {
    if (path === undefined) throw new Error('not found');
    const body = await readFile(path);
    response
      .writeHead(200, {
        'content-type': types[extname(path)] ?? 'application/octet-stream',
        'cache-control': 'no-store',
      })
      .end(body);
  } catch {
    response.writeHead(404, { 'content-type': 'text/plain' }).end('not found');
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Fixture server on http://127.0.0.1:${PORT}`);
});

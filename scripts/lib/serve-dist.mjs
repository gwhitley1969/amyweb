/**
 * Serves dist/ the way production does: with the headers the build wrote
 * into dist/staticwebapp.config.json, the Content-Security-Policy among
 * them. `astro preview` sends none of those headers, so a browser test
 * that has to hold under the real policy runs against this instead.
 *
 * The same server scripts/test-search.mjs defines for itself (2026-10-12);
 * that file is left as it is. New browser tests import this one.
 *
 * Not a general web server: GET only, no ranges, no compression. A path
 * resolves the way Static Web Apps resolves it (`/about` -> about/index.html
 * or about.html); anything else answers 404 with the same headers.
 */
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, resolve, extname, normalize } from 'node:path';

const root = resolve(import.meta.dirname, '..', '..');
export const dist = resolve(root, 'dist');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.xml': 'application/xml',
  '.txt': 'text/plain; charset=utf-8',
  '.vtt': 'text/vtt; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

/** The global headers of the generated SWA config, ready for local http. */
export function swaHeaders() {
  const headers = JSON.parse(readFileSync(join(dist, 'staticwebapp.config.json'), 'utf8')).globalHeaders;
  // SWA serves https; drop the upgrade so the local http test is not rewritten.
  headers['Content-Security-Policy'] = headers['Content-Security-Policy'].replace(/;\s*upgrade-insecure-requests/, '');
  return headers;
}

export function resolveFile(urlPath) {
  const clean = normalize(decodeURIComponent(urlPath)).replace(/^([\\/])+/, '');
  for (const cand of [clean, join(clean, 'index.html'), `${clean}.html`]) {
    const p = join(dist, cand);
    if (p.startsWith(dist) && existsSync(p) && statSync(p).isFile()) return p;
  }
  return null;
}

/**
 * Start the server. `extra` maps a pathname to `{ type, body }` and is
 * answered before the files: a test's own fixture pages live there, so
 * nothing is written into dist/.
 */
export async function serveDist(port, extra = {}) {
  if (!existsSync(dist)) throw new Error('dist/ not found: run `npm run build` first.');
  const headers = swaHeaders();
  const base = `http://localhost:${port}`;
  const server = createServer((req, res) => {
    const pathname = new URL(req.url, base).pathname;
    if (Object.hasOwn(extra, pathname)) {
      res.writeHead(200, { ...headers, 'Content-Type': extra[pathname].type });
      res.end(extra[pathname].body);
      return;
    }
    const file = resolveFile(pathname);
    if (!file) {
      res.writeHead(404, { ...headers, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('not found');
      return;
    }
    res.writeHead(200, { ...headers, 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  await new Promise((r) => server.listen(port, r));
  return { server, base, headers, close: () => new Promise((r) => server.close(r)) };
}

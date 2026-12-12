#!/usr/bin/env node
/*
 * Local preview of the production build, with the same security and cache
 * headers as deploy/nginx (read from deploy/nginx/security-headers.conf).
 *
 *   node scripts/serve.mjs [dir=dist] [port=8080]
 *
 * No dependencies. For testing only: production uses nginx.
 */
import http from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.resolve(root, process.argv[2] || 'dist');
const port = +(process.argv[3] || process.env.PORT || 8080);

const conf = await fs.readFile(path.join(root, 'deploy/nginx/security-headers.conf'), 'utf8');
const SECURITY = [...conf.matchAll(/^add_header\s+([\w-]+)\s+"([^"]*)"/gm)].map((m) => [m[1], m[2]]);

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8'
};

function cacheFor(p, query) {
  if (p === '/' || p === '/index.html' || p === '/sw.js' || p === '/manifest.webmanifest') return 'no-cache';
  if (p === '/version.json') return 'no-store';
  if (/^\/(js|css)\//.test(p)) return query.has('v') ? 'public, max-age=31536000, immutable' : 'no-cache';
  if (p.startsWith('/icons/')) return 'public, max-age=604800';
  return null;
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const send = (code, body, headers = {}) => {
    SECURITY.forEach(([k, v]) => res.setHeader(k, v));
    Object.entries(headers).forEach(([k, v]) => v && res.setHeader(k, v));
    res.writeHead(code);
    res.end(req.method === 'HEAD' ? undefined : body);
  };
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'Method not allowed');
  if (url.pathname === '/healthz') return send(200, 'ok\n', { 'Content-Type': 'text/plain' });
  let p = decodeURIComponent(url.pathname);
  if (p.split('/').some((s) => s.startsWith('.'))) return send(404, 'Not found');
  const file = path.join(dir, p === '/' ? 'index.html' : p);
  if (!file.startsWith(dir + path.sep)) return send(404, 'Not found');
  try {
    const body = await fs.readFile(file);
    send(200, body, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': cacheFor(p, url.searchParams) });
  } catch {
    send(404, 'Not found', { 'Content-Type': 'text/plain' });
  }
}).listen(port, '127.0.0.1', () => console.log(`Serving ${path.relative(root, dir) || dir} at http://127.0.0.1:${port}/`));

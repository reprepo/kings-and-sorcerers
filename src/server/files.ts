// Valmiin pelin jakaminen. Tiedostot luetaan muistiin käynnistyksessä, joten pyyntö ei koskaan koske levyyn eikä voi osua kansion ulkopuolelle.
import { readFileSync, readdirSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join } from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wasm': 'application/wasm',
};

export function serveFiles(dir: string | null): (req: IncomingMessage, res: ServerResponse) => void {
  const files = new Map<string, { body: Buffer; type: string }>();
  if (dir) for (const f of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!f.isFile()) continue; // symbolisia linkkejä ei seurata
    const path = join(f.parentPath, f.name), type = TYPES[extname(f.name).toLowerCase()];
    if (type) files.set('/' + path.slice(join(dir, '/').length).split('\\').join('/'), { body: readFileSync(path), type });
  }
  return (req, res) => {
    const head: Record<string, string> = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { ...head, Allow: 'GET, HEAD' }).end(); return; }
    let path = (req.url ?? '/').split(/[?#]/, 1)[0];
    try { path = decodeURIComponent(path); } catch { path = ''; }
    const file = files.get(path === '/' ? '/index.html' : path);
    if (!file) { res.writeHead(404, { ...head, 'Content-Type': 'text/plain; charset=utf-8' }).end('Sivua ei löydy.'); return; }
    res.writeHead(200, {
      ...head, 'Content-Type': file.type, 'Content-Length': file.body.length,
      'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : file.body);
  };
}

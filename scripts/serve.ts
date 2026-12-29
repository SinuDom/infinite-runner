/** Serves the built game and the room function on this computer: npm run preview [port] */
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { handleRoom } from '../netlify/lib/room-core.ts';
import { memoryStore } from './memory-store.ts';

const port = Number(process.argv[2] ?? process.env.PORT ?? 4173), root = join(import.meta.dirname, '..', 'dist'), store = memoryStore();
if (!existsSync(join(root, 'index.html'))) { console.error('Run "npm run build" first.'); process.exit(1); }
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.bin': 'application/octet-stream', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.wasm': 'application/wasm' };
const csp = /Content-Security-Policy = "(.*)"/.exec(readFileSync(join(root, '..', 'netlify.toml'), 'utf8'))[1];
createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/room') {
    const parts: Buffer[] = []; for await (const c of req) parts.push(c as Buffer);
    const r = await handleRoom(new Request(url, { method: req.method, headers: { 'content-type': 'application/json' }, body: req.method === 'POST' ? Buffer.concat(parts) : undefined }), store);
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(await r.text()); return;
  }
  const f = join(root, normalize(url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)));
  if (!f.startsWith(root) || !existsSync(f) || !statSync(f).isFile()) { res.writeHead(404); res.end('Not found'); return; }
  res.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream', 'content-length': statSync(f).size, 'content-security-policy': csp, 'cache-control': f.includes('assets') ? 'public, max-age=31536000, immutable' : 'no-cache' }); createReadStream(f).pipe(res);
}).listen(port, '127.0.0.1', () => console.log(`Carry the Bell: http://localhost:${port}`));

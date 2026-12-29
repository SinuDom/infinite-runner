import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { handleRoom } from './netlify/lib/room-core.ts';
import { memoryStore } from './scripts/memory-store.ts';

/** Same sources, same number: players with different builds are asked to refresh. */
function build() { const h = createHash('sha256'), walk = (d: string) => { for (const f of readdirSync(d).sort()) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else h.update(f).update(readFileSync(p)); } }; walk(join(import.meta.dirname, 'src')); return h.digest('hex').slice(0, 10); }
const rooms = (): Plugin => ({ name: 'rooms', configureServer(s) { const store = memoryStore(); s.middlewares.use('/api/room', async (req, res) => { const b: Buffer[] = []; for await (const c of req) b.push(c as Buffer); const r = await handleRoom(new Request('http://localhost/api/room', { method: req.method, body: req.method === 'POST' ? Buffer.concat(b) : undefined }), store); res.statusCode = r.status; res.setHeader('content-type', 'application/json'); res.end(await r.text()); }); } });

export default defineConfig({
  define: { __BUILD__: JSON.stringify(build()) },
  plugins: [rooms()],
  build: { target: 'es2022', chunkSizeWarningLimit: 4000, assetsInlineLimit: 0, rollupOptions: { output: { manualChunks: (id: string) => (id.includes('rapier') ? 'physics' : id.includes('/three/') ? 'three' : undefined) } } },
  cacheDir: process.env.VITE_CACHE,
  server: { host: '127.0.0.1' },
});

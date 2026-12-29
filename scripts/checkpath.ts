/** Checks the baked ground against the listed route and prints sight lines to the temple. */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Terrain } from '../src/world/terrain.ts';
import { ROUTE } from '../src/world/route.ts';
import { ROOF } from '../src/world/layout.ts';

const t = new Terrain(gunzipSync(readFileSync('public/world.bin')));
let bad = 0;
for (const p of ROUTE) {
  if (p.bridge) continue;
  for (const l of [-1.4, 0, 1.4]) {
    const x = p.x - p.tz * l, z = p.z + p.tx * l, d = t.height(x, z) - p.y;
    if (Math.abs(d) > 0.35 && bad++ % 12 === 0) console.log('off', p.s.toFixed(0), 'zone', p.zone, 'lat', l, 'dh', d.toFixed(2), 'e', p.x.toFixed(0), 'n', (-p.z).toFixed(0));
  }
}
console.log('points off the listed height:', bad, 'of', ROUTE.length * 3);
const roof = (x: number, z: number) => {
  const i = Math.round((x - ROOF.x0) / ROOF.cell), j = Math.round((z - ROOF.z0) / ROOF.cell);
  return i < 0 || j < 0 || i >= ROOF.nx || j >= ROOF.nz ? -99 : t.outer[j * ROOF.nx + i];
};
for (const [x, n] of [[0, 0], [20, 70], [-15, 145], [-20, 175], [60, 260], [-40, 345], [-5, 384], [60, 395], [80, 440], [-40, 555], [0, 580], [45, 600], [51, 640], [0, 727]]) {
  const y0 = t.height(x, -n) + 2.2;
  let worst = 1e9, at = 0;
  for (let k = 0.03; k < 0.96; k += 0.004) {
    const X = x * (1 - k), Z = -n + (-880 + n) * k, Y = y0 + (198 - y0) * k;
    const d = Y - Math.max(t.height(X, Z), roof(X, Z));
    if (d < worst) { worst = d; at = -Z; }
  }
  console.log('eye', x, n, 'clearance below the tower roof', worst.toFixed(1), 'at north', at.toFixed(0));
}

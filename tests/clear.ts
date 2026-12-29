/** Looks for props that stand in the way of the cart anywhere along the route. */
import { ROUTE } from '../src/world/route.ts';
import { newSim } from './world.ts';
const sim = await newSim(1, true);
const t = sim.terrain;
let n = 0;
for (const c of sim.props.colliders) {
  if (c.tag?.startsWith('deck') || c.tag === 'root') continue;
  const r = c.shape === 'box' ? Math.min(c.hx, c.hz) : c.r;
  for (const p of ROUTE) {
    const dx = c.x - p.x, dz = c.z - p.z, d = Math.hypot(dx, dz);
    if (d > 8) continue;
    const top = c.y + (c.shape === 'box' ? c.hy : c.shape === 'cyl' ? c.hh : c.r), low = c.y - (c.shape === 'box' ? c.hy : c.shape === 'cyl' ? c.hh : c.r);
    if (d - r < 1.25 && top > p.y + 0.25 && low < p.y + 2.4) { n++; console.log('blocks', c.shape, c.tag ?? '', 'at', c.x.toFixed(1), c.y.toFixed(1), (-c.z).toFixed(1), 'r', r.toFixed(2), 'gap', (d - r).toFixed(2), 's', p.s.toFixed(0)); break; }
  }
}
console.log('blocking props', n);
const at = process.argv.slice(2).map(Number);
if (at.length === 2) for (let x = -4; x <= 4; x++) console.log((at[0] + x).toFixed(1), [-2, -1, 0, 1, 2].map((k) => t.height(at[0] + x, -(at[1] + k)).toFixed(2) + '/' + sim.phys.floor(at[0] + x, t.height(at[0] + x, -(at[1] + k)) + 12, -(at[1] + k)).toFixed(2)).join('  '));

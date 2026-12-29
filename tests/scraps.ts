/** Can a porter really walk, jump and climb from the path to each of the 20 scraps? A search with the game's own movement. */
import { newSim } from './world.ts';
import { newMob } from '../src/sim/mover.ts';
import { ROUTE } from '../src/world/route.ts';

async function main() {
  const sim: any = await newSim(1), M = sim.players[0].mover ?? sim.mover, part = +(process.argv[2] ?? 0), parts = +(process.argv[3] ?? 1); let bad = 0; sim.S.gate = 1; sim.phys.setGate(true); sim.cart.place(0, 0, 0, 0);
  const reach = (tx: number, ty: number, tz: number, rad: number) => {
    let bi = 0, bd = 1e9; ROUTE.forEach((r, i) => { const d = Math.hypot(r.x - tx, r.z - tz, (r.y - ty) * 1.5); if (d < bd) { bd = d; bi = i; } });
    const key = (m: any) => `${Math.round(m.x / 0.55)},${Math.round(m.y / 0.6)},${Math.round(m.z / 0.55)}`, h = (m: any) => Math.hypot(m.x - tx, m.z - tz, (m.y - ty) * 0.8), open: any[] = [], seen = new Set<string>(); let n = 0;
    for (const k of [0, 25, -25, 50, -50]) { const r = ROUTE[bi + k]; if (r) open.push({ m: newMob(r.x, sim.phys.floor(r.x, r.y + 2, r.z, 8) + 0.05, r.z), g: 0, f: 0 }); }
    while (open.length && n < 700) {
      let b = 0; for (let i = 1; i < open.length; i++) if (open[i].f < open[b].f) b = i; const o = open[b]; open[b] = open[open.length - 1]; open.pop(); const k = key(o.m); if (seen.has(k)) continue; seen.add(k); n++;
      if (Math.hypot(o.m.x - tx, o.m.z - tz) < rad && Math.abs(o.m.y + 0.7 - ty) < 1.5) return { ok: true, n, g: o.g };
      for (let a = 0; a < 8; a++) for (const jump of [0, 1]) {
        const m = { ...o.m, vx: 0, vz: 0, vy: 0 }, yaw = a * Math.PI / 4; let i = 0; for (; i < (jump ? 60 : 14); i++) { M.step(m, { mx: 0, my: 1, yaw, b: jump && i < 2 ? 2 : 0 }, 1 / 60, false); if (jump && i < 30) { const e = sim.ledge(m.x, m.y, m.z, { mx: 0, my: 1, yaw, b: 2 }); if (e) { m.x = e.x; m.y = e.y; m.z = e.z; m.vy = 0; m.ground = true; break; } } if (jump && i > 8 && m.ground) break; }
        if (!jump) for (let q = 0; q < 50 && !m.ground; q++) M.step(m, { mx: 0, my: 0, yaw, b: 0 }, 1 / 60, false);
        if (!m.ground || o.m.y - m.y > 4.8 || seen.has(key(m))) continue; const g = o.g + (jump ? 2.6 : 0.8); open.push({ m, g, f: g * 0.35 + h(m) });
      }
    }
    return { ok: false, n, g: 0 };
  };
  for (const s of sim.props.scraps) { if (s.id % parts !== part) continue; const r = reach(s.x, s.y, s.z, 1.2), p = s.kind === 'plate' ? reach(s.px, s.py + 0.7, s.pz, 0.95) : null, ok = r.ok && (!p || p.ok); if (!ok) bad++; console.log(`${ok ? 'ok ' : 'BAD'} scrap ${s.id} ${s.kind} zone ${s.zone} at ${s.x.toFixed(0)}, ${s.y.toFixed(0)}, ${(-s.z).toFixed(0)}: way ${r.g.toFixed(0)} m${p ? ', plate ' + (p.ok ? 'ok' : 'NOT REACHED') : ''} (${r.n})`); }
  process.exit(bad ? 1 : 0);
}
void main();

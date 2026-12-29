/** Every waystone and camp must give the cart back standing still and undamaged, with the team beside it. */
import { newSim } from './world.ts';
import { sampleAt } from '../src/world/route.ts';

async function main() {
  const sim: any = await newSim(4); sim.start(); let bad = 0;
  const check = (name: string, put: () => void) => {
    sim.S.bell = 100; put(); const c = sim.cart, x0 = c.x, y0 = c.y, z0 = c.z; let top = y0, hit = 0;
    for (let i = 0; i < 240; i++) { sim.step(); top = Math.max(top, c.y); for (const e of sim.events) if (e.k === 'impact') hit = Math.max(hit, e.v); sim.events.length = 0; }
    const roll = Math.hypot(c.x - x0, c.z - z0), low = sim.on.filter((p: any) => p.y < sim.terrain.height(p.x, p.z) - 0.4 && !p.st).length;
    const ok = roll < 0.6 && top - y0 < 0.5 && hit < 1.5 && c.up.y > 0.9 && !low; if (!ok) bad++;
    if (!ok) console.log(`BAD ${name}: rolled ${roll.toFixed(2)}, jumped ${(top - y0).toFixed(2)}, hit ${hit.toFixed(1)}, up ${c.up.y.toFixed(2)}, sunk ${low}`);
  };
  sim.S.gate = 1; sim.phys.setGate(true); const W = sim.props.waystones;
  W.forEach((w: any, i: number) => check('waystone ' + i, () => { sim.S.ws = i; sim.S.wedge = false; sim.doReturn(); }));
  sim.props.camps.forEach((q: any, i: number) => check('camp ' + i, () => { const s = sampleAt(q.s); sim.cart.place(s.x, s.y, s.z, Math.atan2(-s.tx, -s.tz)); sim.parked = true; }));
  console.log(`${W.length} waystones and ${sim.props.camps.length} camps, ${bad} bad`); process.exit(bad ? 1 : 0);
}
void main();

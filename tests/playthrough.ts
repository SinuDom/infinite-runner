/** Bots play the whole mountain, from the foundry to the final ring. Usage: tsx tests/playthrough.ts [players] [minutes] [-loud] [-v] */
import { Bots } from '../src/sim/bots.ts';
import { ROUTE } from '../src/world/route.ts';
import { newSim } from './world.ts';

const n = +(process.argv[2] ?? 2), limit = +(process.argv[3] ?? 40) * 60, verbose = process.argv.includes('-v');
const sim = await newSim(n, n === 1);
const bots = new Bots(sim, [...Array(n).keys()]);
sim.start();
const loud = process.argv.includes('-loud'); let nextRow = 40;
const t0 = Date.now();
let nextLog = 0, lastS = 0, stall = 0, crossed = -1;
const seen: Record<string, number> = {};
const zones: string[] = [];
while (sim.time < limit && sim.S.phase !== 'results') {
  if (Date.now() - t0 > 100000) { console.log('wall clock limit'); break; }
  // A loud team: the mountain answers every 75 seconds.
  if (loud && sim.time > nextRow) { nextRow += 75; sim.addNoise(100); }
  bots.step(1 / 60);
  sim.step();
  for (const e of sim.events) {
    seen[e.k] = (seen[e.k] ?? 0) + 1;
    if (['returned', 'tipped', 'break', 'buried', 'icebreak', 'liftdone', 'camp', 'react', 'finalring', 'fade', 'scream'].includes(e.k)) console.log(`  ${sim.time.toFixed(0)}s ${e.k} ${e.s ?? e.i ?? ''} at s=${sim.cartS.toFixed(0)} (${sim.cart.x.toFixed(0)}, ${sim.cart.y.toFixed(0)}, ${(-sim.cart.z).toFixed(0)})`);
  }
  sim.events.length = 0;
  const z = ROUTE[(sim as any).ri].zone;
  if (z > crossed) { crossed = z; zones.push(`${z}:${sim.time.toFixed(0)}s`); }
  if (sim.time >= nextLog && verbose) {
    nextLog += 10;
    const c = sim.cart;
    console.log(`${sim.time.toFixed(0)}s s=${sim.cartS.toFixed(1)} pos ${c.x.toFixed(1)},${c.y.toFixed(1)},${(-c.z).toFixed(1)} v=${c.long.toFixed(2)} slope=${c.slope.toFixed(0)} up=${c.up.y.toFixed(2)} bell=${sim.S.bell.toFixed(0)} noise=${sim.noise.toFixed(0)} st=${sim.on.map((p) => p.st + '/' + p.stam.toFixed(0)).join(' ')} ${bots.note} w=${sim.S.wedge}`);
  }
  if (Math.abs(sim.cartS - lastS) > 0.5) { lastS = sim.cartS; stall = sim.time; }
  if (sim.time - stall > 90) { console.log('STALLED', bots.note, 's', sim.cartS.toFixed(1), sim.cart.x.toFixed(1), sim.cart.y.toFixed(1), (-sim.cart.z).toFixed(1), JSON.stringify(sim.S.lift), sim.on.map((p) => `${p.st} ${p.x.toFixed(1)},${p.y.toFixed(1)},${(-p.z).toFixed(1)} act=${p.act?.id}`)); break; }
}
console.log(`${n} players: phase ${sim.S.phase}, furthest ${sim.S.best.toFixed(0)} m, run time ${(sim.S.time / 60).toFixed(1)} min, bell ${sim.S.bell.toFixed(0)}, falls ${sim.S.falls}, zones ${zones.join(' ')}, wall ${((Date.now() - t0) / 1000).toFixed(1)}s`);
console.log(JSON.stringify(seen));
if (sim.S.phase !== 'results') process.exit(1);

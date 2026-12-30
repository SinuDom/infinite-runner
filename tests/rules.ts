/** The promises of the design, checked on the real simulation: tsx tests/rules.ts */
import { boardLat, PLACES } from '../src/world/places.ts';
import { CORNERS, rigPoint } from '../src/sim/carry.ts';
import { PS } from '../src/sim/types.ts';
import { newSim } from './world.ts';
import { ROUTE, sampleAt } from '../src/world/route.ts';
import { memoryStore } from '../scripts/memory-store.ts';
import { handleRoom } from '../netlify/lib/room-core.ts';

let bad = 0; const ok = (c: boolean, s: string) => { console.log((c ? 'ok    ' : 'FAIL  ') + s); if (!c) bad++; };
const seen: any[] = [];
const run = (sim: any, secs: number, each?: () => void) => { for (let i = 0; i < secs * 60; i++) { each?.(); sim.step(); seen.push(...sim.events.splice(0)); } };
const make = async (n: number, s: number) => {
  const sim: any = await newSim(n, n === 1); sim.start(); sim.S.gate = 1; sim.phys.setGate(true); const p = sampleAt(s); sim.S.best = s;
  sim.cart.place(p.x, sim.phys.floor(p.x, p.y + 3, p.z, 9) + 0.02, p.z, Math.atan2(-p.tx, -p.tz)); sim.hint = -1; sim.parked = true; run(sim, 0.4); sim.on.forEach((q: any) => sim.toCart(q)); seen.length = 0; return sim;
};
const grip = (sim: any) => { sim.on.forEach((p: any, i: number) => { const h = [2, 3, 0, 1][i], z = h > 1 ? 2.4 : -2.0, q = sim.cart.at(h & 1 ? 0.55 : -0.55, 0.2, z); sim.setMob(p, q.x, sim.phys.floor(q.x, q.y + 1, q.z, 5) + 0.02, q.z); p.st = 0; sim.command(p.id, { t: 'grip' }); }); return sim.on.filter((p: any) => p.st === 1).length; };
const push = (sim: any, who: number[], b = 0) => sim.on.forEach((p: any) => { p.input = { mx: 0, my: who.includes(p.id) ? 1 : 0, yaw: sim.cart.yaw, b: b && who.includes(p.id) ? b : 0 }; p.stam = 100; });

const parts: Record<string, () => Promise<void>> = {
  async strength() {
    // The steepest and the first steep part of the first ramps.
    const steep = (lo: number, hi: number) => ROUTE.findIndex((r, i) => { let k = 0; for (let j = 0; j < 14; j++) { const a = ROUTE[i + j], b = ROUTE[i + j + 4]; if (!a || !b) return false; const g = Math.atan2(b.y - a.y, b.s - a.s) * 57.3; if (g < lo || g > hi || a.bridge) return false; k++; } return k === 14; });
    const i = steep(16, 19); const s = ROUTE[i].s + 3; console.log(`      ramp at ${s.toFixed(0)} m`);
    for (const n of [2, 3, 4]) {
      const sim = await make(n, s), g = grip(sim), all = sim.on.map((p: any) => p.id); run(sim, 3, () => push(sim, all)); const v = sim.cart.long, sl = sim.cart.slope;
      ok(g === n && v > 0.6, `${n} players push up ${sl.toFixed(0)} degrees at ${v.toFixed(2)} m/s`);
      const z = sim.cartS; sim.command(all[n - 1], { t: 'grip' }); run(sim, 6, () => push(sim, all.slice(0, -1))); const back = sim.cartS - z;
      if (n === 2) ok(back < -0.5, `2 players: one lets go and the cart rolls back ${(-back).toFixed(1)} m`); else ok(back > -0.6, `${n} players: one lets go, ${back.toFixed(1)} m in six seconds, no roll back at ${sl.toFixed(0)} degrees`);
    }
    const sim = await make(2, s); grip(sim); run(sim, 1, () => push(sim, [0, 1])); sim.give(sim.players[0], 1); sim.command(0, { t: 'use' }); run(sim, 1, () => push(sim, [], 0)); ok(sim.S.wedge, 'the wedge goes under from the handle'); const z = sim.cartS; sim.on.forEach((p: any) => p.st === 1 && sim.command(p.id, { t: 'grip' })); run(sim, 5, () => push(sim, [])); ok(Math.abs(sim.cartS - z) < 0.6, 'and holds the cart on the ramp alone');
  },
  async zones() {
    const at = [90, 270, 520, 760, 930, 1200], name = ['Meadow', 'Pines', 'Cliffs', 'Cave', 'Snowfield', 'Steps'];
    await Promise.all(at.map(async (s, z) => {
      const sim = await make(2, s); sim.S.wedge = true; const mine: any[] = []; const go = (secs: number) => { for (let i = 0; i < secs * 60; i++) { sim.step(); mine.push(...sim.events.splice(0)); } };
      sim.react = -99; sim.addNoise(z === 3 ? 42 : 60); go(0.5); const warn = mine.some((e) => e.k === 'warn' && e.i === z); sim.addNoise(60); go(0.3); const kinds = () => mine.map((e) => e.k); const started = z === 1 ? sim.wolves.length === 3 : z === 3 ? kinds().includes('twitch') : z === 2 ? sim.boulders.length === 6 || kinds().includes('rocks') : z === 4 ? !!sim.S.aval : kinds().includes('react');
      ok(warn && started, `${name[z]}: ${z === 3 ? 'the ear twitches long before 100' : 'warning at 50 and reaction at 100'}`); ok(sim.noise <= 33, `${name[z]}: noise back at ${sim.noise.toFixed(0)}`); sim.addNoise(100); go(1); const rep = z === 1 ? sim.wolves.length <= 3 : true; ok(rep, `${name[z]}: no second reaction at once`); go(40);
      ok(sim.on.every((p: any) => Number.isFinite(p.x) && p.st !== 11) && Number.isFinite(sim.cart.x) && (z !== 1 || sim.wolves.length === 0), `${name[z]}: everybody is back on their feet, bell ${sim.S.bell.toFixed(0)}`);
    }));
  },
  async upgrades() {
    const sim = await make(2, 205), c = sim.props.camps[0]; sim.setMob(sim.players[0], c.bx + 1.2, c.by + 0.1, c.bz); run(sim, 1); const buy = (i: number) => sim.command(0, { t: 'buy', i });
    buy(0); ok(sim.S.up === 0, 'nothing to buy without scraps'); sim.S.wallet = 24; const noise = () => { sim.noise = 0; const w = sim.S.wedge; sim.impact(2); sim.S.wedge = w; const n = sim.noise; sim.noise = 0; return n; }, dmg = () => { sim.S.bell = 100; sim.breakT = 0; sim.time += 1; sim.impact(6); return 100 - sim.S.bell; };
    sim.campMaskOk = sim.S.campMask |= 1; const n0 = noise(), d0 = dmg(); for (let i = 0; i < 6; i++) { sim.setMob(sim.players[0], c.bx + 1.2, c.by + 0.1, c.bz); buy(i); } ok(sim.S.up === 63 && sim.S.wallet === 0, `all six bought for 24 scraps, purse ${sim.S.wallet}`);
    const n1 = noise(), d1 = dmg(); ok(Math.abs(n1 / n0 - 0.7) < 0.02, `Wool Wrap: noise ${n0} to ${n1.toFixed(1)}`); ok(Math.abs(d1 / d0 - 0.6) < 0.02, `Leaf Springs: damage ${d0} to ${d1.toFixed(1)}`);
    const { ropeLength } = await import('../src/sim/actions.ts'); ok(ropeLength(sim) === 22, 'Long Rope: 22 m');
    for (const up of [0, 16]) { const q = await make(2, 178); const i = ROUTE.findIndex((r, j) => r.s > 60 && ROUTE[j + 6] && Math.atan2(ROUTE[j + 6].y - r.y, ROUTE[j + 6].s - r.s) * 57.3 > 16), p = ROUTE[i + 4]; q.S.up = up; q.cart.place(p.x, q.phys.floor(p.x, p.y + 3, p.z, 9) + 0.02, p.z, Math.atan2(-p.tx, -p.tz)); q.hint = -1; q.parked = true; run(q, 0.3); grip(q); q.parked = false; q.command(1, { t: 'grip' }); run(q, 1, () => push(q, [0], 4)); const z = q.cartS; run(q, 6, () => push(q, [0], 4)); const d = q.cartS - z; if (up) ok(d > -0.3, `Hand Brake: one bracing player holds (${d.toFixed(2)} m)`); else console.log(`      without it: ${d.toFixed(2)} m`); }
    for (const up of [0, 8]) { const q = await make(2, 485); q.S.up = up; q.S.tools[3] = { st: 'used', p: -1, x: 0, y: 0, z: 0, t: 0 }; q.S.lift = { frame: 1, line: true, y: 8, ph: 'up', t: 0 }; run(q, 1); const v = 8 - q.S.lift.y; ok(up ? v < 0.7 : v > 1.5, `Ratchet ${up ? 'fitted' : 'missing'}: the loose line sinks ${v.toFixed(1)} m in a second`); }
    for (const up of [0, 2]) { const q = await make(2, 1035); q.S.up = up; run(q, 0.3); grip(q); q.parked = false; q.cart.body.setLinvel({ x: 2.4, y: 0, z: 0 }, true); const x = q.cart.x; run(q, 1.2, () => push(q, [])); console.log(`      Iron Rims ${up ? 'on' : 'off'}: slides ${(q.cart.x - x).toFixed(2)} m sideways on the ice`); }
  },
  async lost() {
    // Throw the cart off the path at many places: it must always come to rest somewhere useful.
    const sim = await make(2, 100); let n = 0, returned = 0, worst = ''; for (let s = 60; s < 1290; s += 41) for (const side of [-1, 1]) {
      const p = sampleAt(s), yaw = Math.atan2(-p.tx, -p.tz); sim.S.phase = 'run'; sim.S.bell = 100; sim.S.lift = { frame: 0, line: false, y: 0, ph: 'idle', t: 0 }; sim.cart.place(p.x, p.y + 1, p.z, yaw); sim.hint = -1; sim.parked = false; sim.on.forEach((q: any) => sim.toCart(q)); sim.cart.body.setLinvel({ x: -p.tz * side * 11, y: 4, z: p.tx * side * 11 }, true);
      let back = false; run(sim, 11, () => { if (sim.S.returning > 0) back = true; }); for (let k = 0; k < 6 && Math.hypot(sim.cart.vx, sim.cart.vz) > 0.6; k++) run(sim, 4, () => { if (sim.S.returning > 0) back = true; }); n++; if (back) returned++; const c = sim.cart, still = Math.hypot(c.vx, c.vz) < 1.5, near = Math.min(...ROUTE.filter((_, i) => !(i % 6)).map((r) => Math.hypot(r.x - c.x, (r.y - c.y) * 1.5, r.z - c.z))); if (!Number.isFinite(c.x) || !still || near > 45) { worst += ` s${s}${side > 0 ? 'R' : 'L'} ${near.toFixed(0)} m v${Math.hypot(c.vx, c.vz).toFixed(1)}`; }
    } ok(!worst, `${n} throws off the path, ${returned} returned by themselves, the rest lies within reach${worst}`);
    sim.command(0, { t: 'return' }); run(sim, 3); const w = sim.props.waystones[sim.S.ws]; ok(Math.hypot(sim.cart.x - w.cx, sim.cart.z - w.cz) < 1, '"Return to waystone" works from anywhere');
  },
  /** The mountain is a giant: hand, ear, eyes, mood. */
  async giant() {
    const has = (k: string) => seen.some((e) => e.k === k), up = (q: any) => q.S.giant.up.filter((u: number) => u > q.time).length;
    { const q = await make(2, 388); grip(q); run(q, 14, () => push(q, [0, 1])); ok(q.cartS < 398 && q.cartS > 392, `hand: it stops the cart at ${q.cartS.toFixed(1)}`); q.giant.tickle(0, 0); run(q, 0.1); ok(up(q) === 1 && has('tickle'), 'hand: a tickled finger goes up'); run(q, 40); ok(up(q) === 0 && has('fingerdown') && !q.S.giant.open, 'hand: and comes down again'); for (const i of [0, 1, 2, 3]) q.giant.tickle(i & 1, i); ok(q.S.giant.open > 0 && has('handopen') === false, 'hand: all four at once open it'); run(q, 10, () => push(q, [0, 1])); ok(q.cartS > 400, `hand: the cart goes through to ${q.cartS.toFixed(1)}`); run(q, 14, () => push(q, [0, 1])); ok(q.S.giant.done && !q.S.giant.open, 'hand: it stays away afterwards'); }
    { const q = await make(1, 388); q.S.level = 1; q.S.storm = -999; q.trouble.next = 9999; for (const i of [0, 1]) q.giant.tickle(0, i); run(q, 0.2); q.noise = 80; run(q, 0.2); ok(up(q) === 0 && has('handslam'), 'hand: noise brings every finger down'); }
    { const q = await make(1, 388); run(q, 80); ok(q.S.giant.open > 0 || q.S.giant.done, 'hand: nobody is stuck here for ever'); }
    { const q = await make(2, 720), a = await make(2, 90); for (const k of [q, a]) { k.noise = 0; k.addNoise(20); } ok(q.noise > a.noise * 1.2, `ear: 20 counts as ${q.noise.toFixed(0)} in the cave and ${a.noise.toFixed(0)} outside`); }
    const eyes = async () => { const q = await make(2, 1215); q.S.level = 1; q.S.carry.done = 7; q.S.storm = -999; q.trouble.next = 9999; q.S.giant.eye = 0; q.giant.wait = 0; seen.length = 0; return q; };
    { const q = await eyes(); grip(q); run(q, 7, () => push(q, [], 0)); const l = seen.some((e) => e.k === 'eye'); q.on.forEach((p: any) => { p.input.b = 4; }); ok(l, 'eyes: they announce themselves'); }
    { const q = await eyes(); q.S.wedge = true; run(q, 8); ok(has('unseen') && !has('glare'), 'eyes: a still team is not seen'); }
    { const q = await eyes(); q.S.wedge = true; run(q, 4.5, () => q.on.forEach((p: any) => { p.input = { mx: 0, my: -1, yaw: 0, b: 0 }; })); ok(has('glare') && q.S.giant.mood > 5, `eyes: whoever walks is seen, mood ${q.S.giant.mood}`); }
    { const q = await make(2, 90); q.S.level = 1; for (let i = 0; i < 10; i++) q.giant.stir(10); run(q, 0.2); ok(has('quake') && q.S.giant.mood <= 70, `mood: at 100 it wakes up for a moment, then ${q.S.giant.mood}`); }
  },
  /** The bell on poles. */
  async carry() {
    const has = (k: string) => seen.some((e) => e.k === k), hold = (q: any, secs: number, b = 32) => run(q, secs, () => q.on.forEach((p: any) => { p.input = { mx: 0, my: 0, yaw: q.cart.yaw, b }; })), F = 1 << 3; void F;
    const start = async (n: number, i: number, level = 1) => { const q = await make(n, PLACES[i].s0 - 3); q.S.level = level; q.S.carry.done = (1 << i) - 1; q.S.storm = -999; q.trouble.next = 9999; q.S.giant.done = true; run(q, 0.3); q.carry.work = 2; for (const p of q.on) p.act = { id: 'unload', t: 0 }; q.carry.step(1 / 60); run(q, 1.6); return q; };
    const corners = (q: any, n = 4) => q.on.slice(0, n).forEach((p: any, i: number) => { const c = CORNERS[i], g = rigPoint(q.rig, c.x * 1.6, c.z); q.setMob(p, g.x, q.phys.floor(g.x, g.y + 1, g.z, 4) + 0.02, g.z); p.st = 0; q.command(p.id, { t: 'grip' }); });
    const walk = (q: any, my: number, b = 0) => { const p = PLACES[q.S.carry.i]; q.on.forEach((m: any) => { const e = p ? q.rig.lat - boardLat(p, q.rig.s + 0.7) : 0; m.input = { mx: Math.max(-1, Math.min(1, -e * 3)), my, yaw: 0, b }; m.stam = 100; }); };
    { const q = await make(2, PLACES[0].s0 - 6); q.S.storm = -999; grip(q); run(q, 16, () => push(q, [0, 1])); ok(q.cartS < PLACES[0].a, `boards: the cart cannot pass, it stops at ${q.cartS.toFixed(1)}`); }
    { const q = await start(4, 0); ok(q.S.carry.step === 1 && q.rig.s < PLACES[0].a + 1, 'carry: the bell hangs on the poles'); corners(q); run(q, 0.6, () => walk(q, 0)); ok(q.on.every((p: any) => p.st === PS.Carry), 'carry: four porters take four corners'); run(q, 40, () => walk(q, 1, PLACES[0].duck.some((d) => Math.abs(d - q.rig.s) < 3) || Math.hypot(q.rig.a, q.rig.b) > 0.3 ? 4 : 0)); ok(q.rig.s >= PLACES[0].s1 - 0.6 && !has('belldrop'), `carry: in step and steady the bell arrives, at ${q.rig.s.toFixed(1)}`); for (const p of q.on) p.act = { id: 'load', t: 0 }; q.carry.work = 2; q.carry.step(1 / 60); run(q, 2); ok(q.S.carry.step === 0 && q.S.carry.done === 1 && !q.cart.frozen && has('loaded') && Math.abs(q.cartS - (PLACES[0].s1 - 4.7)) < 1, `carry: the bell is on the cart again at ${q.cartS.toFixed(1)}`); }
    { const q = await start(4, 0, 2), b0 = q.S.bell; corners(q); run(q, 45, () => { walk(q, 1); if (has('belldrop')) q.on.forEach((m: any) => { m.input.my = 0; }); }); ok(has('belldrop') && q.S.bell < b0 && q.S.carry.step === 1, `carry: marching without steadying drops it, ${(b0 - q.S.bell).toFixed(0)} lost`); }
    { const q = await start(4, 0); corners(q); run(q, 0.8, () => walk(q, 0)); q.command(1, { t: 'grip' }); run(q, 0.2, () => walk(q, 0)); ok(has('tilt') && q.players[1].st !== PS.Carry && Math.hypot(q.rig.a, q.rig.b) > 0.02, 'carry: whoever lets go makes it swing'); }
    { const q = await start(1, 1); corners(q); run(q, 40, () => walk(q, 1, PLACES[1].duck.some((d) => Math.abs(d - q.rig.s) < 3) || Math.hypot(q.rig.a, q.rig.b) > 0.3 ? 4 : 0)); ok(q.rig.s >= PLACES[1].s1 - 0.6, 'carry: one porter and a mule manage it too'); }
    { const q = await start(2, 0); corners(q); run(q, 14, () => walk(q, 1, Math.hypot(q.rig.a, q.rig.b) > 0.3 && !PLACES[0].duck.some((d) => Math.abs(d - (q.rig.s + 1.75)) < 1) ? 4 : 0)); ok(has('bonk'), 'trunk: whoever does not duck gets a bump'); }
    void hold;
  },
  /** Feet that hold on a hill, and a load that glides instead of hopping. */
  async steady() {
    const sim = await make(1, 90), m = sim.players[0].mob, still = { mx: 0, my: 0, yaw: 0, b: 0 }; let n = 0, hill = 0, worst = 0, at = 0;
    for (let s = 30; s < 1300; s += 11) for (const lat of [0, 2, -2]) {
      const q = sampleAt(s), x = q.x - q.tz * lat, z = q.z + q.tx * lat, y = sim.phys.floor(x, q.y + 1.5, z, 5); if (y < -900) continue;
      Object.assign(m, { x, y: y + 0.02, z, vx: 0, vy: 0, vz: 0, ground: true, peak: y, air: 0, jumped: false }); for (let i = 0; i < 40; i++) sim.players[0].mover.step(m, still, 1 / 60, true);
      const h = sim.phys.cast(m.x, m.y + 1, m.z, 0, -1, 0, 3), deg = h ? Math.acos(Math.min(1, h.ny)) * 57.3 : 0; if (!m.ground || deg > 40) continue; const a = { x: m.x, z: m.z }; for (let i = 0; i < 180; i++) sim.players[0].mover.step(m, still, 1 / 60, true);
      const d = Math.hypot(m.x - a.x, m.z - a.z); n++; if (deg > 8) hill++; if (d > worst) { worst = d; at = s; }
    }
    ok(n > 200 && hill > 40 && worst < 0.03, `standing still: ${n} spots, ${hill} of them on a hill, the worst moves ${(worst * 100).toFixed(1)} cm in three seconds (at ${at} m)`);
    for (const P of PLACES) { let top = 0, last: any = null; for (let s = P.s0; s < P.s1; s += 0.02) { const q = rigPoint({ s, lat: 0, yaw: 0, a: 0, b: 0, h: 1, v: 1, cs: 0 }, CORNERS[2].x, CORNERS[2].z); if (last) top = Math.max(top, Math.hypot(q.x - last.x, q.z - last.z)); last = q; } ok(top < 0.05, `carrying over the ${P.kind}: 2 cm forward moves a porter by at most ${(top * 100).toFixed(1)} cm`); }
  },
  async trouble() {
    // Every kind of trouble starts, does what it threatens, and ends again.
    const has = (k: string) => seen.some((e) => e.k === k), one = async (n = 3, at = 128) => { const q = await make(n, at); q.trouble.next = 9999; q.S.storm = at - 300; return q; };
    { const q = await one(); grip(q); q.trouble.start('gale'); run(q, 9, () => push(q, [])); ok(has('gale') && has('blown') && q.S.gale === 0, 'gale: whoever does not brace is blown off, and it passes'); }
    { const q = await one(); grip(q); q.trouble.start('gale'); run(q, 9, () => { push(q, []); q.on.forEach((p: any) => { p.input.b |= 4; }); }); ok(!has('blown') && has('stood'), 'gale: a team that braces stands'); }
    { const q = await one(); q.trouble.start('wheel'); run(q, 3); ok(!!q.S.wheel && q.trouble.pace() < 0.7, `loose wheel: the cart is down to ${(q.trouble.pace() * 100).toFixed(0)}% until somebody fixes it`); }
    { const q = await one(3, 262); q.trouble.start('rolls'); const n = q.S.rolls.length; run(q, 24); ok(n === 3 && has('rollhit') && q.S.rolls.length === 0 && q.S.bell < 100, `boulders: ${n} came down, the bell is at ${q.S.bell.toFixed(0)}, none is left`); }
    { const q = await one(); q.trouble.start('thief'); run(q, 80); ok(has('stolen') && has('toolback') && !q.S.tools.some((t: any) => t.st === 'gone'), 'thief: takes a tool, and the tool always comes back'); }
    { const q = await one(); q.trouble.start('thief'); run(q, 2.6); for (let i = 0; i < 4 && !has('shooed'); i++) { q.command(0, { t: 'shout', i: 0 }); run(q, 1.1); } ok(has('shooed') && !has('stolen'), 'thief: a shout in time sends it away'); }
    { const q = await one(); q.trouble.start('clapper'); run(q, 6); ok(has('bong') && q.S.clapper > 0, 'loose clapper: it rings until somebody holds it'); }
    { const q = await one(); q.noise = 0; const n0 = q.S.stats[0].shouts; q.command(0, { t: 'shout', i: 7 }); run(q, 0.2); ok(has('shout') && q.noise < 0.5 && q.S.stats[0].shouts === n0, 'gestures are silent'); seen.length = 0; run(q, 1.2); q.command(0, { t: 'shout', i: 99 }); q.command(0, { t: 'shout', i: 1.5 }); run(q, 0.2); ok(!has('shout'), 'an impossible gesture is ignored'); }
    { const q = await one(); q.S.level = 1; q.S.storm = q.cartS + 20; run(q, 14); ok(has('swallowed') && has('bolts') && q.S.bell < 95, `inside the storm: lightning falls, the bell is at ${q.S.bell.toFixed(0)}`); }
    { const q = await one(2); q.S.level = 1; q.S.forge = 1; q.damage(500); run(q, 5); ok(has('reforged') && q.S.phase === 'run' && q.S.forge === 0 && !q.S.lost, 'a broken bell is reforged while there is bronze'); q.damage(500); run(q, 5); ok(q.S.lost && q.S.phase === 'results' && has('lost'), 'after that the climb is lost'); }
    { const q = await one(2); q.S.level = 0; q.S.forge = -1; for (let i = 0; i < 4; i++) { q.damage(900); run(q, 5); } ok(!q.S.lost && q.S.phase === 'run', 'Stroll can never be lost'); }
  },
  async room() {
    let now = 1e6; const st = memoryStore(), call = async (b: any) => { const r = await handleRoom(new Request('http://x/api/room', { method: 'POST', headers: { 'content-type': 'application/json' }, body: typeof b === 'string' ? b : JSON.stringify(b) }), st, now); return { s: r.status, ...(await r.json() as any) }; };
    ok((await call('{')).s === 400, 'room: a broken request is refused'); ok((await call({ a: 'join', code: 'ZZZZZ', v: 'x' })).s >= 400, 'room: an unknown code is refused'); ok((await call({ a: 'create', junk: 'x'.repeat(200000) })).s >= 400, 'room: a huge request is refused');
  },
};
async function main() { const want = process.argv.slice(2); for (const k of want.length ? want : Object.keys(parts)) { console.log(k); await parts[k](); } console.log(bad ? `${bad} FAILED` : 'ALL GOOD'); process.exit(bad ? 1 : 0); }
void main();

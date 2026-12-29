/**
 * The mountain is a giant, fast asleep. Its chest lifts the ledge road, a hand lies across the pines,
 * the cave is its ear, and near the top it may open its eyes. Loud teams meet a grumpier one.
 * Everything that moves follows from the clock and the shared state, so all screens agree.
 */
import { clamp, clamp01, dist2d, hypot, smoothstep } from '../core/math.ts';
import { CHEST, EAR, EYES, HAND, spot } from '../world/places.ts';
import type { Phys } from './phys.ts';
import type { Sim } from './sim.ts';
import { GALE } from './trouble.ts';
import { PS, type Shared } from './types.ts';

export const BREATH = 9;
/** 0 empty, 1 full, and whether it is drawing breath (1) or letting go (-1). */
export function breathAt(time: number) {
  const u = (time % BREATH) / BREATH; const v = u < 0.4 ? smoothstep(0, 0.4, u) : u < 0.5 ? 1 : 1 - smoothstep(0.5, 0.92, u);
  return { v, dir: u < 0.4 ? Math.sin((u / 0.4) * Math.PI) : u > 0.5 && u < 0.92 ? -Math.sin(((u - 0.5) / 0.42) * Math.PI) : 0 };
}
/** How much of the breathing is felt at this route metre. */
export const chestAt = (s: number) => smoothstep(CHEST.a, CHEST.a + 14, s) * smoothstep(CHEST.b, CHEST.b - 10, s);
/** Seconds: lids tremble, eyes are open, lids close. */
export const EYE = { warn: 2.3, look: 3.2, shut: 0.9 };
/** 0 shut to 1 wide open. */
export function eyeAt(S: Shared, time: number) {
  const g = S.giant; if (S.phase === 'ending' && S.end.step >= 4) return clamp01((S.end.t - 1) / 3); if (S.phase === 'results' && !S.lost) return 1; if (!g.eye) return 0; const q = time - g.eye;
  return q < EYE.warn ? 0.10 * clamp01(q * 2) * (0.6 + 0.4 * Math.sin(q * 11)) : q < EYE.warn + EYE.look ? 0.1 + 0.9 * clamp01((q - EYE.warn) * 5) : clamp01(1 - (q - EYE.warn - EYE.look) / EYE.shut);
}
/** Is anybody being watched right now? */
export const watched = (S: Shared, time: number) => { const q = time - S.giant.eye; return !!S.giant.eye && q > EYE.warn + 0.25 && q < EYE.warn + EYE.look; };
export const fingerUp = (S: Shared, i: number, time: number) => S.giant.open > 0 || S.giant.done || (S.giant.up[i] > 0 && time < S.giant.up[i]);
export const newGiant = (): Shared['giant'] => ({ mood: 0, up: [0, 0, 0, 0], open: 0, done: false, eye: 0, twitch: 0 });
/** Per level: how fast it wakes, breath in newtons, how long a finger stays up, seconds between looks. */
const WAKE = [0.45, 1, 1.35], PULL = [180, 430, 560], STAY = [1.7, 1, 0.8], LOOK = [[24, 34], [11, 17], [8, 13]];

/** Solid fingers. The host also keeps them from landing on a head; guests only follow. */
export function fingerWalls(phys: Phys, S: Shared, time: number, walls: boolean[], someone?: (i: number) => boolean) {
  for (let i = 0; i < 4; i++) { const want = S.phase === 'run' && !fingerUp(S, i, time) && (walls[i] || !someone?.(i)); if (want === !!walls[i]) continue; walls[i] = want; const q = spot(HAND.s, HAND.lat[i]); phys.wall('finger' + i, want ? { x: q.x, y: q.y + 1.2, z: q.z, yaw: q.yaw, hx: 0.62, hy: 1.8, hz: 0.6 } : null); }
}
export class GiantMind {
  private wait = 6; private seen = false; private near = 0; private told = 0; private twitchT = 0; private walls = [false, false, false, false]; private barrier = false; private loud = false;
  constructor(private sim: Sim) {}
  get mood() { return this.sim.S.giant.mood; }
  private set(d: Partial<Shared['giant']>) { this.sim.S.giant = { ...this.sim.S.giant, ...d }; }
  reset(done: boolean) { this.set({ ...newGiant(), mood: this.mood, done }); this.wait = 6; this.near = 0; this.twitchT = 0; }
  /** Wake it up a little, or let it sink back. */
  stir(n: number) { const S = this.sim.S; if (S.phase !== 'run') return; const m = clamp(this.mood + (n > 0 ? n * WAKE[S.level] : n), 0, 100); if (m >= 60 && this.mood < 60) this.sim.emit('grumpy', {}); this.exact = m; this.set({ mood: m }); if (m >= 100) this.tantrum(); }
  private exact = 0;
  private tantrum() { const w = this.sim, c = w.cart; this.set({ mood: 68 }); w.emit('quake', { x: c.x, y: c.y, z: c.z, v: 1 }); w.teach('quake', 'You woke it up! Quiet teams have a sleeping mountain.'); if (w.S.inCamp < 0 && !w.S.lift.line) { w.dropRocks(3); this.jolt(1.5); } }
  private jolt(v: number) { const w = this.sim, c = w.cart; if (c.frozen || w.S.wedge) return; const s = w.rand() < 0.5 ? -1 : 1, q = c.body.linvel(); c.body.setLinvel({ x: q.x + c.right.x * s * v, y: q.y + 0.5, z: q.z + c.right.z * s * v }, true); }

  /** Extra force along the road, in newtons, positive uphill. */
  pull() { const w = this.sim, S = w.S, k = chestAt(w.cartS); if (!k) return 0; const b = breathAt(w.time).dir, f = PULL[S.level] * (0.75 + this.mood / 160) * k; return b > 0 ? -f * b : -b * f * 0.6; }

  tickle(p: number, i: number) {
    const w = this.sim, S = w.S, g = S.giant; if (g.open || g.done || fingerUp(S, i, w.time)) return; const n = w.on.length, stay = [0, 15, 10.5, 8.5, 7.5][n] * STAY[S.level] * (1 - this.mood * 0.003), up = [...g.up]; up[i] = +(w.time + stay).toFixed(2); this.set({ up }); S.stats[p].tickles++;
    const q = spot(HAND.s, HAND.lat[i]); w.emit('tickle', { p, i, x: q.x, y: q.y + 2, z: q.z });
    if (up.every((t) => t > w.time)) { this.set({ open: +w.time.toFixed(2) }); w.emit('handopen', { x: q.x, y: q.y + 4, z: q.z }); w.teach('handgo', 'It lifts the hand to scratch itself. Go, go!'); } else w.teach('hand2', w.on.length > 1 ? 'All four fingers have to be up at the same time.' : 'All four fingers have to be up at the same time. Be quick!');
  }
  private stepHand(dt: number) {
    const w = this.sim, S = w.S, g = S.giant, s = w.cartS, d = HAND.s - s, t = w.time;
    const someone = (i: number) => { const q = spot(HAND.s, HAND.lat[i]); return w.on.some((p) => dist2d(p, q) < 1.25 && Math.abs(p.y - q.y) < 2.5); };
    if (!g.done && !g.open) {
      if (d > 0 && d < 16) { this.near += dt; w.teach('hand', 'A stone hand holds the road. It feels warm, and a little ticklish.'); }
      if (w.noise > 60 && g.up.some((u) => u > t)) { this.set({ up: [0, 0, 0, 0] }); const q = spot(HAND.s, 0); w.emit('handslam', { x: q.x, y: q.y, z: q.z }); w.teach('handloud', 'Too loud! The fingers slam down again.'); }
      for (let i = 0; i < 4; i++) if (g.up[i] > 0 && g.up[i] <= t) { const up = [...g.up]; up[i] = 0; this.set({ up }); const q = spot(HAND.s, HAND.lat[i]); w.emit('fingerdown', { i, x: q.x, y: q.y, z: q.z }); break; }
      // Nobody is stuck here for ever: after a while the giant turns over in its sleep.
      if (this.near > [70, 130, 150][S.level]) { this.set({ open: +t.toFixed(2) }); const q = spot(HAND.s, 0); w.emit('handopen', { x: q.x, y: q.y + 4, z: q.z }); this.near = 0; }
    } else if (g.open && !g.done) {
      const under = Math.abs(s - HAND.s - 3) < 9 || w.on.some((p) => { const q = spot(HAND.s, 0); return dist2d(p, q) < 6; });
      if (s > HAND.s + 9.5) { this.set({ done: true, open: 0, up: [0, 0, 0, 0] }); const q = spot(HAND.s, 0); w.emit('handdone', { x: q.x, y: q.y, z: q.z }); }
      else if (t - g.open > 26 && !under) { this.set({ open: 0, up: [0, 0, 0, 0] }); const q = spot(HAND.s, 0); w.emit('handslam', { x: q.x, y: q.y, z: q.z }); }
    }
    // Every finger is solid while it is down. It never comes down on a head.
    fingerWalls(w.phys, S, t, this.walls, someone);
    const block = !g.done && !g.open; if (block !== this.barrier) { this.barrier = block; const q = spot(HAND.s - 1.2, 0); w.phys.wall('hand', block ? { x: q.x, y: q.y + 1.2, z: q.z, yaw: q.yaw, hx: 5.6, hy: 1.6, hz: 0.5 } : null, true); }
  }
  /** Inside the ear every sound counts for more. */
  inEar() { const s = this.sim.cartS; return s > EAR.a && s < EAR.b && this.sim.S.phase === 'run'; }
  private stepEar(dt: number) {
    const w = this.sim, S = w.S, c = w.cart; this.twitchT -= dt; if (!this.inEar()) return; w.teach('ear', 'The cave listens. It is an ear! In here every sound counts double.');
    if (w.noise > 55 && this.twitchT <= 0 && w.time > w.dull) { this.twitchT = 12; w.noise = 32; this.set({ twitch: +w.time.toFixed(2) }); this.stir(7); w.emit('twitch', { x: c.x, y: c.y + 3, z: c.z }); w.teach('twitch', 'The ear twitches! Everybody hush. Shhh helps.'); if (S.level > 0) { this.jolt(1.1); w.carry.kick(0.28); w.dropRocks(3, 2); } }
  }
  /** Red light, green light, with a mountain. */
  private stepEyes(dt: number) {
    const w = this.sim, S = w.S, g = S.giant, s = w.cartS, on = s > EYES.a && s < EYES.b && S.returning <= 0 && !S.tipped && S.phase === 'run'; if (!g.eye) {
      if (!on) { this.wait = Math.max(this.wait, 5); return; } this.wait -= dt; if (this.wait > 0 || S.gale) return; this.seen = false; this.set({ eye: +w.time.toFixed(2) }); const q = spot(EYES.s, 0); w.emit('eye', { x: q.x, y: q.y + 8, z: q.z }); w.teach('eye', 'It is waking up! When the eyes open, nobody moves.'); return;
    }
    const q = w.time - g.eye; if (watched(S, w.time) && !this.seen) {
      const c = w.cart, moving = !c.frozen && c.speed > 0.42, rig = S.carry.step === 1 && Math.abs(w.rig.v) > 0.4; let who = w.on.find((p) => p.st === PS.Walk && hypot(p.vx, p.vz) > 1.1 && p.ground)?.id ?? -1; if (moving) who = w.on.find((p) => p.st === PS.Grip && Math.abs(p.input.my) > 0.2)?.id ?? who;
      if (moving || rig || who >= 0) { this.seen = true; this.stir(12); if (who >= 0) S.stats[who].seen++; w.emit('glare', { p: who, x: c.x, y: c.y, z: c.z }); this.set({ eye: +(w.time - EYE.warn - EYE.look + 0.7).toFixed(2) }); S.gale = +(w.time - GALE.warn + 1.1).toFixed(2); if (S.storm > -900) S.storm += [0, 7, 12][S.level]; w.teach('glare', 'It saw you, and it snorts. Brace!'); }
    }
    if (q > EYE.warn + EYE.look + EYE.shut) { if (!this.seen) { w.emit('unseen', {}); this.stir(-6); } this.set({ eye: 0 }); const [a, b] = LOOK[S.level]; this.wait = (a + w.rand() * (b - a)) * (1 - this.mood * 0.0035); }
  }
  step(dt: number) {
    const w = this.sim, S = w.S; if (S.phase !== 'run') return; const n = w.noise;
    if (Math.abs(this.exact - this.mood) > 1) this.exact = this.mood;
    const d = n > 50 ? (n - 50) * 0.036 * WAKE[S.level] : n < 14 ? -[0.4, 0.1, 0.06][S.level] : 0; this.exact = clamp(this.exact + d * dt, 0, 100); if (Math.abs(this.exact - this.mood) >= 0.5) { if (this.exact >= 60 && this.mood < 60) w.emit('grumpy', {}); this.set({ mood: +this.exact.toFixed(1) }); if (this.exact >= 99.5) { this.exact = 68; this.tantrum(); } }
    if (chestAt(w.cartS) > 0.5) w.teach('breath', 'The road rises and falls. Push hard when the mountain breathes out.');
    this.loud = n > 50; this.stepHand(dt); this.stepEar(dt); this.stepEyes(dt);
  }
}

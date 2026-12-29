/**
 * Carrying the bell. Three stretches of old boards hold the cart or the bell, never both. The team lifts
 * the bell onto poles, everybody takes a corner, and a mule helps wherever hands are missing.
 */
import { clamp, clamp01, hypot, lerp } from '../core/math.ts';
import { boardLat, PLACES, spot } from '../world/places.ts';
import { quatYPR } from './phys.ts';
import type { Sim } from './sim.ts';
import { B, PS, type RigDyn, type Shared } from './types.ts';

/** Where the porters stand, in the frame's own space: front left, front right, back left, back right. */
export const CORNERS = [{ x: -0.80, z: -1.75 }, { x: 0.80, z: -1.75 }, { x: -0.80, z: 1.75 }, { x: 0.80, z: 1.75 }];
/** Swing at which the bell comes off its hook, in radians. */
export const LIMIT = 0.86;
/** Seconds the bell needs from the cart to the poles, and back. */
export const HOIST = 1.3;
const OMEGA2 = 9.81 / 1.45, HURT = [4, 8, 11], WILD = [0.7, 1.22, 1.4];
export const newCarry = (): Shared['carry'] => ({ i: -1, step: 0, t: 0, done: 0, fall: 0 });
export const newRig = (): RigDyn => ({ s: 0, lat: 0, yaw: 0, a: 0, b: 0, h: 0, v: 0, cs: 0 });
/** The bell frame in the world: height of the ground under it and its heading. */
export function rigAt(r: RigDyn) { const q = spot(r.s, r.lat); return { ...q, yaw: q.yaw + r.yaw }; }
export function rigPoint(r: RigDyn, x: number, z: number) { const q = rigAt(r), c = Math.cos(q.yaw), s = Math.sin(q.yaw), dx = x * c + z * s, dz = -x * s + z * c; return { x: q.x + dx, y: q.y + (dx * q.tx + dz * q.tz) * q.slope, z: q.z + dz, yaw: q.yaw }; }
/** Places that already lie behind a route metre, as bits. */
export const PLACES_OF = (s: number) => PLACES.reduce((m, p, i) => (p.s1 <= s ? m | (1 << i) : m), 0);
/** The place whose boards block the cart right now, or -1. */
export const placeAt = (S: Shared, s: number) => PLACES.findIndex((p, i) => !(S.carry.done & (1 << i)) && s > p.s0 - 9 && s < p.s0 + 1.5);

export class Carrying {
  rig = newRig(); private va = 0; private vb = 0; private lv = 0; private work = 0; private ph = 0; private slip = 0; private from = 0; private to = 0; private walls = 0; private clang = 0; private clean = true; private ducked = 0;
  constructor(private sim: Sim) {}
  get active() { return this.sim.S.carry.step > 0; }
  private set(d: Partial<Shared['carry']>) { this.sim.S.carry = { ...this.sim.S.carry, ...d }; }
  get hands() { return this.sim.on.filter((p) => p.st === PS.Carry); }
  /** Stop everything, the bell is back on the cart. */
  cancel() { for (const p of this.hands) this.sim.letGo(p); if (this.active) this.sim.cart.frozen = false; this.set({ i: -1, step: 0, t: 0, fall: 0 }); this.work = 0; }
  kick(k: number) { if (this.sim.S.carry.step !== 1 || !this.hands.length) return; const a = this.sim.rand() * 6.28; this.va += Math.cos(a) * k * 2.6; this.vb += Math.sin(a) * k * 2.6; }
  /** Somebody left the corner while the others are walking. */
  lost(id: number) { const n = this.hands.filter((p) => p.id !== id).length; if (this.sim.S.carry.step === 1 && n > 0 && this.rig.h > 0.5) { this.kick(0.32); this.sim.emit('tilt', { p: id }); } }
  /** The cart cannot roll away while it waits at the boards. */
  docked() { const w = this.sim, i = placeAt(w.S, w.routeS); return i >= 0 && PLACES[i].s0 - w.routeS < 5.5; }

  private stepWalls() {
    const S = this.sim.S; let m = 0; PLACES.forEach((_, i) => { if (!(S.carry.done & (1 << i))) m |= 1 << i; }); if (m === this.walls) return;
    PLACES.forEach((p, i) => { const on = m & (1 << i); if (on === (this.walls & (1 << i))) return; const q = spot(p.s0 + 1.6, 0); this.sim.phys.wall('boards' + i, on ? { x: q.x, y: q.y + 0.9, z: q.z, yaw: q.yaw, hx: 7, hy: 1.6, hz: 0.25 } : null, true); }); this.walls = m;
  }
  /** Holding F together: unloading and loading. */
  private hold(dt: number, id: string, secs: number) { const w = this.sim, n = w.on.filter((p) => p.act?.id === id).length; this.work = n ? this.work + (dt / secs) * (0.55 + 0.45 * n) : Math.max(0, this.work - dt); if (n) w.righting = clamp01(this.work); if (this.work < 1) return false; this.work = 0; w.righting = 0; for (const p of w.on) if (p.act?.id === id) p.act = null; return true; }

  step(dt: number) {
    const w = this.sim, S = w.S, c = w.cart, r = this.rig; if (S.phase !== 'run') return; this.stepWalls();
    if (!S.carry.step) {
      const i = placeAt(S, w.routeS); if (i < 0) { this.work = 0; return; } if (S.returning > 0 || S.tipped) return;
      w.teach('boards' + i, ['Old boards. They hold the cart or the bell, not both. Stop, and lift the bell off.', 'More boards, and the ear is listening. Carry the bell without a sound.', 'The ramp has crumbled. One last time, carry the bell.'][i]);
      if (this.hold(dt, 'unload', 2.4)) { const p = PLACES[i]; for (const q of w.on) if (q.st === PS.Grip || q.st === PS.Ride) w.letGo(q); if (S.wedge) { S.wedge = false; w.hookTool(1); } S.wheel = null; S.clapper = 0; S.rolls = []; Object.assign(r, { s: p.s0 + 3.4, lat: 0, yaw: 0, a: 0, b: 0, h: 0, v: 0, cs: w.routeS }); this.va = this.vb = this.lv = 0; this.clean = true; this.set({ i, step: 1, t: +w.time.toFixed(2), fall: 0 }); w.emit('unload', { x: c.x, y: c.y + 2, z: c.z }); w.teach('corner', 'Everybody take a corner with E. The mule helps where hands are missing.'); }
      return;
    }
    const p = PLACES[S.carry.i], hoist = w.time - S.carry.t < HOIST;
    if (S.carry.step === 2) { this.moveCart(dt, p.s1 - 4.7); if (w.time - S.carry.t >= HOIST) { const i = S.carry.i; c.frozen = false; w.parked = true; w.resetHint(); this.set({ i: -1, step: 0, t: 0, fall: 0, done: S.carry.done | (1 << i) }); w.emit('loaded', { x: c.x, y: c.y + 2, z: c.z, v: this.clean ? 1 : 0 }); if (this.clean) { S.wallet++; S.bell = Math.min(100, S.bell + 4); } } return; }
    // ---- on the way
    const g = this.hands, n = g.length; this.moveCart(dt, r.s >= p.s1 - 0.8 ? p.s1 - 4.7 : Math.max(p.s0 - 4.6, Math.min(p.s1 - 4.7, r.s - 12.4)));
    if (S.carry.fall) { const k = clamp01((w.time - S.carry.fall) / 1.5), e = 1 - (1 - k) * (1 - k); r.s = lerp(this.from, this.to, e); r.h = 0; r.a = r.b = r.v = 0; if (k >= 1) this.set({ fall: 0 }); return; }
    if (hoist) return;
    r.h = clamp01(r.h + (n ? dt / 0.5 : -dt / 0.45)); const team = w.on.length, my = (q: (typeof g)[0]) => clamp(q.input.my, -0.7, 1), steady = n ? g.filter((q) => q.input.b & B.Brace).length / n : 1; let v = 0, u = 0; for (const q of g) { v += my(q) / n; u += clamp(q.input.mx, -1, 1) / n; }
    const slope = Math.max(0, p.kind === 'stairs' && r.s < p.b ? 19 : 0), top = 1.42 * (0.62 + 0.38 * Math.min(1, n / team)) * (1 - slope * 0.013), goal = r.h > 0.8 ? v * top * (1 - steady * 0.52) : 0, acc = clamp(goal - r.v, -1.9 * dt, 1.5 * dt); r.v += acc;
    const lg = r.h > 0.8 ? u * 0.62 : 0; const la = clamp(lg - this.lv, -2.2 * dt, 2.2 * dt); this.lv += la;
    if (r.v > 0.1) for (const q of g) S.stats[q.id].carried += r.v * dt;
    r.s += r.v * dt; r.lat += this.lv * dt; r.yaw = lerp(r.yaw, -Math.atan2(this.lv, Math.max(0.9, r.v)) * 0.7, 1 - Math.exp(-4 * dt)); r.s = clamp(r.s, p.s0 + 3.4, p.s1); if (r.s <= p.s0 + 3.4 || r.s >= p.s1) r.v *= 0.8;
    // Off the boards: a foot goes through.
    this.slip -= dt; const mid = boardLat(p, r.s), off = r.lat - mid, on = r.s > p.a && r.s < p.b, lim = on ? p.half : 2.2; if (Math.abs(off) > lim) { r.lat = mid + Math.sign(off) * lim; this.lv = -Math.sign(off) * 0.2; if (on && this.slip <= 0 && r.h > 0.5) { this.slip = 1.4; this.vb += Math.sign(off) * 0.95 * WILD[S.level]; const q = rigPoint(r, Math.sign(off) * 0.9, 0); w.addNoise(6, q.x, q.y, q.z); w.emit('slip', { x: q.x, y: q.y, z: q.z }); } }
    // Low trunks: everybody ducks, or somebody gets a bump.
    for (const d of p.duck) for (const q of g) { if (q.st !== PS.Carry) continue; const cs = r.s - CORNERS[q.handle].z; if (Math.abs(cs - d) < 0.28 && !(q.input.b & B.Brace) && Math.abs(r.v) > 0.15 && q.hit < w.time) { q.hit = w.time + 2; w.emit('bonk', { p: q.id, x: q.x, y: q.y + 1.4, z: q.z, i: 1 }); this.kick(0.24); w.tumble(q, -spot(r.s, 0).tx * 1.5, 2, -spot(r.s, 0).tz * 1.5, 1); } }
    if (p.duck.some((d) => d - r.s > 1 && d - r.s < 6)) w.teach('duck', 'A low trunk! Hold the right mouse button to duck, all of you.');
    // The bell is a pendulum. Full marching speed is its own rhythm, so it swings higher and higher.
    if (n && this.hands.length) {
      const wild = WILD[S.level], damp = 0.16 + 2.5 * steady + (n > 1 ? 0 : 0.05); this.ph += dt * 2.6 * (0.35 + 0.65 * clamp01(r.v / (1.42 * 0.8))); const march = r.v > 0.75 ? ((r.v - 0.75) / 0.5) * 0.62 * wild * (1 - steady) : 0;
      const fr = g.filter((q) => q.handle < 2), ba = g.filter((q) => q.handle > 1), le = g.filter((q) => !(q.handle & 1)), ri = g.filter((q) => q.handle & 1), av = (l: typeof g) => (l.length ? l.reduce((m, q) => m + (q.input.b & B.Brace ? my(q) * 0.45 : my(q)), 0) / l.length : v), dfb = fr.length && ba.length ? av(fr) - av(ba) : 0, dlr = le.length && ri.length ? av(le) - av(ri) : 0;
      const gust = w.gustAt(rigAt(r).x, rigAt(r).y, rigAt(r).z), gk = hypot(gust.x, gust.z);
      this.va += (-OMEGA2 * Math.sin(r.a) - damp * this.va + march * Math.sin(this.ph) + dfb * 1.7 * wild) * dt - (acc / 1.45) * 1.15; this.vb += (-OMEGA2 * Math.sin(r.b) - damp * this.vb + march * 0.45 * Math.sin(this.ph + 1.9) + dlr * 1.7 * wild + gk * 1.6) * dt - (la / 1.45) * 0.9;
    } else { this.va *= Math.exp(-6 * dt); this.vb *= Math.exp(-6 * dt); r.a *= Math.exp(-5 * dt); r.b *= Math.exp(-5 * dt); }
    r.a += this.va * dt; r.b += this.vb * dt; const sw = hypot(r.a, r.b); this.clang -= dt;
    if (n && sw > 0.62 && this.clang <= 0) { this.clang = 1.2; w.addNoise(9, w.cart.x, w.cart.y, w.cart.z); const q = rigAt(r); w.emit('bong', { v: 0.7, x: q.x, y: q.y + 1.2, z: q.z }); w.teach('swing', 'It swings too much! Hold the right mouse button to steady it.'); }
    if (sw > LIMIT && n) this.drop(p.s0 + 3.4);
    if (r.s >= p.s1 - 0.4 && n && !this.ducked) { this.ducked = 1; w.emit('arrived', {}); w.teach('load', 'Set it down, then hold F together to load the bell again.'); } if (r.s < p.s1 - 2) this.ducked = 0;
    if (r.s >= p.s1 - 0.6 && r.cs >= p.s1 - 5 && this.hold(dt, 'load', 2.4)) { for (const q of this.hands) w.letGo(q); this.set({ step: 2, t: +w.time.toFixed(2) }); const q = rigAt(r); w.emit('unload', { x: q.x, y: q.y + 1.5, z: q.z, i: 1 }); }
    if (S.best < r.s) S.best = r.s;
  }
  private drop(min: number) {
    const w = this.sim, S = w.S, r = this.rig, q = rigAt(r); this.from = r.s; this.to = Math.max(min, r.s - (q.slope > 0.2 ? 7 : 2.6)); this.va = this.vb = this.lv = 0; this.clean = false; for (const p of this.hands) { S.stats[p.id].drops++; w.letGo(p); w.tumble(p, (w.rand() - 0.5) * 4, 2.6, (w.rand() - 0.5) * 4, 1.1, false); }
    this.set({ fall: +w.time.toFixed(2) }); w.emit('belldrop', { x: q.x, y: q.y, z: q.z, v: 5 }); w.addNoise(34, q.x, q.y, q.z); w.giant.stir(6); w.damage(HURT[S.level] / [1, 1.4, 1.75][S.level]); w.teach('belldrop', 'The bell broke loose! Walk in step, and steady it before it swings too far.');
  }
  /** The second mule brings the empty cart along. */
  private moveCart(dt: number, goal: number) { const w = this.sim, S = w.S, c = w.cart, r = this.rig, d = goal - r.cs, k = clamp(d, -1.6 * dt, (d > 2.5 ? 2.3 : 1.45) * dt); r.cs += k; const pl = PLACES[S.carry.i], bl = boardLat(pl, r.cs), turn = Math.atan2(boardLat(pl, r.cs + 0.4) - boardLat(pl, r.cs - 0.4), 0.8), q = spot(r.cs, bl), f = w.phys.floor(q.x, q.y + 1.5, q.z, 4), y = f > -900 && Math.abs(f - q.y) < 0.6 ? f : q.y; c.frozen = true; this.cy = Math.abs(this.cy - y) > 1 ? y : lerp(this.cy, y, 1 - Math.exp(-8 * dt)); c.pose(q.x, this.cy + 0.02, q.z, quatYPR(q.yaw - turn, Math.atan(q.slope))); c.long = k / dt; }
  private cy = -99;
  /** Porters at the corners take their place from the frame. */
  place() { const w = this.sim, r = this.rig; for (const p of w.on) { if (p.st !== PS.Carry) continue; const k = CORNERS[p.handle], q = rigPoint(r, k.x, k.z), f = w.phys.floor(q.x, q.y + 1.3, q.z, 4), y = f > -900 ? f : q.y, e = p.t < 0.3 ? 0.25 : 1; p.x = lerp(p.x, q.x, e); p.z = lerp(p.z, q.z, e); p.y = lerp(p.y, y, 0.4); p.yaw = q.yaw; const m = rigAt(r); p.vx = m.tx * r.v; p.vz = m.tz * r.v; p.vy = 0; p.ground = true; } }
}

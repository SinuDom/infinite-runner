/**
 * What keeps the climb exciting: heaving in rhythm, the storm behind the team, and trouble on the road.
 * Runs at the host only. Everything drawn from it lives in the shared state, so guests see the same.
 */
import { clamp, clamp01, dist2d, hypot, lerp, rng } from '../core/math.ts';
import { CAMPS, LIFTS } from '../world/layout.ts';
import { along, nearestRoute, ROUTE, ROUTE_LENGTH, sampleAt } from '../world/route.ts';
import { HAND } from '../world/places.ts';
import type { Sim } from './sim.ts';
import { PS, Tool, type Roll, type Shared, type Thief } from './types.ts';

/** Stroll, Climb, Legend. */
export const LEVELS = [
  { name: 'Stroll', text: 'No storm, and the giant sleeps deeply. The bell can always be reforged.', storm: 0, forge: -1, steep: 1, every: [70, 105], hurt: 1, heal: 40, rest: 1, frost: 1, tire: 6, pack: 0, brake: 20, ice: 6, slack: 0.3, rush: 0 },
  { name: 'Climb', text: 'Hard. A storm hunts you, the giant wakes from noise, and the bell can be reforged once.', storm: 0.72, forge: 1, steep: 0.62, every: [19, 32], hurt: 1.4, heal: 26, rest: 0.85, frost: 0.55, tire: 7, pack: 1, brake: 15, ice: 4.6, slack: 0.25, rush: 0.03 },
  { name: 'Legend', text: 'For teams who know every stone. Troubles come together, one bell, no mercy.', storm: 0.88, forge: 0, steep: 0.52, every: [13, 23], hurt: 1.75, heal: 18, rest: 0.75, frost: 0.4, tire: 7.6, pack: 2, brake: 12, ice: 3.8, slack: 0.2, rush: 0.045 },
];
/** Heaving: seconds between beats, and how far off the beat still counts. */
export const BEAT = 1.1, SLACK = 0.3;
export const GALE = { warn: 2.6, blow: 2.8 };
/** Where the rider sits, in the cart's own space. */
export const SEAT = { x: 0, y: 1.02, z: -1.12 };
const LIFT_S = LIFTS.map((l) => { let best = 0, d = 1e9; for (const r of ROUTE) { const e = hypot(r.x - l.e, r.z + l.n) + Math.abs(r.y - l.bottom); if (e < d) { d = e; best = r.s; } } return best; });
const CAMP_S = CAMPS.map((c) => { let best = 0, d = 1e9; for (const r of ROUTE) { const e = hypot(r.x - c.e, r.z + c.n) + Math.abs(r.y - c.h); if (e < d) { d = e; best = r.s; } } return best; });

/** Place of a boulder rolling down the path, the same on every screen. */
export function rollAt(r: Roll, time: number) {
  const t = Math.max(0, time - r.t), s = Math.max(0, r.s - r.v * t), m = along(s); let lat = r.lat + Math.sin(s * 0.3 + r.id) * 0.45, y = m.y;
  if (r.off) { const q = Math.max(0, time - r.off); lat += r.side * (2 + q * 7) * Math.min(1, q * 2); y += Math.max(-14, 1.6 * q * 3 - 7 * q * q); }
  return { s, x: m.x - m.tz * lat, y: y + 0.72, z: m.z + m.tx * lat, tx: m.tx, tz: m.tz };
}
/** The thief flies in arcs from one spot to the next. */
export function thiefAt(b: Thief, time: number) {
  const k = clamp01((time - b.t) / b.d), e = k * k * (3 - 2 * k), up = Math.sin(k * Math.PI) * (b.st === 0 ? 1 : 4);
  return { x: lerp(b.x, b.tx, e), y: lerp(b.y, b.ty, b.st === 0 ? k * k : e) + up, z: lerp(b.z, b.tz, e), k };
}
/** Headwind of a gale at this moment, 0 to 1. */
export const galeAt = (S: Shared, time: number) => { if (!S.gale) return 0; const q = time - S.gale - GALE.warn; return clamp01(q * 4) * clamp01((GALE.blow - q) * 3); };

export class Trouble {
  private R = rng((Math.random() * 1e9) | 0);
  private round = 0; private ids = 0; private cd = [0, 0, 0, 0]; private slip = [0, 0, 0, 0];
  boost = 0; private next = 45; private lastKind = ''; private boltT = 0; private kept = 0; private held = 0; private fix = 0; private calm = 0; private clapT = 0; private clapK = 0; private goneT = 0; private slow = 0; private seq = 0;
  constructor(private sim: Sim) {}
  get L() { return LEVELS[this.sim.S.level] ?? LEVELS[1]; }
  reset(s: number) { const S = this.sim.S; S.storm = this.L.storm ? s - 65 : -999; S.beat = { t: 0, combo: 0 }; S.wheel = null; S.thief = null; S.rolls = []; S.gale = 0; S.clapper = 0; this.boost = 0; this.round = 0; this.next = 26; this.kept = 0; }

  // ---------------------------------------------------------------- heave together
  heave(id: number) {
    const w = this.sim, S = w.S, p = w.players[id], t = w.time; if (p.st !== PS.Grip || (S.phase !== 'run' && S.phase !== 'lobby') || S.tipped) return;
    if (this.cd[id] > 0) { this.slip[id] = 0.45; return; }
    this.cd[id] = 0.42; if (p.stam < 4) return; p.stam = Math.max(0.1, p.stam - 4); p.rest = 0; w.emit('hup', { p: id, x: p.x, y: p.y + 1.2, z: p.z });
    const b = S.beat;
    if (this.round > 0) { this.ids |= 1 << id; return; }
    if (b.t > 0 && t < b.t - this.L.slack) { if (b.combo > 1) w.emit('early', { p: id, v: b.combo }); S.beat = { t: 0, combo: 0 }; this.round = t + 0.5; } else this.round = b.t > 0 ? Math.max(t + 0.12, b.t + this.L.slack) : t + 0.5;
    this.ids = 1 << id;
  }
  private stepHeave(dt: number) {
    const w = this.sim, S = w.S, c = w.cart, t = w.time; for (let i = 0; i < 4; i++) { this.cd[i] -= dt; this.slip[i] -= dt; } this.boost -= dt;
    const g = w.on.filter((p) => p.st === PS.Grip);
    if (this.round > 0) {
      const n = g.filter((p) => this.ids & (1 << p.id)); if (n.length < g.length && t < this.round) return; this.round = 0; if (!g.length) return;
      if (n.length === g.length) {
        const combo = Math.min(5, S.beat.combo + 1), back = c.slope < -4; S.beat = { t: t + BEAT - combo * this.L.rush, combo }; this.boost = BEAT + SLACK + 0.1;
        if (!S.wedge && c.wheels > 1 && !S.runaway && !back) { const v = c.body.linvel(), k = 0.3 + 0.07 * combo; if (c.long < 2.9) c.body.setLinvel({ x: v.x + c.fwd.x * k, y: v.y + c.fwd.y * k, z: v.z + c.fwd.z * k }, true); w.parked = false; }
        for (const p of g) w.S.stats[p.id].heaves++; w.emit('surge', { v: combo, i: g.length, x: c.x, y: c.y + 1, z: c.z });
        if (g.length > 1) w.teach('surge', 'Together! Keep the beat, the cart gets faster.');
      } else { if (S.beat.combo > 1 || n.length > 0) w.emit('ragged', { v: S.beat.combo, a: g.filter((p) => !(this.ids & (1 << p.id))).map((p) => p.id) }); S.beat = { t: 0, combo: 0 }; }
    } else if (S.beat.t > 0 && t > S.beat.t + SLACK + 0.06) { if (S.beat.combo > 2) w.emit('ragged', { v: S.beat.combo, a: g.map((p) => p.id) }); S.beat = { t: 0, combo: 0 }; }
  }
  /** Faster or slower than a plain push. */
  pace() {
    const S = this.sim.S, c = this.sim.cart, steep = Math.abs(c.slope) > 8.5 && c.slope > 0; let k = steep ? this.L.steep : 1;
    if (this.boost > 0) k = steep ? 1.12 + 0.09 * S.beat.combo : 1.08 + 0.05 * S.beat.combo;
    if (S.wheel) k *= Math.max(0.25, 0.62 - (this.sim.time - S.wheel.t) * 0.012); if (this.sim.on.some((p) => p.st === PS.Ride)) k *= 0.94; if (this.inside()) k *= 0.85; return k;
  }
  slipping(id: number) { return this.slip[id] > 0; }
  /** A loose wheel pulls the cart to its side. */
  pull() { const S = this.sim.S; return S.wheel ? (S.wheel.i % 2 ? 0.42 : -0.42) : 0; }

  // ---------------------------------------------------------------- the storm
  inside() { const S = this.sim.S; return S.storm > -900 && this.sim.cartS < S.storm; }
  /** Working at the stone hand. */
  private atHand() { const S = this.sim.S, d = HAND.s - this.sim.cartS; return !S.giant.done && d > -10 && d < 14; }
  private stepStorm(dt: number) {
    const w = this.sim, S = w.S, L = this.L; if (!L.storm || !S.gate || S.end.step > 0) { if (!L.storm) S.storm = -999; return; }
    const gap = w.cartS - S.storm; let v = L.storm * (gap > 75 ? 2.3 : gap > 40 ? 1 : gap > 0 ? 0.72 : 0.4); if (S.lift.line) v *= 0.4; else if (S.carry.step) v *= 0.5; else if (this.atHand()) v *= 0.75;
    let s = S.storm + v * dt;
    // A fire keeps it out, for as long as anybody wants to sit there.
    const k = S.inCamp; if (k >= 0) s = Math.min(s, Math.max(S.storm - 3 * dt, CAMP_S[k] - 26));
    S.storm = s; const inn = this.inside() && k < 0;
    if (gap < 45 && gap > 0) w.teach('storm', 'The storm is close. Keep the bell moving!');
    if (inn && !this.held) { w.emit('swallowed', { x: w.cart.x, y: w.cart.y, z: w.cart.z }); w.teach('cold', 'The storm has you! It cracks the bell. Push out of it!'); } this.held = inn ? 1 : 0;
    if (!inn || S.phase !== 'run') return;
    w.damage(L.storm * 0.95 * dt / (S.up & 32 ? 0.6 : 1) / L.hurt); for (const p of w.on) if (p.st !== PS.Sit) p.stam = Math.max(0, p.stam - 1.5 * dt);
    this.boltT -= dt; if (this.boltT <= 0) { this.boltT = 2.8 + this.R() * 2.2; this.bolt(); }
  }
  private bolt() {
    const w = this.sim, list = [], all = [w.cart, ...w.on]; for (let i = 0; i < 2; i++) { const q = all[(this.R() * all.length) | 0], x = q.x + (this.R() - 0.5) * 7, z = q.z + (this.R() - 0.5) * 7, f = w.phys.floor(x, q.y + 3, z, 14), b = { t: w.time + 1.5 + i * 0.5, x, y: f > -900 ? f : q.y, z, done: false }; w.boulders.push(b); list.push([b.t, b.x, b.y, b.z].map((n) => +n.toFixed(2))); }
    w.emit('bolts', { a: list });
  }

  // ---------------------------------------------------------------- trouble on the road
  private stepDirector(dt: number) {
    const w = this.sim, S = w.S, c = w.cart, s = w.cartS;
    const pair = S.level > 0 && (S.wheel || S.clapper), busy = (!pair && (S.wheel || S.clapper)) || S.thief || S.rolls.length || S.gale || S.carry.step || S.giant.eye || this.atHand() || w.carry.docked() || w.wolves.length || S.aval || w.boulders.length || S.tipped || S.lift.line || S.returning > 0 || S.inCamp >= 0 || S.end.step > 0 || S.runaway || !w.on.some((p) => p.st === PS.Grip) || s < 95;
    this.calm = busy ? 0 : this.calm + dt; if (busy) { this.next = Math.max(this.next, [9, 6, 4][S.level]); return; }
    this.next -= dt * (1 + S.giant.mood / 160); if (this.next > 0) return;
    const sp = ROUTE[nearestRoute(c.x, c.y, c.z, w.routeIndex, 40)], z = sp.zone, solo = w.on.length === 1, flat = Math.abs(c.slope) < (solo ? 1.9 : 11), nearLift = LIFT_S.some((l) => s > l - 14 && s < l + 6), bridge = this.bridge(s - 6, s + 14), ice = w.onIce(c.x, c.z), camp = CAMP_S.some((q) => Math.abs(q - s) < 18), last = s > ROUTE_LENGTH - 45;
    const list: string[] = []; if (nearLift || camp || last) { this.next = 6; return; }
    if (!bridge && !ice && z !== 3) list.push('gale'); if (flat && !bridge && !ice && !pair) list.push('wheel', 'clapper'); if (flat && z !== 3 && !bridge && S.tools.some((t, i) => t.st === 'hook' && i !== Tool.Pulley)) list.push('thief');
    if (!ice && z !== 3 && !pair && this.clear(s, 58)) list.push('rolls', 'rolls');
    const pick = list.filter((k) => k !== this.lastKind); if (!pick.length) { this.next = 5; return; }
    const kind = pick[(this.R() * pick.length) | 0]; this.lastKind = kind; const [a, b] = this.L.every; this.next = a + this.R() * (b - a); this.start(kind);
  }
  private bridge(a: number, b: number) { for (let s = a; s < b; s += 2) if (sampleAt(s).bridge) return true; return false; }
  /** A plain uphill or level stretch without bridges and lifts, long enough to roll something down. */
  private clear(s: number, len: number) { if (s + len > ROUTE_LENGTH - 30 || this.bridge(s - 4, s + len)) return false; let y = sampleAt(s).y, up = 0; for (let q = s + 2; q <= s + len; q += 2) { const n = sampleAt(q).y; if (n - y > 1.3 || n - y < -0.35) return false; up += n - y; y = n; } return up > 3.5; }
  /** Also used by the tests. */
  start(kind: string) {
    const w = this.sim, S = w.S, c = w.cart, s = w.cartS;
    if (kind === 'gale') { S.gale = w.time; w.emit('gale', { x: c.x, y: c.y, z: c.z }); w.teach('gale', 'A gale! Everybody brace: hold the right mouse button.'); }
    else if (kind === 'wheel') { S.wheel = { i: (this.R() * 4) | 0, t: w.time }; this.fix = 0; w.emit('wheel', { x: c.x, y: c.y, z: c.z, i: S.wheel.i }); w.teach('wheel', 'A wheel is loose! Stop the cart and hold F at the wobbling wheel.'); }
    else if (kind === 'clapper') { S.clapper = w.time; this.clapT = 0; this.clapK = 0; w.emit('clapper', { x: c.x, y: c.y, z: c.z }); w.teach('clapper', 'The clapper is loose! Somebody climb onto the cart and hold it.'); }
    else if (kind === 'rolls') {
      const n = 1 + Math.min(2, w.on.length - 1) + (S.level > 1 ? 1 : 0), list: Roll[] = []; for (let i = 0; i < n; i++) list.push({ id: ++this.seq, t: w.time + 0.4 + i * 2.1, s: Math.min(ROUTE_LENGTH - 5, s + 56), v: 5.2 + this.R(), lat: (i % 2 ? -1 : 1) * (0.5 + this.R() * 1), off: 0, side: 0 });
      S.rolls = list; const p = rollAt(list[0], w.time); w.emit('rolls', { x: p.x, y: p.y, z: p.z, i: n }); w.teach('rolls', 'Boulders on the path! Steer past them, or shove them aside with Q.');
    } else if (kind === 'thief') {
      const free = S.tools.map((t, i) => (t.st === 'hook' && i !== Tool.Pulley ? i : -1)).filter((i) => i >= 0); if (!free.length) return; const a = this.R() * 6.28;
      S.thief = { tool: free[(this.R() * free.length) | 0], st: 0, t: w.time, d: 4, x: c.x + Math.cos(a) * 30, y: c.y + 17, z: c.z + Math.sin(a) * 30, tx: c.x, ty: c.y + 1.9, tz: c.z, hops: 0 }; w.emit('thief', { x: S.thief.x, y: S.thief.y, z: S.thief.z }); w.teach('thief', 'A thieving bird! Shout or shove when it comes close.');
    }
  }
  private stepGale() {
    const w = this.sim, S = w.S; if (!S.gale) return; const q = w.time - S.gale - GALE.warn; if (q < 0) return;
    if (q > GALE.blow) { S.gale = 0; const g = w.on.filter((p) => p.st === PS.Grip); if (g.length && g.length === w.on.filter((p) => p.st !== PS.Ride).length) { for (const p of g) p.stam = Math.min(100, p.stam + 25); w.emit('stood', { i: g.length, x: w.cart.x, y: w.cart.y + 1, z: w.cart.z }); } return; }
    if (q > 0.45) for (const p of w.on) if ((p.st === PS.Grip || p.st === PS.Ride || p.st === PS.Carry) && !(p.input.b & 4) && !S.wedge) { const m = sampleAt(w.cartS); w.tumble(p, -m.tx * 6.5, 3.2, -m.tz * 6.5, 1.5); w.emit('blown', { p: p.id, x: p.x, y: p.y, z: p.z }); }
  }
  /** Shoving or shouting near something. */
  scare(id: number, r: number, shove: boolean) {
    const w = this.sim, S = w.S, p = w.players[id], b = S.thief;
    if (b) { const q = thiefAt(b, w.time); if (hypot(q.x - p.x, q.z - p.z) < r && Math.abs(q.y - p.y) < 7) { if (b.st === 0) { w.emit('shooed', { p: id, x: q.x, y: q.y, z: q.z }); this.flee(q); } else this.dropLoot(id, q); } }
    if (shove) for (const o of S.rolls) if (!o.off && w.time > o.t) { const q = rollAt(o, w.time), dx = q.x - p.x, dz = q.z - p.z; if (hypot(dx, dz) < 3.1 && Math.abs(q.y - p.y) < 2.5) { const lat = (dx * -q.tz + dz * q.tx); this.deflect(o, lat >= 0 ? 1 : -1); S.stats[id].rolls++; w.emit('deflect', { p: id, x: q.x, y: q.y, z: q.z }); } }
  }
  private deflect(o: Roll, side: number) { this.sim.S.rolls = this.sim.S.rolls.map((r) => (r.id === o.id ? { ...r, off: this.sim.time, side } : r)); }
  private flee(q: { x: number; y: number; z: number }) { const w = this.sim, a = this.R() * 6.28; w.S.thief = { ...w.S.thief, st: 3, t: w.time, d: 3.4, x: q.x, y: q.y, z: q.z, tx: q.x + Math.cos(a) * 34, ty: q.y + 24, tz: q.z + Math.sin(a) * 34 }; }
  private dropLoot(id: number, q: { x: number; y: number; z: number }) { const w = this.sim, S = w.S, b = S.thief; if (b.st === 3 || b.st === 0) return; Object.assign(S.tools[b.tool], { st: 'hook', p: -1, t: 0 }); S.wallet++; S.stats[id].catches++; w.emit('caught', { p: id, i: b.tool, x: q.x, y: q.y, z: q.z }); this.flee(q); }
  private perch(from: { x: number; y: number; z: number }) {
    const w = this.sim; for (let i = 0; i < 24; i++) { const m = sampleAt(clamp(w.cartS + (this.R() - 0.4) * 34, 4, ROUTE_LENGTH - 8)), side = this.R() < 0.5 ? -1 : 1, lat = side * (3.5 + this.R() * 6.5), x = m.x - m.tz * lat, z = m.z + m.tx * lat, y = w.phys.floor(x, m.y + 4, z, 9); if (y < -900 || Math.abs(y - m.y) > 2.2 || w.terrain.normal(x, z).y < 0.8 || hypot(x - from.x, z - from.z) < 7 || hypot(x - w.cart.x, z - w.cart.z) < 7) continue; return { x, y, z }; } const m = sampleAt(Math.max(3, w.cartS - 12)); return { x: m.x, y: m.y, z: m.z };
  }
  private hop(q: { x: number; y: number; z: number }) { const w = this.sim, n = this.perch(q); w.S.thief = { ...w.S.thief, st: 1, hops: w.S.thief.hops + 1, t: w.time, d: 1.5, x: q.x, y: q.y, z: q.z, tx: n.x, ty: n.y, tz: n.z }; w.emit('hop', { x: q.x, y: q.y, z: q.z }); }
  private stepThief() {
    const w = this.sim, S = w.S, b = S.thief; if (!b) { if (this.goneT && w.time > this.goneT) { this.goneT = 0; S.tools.forEach((t, i) => { if (t.st === 'gone') { Object.assign(t, { st: 'hook', p: -1, t: 0 }); w.emit('toolback', { i }); } }); } return; }
    const q = thiefAt(b, w.time);
    if (b.st === 0) { b.tx = w.cart.x; b.tz = w.cart.z; b.ty = w.cart.y + 1.9; if (q.k >= 1) { if (S.tools[b.tool].st !== 'hook') { this.flee(q); return; } Object.assign(S.tools[b.tool], { st: 'gone', p: -1, t: 0 }); w.emit('stolen', { i: b.tool, x: q.x, y: q.y, z: q.z }); w.teach('stolen', 'It took a tool! Sneak up, shove it or shout at it.'); this.hop(q); } }
    else if (b.st === 1) {
      if (q.k < 1) return; const wait = w.time - b.t - b.d, near = w.on.filter((p) => p.st === PS.Walk).sort((a, c) => dist2d(a, q) - dist2d(c, q))[0], d = near ? dist2d(near, q) : 99;
      if (d < 1.7) { this.dropLoot(near.id, q); return; }
      // It hears running feet. Walking gets close enough.
      const fast = near && hypot(near.vx, near.vz) > 4; if (b.hops < 3 && wait > 0.5 && d < (fast ? 6.5 : 2.6)) { this.hop(q); return; }
      if (wait > 24 || S.returning > 0) { w.emit('gotaway', { i: b.tool, x: q.x, y: q.y, z: q.z }); this.goneT = w.time + 45; this.flee(q); }
    } else if (q.k >= 1) S.thief = null;
  }
  private stepRolls() {
    const w = this.sim, S = w.S, c = w.cart; if (!S.rolls.length) return; let gone = false;
    for (const o of S.rolls) {
      if (w.time < o.t) continue; const q = rollAt(o, w.time); if (o.off ? w.time - o.off > 1.8 : q.s < w.cartS - 26 || q.s <= 1) { gone = true; o.v = 0; continue; } if (o.off) continue;
      const l = c.local(q.x, q.y, q.z);
      if (Math.abs(l.x) < 1.55 && Math.abs(l.z) < 2.45 && Math.abs(q.y - c.y) < 3 && !c.frozen) {
        this.deflect(o, l.x >= 0 ? 1 : -1); const v = c.body.linvel(); if (!S.wedge) c.body.setLinvel({ x: v.x - q.tx * 1.9, y: v.y, z: v.z - q.tz * 1.9 }, true); w.impact(4.6); w.emit('rollhit', { x: q.x, y: q.y, z: q.z }); for (const p of w.on) if (p.st === PS.Ride) w.tumble(p, -q.tx * 4, 4, -q.tz * 4, 1.6); continue;
      }
      for (const p of w.on) if ((p.st === PS.Walk || p.st === PS.Grip || p.st === PS.Pant) && hypot(p.x - q.x, p.z - q.z) < 1.15 && Math.abs(p.y + 0.6 - q.y) < 1.3 && p.hit < w.time) { p.hit = w.time + 1.5; w.tumble(p, -q.tx * 5, 4.5, -q.tz * 5, 1.8); w.emit('bonk', { p: p.id, x: p.x, y: p.y + 1, z: p.z }); }
    }
    if (gone) S.rolls = S.rolls.filter((o) => o.v > 0);
  }
  private stepCartTrouble(dt: number) {
    const w = this.sim, S = w.S, c = w.cart, moving = Math.abs(c.long) > 0.35;
    if (S.wheel) {
      if (moving) w.noise = Math.min(100, w.noise + 5.5 * dt); const n = w.on.filter((p) => p.act?.id === 'fixwheel').length; this.fix = n && Math.abs(c.long) < 0.5 ? this.fix + (dt / 2.4) * (0.6 + 0.4 * n) : Math.max(0, this.fix - dt); if (n) w.righting = clamp01(this.fix);
      if (this.fix >= 1 || w.time - S.wheel.t > 95) { const q = c.at(S.wheel.i % 2 ? 1 : -1, 0.45, S.wheel.i < 2 ? -1.08 : 1.08); if (this.fix >= 1) for (const p of w.on) if (p.act?.id === 'fixwheel') { S.stats[p.id].fixes++; p.act = null; } S.wheel = null; this.fix = 0; w.righting = 0; w.emit('wheelfixed', q); }
    }
    if (S.clapper) {
      const r = w.on.find((p) => p.st === PS.Ride); if (r) { this.clapK += dt; if (this.clapK > 4) { S.clapper = 0; S.stats[r.id].fixes++; w.emit('clapperheld', { p: r.id, x: c.x, y: c.y + 1.6, z: c.z }); return; } }
      this.clapT += dt * (moving ? 1 : 0.35); if (this.clapT > 1.25) { this.clapT = 0; w.addNoise(r ? 2 : 8, c.x, c.y + 1.6, c.z); w.emit('bong', { v: r ? 0.4 : 1, x: c.x, y: c.y + 1.6, z: c.z }); } if (w.time - S.clapper > 60) S.clapper = 0;
    }
  }
  step(dt: number) { const S = this.sim.S; if (S.phase !== 'run') { this.stepHeave(dt); return; } this.stepHeave(dt); this.stepStorm(dt); this.stepDirector(dt); this.stepGale(); this.stepThief(); this.stepRolls(); this.stepCartTrouble(dt); }
}

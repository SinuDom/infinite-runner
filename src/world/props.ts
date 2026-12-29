/**
 * Everything that stands on the mountain: positions for drawing and simple shapes for collisions.
 * Built from a fixed seed, so host and guests always agree.
 */
import { clamp01, dist2d, fbm, hypot, lerp, noise2, rng, smoothstep } from '../core/math.ts';
import type { Terrain } from './terrain.ts';
import { CAMPS, CANYON, CANYON_DEPTH, LAKE, LIFTS, STREAM, STREAM_DEPTH, TOWER, CAVE_WATER } from './layout.ts';
import { ROUTE, ROUTE_LENGTH, SHAFT, beside, routeS, sampleAt } from './route.ts';

import { dress, type Kind } from './dressing.ts';
import { EAR, EYES, HAND, PLACES, spot } from './places.ts';
export interface Prop { x: number; y: number; z: number; yaw: number; s: number; v: number; pitch?: number; roll?: number; sy?: number }
export interface Collider {
  shape: 'box' | 'cyl' | 'ball';
  x: number; y: number; z: number; yaw: number; pitch?: number; roll?: number;
  hx?: number; hy?: number; hz?: number; r?: number; hh?: number;
  tag?: string;
}
export interface Waystone { id: number; s: number; x: number; y: number; z: number; yaw: number; cx: number; cy: number; cz: number; cyaw: number }
export interface Anchor { id: number; x: number; y: number; z: number; s: number }
export interface Scrap { id: number; zone: number; kind: 'easy' | 'climb' | 'plate' | 'lantern'; x: number; y: number; z: number; px?: number; py?: number; pz?: number }
export interface Shelter { x: number; y: number; z: number; r: number; rx: number; ry: number; rz: number; yaw: number }
export interface Deck { id: string; ax: number; ay: number; az: number; bx: number; by: number; bz: number; w: number; sag: number }

export const DECKS: Deck[] = [
  { id: 'meadow', ax: 10, ay: 3, az: -94.6, bx: 10, by: 3, bz: -107.4, w: 4, sag: 0 },
  { id: 'log', ax: 0.6, ay: 24, az: -319.6, bx: -16.6, by: 24, bz: -330.4, w: 3, sag: 0 },
  { id: 'rope', ax: 9.6, ay: 47, az: -385.93, bx: 34.4, by: 47, bz: -390.07, w: 3, sag: 0.8 },
  { id: 'dark', ax: 0.4, ay: 74, az: -479.89, bx: -18.4, by: 74, bz: -485.11, w: 3, sag: 0 },
];
/** Gaps along the edges of the dark bridge: start, end (0..1), side (-1 left, 1 right). */
export const DARK_GAPS = [{ a: 0.24, b: 0.38, side: -1 }, { a: 0.6, b: 0.74, side: 1 }];
export const GAP_W = 0.7;

export const deckPoint = (d: Deck, t: number, lat: number) => {
  const dx = d.bx - d.ax, dz = d.bz - d.az, l = hypot(dx, dz);
  return {
    x: lerp(d.ax, d.bx, t) - (dz / l) * lat,
    y: lerp(d.ay, d.by, t) - d.sag * 4 * t * (1 - t),
    z: lerp(d.az, d.bz, t) + (dx / l) * lat,
  };
};

export interface Water { x: number; z: number; y: number; kind: string }
/** Water level at a position, or -999 where it is dry. */
export function waterLevel(x: number, z: number): number {
  const n = -z;
  const line = (L: number[][], depth: number, w: number) => {
    let bd = 1e9, y = -999;
    for (let i = 0; i < L.length - 1; i++) {
      const a = L[i], b = L[i + 1], vx = b[0] - a[0], vn = b[2] - a[2];
      const t = clamp01(((x - a[0]) * vx + (n - a[2]) * vn) / (vx * vx + vn * vn));
      const d = hypot(x - a[0] - vx * t, n - a[2] - vn * t);
      if (d < bd) { bd = d; y = lerp(a[1], b[1], t) + depth; }
    }
    return bd < w ? y : -999;
  };
  if (n < 160) return line(STREAM, STREAM_DEPTH, 9);
  if (n < 420) return line(CANYON, CANYON_DEPTH, 11);
  if (n > 440 && n < 545 && x < 20) return CAVE_WATER;
  return -999;
}

export interface Props {
  oaks: Prop[]; apples: Prop[]; pines: Prop[]; snowPines: Prop[];
  rocks: Prop[]; cliffs: Prop[]; snowRocks: Prop[]; caveRocks: Prop[];
  ferns: Prop[]; bushes: Prop[]; mushrooms: Prop[]; cairns: Prop[];
  walls: Prop[]; pillars: Prop[]; roots: Prop[]; flags: Prop[]; benches: Prop[]; stumps: Prop[];
  blocks: Prop[]; chimes: Prop[]; relics: Prop[];
  colliders: Collider[];
  waystones: Waystone[]; anchors: Anchor[]; scraps: Scrap[]; shelters: Shelter[];
  wolfDens: { x: number; y: number; z: number }[];
  camps: { s: number; fx: number; fy: number; fz: number; bx: number; by: number; bz: number; byaw: number }[];
  log: Prop;
  dress: Record<Kind, Prop[]>;
}

/** Room for the giant's hand and eyes, and for the old boards. Runs last, so everything else keeps its place. */
function clearPlaces(P: Props) {
  const h = spot(HAND.s, 0), eyes = [-1, 1].map((k) => spot(EYES.s, k * EYES.lat)), gone = new Set<string>(), key = (q: { x: number; z: number }) => q.x.toFixed(2) + ',' + q.z.toFixed(2);
  const inWay = (q: { x: number; z: number }) => {
    const dx = q.x - h.x, dz = q.z - h.z, u = dx * h.tx + dz * h.tz, v = -dx * h.tz + dz * h.tx; if (u > -2.5 && u < 17 && v > -6 && v < 17) return true;
    if (eyes.some((e) => Math.hypot(q.x - e.x, q.z - e.z) < 13)) return true;
    for (const p of PLACES) { const m = spot((p.s0 + p.s1) / 2, 0); if (Math.hypot(q.x - m.x, q.z - m.z) > 26) continue; for (let s = p.s0 - 1; s <= p.s1 + 1; s += 1.5) { const c = spot(s, 0); if (Math.hypot(q.x - c.x, q.z - c.z) < 3.7) return true; } }
    return false;
  };
  const sweep = (l: Prop[]) => l.filter((q) => { if (!inWay(q)) return true; gone.add(key(q)); return false; });
  for (const k of ['oaks', 'pines', 'snowPines', 'rocks', 'snowRocks', 'caveRocks', 'ferns', 'bushes', 'mushrooms', 'cairns', 'stumps', 'roots'] as const) P[k] = sweep(P[k]);
  // Nothing covers the ear.
  const er = spot(EAR.s, 0), front = (q: { x: number; z: number; s?: number }) => { const dx = q.x - er.x, dz = q.z - er.z, u = dx * er.tx + dz * er.tz, v = -dx * er.tz + dz * er.tx; return u > -7 && u < 5.5 && v > -13 && v < 9.5; }; for (const k of ['cliffs', 'caveRocks', 'rocks', 'bushes'] as const) P[k] = P[k].filter((q) => !front(q));
  for (const k of Object.keys(P.dress) as Kind[]) P.dress[k] = sweep(P.dress[k]);
  P.colliders = P.colliders.filter((c) => c.tag || c.shape === 'box' || !gone.has(key(c)));
  // The ear lobe and the bump in front of it can be bumped into.
  for (const [v, y, r] of [[-7.6, 0.6, 1.9], [6.9, 1.6, 1.7]]) { const q = spot(EAR.s, v); P.colliders.push({ shape: 'ball', x: q.x, y: q.y + y, z: q.z, r } as Collider); }
}

export function buildProps(t: Terrain): Props {
  const P: Props = {
    oaks: [], apples: [], pines: [], snowPines: [], rocks: [], cliffs: [], snowRocks: [], caveRocks: [], ferns: [], bushes: [],
    mushrooms: [], cairns: [], walls: [], pillars: [], roots: [], flags: [], benches: [], stumps: [], blocks: [], chimes: [], relics: [],
    colliders: [], waystones: [], anchors: [], scraps: [], shelters: [], wolfDens: [], camps: [], log: null, dress: null,
  };
  const R = rng(20417);
  const C = P.colliders;
  const G = (x: number, z: number) => t.height(x, z);
  const box = (x: number, y: number, z: number, yaw: number, hx: number, hy: number, hz: number, tag?: string, pitch = 0, roll = 0) =>
    C.push({ shape: 'box', x, y, z, yaw, hx, hy, hz, tag, pitch, roll });
  const cyl = (x: number, y: number, z: number, r: number, hh: number, tag?: string) => C.push({ shape: 'cyl', x, y, z, yaw: 0, r, hh, tag });
  const ball = (x: number, y: number, z: number, r: number, tag?: string) => C.push({ shape: 'ball', x, y, z, yaw: 0, r, tag });

  // Coarse distance to the route, used to keep the way clear.
  const RS = ROUTE.filter((_, i) => i % 4 === 0);
  const toRoute = (x: number, z: number) => {
    let bd = 1e9, bi = 0;
    for (let i = 0; i < RS.length; i++) {
      const d = (x - RS[i].x) ** 2 + (z - RS[i].z) ** 2;
      if (d < bd) { bd = d; bi = i; }
    }
    return { d: Math.sqrt(bd), p: RS[bi] };
  };
  const steepAt = (x: number, z: number) => { const n = t.normal(x, z, 1); return Math.sqrt(1 - n.y * n.y) / n.y; };

  // ---- Bridges ----
  for (const d of DECKS) {
    const yaw = Math.atan2(-(d.bx - d.ax), -(d.bz - d.az)), len = hypot(d.bx - d.ax, d.bz - d.az);
    if (d.id === 'dark') {
      const cuts = [0, ...DARK_GAPS.flatMap((g) => [g.a, g.b]), 1];
      for (let i = 0; i < cuts.length - 1; i++) {
        const a = cuts[i], b = cuts[i + 1], gap = DARK_GAPS.find((g) => g.a === a);
        const w = gap ? d.w - GAP_W : d.w;
        const c = deckPoint(d, (a + b) / 2, gap ? -gap.side * GAP_W / 2 : 0);
        box(c.x, c.y - 0.5, c.z, yaw, w / 2, 0.5, ((b - a) * len) / 2, 'deck:dark');
      }
    } else if (d.sag > 0) {
      const k = 12;
      for (let i = 0; i < k; i++) {
        const a = deckPoint(d, i / k, 0), b = deckPoint(d, (i + 1) / k, 0);
        const run = len / k, pitch = Math.atan2(b.y - a.y, run);
        box((a.x + b.x) / 2, (a.y + b.y) / 2 - 0.15, (a.z + b.z) / 2, yaw, d.w / 2, 0.15, run / 2 + 0.06, 'deck:' + d.id, pitch);
      }
    } else {
      const c = deckPoint(d, 0.5, 0);
      const th = d.id === 'log' ? 0.7 : 0.16;
      box(c.x, c.y - th, c.z, yaw, d.w / 2, th, len / 2, 'deck:' + d.id);
    }
  }

  // ---- Foundry yard ----
  box(-9.2, 1.6, -4.5, 0.25, 1.7, 1.8, 1.7);                              // furnace
  for (const [x, z] of [[-12.4, 2.6], [-5.6, 2.6], [-12.4, -9.4], [-5.6, -9.4]]) cyl(x, 2, z, 0.16, 2);
  box(8.6, 0.5, -3.2, 0.2, 1.1, 0.55, 0.8); box(9.6, 0.5, 1.4, -0.3, 0.8, 0.55, 0.8);  // moulds
  box(8.2, 0.45, 6.4, 0.1, 1.5, 0.45, 0.5);
  // Gate posts and the fence beside them. The leaves are added by the simulation while closed.
  for (const x of [-2.7, 2.7]) cyl(x, 1.4, -30, 0.24, 1.6);
  for (const sgn of [-1, 1]) for (let i = 0; i < 5; i++) {
    const x = sgn * (4.0 + i * 2.2), z = -30 + i * 0.7;
    box(x, G(x, z) + 0.5, z, sgn * 0.3, 1.1, 0.6, 0.12);
    P.walls.push({ x, y: G(x, z), z, yaw: sgn * 0.3, s: 1, v: 2 });
  }

  // ---- Meadow ----
  const bend = routeS(20, 3, 70);
  for (let i = -5; i <= 5; i++) {
    const b = beside(bend + i * 1.45, 3.7);
    const y = G(b.x, b.z);
    P.walls.push({ x: b.x, y, z: b.z, yaw: b.yaw + Math.PI / 2, s: 1, v: 0 });
    box(b.x, y + 0.42, b.z, b.yaw + Math.PI / 2, 0.8, 0.45, 0.32, 'wall');
  }
  for (const [e, n, s] of [[33, 66, 1.25], [36.5, 77, 1.05], [29.5, 83, 1.1]]) {
    P.oaks.push({ x: e, y: G(e, -n) - 0.15, z: -n, yaw: e, s, v: 0 });
    cyl(e, G(e, -n) + 1.5, -n, 0.42 * s, 1.8);
  }
  const c1 = CAMPS[0];
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2 + 0.35;
    const x = c1.e + Math.cos(a) * 11.6, z = -c1.n - Math.sin(a) * 11.6;
    if (toRoute(x, z).d < 4.5) continue;
    P.apples.push({ x, y: G(x, z) - 0.1, z, yaw: a * 3, s: 0.72 + R() * 0.18, v: 1 });
    cyl(x, G(x, z) + 1.2, z, 0.3, 1.4);
  }
  for (let i = 0; i < 13; i++) {
    const a = 2.2 + i * 0.158;
    const x = c1.e + Math.cos(a) * 9.7, z = -c1.n - Math.sin(a) * 9.7;
    if (toRoute(x, z).d < 4) continue;
    P.walls.push({ x, y: G(x, z), z, yaw: a, s: 1, v: 0 });
    box(x, G(x, z) + 0.42, z, a, 0.8, 0.45, 0.32, 'wall');
  }

  // ---- Fallen log with a 3 m gap ----
  {
    const s = routeS(24, 17.7, 224.5), b = beside(s, 6.6);
    P.log = { x: b.x, y: G(b.x, b.z) + 0.75, z: b.z, yaw: b.yaw + Math.PI / 2, s: 1, v: 0 };
    box(b.x, b.y + 0.7, b.z, b.yaw + Math.PI / 2, 0.85, 0.95, 5.0);
    const l = beside(s, -3.1);
    P.rocks.push({ x: l.x, y: G(l.x, l.z) - 0.3, z: l.z, yaw: 1, s: 1.45, v: 1 });
    ball(l.x, G(l.x, l.z) + 0.2, l.z, 1.45);
  }
  // Roots across the path in Wolf Hollow.
  const hollow = routeS(60, 13, 262);
  for (const [ds, lat, yaw] of [[-9, 0.6, 0.35], [-4, -0.5, -0.3], [1.5, 0.4, 0.2], [6.5, -0.3, -0.45]]) {
    const b = beside(hollow + ds, lat);
    P.roots.push({ x: b.x, y: G(b.x, b.z), z: b.z, yaw: b.yaw + Math.PI / 2 + yaw, s: 1, v: Math.abs(ds) % 3 });
    box(b.x, G(b.x, b.z) - 0.02, b.z, b.yaw + Math.PI / 2 + yaw, 0.13, 0.13, 2.3, 'root');
  }
  for (let i = 0; i < 6; i++) {
    const b = beside(hollow - 14 + i * 7, i % 2 ? 13 : -13);
    P.wolfDens.push({ x: b.x, y: G(b.x, b.z), z: b.z });
  }

  // ---- Lifting frames and ladders ----
  for (const L of LIFTS) {
    for (const sx of [-2.6, 2.6]) {
      cyl(L.e + sx, L.bottom + 2, -L.n + 1.9, 0.2, 2);
      cyl(L.e + sx, L.top + 2.4, -(L.inN - 1.2), 0.2, 2.4);
    }
  }

  // ---- Pillar hall ----
  for (const [e, n, h, v] of [[46, 474, 7, 0], [41, 477, 4, 1], [52, 455.5, 6.5, 2], [30, 463.5, 8, 0], [23, 485, 6, 1], [17, 469.5, 7.5, 2], [36.5, 480.5, 2.4, 1], [12, 487, 8, 0], [9, 470, 5, 1], [27, 460.5, 1.6, 2], [47, 462, 5.5, 0], [4.5, 488.5, 6.5, 0], [4, 471.5, 7, 2], [-22.5, 480.5, 6, 0], [-20.5, 494, 7, 2]]) {
    if (toRoute(e, -n).d < 4.6) continue;
    P.pillars.push({ x: e, y: G(e, -n) - 0.2, z: -n, yaw: e * 1.7, s: h, v });
    cyl(e, G(e, -n) + h / 2, -n, 0.85, h / 2 + 0.3);
  }

  // ---- Camps ----
  for (const c of CAMPS) {
    const s = routeS(c.e, c.h, c.n), side = c.zone === 2 ? 1 : -1;
    const f = beside(s, side * 5.2), b = beside(s + 5.2, side * 5.4);
    P.camps.push({ s, fx: f.x, fy: G(f.x, f.z), fz: f.z, bx: b.x, by: G(b.x, b.z), bz: b.z, byaw: b.yaw - side * Math.PI / 2 });
    box(b.x, G(b.x, b.z) + 0.45, b.z, b.yaw - side * Math.PI / 2, 0.9, 0.45, 0.45);
    for (const k of [0.7, 2.2, 3.9]) {
      const lx = f.x + Math.cos(k + s) * 2.3, lz = f.z + Math.sin(k + s) * 2.3;
      P.stumps.push({ x: lx, y: G(lx, lz), z: lz, yaw: -(k + s) + Math.PI / 2, s: 1, v: 0 });
    }
  }

  // Lean-to, shrine and standing stones: the same places as in render/structures.ts.
  P.camps.forEach((c, i) => {
    const side = i === 2 ? 1 : -1, put = (ds: number, lat: number, turn: number, f: (at: (x: number, z: number) => [number, number], y: number, yaw: number) => void) => {
      const q = beside(c.s + ds, lat), yaw = q.yaw + turn, C = Math.cos(yaw), S = Math.sin(yaw);
      f((x, z) => [q.x + x * C + z * S, q.z - x * S + z * C], G(q.x, q.z), yaw);
    };
    if (i === 1) put(-5.5, side * 7.2, side * -Math.PI / 2, (at, y, yaw) => {
      const [x, z] = at(0, 0), [bx, bz] = at(0, -1); box(x, y + 2.07, z, yaw, 2.75, 0.12, 2.3, undefined, -0.41); box(bx, y + 0.7, bz, yaw, 2.3, 0.75, 0.55);
      for (const k of [-2.2, 2.2]) { const [px, pz] = at(k, 1.4); cyl(px, y + 1.2, pz, 0.14, 1.3); }
    });
    if (i === 2) put(3.5, 7.6, -Math.PI / 2, (at, y, yaw) => {
      const [x, z] = at(0, 0); box(x, y + 0.2, z, yaw, 2.3, 0.3, 1.7); const [ax, az] = at(0, -0.5); box(ax, y + 1, az, yaw, 0.55, 0.5, 0.35);
      for (const [px, pz, h] of [[-1.5, 0.8, 2.6], [1.5, 0.8, 2.6], [-1.5, -1.1, 2.6], [1.5, -1.1, 1.2]]) { const [qx, qz] = at(px, pz); cyl(qx, y + 0.5 + h / 2, qz, 0.3, h / 2); }
      const [lx, lz] = at(0, 0.8); box(lx, y + 3.45, lz, yaw, 2.15, 0.2, 0.36);
    });
    if (i === 3) for (const [ds, lat, r] of [[-3, -7.5, 1.6], [2, -8.4, 2.1], [7, -7.6, 1.5]]) put(ds, lat, lat, (at, y) => { const [x, z] = at(0, 0); cyl(x, y + r * 0.5, z, r * 0.8, r * 0.75); });
  });

  // ---- Temple ----
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(TOWER.e + sx * 3.4, TOWER.h + 5, -TOWER.n + sz * 3.4, 0, 0.75, 5.4, 0.75);
  for (const sx of [-1, 1]) {
    const x = sx * 8.6, z = -724;
    box(x, 114 + 3, z, 0, 1.5, 4, 1.3);
    for (const n of [766]) for (const o of [-1, 1]) { P.benches.push({ x: sx * 4.6, y: 126, z: -n + o * 2.6, yaw: Math.PI / 2, s: 1, v: 0 }); box(sx * 4.6, 126.25, -n + o * 2.6, Math.PI / 2, 0.9, 0.25, 0.26); }
  }
  for (const n of [812, 816, 820]) for (const sx of [-1, 1]) P.flags.push({ x: sx * 5.2, y: 140, z: -n, yaw: 0, s: 1, v: 0 });
  for (const n of [868, 878, 888]) for (const sx of [-1, 1]) {
    P.pillars.push({ x: sx * 14, y: 151.9, z: -n, yaw: n, s: 5.5, v: 3 });
    cyl(sx * 14, 154.6, -n, 0.8, 3);
  }
  for (const n of [735, 748, 782, 798, 830, 843]) for (const sx of [-1, 1]) P.chimes.push({ x: sx * 6.4, y: G(sx * 5.8, -n), z: -n, yaw: 0, s: 1, v: 0 });

  // ---- Flags on the windy shelf ----
  const shelfS = routeS(60, 52, 395);
  for (const ds of [-12, -4, 4, 12]) { const b = beside(shelfS + ds, -4.2); P.flags.push({ x: b.x, y: G(b.x, b.z), z: b.z, yaw: b.yaw, s: 1, v: 1 }); }

  // ---- Waystones ----
  const marks: number[] = [
    6, routeS(7, 1, 46) + 8, routeS(10, 3, 95) - 5, routeS(10, 3, 107) + 4, routeS(-15, 11, 145) + 5, routeS(-20, 11, 175) + 13,
    routeS(27, 18, 230) + 6, routeS(50, 13, 285) - 4, routeS(20, 24, 305) + 5, routeS(0, 24, 320) - 5, routeS(-16, 24, 330) + 5,
    routeS(-40, 26, 345) + 12, routeS(-45, 27, 364) - 1, routeS(-45, 41, 378) + 1.5, routeS(-5, 47, 384) + 3, routeS(10, 47, 386) - 4.5, routeS(34, 47, 390) + 4.5,
    routeS(60, 52, 395) - 1, routeS(85, 62, 408) + 3, routeS(88, 80, 430) - 1, routeS(80, 80, 440) + 10, routeS(35, 74, 470) + 4,
    routeS(0, 74, 480) - 5, routeS(-18, 74, 485) + 5, routeS(-35, 74, 495) - 5, routeS(-26, 90, 519.5), routeS(-45, 90, 540) + 9,
    routeS(0, 98, 580), routeS(45, 106, 600) + 6, routeS(57, 106, 614) + 3, routeS(40, 106, 665) - 1, routeS(0, 114, 701) + 3, routeS(0, 114, 725) - 3,
    routeS(0, 126, 760) + 5, routeS(0, 140, 810) + 5, routeS(0, 152, 852) + 4,
  ].sort((a, b) => a - b);
  for (let i = 1; i < marks.length; i++) if (marks[i] - marks[i - 1] > 76) marks.splice(i, 0, (marks[i] + marks[i - 1]) / 2);
  marks.forEach((s, id) => {
    const p = sampleAt(s);
    let lat = -(Math.min(p.w, 10) / 2 + 0.7);
    if (p.L[0] === 'wall' && p.L[1] < 1.5) lat = -(p.w / 2 + 0.35);
    if (s > 1200) lat = -(p.w > 20 ? 5 : 5.4);
    const b = beside(s, lat);
    P.waystones.push({ id, s, x: b.x, y: G(b.x, b.z), z: b.z, yaw: b.yaw, cx: p.x, cy: p.y, cz: p.z, cyaw: b.yaw });
    cyl(b.x, G(b.x, b.z) + 0.5, b.z, 0.3, 0.6);
  });

  // ---- Anchor posts ----
  const anchor = (s: number, lat: number) => {
    const b = beside(s, lat);
    const deck = b.p.bridge ? b.p.y : G(b.x, b.z);
    const y = Math.abs(deck - b.p.y) > 1.4 ? b.p.y : deck;
    P.anchors.push({ id: P.anchors.length, x: b.x, y, z: b.z, s });
    cyl(b.x, y + 0.5, b.z, 0.26, 0.6);
  };
  const rail = (a: number, b: number, side: number, gap = 9.5) => {
    const k = Math.max(1, Math.round((b - a) / gap));
    for (let i = 0; i <= k; i++) { const s = lerp(a, b, i / k); anchor(s, side * (sampleAt(s).w / 2 + 0.35)); }
  };
  const rb = routeS(50, 13, 285), rt = routeS(20, 24, 305);
  rail(rb + 6, rt, 1, 10);
  anchor(routeS(0, 24, 320) - 1.8, 2.6); anchor(routeS(-16, 24, 330) + 1.8, -2.6);
  const l0 = routeS(-38, 41.6, 380.2), l1 = routeS(-5, 47, 384);
  rail(l0 + 2, l1 - 2, -1, 11);
  anchor(routeS(10, 47, 386) - 1.6, -2.3); anchor(routeS(34, 47, 390) + 1.6, -2.7);
  rail(routeS(60, 52, 395) - 14, routeS(60, 52, 395) + 6, -1, 10);
  rail(routeS(60, 52, 395) + 12, routeS(85, 62, 408) - 1, -1, 9);
  anchor(routeS(0, 74, 480) - 1.8, 2.8); anchor(routeS(-18, 74, 485) + 1.8, -2.8);
  const h0 = routeS(-35, 74, 495) + 2, h1 = routeS(-35, 90, 515) - 1;
  rail(h0, h1, -1, 9.5);
  for (const [a, b] of [[725, 760], [772, 810], [822, 852]]) rail(routeS(0, a === 725 ? 114 : a === 772 ? 126 : 140, a) + 4, routeS(0, b === 760 ? 126 : b === 810 ? 140 : 152, b), 0, 11.5);
  // On the steps the posts stand between the ramp and the stairs.
  for (const a of P.anchors) if (a.s > routeS(0, 114, 725)) { a.x = 2.35; a.y = G(a.x, a.z); }
  C.forEach((c) => { if (c.shape === 'cyl' && c.r === 0.26 && -c.z > 726) c.x = 2.35; });

  // ---- Avalanche shelters ----
  const t0 = routeS(-40, 91, 555), t1 = routeS(45, 106, 600);
  for (const s of [t0 + 10, t0 + 29, t0 + 47, t0 + 66, t0 + 84]) {
    const c = beside(Math.min(s, t1 - 3), -0.9), r = beside(Math.min(s, t1 - 3), -6.3);
    P.shelters.push({ x: c.x, y: c.y, z: c.z, r: 5, rx: r.x, ry: G(r.x, r.z), rz: r.z, yaw: r.yaw });
    ball(r.x, G(r.x, r.z) + 1, r.z, 2.3);
  }

  // ---- Bronze scraps: four in each of the first five zones ----
  const scrap = (zone: number, kind: Scrap['kind'], e: number, n: number, dy = 0.7, plate?: [number, number]) => {
    const sc: Scrap = { id: P.scraps.length, zone, kind, x: e, y: G(e, -n) + dy, z: -n };
    if (plate) { sc.px = plate[0]; sc.pz = -plate[1]; sc.py = G(plate[0], -plate[1]); }
    P.scraps.push(sc);
  };
  const tower = (zone: number, e: number, n: number, yaw: number) => {
    // Two worn blocks: hop on the first, pull up on the second.
    const y = G(e, -n), dx = Math.cos(yaw) * 2.1, dz = -Math.sin(yaw) * 2.1;
    const y2 = G(e + dx, -n + dz);
    P.blocks.push({ x: e, y: y - 0.4, z: -n, yaw, s: 1, v: 0, sy: 3.6 }, { x: e + dx, y: y2 - 0.4, z: -n + dz, yaw, s: 1, v: 1, sy: 1.75 + (y - y2) * 0.4 });
    box(e, y + 1.6, -n, yaw, 1, 1.6, 1);
    const h2 = (1.35 + (y - y2) * 0.4);
    box(e + dx, y2 + h2 / 2, -n + dz, yaw, 1, h2 / 2, 1);
    scrap(zone, 'climb', e, n, 3.2 + 0.6);
  };
  const cage = (zone: number, e: number, n: number, pe: number, pn: number) => scrap(zone, 'plate', e, n, 0.7, [pe, pn]);
  scrap(0, 'easy', -9.6, 12); scrap(0, 'easy', 34, 71.5); tower(0, 12, 131, 0.4); cage(0, -31, 166, -27, 159);
  scrap(1, 'easy', -2, 214.5); scrap(1, 'easy', 70, 254); tower(1, 44, 262, 0.9); scrap(1, 'lantern', 30.8, 288.4);
  scrap(2, 'easy', -53, 361); scrap(2, 'easy', 56, 401.3); tower(2, 90.5, 436.5, 2.2); cage(2, -1, 377, -11, 373.4);
  scrap(3, 'easy', 21, 465.8); scrap(3, 'easy', -21.8, 522); tower(3, 41.5, 480.2, 2.6); scrap(3, 'lantern', 49, 457.6);
  scrap(4, 'easy', 38, 606); scrap(4, 'easy', 67, 652); tower(4, -6, 588, 0.2); cage(4, 34, 640, 37, 650);

  // ---- Small stacked stones along the way ----
  for (let s = 18; s < routeS(0, 114, 725); s += 23) {
    const p = sampleAt(s);
    if (p.bridge || p.w > 9 || (p.R[0] === 'wall' && p.R[1] < 1) || p.cave) continue;
    const b = beside(s, p.w / 2 + 0.5 + (p.R[0] === 'drop' ? 0 : R() * 0.8));
    if (Math.abs(G(b.x, b.z) - p.y) > 1 || hypot(b.x - LAKE.e, b.z + LAKE.n) < LAKE.r + 1) continue;
    P.cairns.push({ x: b.x, y: G(b.x, b.z) - 0.03, z: b.z, yaw: R() * 6, s: 0.8 + R() * 0.4, v: 0 });
  }

  // ---- Scatter: trees, rocks and undergrowth ----
  const keep: { x: number; z: number; r: number }[] = [
    ...P.scraps.map((q) => ({ x: q.x, z: q.z, r: 3.4 })), ...P.waystones.map((q) => ({ x: q.x, z: q.z, r: 1.6 })),
    ...P.scraps.filter((q) => q.px !== undefined).map((q) => ({ x: q.px, z: q.pz, r: 2 })),
    ...CAMPS.map((c) => ({ x: c.e, z: -c.n, r: 11 })), { x: 0, z: 0, r: 13 }, { x: P.log.x, z: P.log.z, r: 5.5 },
    ...LIFTS.map((l) => ({ x: l.e, z: -l.n, r: 7 })), ...LIFTS.map((l) => ({ x: l.e, z: -l.inN, r: 7 })),
    ...P.oaks.map((q) => ({ x: q.x, z: q.z, r: 4 })), { x: LAKE.e, z: -LAKE.n, r: LAKE.r + 1 },
    ...P.shelters.map((q) => ({ x: q.rx, z: q.rz, r: 4 })), ...P.shelters.map((q) => ({ x: q.x, z: q.z, r: 5.5 })),
    { x: SHAFT.e, z: -SHAFT.n, r: 16 }, { x: 31.3, z: -289.6, r: 4.5 },
  ];
  const free = (x: number, z: number, r: number) => keep.every((k) => hypot(x - k.x, z - k.z) > k.r + r);
  // The catch ledge and its return path stay open.
  const onSpur = (x: number, n: number) => n > 366 && n < 384 && x > -46 && x < 6;
  const water = (x: number, z: number) => G(x, z) < waterLevel(x, z) + 0.6;

  const cell = 5;
  for (let z = -945; z < 72; z += cell) for (let x = -160; x < 200; x += cell) {
    const px = x + R() * cell, pz = z + R() * cell, r1 = R(), r2 = R(), r3 = R(), yaw = R() * 6.28;
    const n = -pz;
    const rt = toRoute(px, pz);
    const edge = rt.d - rt.p.w / 2;
    if (edge < 1.7 || rt.d > 105) continue;
    const y = G(px, pz), steep = steepAt(px, pz);
    const patch = fbm(px / 34, n / 34, 2, 90);
    const cave = t.ceiling(px, pz) > 0 || (n > 440 && n < 543 && edge < 24);
    const wall = Math.max(rt.p.L[1], rt.p.R[1]);
    const closing = edge > wall - 2 && edge < wall + 9;
    if (cave || water(px, pz) || onSpur(px, n)) continue;
    if (n < 194) {
      // Keep the first view of the temple open.
      const view = Math.abs(px + n * 0.02) < 9 + n * 0.05 && n > 0;
      const dens = closing ? 0.34 : edge > wall ? 0.10 + clamp01(patch) * 0.45 : 0.035 + clamp01(patch - 0.1) * 0.12;
      if (r1 < dens * (view ? 0.05 : 1) && steep < 0.75 && edge > 4.5 && free(px, pz, 2)) {
        const s = 0.72 + r2 * 0.62;
        P.oaks.push({ x: px, y: y - 0.2, z: pz, yaw, s, v: r3 < 0.5 ? 0 : 1 });
        if (edge < 45) cyl(px, y + 1.4, pz, 0.4 * s, 1.7);
      } else if (r1 > 0.955 && free(px, pz, 1) && steep < 1) {
        const s = 0.5 + r2 * r2 * 1.6;
        P.rocks.push({ x: px, y: y - s * 0.28, z: pz, yaw, s, v: (r3 * 4) | 0 });
        if (edge < 40) ball(px, y + s * 0.08, pz, s * 0.86);
      } else if (r1 > 0.9 && free(px, pz, 1) && steep < 0.8) P.bushes.push({ x: px, y: y - 0.05, z: pz, yaw, s: 0.6 + r2 * 0.7, v: 0 });
    } else if (n < 362) {
      const dens = closing ? 0.62 : edge > wall ? 0.4 + patch * 0.4 : edge < 5 ? 0.12 : 0.26 + patch * 0.35;
      if (r1 < dens && steep < 0.9 && free(px, pz, 1.4) && edge > 2.6) {
        const s = 0.8 + r2 * 0.75;
        P.pines.push({ x: px, y: y - 0.2, z: pz, yaw, s, v: (r3 * 3) | 0 });
        if (edge < 40) cyl(px, y + 1.6, pz, 0.32 * s, 2);
      } else if (r1 > 0.93 && free(px, pz, 1) && steep < 1.1) {
        const s = 0.5 + r2 * r2 * 1.7;
        P.rocks.push({ x: px, y: y - s * 0.28, z: pz, yaw, s, v: (r3 * 4) | 0 });
        if (edge < 40) ball(px, y + s * 0.08, pz, s * 0.86);
      }
      if (r3 < 0.62 && edge < 34 && steep < 1 && free(px, pz, 0.3)) for (let k = 0; k < 3; k++) {
        const fx = px + (R() - 0.5) * 4, fz = pz + (R() - 0.5) * 4;
        if (toRoute(fx, fz).d > rt.p.w / 2 + 0.7) P.ferns.push({ x: fx, y: G(fx, fz) - 0.04, z: fz, yaw: R() * 6.28, s: 0.6 + R() * 0.7, v: 0 });
      }
      if (r2 > 0.86 && edge < 20) P.mushrooms.push({ x: px + 0.6, y: G(px + 0.6, pz), z: pz, yaw, s: 0.7 + r1, v: r3 < 0.5 ? 0 : 1 });
    } else if (n < 548) {
      if (r1 < 0.05 + clamp01(patch) * 0.13 && steep < 0.8 && free(px, pz, 1.6) && edge > 4) {
        const s = 0.6 + r2 * 0.6;
        P.pines.push({ x: px, y: y - 0.2, z: pz, yaw, s, v: (r3 * 3) | 0 });
        if (edge < 30) cyl(px, y + 1.6, pz, 0.3 * s, 2);
      } else if (r1 > 0.9 && free(px, pz, 1.5) && steep < 1.2 && edge > 2.6) {
        const s = 0.6 + r2 * r2 * 2;
        P.rocks.push({ x: px, y: y - s * 0.28, z: pz, yaw, s, v: (r3 * 4) | 0 });
        if (edge < 40) ball(px, y + s * 0.08, pz, s * 0.86);
      }
    } else {
      const snowSlope = n < 612;
      if (r1 < (snowSlope ? 0.012 : 0.07) + clamp01(patch) * 0.08 && steep < 0.7 && free(px, pz, 2) && edge > 7 && n < 860) {
        const s = 0.7 + r2 * 0.7;
        P.snowPines.push({ x: px, y: y - 0.2, z: pz, yaw, s, v: (r3 * 3) | 0 });
        if (edge < 40) cyl(px, y + 1.6, pz, 0.32 * s, 2);
      } else if (r1 > 0.94 && free(px, pz, 1.5) && steep < 1.4 && edge > 3) {
        const s = 0.6 + r2 * r2 * 2.2;
        P.snowRocks.push({ x: px, y: y - s * 0.3, z: pz, yaw, s, v: (r3 * 4) | 0 });
        if (edge < 40) ball(px, y + s * 0.05, pz, s * 0.86);
      }
    }
  }
  // Big chunky planes on the steep faces near the route.
  const c2 = 3.1;
  for (let z = -905; z < 40; z += c2) for (let x = -110; x < 130; x += c2) {
    const px = x + (R() - 0.5) * 1.6, pz = z + (R() - 0.5) * 1.6, r1 = R(), r2 = R();
    const rt = toRoute(px, pz), n = -pz;
    if (rt.d > 46) continue;
    const steep = steepAt(px, pz);
    const s = 1.1 + r1 * 1.5;
    const spur = onSpur(px, n);
    const edge = rt.d - rt.p.w / 2;
    if (steep < 1.15 || edge < s * 1.02 + 0.5) continue;
    if (!free(px, pz, s - 3.2 > 0 ? s - 3.2 : 0)) continue;
    if (LIFTS.some((l) => Math.abs(px - l.e) < 4.6 + s && n > l.n - 4 && n < l.inN + 3)) continue;
    if (spur && n > 370 && n < 379.5) continue;
    if (n > 712 && n < 905 && Math.abs(px) < 7 + s) continue;
    const y = G(px, pz), nn = t.normal(px, pz, 1.5);
    const cave = n > 449 && n < 546 && t.mask(2, 1, px, pz) > 0.3;
    if (cave && r2 < 0.35) continue;
    const list = cave ? P.caveRocks : n > 549 ? P.snowRocks : P.cliffs;
    list.push({ x: px - nn.x * s * 0.45, y: y - s * 0.25, z: pz - nn.z * s * 0.45, yaw: Math.atan2(nn.x, nn.z) + (r2 - 0.5) * 0.8, s, v: (r2 * 4) | 0, sy: 1.1 + r1 * 0.5 });
    if (edge < 9 && !cave) ball(px - nn.x * s * 0.5, y - s * 0.1, pz - nn.z * s * 0.5, s * 0.82);
  }
  P.dress = dress(t, P);
  clearPlaces(P);
  void ROUTE_LENGTH; void noise2; void smoothstep; void dist2d;
  return P;
}

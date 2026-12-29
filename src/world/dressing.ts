/** Everything that makes the mountain look lived in. Its own random numbers, so the older props never move. */
import { rng } from '../core/math.ts';
import { waterLevel, type Prop, type Props } from './props.ts';
import { beside, ROUTE, routeS } from './route.ts';
import type { Terrain } from './terrain.ts';
import { CAMPS, LAKE, LIFTS } from './layout.ts';

export const KINDS = ['seed', 'thistle', 'poppy', 'daisy', 'bell', 'heather', 'reed', 'pebbles', 'stook', 'goat', 'scarecrow', 'hive', 'millwheel', 'barrow', 'stump', 'log', 'pile', 'horse', 'charm', 'crates', 'barrels', 'wheels', 'scaffold', 'nest', 'ribbon', 'harp', 'glint', 'crystal', 'spike', 'glowcap', 'head', 'drift', 'marker', 'shard', 'tent', 'sled', 'ice', 'candles', 'offering', 'statue', 'cushion', 'incense'] as const;
export type Kind = (typeof KINDS)[number];
/** Radius and half height for the things one can bump into. */
const SOLID: Partial<Record<Kind, [number, number]>> = { stook: [0.62, 0.7], scarecrow: [0.16, 1], hive: [0.4, 0.55], millwheel: [0.6, 1.2], barrow: [0.6, 0.35], stump: [0.42, 0.3], log: [0.5, 0.35], pile: [1.1, 0.6], horse: [0.6, 0.45], charm: [0.1, 1.4], crates: [0.75, 0.6], barrels: [0.7, 0.5], wheels: [0.5, 0.6], scaffold: [0.0, 0], ribbon: [0.1, 1.2], harp: [0.5, 1.2], crystal: [0.45, 0.6], spike: [0.4, 0.9], head: [0.9, 0.9], marker: [0.08, 1.2], shard: [0.8, 0.6], tent: [1.4, 0.9], sled: [0.7, 0.3], ice: [0.8, 0.8], offering: [0.4, 0.8], statue: [0.55, 1.1], incense: [0.35, 0.5] };

export function dress(t: Terrain, P: Props) {
  const D = Object.fromEntries(KINDS.map((k) => [k, [] as Prop[]])) as Record<Kind, Prop[]>, R = rng(90210), G = (x: number, z: number) => t.height(x, z);
  const taken = new Map<string, { x: number; z: number; r: number }[]>(), key = (x: number, z: number) => ((x / 8) | 0) + ':' + ((z / 8) | 0), mark = (x: number, z: number, r: number) => { const k = key(x, z); (taken.get(k) ?? taken.set(k, []).get(k)).push({ x, z, r }); };
  const clear = (x: number, z: number, r: number) => { for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of taken.get(key(x + i * 8, z + j * 8)) ?? []) if (Math.hypot(q.x - x, q.z - z) < q.r + r) return false; return true; };
  for (const c of P.colliders) if (c.tag !== 'root' && !c.tag?.startsWith('deck')) mark(c.x, c.z, Math.min(4, c.r ?? Math.max(c.hx, c.hz)));
  for (const q of P.scraps) { mark(q.x, q.z, 2.6); if (q.px !== undefined) mark(q.px, q.pz, 2.4); } for (const c of P.camps) { mark(c.fx, c.fz, 3.6); mark(c.bx, c.bz, 2); } for (const l of LIFTS) { mark(l.e, -l.n, 5); mark(l.e, -l.inN, 5); }
  // Distance to every part of the way, so nothing ever stands on it (the road crosses itself in places).
  const cells = new Map<string, number[]>(); ROUTE.forEach((p, i) => { if (i % 2) return; const k = key(p.x, p.z); (cells.get(k) ?? cells.set(k, []).get(k)).push(i); });
  const gap = (x: number, z: number) => { let d = 99; for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (const q of cells.get(key(x + i * 8, z + j * 8)) ?? []) { const p = ROUTE[q]; d = Math.min(d, Math.hypot(p.x - x, p.z - z) - p.w / 2); } return d; };
  const steep = (x: number, z: number) => { const n = t.normal(x, z, 1); return Math.hypot(n.x, n.z) / n.y; };
  const spur = (x: number, z: number) => -z > 366 && -z < 384 && x > -46 && x < 6;
  interface Opt { near?: number; far?: number; side?: number; s?: [number, number]; slope?: number; lean?: boolean; room?: number; wet?: boolean; face?: number; cave?: boolean; up?: number }
  const put = (k: Kind, x: number, z: number, yaw: number, s: number, o: Opt = {}) => {
    if (x < -165 || x > 205 || z > 70 || z < -950) return false; const e = gap(x, z), c = SOLID[k], r = c ? c[0] * s : 0.25; if ((o.near ?? 0) > -9 && e < Math.max(o.near ?? 0.5, c ? c[0] * s + 0.55 : 0.2) || spur(x, z)) return false; const y = G(x, z); if (steep(x, z) > (o.slope ?? 0.7)) return false; if (!clear(x, z, r + (o.room ?? 0))) return false; if (!o.wet && y < waterLevel(x, z) + 0.25) return false;
    const under = t.ceiling(x, z) > 0; if (under !== !!o.cave) return false; const q: Prop = { x, y: y - (o.up ?? 0.03), z, yaw, s, v: 0 }; if (o.lean) { const n = t.normal(x, z, 0.8), a = Math.cos(yaw), b = Math.sin(yaw); q.pitch = Math.atan2(n.x * b + n.z * a, n.y); q.roll = -Math.atan2(n.x * a - n.z * b, n.y); }
    D[k].push(q); if (c && c[0]) { mark(x, z, r); if (e < 32) P.colliders.push({ shape: 'cyl', x, y: y + c[1] * s, z, yaw: 0, r, hh: c[1] * s }); } return true;
  };
  /** n things beside the road between a and b metres. */
  const strip = (k: Kind, a: number, b: number, n: number, o: Opt = {}) => { for (let i = 0; i < n; i++) for (let tries = 0; tries < 12; tries++) { const s = a + ((i + R()) / n) * (b - a), side = o.side ?? (R() < 0.5 ? -1 : 1), p = beside(s, 0).p; if (p.bridge) continue; const [lo, hi] = [o.near ?? 0.8, o.far ?? 14], f = R(), q = beside(s, side * (p.w / 2 + lo + f * f * (hi - lo))); if (Math.abs(G(q.x, q.z) - p.y) > 9) continue; if (put(k, q.x, q.z, o.face !== undefined ? q.yaw + o.face * side : R() * 6.28, (o.s?.[0] ?? 0.8) + R() * ((o.s?.[1] ?? 1.2) - (o.s?.[0] ?? 0.8)), o)) break; } };
  /** Drifts of the same thing, thick in the middle. */
  const drift = (k: Kind, a: number, b: number, groups: number, each: number, o: Opt = {}, wide = 3) => { for (let g = 0; g < groups; g++) { const s = a + ((g + R()) / groups) * (b - a), side = o.side ?? (R() < 0.5 ? -1 : 1), p = beside(s, 0).p; if (p.bridge) continue; const c = beside(s, side * (p.w / 2 + (o.near ?? 0.8) + wide * 0.6 + R() ** 1.6 * ((o.far ?? 16) - (o.near ?? 0.8)))); for (let i = 0; i < each; i++) { const q = R() * 6.28, r = wide * Math.sqrt(R()) * (0.6 + R() * 0.6); put(k, c.x + Math.cos(q) * r, c.z + Math.sin(q) * r, R() * 6.28, (o.s?.[0] ?? 0.8) + R() * ((o.s?.[1] ?? 1.2) - (o.s?.[0] ?? 0.8)), o); } } };
  const one = (k: Kind, s: number, lat: number, yaw = 0, size = 1, o: Opt = {}) => { for (let i = 0; i < 24; i++) { const j = i ? (R() - 0.5) * i * 0.7 : 0, q = beside(s + j, lat + Math.sign(lat) * Math.abs(j) * 0.4); if (put(k, q.x, q.z, q.yaw + yaw, size, { slope: 0.9, ...o })) return; } };

  const pines = routeS(-15, 11, 194), cliffs = routeS(-45, 27, 364), hollow = routeS(35, 74, 470), cave0 = routeS(0, 74, 480), snow = routeS(-45, 90, 540) + 12, steps = routeS(0, 114, 701);
  // The meadow: seed grass, flower drifts, harvest and animals.
  drift('seed', 14, pines + 20, 110, 8, { s: [0.7, 1.25], far: 26 }); drift('poppy', 14, pines, 46, 11, { s: [1.0, 1.6], far: 22 }, 3.4); drift('daisy', 14, pines + 30, 46, 10, { s: [1.0, 1.5], far: 22 }, 3); drift('bell', 20, pines + 60, 34, 9, { s: [1, 1.5], far: 18 }, 2.6); strip('thistle', 20, pines + 10, 46, { s: [0.8, 1.3], far: 20 });
  for (const [a, b] of [[36, 62], [128, 160]]) strip('stook', a, b, 11, { near: 3.4, far: 17, s: [0.9, 1.15], slope: 0.45, side: 1 }); strip('goat', 60, 175, 13, { near: 7, far: 30, s: [0.85, 1.1], slope: 0.5, lean: true });
  one('scarecrow', 48, 9); one('scarecrow', 143, 11, 2); one('millwheel', 100, -8.5, 0.4); one('barrow', 41, 5.2, 0.9); one('barrow', 133, 5.6, 2.2); for (const [s, l] of [[70, -7], [71.6, -7.6], [73, -6.8], [118, 7.4], [119.6, 8]]) one('hive', s, l, 1.5); one('crates', 15, 4.4, 0.3); one('barrels', 18, -4.8, 1); one('crates', 88, -6, 1); one('wheels', 22, 5.2, 0.6);
  // The pines: felled wood, moss, charms in the wind.
  strip('stump', pines, cliffs - 8, 44, { near: 1.2, far: 15, s: [0.8, 1.3] }); strip('log', pines + 4, cliffs - 10, 26, { near: 2, far: 15, s: [0.8, 1.2], lean: true, slope: 0.6 }); drift('pebbles', pines, cliffs, 34, 3, { s: [0.7, 1.4], far: 12, slope: 1 }); strip('charm', pines + 6, cliffs - 12, 17, { near: 0.7, far: 2.2, face: 0 }); drift('bell', pines, cliffs, 34, 8, { far: 12, s: [0.9, 1.4] }, 2.2); strip('thistle', pines, cliffs, 22, { far: 9 });
  for (const [s, l] of [[332, 5.5], [337, 6.5], [343, 5.2]]) one('pile', s, l, 0.2); one('horse', 335, 4.2, 0.6); one('horse', 341, -4.4, 2.1); one('crates', 339, -5.4, 0.4); one('barrow', 330, -5, 1);
  // Cliffs and shelf: heather, vines, old building work.
  drift('heather', cliffs, hollow, 60, 7, { near: 0.35, far: 12, s: [0.7, 1.3], slope: 1.3 }, 2); strip('thistle', cliffs, hollow, 34, { near: 0.4, far: 6, slope: 1 }); drift('pebbles', cliffs, cave0, 46, 3, { near: 0.3, far: 8, slope: 1.2, s: [0.7, 1.5] }, 1.6); strip('nest', cliffs, hollow, 9, { near: 0.6, far: 5, slope: 1 }); strip('ribbon', cliffs + 10, hollow, 14, { near: 0.5, far: 1.6 }); drift('seed', cliffs, hollow, 34, 5, { near: 0.4, far: 10, slope: 1 }, 1.8);
  one('scaffold', cliffs + 34, 5.4, 0); one('scaffold', cliffs + 72, -5.4, 0); one('crates', cliffs + 30, 3.9, 0.4); one('barrels', cliffs + 74, 4, 0.4); one('wheels', cliffs + 40, -4, 0.4); const shelf = routeS(60, 52, 395); for (const d of [-16, 0, 15]) one('harp', shelf + d, 4.2, Math.PI / 2);
  one('crates', hollow - 22, 5, 0.3); one('barrels', hollow - 19, 6, 0.3); one('wheels', hollow - 16, 5.4, 0.8); one('horse', hollow - 12, -5, 0.8); one('pile', hollow - 25, -6.5, 0.8);
  // The Hollow: crystals, dripstone and things that glow.
  const C = { cave: true, slope: 1.1 }; strip('crystal', cave0 - 20, snow, 74, { ...C, near: 0.6, far: 12, s: [0.55, 1.6] }); strip('spike', cave0 - 30, snow, 60, { ...C, near: 0.9, far: 13, s: [0.6, 1.8] }); drift('glowcap', cave0 - 30, snow, 40, 4, { ...C, near: 0.4, far: 9, s: [0.7, 1.6] }, 1.3); strip('head', cave0 - 10, snow - 30, 6, { ...C, near: 2.4, far: 9, s: [0.9, 1.4], slope: 0.6 }); drift('pebbles', cave0 - 20, snow, 40, 3, { ...C, near: 0.3, far: 9 }, 1.4);
  strip('glint', cave0 - 34, snow + 2, 150, { ...C, near: 0.12, far: 3.5, s: [0.6, 1.5], slope: 1.6 });
  strip('head', hollow, cave0, 2, { near: 2.4, far: 9, s: [1, 1.3] }); strip('crystal', hollow, snow + 6, 14, { near: 0.6, far: 9, s: [0.5, 1.1] });
  // The snowfield: drifts, marker poles, what earlier expeditions left behind.
  strip('drift', snow, steps, 90, { near: 0.6, far: 16, s: [0.7, 2.0], slope: 0.8, up: 0.12, lean: true }); for (let s = snow + 4, i = 0; s < steps - 6; s += 9.5, i++) one('marker', s, (i % 2 ? 1 : -1) * (beside(s, 0).p.w / 2 + 0.75), 0, 1, { near: 0.4 }); strip('shard', snow + 10, steps, 9, { near: 1.6, far: 12, s: [0.7, 1.3], slope: 0.8 }); strip('ice', snow, steps, 40, { near: 1.6, far: 15, s: [0.6, 1.5], slope: 1 });
  for (let i = 0; i < 90; i++) { const a = R() * 6.28, r = LAKE.r + 0.2 + R() * 2.2; put('reed', LAKE.e + Math.cos(a) * r, -LAKE.n + Math.sin(a) * r, R() * 6, 0.8 + R() * 0.6, { near: 0.5, wet: true }); }
  const old = routeS(45, 106, 600) - 14; one('tent', old, 8, 0.6); one('tent', old + 5, 9.5, -0.5, 0.85); one('sled', old + 3, 5.6, 0.7); one('crates', old - 3.4, 6, 0.4); one('barrels', old + 8, 6, 1.4);
  // The steps: offerings, candles, watchers of stone.
  for (let s = steps + 6, i = 0; s < routeS(0, 152, 852) + 24; s += 5.5, i++) for (const side of [-1, 1]) { const w = beside(s, 0).p.w, lat = side * (Math.min(w, 11) / 2 + 0.75); one((i + (side > 0 ? 1 : 0)) % 4 === 0 ? 'offering' : (i % 5) === 3 ? 'incense' : 'candles', s, lat + side * 0.35, side * -Math.PI / 2, 1, { near: 0.3, slope: 2 }); }
  strip('statue', steps, routeS(0, 152, 852), 14, { near: 1.4, far: 6, face: Math.PI / 2, s: [0.9, 1.2] });
  for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283 + 0.26; put('cushion', Math.cos(a) * 9.2, -880 + Math.sin(a) * 9.2, -a, 1, { near: -99 }); }
  for (let i = 0; i < 20; i++) { const a = (i / 20) * 6.283; if (Math.abs(Math.sin(a) - 1) > 0.06) put('candles', Math.cos(a) * 12.4, -880 + Math.sin(a) * 12.4, a, 1.3, { near: -99 }); }
  for (let i = 0; i < 150; i++) { const s = snow + R() * (steps + 60 - snow), side = R() < 0.5 ? -1 : 1, q = beside(s, side * (6 + R() * 34)); if (gap(q.x, q.z) < 3.2 || steep(q.x, q.z) > 0.8 || !clear(q.x, q.z, 1) || t.ceiling(q.x, q.z) > 0 || -q.z < 556 || Math.hypot(q.x - LAKE.e, q.z + LAKE.n) < LAKE.r + 1.5 || G(q.x, q.z) < waterLevel(q.x, q.z) + 0.5) continue; const k = 0.35 + R() * 0.55; P.snowPines.push({ x: q.x, y: G(q.x, q.z) - 0.1, z: q.z, yaw: R() * 6.28, s: k, v: 0 }); mark(q.x, q.z, 0.9); P.colliders.push({ shape: 'cyl', x: q.x, y: G(q.x, q.z) + 0.9, z: q.z, yaw: 0, r: 0.24, hh: 1 }); }
  // Wide slopes far from the road: bushes, small trees and stones in loose groups.
  const bushAt = (x: number, z: number, s: number) => P.bushes.push({ x, y: G(x, z) - 0.05, z, yaw: R() * 6.28, s, v: 0 });
  for (let i = 0; i < 520; i++) { const s = R() * cliffs, side = R() < 0.5 ? -1 : 1, q = beside(s, side * (5 + R() * 40)), e = gap(q.x, q.z), n = -q.z; if (e < 2.6 || steep(q.x, q.z) > 0.9 || !clear(q.x, q.z, 1) || G(q.x, q.z) < waterLevel(q.x, q.z) + 0.4 || t.ceiling(q.x, q.z) > 0 || spur(q.x, q.z)) continue; if (CAMPS.some((c) => Math.hypot(q.x - c.e, q.z + c.n) < 9) || Math.hypot(q.x, q.z) < 13) continue;
    if (n > 194 && R() < 0.55) { const k = 0.28 + R() * 0.32; P.pines.push({ x: q.x, y: G(q.x, q.z) - 0.08, z: q.z, yaw: R() * 6.28, s: k, v: 0 }); if (k > 0.4) { mark(q.x, q.z, 0.5); if (e < 30) P.colliders.push({ shape: 'cyl', x: q.x, y: G(q.x, q.z) + 0.8, z: q.z, yaw: 0, r: 0.2, hh: 0.9 }); } } else for (let k = 0; k < 1 + R() * 3; k++) { const x = q.x + (R() - 0.5) * 3, z = q.z + (R() - 0.5) * 3; if (gap(x, z) > 1.8) bushAt(x, z, 0.45 + R() * 0.7); } }
  return D;
}

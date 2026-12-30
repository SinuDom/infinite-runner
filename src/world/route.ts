/**
 * The route up the mountain. The design document lists points as east, height, north.
 * Internally x = east, y = height and z = -north, so that "forward" is -z as three.js expects.
 */
import { clamp, hypot, lerp } from '../core/math.ts';

export type SideKind = 'hill' | 'drop' | 'wall' | 'vista' | 'up' | 'down';
export type Side = [SideKind, number, number]; // kind, corridor width beyond the path edge, height

export interface Node {
  e: number; h: number; n: number;
  w?: number; r?: number;
  L?: Side; R?: Side;
  bridge?: string;     // the segment that starts here is a deck, not ground
  lift?: number;       // the segment that starts here is a vertical lift
  cave?: boolean;
  zone?: number;
}

export const ZONES = [
  'Foundry Meadow', 'Whispering Pines', 'The Broken Cliffs', 'The Hollow', 'The Quiet Snowfield', 'The Thousand Steps',
];

// The round shaft of the spiral ramp.
export const SHAFT = { e: -42.36, n: 505, r: 12.4, a0: -53.6, a1: -306.4, h0: 74, h1: 90 };

function helix(): Node[] {
  const out: Node[] = [];
  const steps = 22;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const a = lerp(SHAFT.a0, SHAFT.a1, t) * Math.PI / 180;
    out.push({ e: SHAFT.e + Math.cos(a) * SHAFT.r, n: SHAFT.n + Math.sin(a) * SHAFT.r, h: lerp(SHAFT.h0, SHAFT.h1, t), r: 1.4, w: 4 });
  }
  return out;
}

export const NODES: Node[] = [
  // Zone 1: Foundry Meadow
  { e: 0, h: 0, n: -14, w: 22, zone: 0, L: ['hill', 9, 9], R: ['hill', 9, 9] },
  { e: 0, h: 0, n: 0, w: 22, r: 4 },
  { e: 0, h: 0, n: 22, w: 16 },
  { e: 0, h: 0, n: 30, w: 5, r: 5, L: ['hill', 21, 7], R: ['hill', 20, 7] },
  { e: 7, h: 1, n: 46, r: 7 },
  { e: 17, h: 2.4, n: 59, r: 7 },
  { e: 20, h: 3, n: 70, r: 6 },
  { e: 15, h: 3, n: 84, r: 6 },
  { e: 10, h: 3, n: 95, w: 4.4, r: 3, bridge: 'meadow' },
  { e: 10, h: 3, n: 107, w: 5, r: 4 },
  { e: -15, h: 11, n: 145, r: 6, L: ['hill', 18, 6], R: ['hill', 18, 6] },
  { e: -20, h: 11, n: 162, r: 6 },
  { e: -20, h: 11, n: 175, r: 7 },
  // Zone 2: Whispering Pines
  { e: -10, h: 12, n: 200, r: 7, zone: 1, L: ['hill', 15, 8], R: ['hill', 16, 8] },
  { e: 8, h: 15, n: 213, r: 6 },
  { e: 21, h: 17.4, n: 219, r: 5 },
  { e: 27, h: 18, n: 230, r: 4 },
  { e: 38, h: 17.4, n: 238, r: 6 },
  { e: 60, h: 13, n: 260, r: 7 },
  { e: 61, h: 13, n: 274, r: 6 },
  { e: 50, h: 13, n: 285, r: 3, L: ['hill', 9, 9], R: ['hill', 10, 9] },
  { e: 20, h: 24, n: 305, r: 4, L: ['hill', 9, 6], R: ['hill', 12, 9] },
  { e: 8, h: 24, n: 315, r: 4 },
  { e: 0, h: 24, n: 320, w: 4, r: 2, bridge: 'log' },
  { e: -16, h: 24, n: 330, w: 5, r: 3 },
  { e: -30, h: 25, n: 337, r: 6, L: ['vista', 13, 15], R: ['hill', 13, 5] },
  { e: -40, h: 26, n: 345, r: 6 },
  { e: -46, h: 26.6, n: 357, r: 6, zone: 2, L: ['hill', 9, 14], R: ['hill', 16, 4] },
  { e: -45, h: 27, n: 364, w: 7, r: 3 },
  { e: -45, h: 27, n: 371.4, w: 11, r: 0, lift: 1 },
  // Zone 3: The Broken Cliffs
  { e: -45, h: 41, n: 373.4, w: 11, r: 0, L: ['hill', 5, 14], R: ['wall', 1, 14] },
  { e: -44.5, h: 41, n: 378.5, w: 7, r: 3, L: ['wall', 0.7, 17], R: ['drop', 0.8, 10] },
  { e: -38, h: 41.6, n: 380.2, w: 3.4, r: 3 },
  { e: -5, h: 47, n: 384, w: 3.4, r: 5 },
  { e: 10, h: 47, n: 386, w: 4, r: 2, bridge: 'rope', L: ['wall', 2, 14], R: ['drop', 1.2, 16] },
  { e: 34, h: 47, n: 390, w: 5, r: 3, L: ['hill', 5, 8], R: ['drop', 1.1, 26] },
  { e: 60, h: 52, n: 395, w: 6, r: 6, L: ['hill', 6, 7], R: ['drop', 1.1, 28] },
  { e: 85, h: 62, n: 408, w: 5, r: 4, L: ['wall', 1.5, 15], R: ['drop', 1.4, 30] },
  { e: 88, h: 62, n: 413, w: 11, r: 3 },
  { e: 88, h: 62, n: 419.4, w: 12, r: 0, lift: 2 },
  { e: 88, h: 80, n: 421.4, w: 12, r: 0, L: ['vista', 5, 16], R: ['hill', 7, 12] },
  { e: 88, h: 80, n: 430, w: 6, r: 4 },
  { e: 80, h: 80, n: 440, r: 5 },
  // Zone 4: The Hollow
  { e: 73, h: 80, n: 449, r: 5, zone: 3, L: ['hill', 7, 9], R: ['hill', 7, 11] },
  { e: 65, h: 80, n: 455, w: 7, r: 4, cave: true, L: ['wall', 2.4, 11], R: ['wall', 2.4, 12] },
  { e: 35, h: 74, n: 470, w: 7, r: 5, L: ['hill', 11, 17], R: ['hill', 11, 17] },
  { e: 14, h: 74, n: 477, w: 6, r: 4 },
  { e: 0, h: 74, n: 480, w: 5, r: 2, bridge: 'dark', L: ['hill', 7, 17], R: ['hill', 7, 17] },
  { e: -18, h: 74, n: 485, w: 5, r: 2 },
  { e: -28, h: 74, n: 490.5, w: 5, r: 4, L: ['hill', 3, 17], R: ['hill', 3, 17] },
  { e: SHAFT.e + Math.cos(SHAFT.a0 * Math.PI / 180) * SHAFT.r, h: 74, n: 495, w: 4.4, r: 3, L: ['wall', 0.6, 24], R: ['drop', 1.0, 12] },
  ...helix(),
  { e: -29.5, h: 90, n: 512.5, w: 6, r: 2, L: ['wall', 1.5, 12], R: ['wall', 1.5, 12] },
  { e: -26, h: 90, n: 519.5, w: 7, r: 3 },
  { e: -32, h: 90, n: 528, w: 6, r: 4 },
  { e: -42, h: 90, n: 533.5, w: 6, r: 4 },
  { e: -45, h: 90, n: 540, w: 6, r: 4, L: ['wall', 2, 9], R: ['wall', 2, 9] },
  // Zone 5: The Quiet Snowfield
  { e: -40, h: 91, n: 555, r: 6, zone: 4, cave: false, L: ['up', 34, 9], R: ['down', 26, 18] },
  { e: -24, h: 93.8, n: 566.5, r: 6 },
  { e: 0, h: 98, n: 580, r: 6 },
  { e: 24, h: 102, n: 588.5, r: 6 },
  { e: 45, h: 106, n: 600, r: 6 },
  { e: 57, h: 106, n: 614, r: 6, L: ['hill', 12, 7], R: ['hill', 9, 7] },
  { e: 60, h: 106, n: 630, r: 6 },
  { e: 53, h: 106, n: 649, r: 6 },
  { e: 40, h: 106, n: 665, w: 6.5, r: 5, L: ['wall', 0.5, 9], R: ['wall', 0.5, 9] },
  { e: 24, h: 110.2, n: 678, w: 3.6, r: 4 },
  { e: 10, h: 114, n: 690, w: 4, r: 4, L: ['hill', 5, 8], R: ['hill', 5, 8] },
  { e: 0, h: 114, n: 701, w: 5, r: 5 },
  { e: 0, h: 114, n: 710, w: 6, r: 2 },
  // Zone 6: The Thousand Steps
  { e: 0, h: 114, n: 725, w: 12, r: 1.2, zone: 5, L: ['vista', 5, 15], R: ['vista', 5, 15] },
  { e: 0, h: 126, n: 760, w: 12, r: 1.2 },
  { e: 0, h: 126, n: 772, w: 12, r: 1.2 },
  { e: 0, h: 140, n: 810, w: 12, r: 1.2 },
  { e: 0, h: 140, n: 822, w: 12, r: 1.2 },
  { e: 0, h: 152, n: 852, w: 12, r: 1.2 },
  { e: 0, h: 152, n: 860, w: 38, r: 1, L: ['vista', 4, 18], R: ['vista', 4, 18] },
  { e: 0, h: 152, n: 880, w: 38, r: 1 },
  { e: 0, h: 152, n: 900, w: 38, r: 0 },
];

/** Grassy catch ledge below the ledge path, with its way back to the top of the first lift. */
export const SPUR: Node[] = [
  { e: 2, h: 35, n: 375.5, w: 6, L: ['drop', 1.2, 10], R: ['wall', 0.8, 11] },
  { e: -14, h: 35, n: 373.2, w: 6, r: 4 },
  { e: -30, h: 38.6, n: 373.6, w: 5, r: 4 },
  { e: -39, h: 41, n: 377.6, w: 5, r: 1 },
];

export interface Sample {
  x: number; y: number; z: number;  // world position
  tx: number; tz: number;           // unit heading
  s: number;                        // distance along the route
  w: number;
  zone: number;
  L: Side; R: Side;
  bridge: string | null;
  lift: number;
  cave: boolean;
  slope: number;                    // rise over run
}

function build(nodes: Node[], step: number): Sample[] {
  // Fill inherited attributes.
  const full = nodes.map((n) => ({ ...n }));
  let w = 5, L: Side = ['hill', 15, 8], R: Side = ['hill', 15, 8], zone = 0, cave = false;
  for (const n of full) {
    // Bridges are the only place with their own width, so 5 m returns by itself afterwards.
    w = n.w ?? 5;
    n.w = w;
    n.L = L = n.L ?? L;
    n.R = R = n.R ?? R;
    n.zone = zone = n.zone ?? zone;
    n.cave = cave = n.cave ?? cave;
  }
  type P = { x: number; y: number; z: number; w: number; i: number };
  const pts: P[] = [];
  const P3 = (n: Node) => ({ x: n.e, y: n.h, z: -n.n });
  for (let i = 0; i < full.length; i++) {
    const c = P3(full[i]);
    const r = full[i].r ?? 5;
    if (i === 0 || i === full.length - 1 || r <= 0) {
      pts.push({ ...c, w: full[i].w, i });
      continue;
    }
    const a = P3(full[i - 1]), b = P3(full[i + 1]);
    const la = hypot(a.x - c.x, a.z - c.z), lb = hypot(b.x - c.x, b.z - c.z);
    const ra = Math.min(r, la * 0.48), rb = Math.min(r, lb * 0.48);
    const p0 = { x: lerp(c.x, a.x, ra / la), y: lerp(c.y, a.y, ra / la), z: lerp(c.z, a.z, ra / la) };
    const p1 = { x: lerp(c.x, b.x, rb / lb), y: lerp(c.y, b.y, rb / lb), z: lerp(c.z, b.z, rb / lb) };
    const k = 8;
    for (let j = 0; j <= k; j++) {
      const t = j / k, u = 1 - t;
      pts.push({
        x: u * u * p0.x + 2 * u * t * c.x + t * t * p1.x,
        y: u * u * p0.y + 2 * u * t * c.y + t * t * p1.y,
        z: u * u * p0.z + 2 * u * t * c.z + t * t * p1.z,
        w: full[i].w, i: t < 0.5 ? i - 1 : i,
      });
    }
  }
  const out: Sample[] = [];
  let s = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const node = full[a.i], next = full[Math.min(a.i + 1, full.length - 1)];
    const len = hypot(b.x - a.x, b.z - a.z);
    const isLift = node.lift && a.i === b.i - 1 && Math.abs(b.y - a.y) > 5;
    if (len < 1e-4) continue;
    if (isLift) {
      s += 6;
      continue;
    }
    const cnt = Math.max(1, Math.round(len / step));
    for (let j = 0; j < cnt; j++) {
      const t = j / cnt;
      out.push({
        x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t),
        tx: (b.x - a.x) / len, tz: (b.z - a.z) / len,
        s: s + len * t, w: 0, zone: node.zone, L: node.L, R: node.R,
        bridge: node.bridge ?? null, lift: 0, cave: node.cave, slope: (b.y - a.y) / len,
      });
      const sm = out[out.length - 1];
      // Interpolate width between the nodes.
      const na = { x: node.e, z: -node.n }, nb = { x: next.e, z: -next.n };
      const da = hypot(sm.x - na.x, sm.z - na.z), db = hypot(sm.x - nb.x, sm.z - nb.z);
      sm.w = lerp(node.w, next.w, da / (da + db + 1e-6));
    }
    s += len;
  }
  return out;
}

export const ROUTE: Sample[] = build(NODES, 0.5);
export const SPUR_SAMPLES: Sample[] = build(SPUR, 0.5);
export const ROUTE_LENGTH = ROUTE[ROUTE.length - 1].s;

/** Nearest route sample in 3D (height counts double so stacked paths stay apart). */
export function nearestRoute(x: number, y: number, z: number, hint = -1, range = 120): number {
  let best = 0, bd = 1e18;
  const a = hint >= 0 ? Math.max(0, hint - range) : 0;
  const b = hint >= 0 ? Math.min(ROUTE.length, hint + range) : ROUTE.length;
  for (let i = a; i < b; i++) {
    const p = ROUTE[i];
    const dy = (y - p.y) * 1.6;
    const d = (x - p.x) ** 2 + (z - p.z) ** 2 + dy * dy;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}
function before(s: number): number {
  let lo = 0, hi = ROUTE.length - 1;
  s = clamp(s, 0, ROUTE_LENGTH);
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (ROUTE[m].s <= s) lo = m; else hi = m - 1;
  }
  return lo;
}
export const sampleAt = (s: number): Sample => ROUTE[before(s)];
/** Like sampleAt, but blended between two samples. Everything that moves along the route needs this, or it jumps half a metre at a time. */
export function along(s: number): Sample {
  const i = before(s), a = ROUTE[i], b = ROUTE[i + 1]; if (!b) return a;
  const k = clamp((s - a.s) / (b.s - a.s || 1), 0, 1), tx = lerp(a.tx, b.tx, k), tz = lerp(a.tz, b.tz, k), l = Math.hypot(tx, tz) || 1;
  return { ...a, x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), z: lerp(a.z, b.z, k), tx: tx / l, tz: tz / l, s: lerp(a.s, b.s, k), w: lerp(a.w, b.w, k), slope: lerp(a.slope, b.slope, k) };
}
/** Distance along the route of the sample closest to a listed point. */
export function routeS(e: number, h: number, n: number): number {
  return ROUTE[nearestRoute(e, h, -n)].s;
}
/** World position beside the route: lat is metres to the right of the heading. */
export function beside(s: number, lat: number) {
  const p = sampleAt(s);
  return { x: p.x - p.tz * lat, y: p.y, z: p.z + p.tx * lat, yaw: Math.atan2(-p.tx, -p.tz), p };
}

/**
 * Bakes the mountain into one small binary, so that every player loads exactly the same ground.
 * Layout: near heights, near masks, far heights, cave roof.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { clamp, clamp01, fbm, hypot, lerp, noise2, ridged, smoothstep } from '../src/core/math.ts';
import { DECKS, deckPoint } from '../src/world/props.ts';
import { ROUTE, SPUR_SAMPLES, SHAFT, type Sample, type Side } from '../src/world/route.ts';
import {
  CAMPS, CANYON, CHASM, FAR, GRID, H_MIN, H_RANGE, LAKE, LIFTS, POOLS, RAMP_SHOULDER, ROOF, STREAM,
} from '../src/world/layout.ts';

const RIDGE: [number, number][] = [
  [-400, -8], [-80, -2], [0, 1], [100, 4], [175, 11], [225, 16], [300, 21], [345, 26], [372, 32], [390, 43], [415, 55],
  [440, 67], [470, 79], [500, 85], [560, 92], [610, 104], [665, 107], [710, 113], [760, 121], [810, 133], [852, 145],
  [900, 150], [935, 163], [975, 180], [1010, 184], [1050, 168], [1120, 130], [1300, 50], [1600, 0], [6000, -10],
];
const table = (t: [number, number][], x: number) => {
  if (x <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) if (x <= t[i][0]) {
    const k = (x - t[i - 1][0]) / (t[i][0] - t[i - 1][0]);
    return lerp(t[i - 1][1], t[i][1], k * k * (3 - 2 * k) * 0.5 + k * 0.5);
  }
  return t[t.length - 1][1];
};

/** The mountain without the route: one long ridge, foothills, and pale peaks far away. */
export function macro(x: number, n: number): number {
  const R = table(RIDGE, n + fbm(x / 60, n / 60, 2, 12) * 22 * smoothstep(20, 90, Math.abs(x)));
  const xc = 6 * Math.sin(n / 90);
  const width = 150 + Math.max(0, R) * 0.55 + (n > 900 ? (n - 900) * 0.4 : 0);
  const dx = (x - xc) / width;
  const fall = Math.exp(-dx * dx * 0.9);
  const away = smoothstep(50, 260, Math.abs(x - xc) + Math.max(0, -n - 40) * 0.8 + Math.max(0, n - 1040) * 0.6);
  let h = R * fall - 9 * away;
  const rough = ridged(x / 120, n / 120, 2, 5) - 0.52 + fbm(x / 38, n / 38, 2, 6) * 0.12;
  h += rough * (6 + Math.max(0, R) * 0.4) * (0.12 + 0.88 * away) * (0.35 + fall);
  h += fbm(x / 170, n / 170, 3, 9) * 26 * away;
  // Distant ranges, wider and taller with distance.
  const r = hypot(x, n - 420);
  const far = smoothstep(900, 2100, r);
  if (far > 0) {
    const pk = Math.pow(clamp01(ridged(x / 760 + 3.7, n / 760, 4, 77) * 1.35 - 0.52), 1.6);
    h = lerp(h, 40 + pk * 640 * (0.6 + 0.4 * smoothstep(1800, 3600, r)), far * 0.92);
  }
  // The great peak behind the temple: one simple, sharp triangle that pulls the eye north.
  const px = x + 26, pn = n - 1520, a = Math.atan2(pn, px), pd = hypot(px, pn) * (1 + 0.10 * Math.sin(a * 3 + 1) + 0.05 * Math.sin(a * 7)) + fbm(x / 90, n / 90, 3, 51) * 46;
  if (pd < 760) {
    const k = 1 - Math.max(0, pd) / 760;
    const c = 520 * (0.72 * k ** 1.55 + 0.28 * k ** 4) + (ridged(x / 130, n / 130, 2, 8) - 0.5) * 44 * k * (1 - k * 0.8);
    h = h + Math.max(0, c - Math.max(0, h) * 0.55);
  }
  return h;
}

function profile(side: Side, u: number, x: number, n: number): number {
  const [kind, cw, amt] = side;
  if (u <= 0) return 0;
  const roll = (fbm(x / 21, n / 21, 3, 3) * 2.6 + 0.35) * smoothstep(0.5, 9, u);
  switch (kind) {
    case 'hill': {
      const j = cw + noise2(x / 9, n / 9, 21) * 1.8;
      return roll + 0.045 * Math.min(u, cw) + amt * smoothstep(j, j + Math.max(2, amt * 0.46), u);
    }
    case 'vista': {
      const j = cw + noise2(x / 9, n / 9, 22) * 1.6;
      return roll * 0.6 - amt * smoothstep(j, j + amt * 0.62, u) + 0.5 * smoothstep(j - 3, j - 0.6, u) * (1 - smoothstep(j - 0.6, j + 1, u));
    }
    case 'drop': {
      const j = cw + noise2(x / 5, n / 5, 23) * 0.3;
      return -amt * smoothstep(j, j + Math.max(1.6, amt * 0.16), u) + roll * 0.8 * smoothstep(j + 2, j + 8, u);
    }
    case 'wall': {
      const j = cw + noise2(x / 6, n / 6, 24) * 0.35;
      return amt * smoothstep(j, j + Math.max(1.8, amt * 0.26), u) + roll * smoothstep(5, 12, u);
    }
    case 'up': return roll * 0.6 + 0.25 * Math.min(u, cw) + amt * 0.25 * smoothstep(cw, cw + 12, u);
    case 'down': return roll * 0.6 - 0.27 * Math.min(u, cw) - amt * smoothstep(cw, cw + amt, u);
  }
}

const all: Sample[] = [...ROUTE.filter((p) => !p.bridge), ...SPUR_SAMPLES].filter((_, i) => i % 2 === 0);
const SX = Float64Array.from(all, (p) => p.x), SZ = Float64Array.from(all, (p) => p.z);

// Samples in blocks of 16 with a bounding circle, so far blocks are skipped at once.
const BLK = 16, NB = Math.ceil(all.length / BLK);
const BX = new Float64Array(NB), BZ = new Float64Array(NB), BR = new Float64Array(NB);
for (let b = 0; b < NB; b++) {
  const a = b * BLK, e = Math.min(all.length, a + BLK);
  for (let i = a; i < e; i++) { BX[b] += SX[i] / (e - a); BZ[b] += SZ[i] / (e - a); }
  for (let i = a; i < e; i++) BR[b] = Math.max(BR[b], hypot(SX[i] - BX[b], SZ[i] - BZ[b]));
}
const BD = new Float64Array(NB);

/** Distance to a polyline with interpolated extras. */
function poly(line: number[][], x: number, n: number) {
  let bd = 1e9, bi = 0, bt = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1];
    const vx = b[0] - a[0], vn = b[2] - a[2];
    const t = clamp01(((x - a[0]) * vx + (n - a[2]) * vn) / (vx * vx + vn * vn));
    const d = hypot(x - a[0] - vx * t, n - a[2] - vn * t);
    if (d < bd) { bd = d; bi = i; bt = t; }
  }
  const a = line[bi], b = line[bi + 1];
  return { d: bd, bed: lerp(a[1], b[1], bt), w0: lerp(a[3], b[3], bt), w1: lerp(a[4], b[4], bt) };
}

interface Cell { h: number; lat: number; dm: number; caveD: number; w: number; slope: number; path: number; s: number }
function ground(x: number, z: number): Cell {
  const n = -z;
  let dm2 = 1e18, im = 0, bb = 0;
  for (let b = 0; b < NB; b++) {
    BD[b] = hypot(x - BX[b], z - BZ[b]) - BR[b];
    if (BD[b] < BD[bb]) bb = b;
  }
  const scan = (b: number) => {
    for (let i = b * BLK, e = Math.min(SX.length, i + BLK); i < e; i++) {
      const d = (x - SX[i]) ** 2 + (z - SZ[i]) ** 2;
      if (d < dm2) { dm2 = d; im = i; }
    }
  };
  scan(bb);
  for (let b = 0; b < NB; b++) if (BD[b] <= 0 || BD[b] * BD[b] < dm2) scan(b);
  const dm = Math.sqrt(dm2);
  const near = all[im];
  const sigma = 0.32 + 0.13 * Math.max(0, dm - 1.5);
  const lim = (dm + sigma * 5) ** 2;
  let sw = 0, sh = 0, caveW = 0, cwSum = 0, wSum = 0;
  if (dm < 95) {
    for (let b = 0; b < NB; b++) if (BD[b] <= 0 || BD[b] * BD[b] <= lim) for (let i = b * BLK, e = Math.min(SX.length, i + BLK); i < e; i++) {
      const dx = x - SX[i], dz = z - SZ[i];
      const d2 = dx * dx + dz * dz;
      if (d2 > lim) continue;
      const p = all[i];
      const d = Math.sqrt(d2);
      const w = Math.exp(-(d - dm) / sigma);
      const right = dx * -p.tz + dz * p.tx > 0;
      const side = right ? p.R : p.L;
      sh += w * (p.y + profile(side, d - p.w / 2, x, n));
      cwSum += w * Math.max(side[1], 4);
      wSum += w * p.w;
      if (p.cave) caveW += w;
      sw += w;
    }
  }
  const M = macro(x, n);
  let h = M;
  if (sw > 0) {
    const cw = cwSum / sw;
    const t = smoothstep(cw + 9, cw + 42, dm - wSum / sw / 2);
    h = lerp(sh / sw, M, t);
  }
  // Flat places.
  const flat = (e: number, nn: number, y: number, r: number, soft: number) => {
    const d = hypot(x - e, n - nn);
    if (d < r + soft) h = lerp(y, h, smoothstep(r, r + soft, d));
  };
  for (const c of CAMPS) flat(c.e, c.n, c.h, c.r + 0.8, 6);
  flat(RAMP_SHOULDER.e, RAMP_SHOULDER.n, RAMP_SHOULDER.h, RAMP_SHOULDER.r, 1.6);
  flat(LAKE.e, LAKE.n, LAKE.h, LAKE.r + noise2(x / 9, n / 9, 40) * 2.5, 5);
  // Level pads and a clean cliff face at the lifts.
  for (const l of LIFTS) {
    const ax = Math.abs(x - l.e);
    if (ax > 9.5 || n < l.n - 5.5 || n > l.inN + 3) continue;
    const face = l.n + 3.6 + noise2(x / 2.4, 5, l.id) * 0.25;
    const side = 1 - smoothstep(6.2, 9.5, ax);
    const y = n < face ? l.bottom : l.top;
    const k = side * smoothstep(l.n - 5.5, l.n - 2.5, n) * (1 - smoothstep(l.inN - 0.5, l.inN + 3, n));
    h = lerp(h, y, k);
  }
  // Water courses. Banks stay steep, so nothing rolls back out by accident.
  const cut = (line: number[][], bank: number) => {
    const c = poly(line, x, n);
    if (c.d < c.w1 + 4) {
      const wob = noise2(x / 5, n / 5, 50) * bank;
      const k = smoothstep(c.w0 + wob * 0.6, c.w1 + wob, c.d);
      const bed = c.bed + noise2(x / 3, n / 3, 51) * 0.15;
      if (h > bed) h = lerp(bed, h, k);
    }
  };
  cut(STREAM, 0.5);
  cut(CANYON, 0.8);
  cut(CHASM, 0.2);
  const sd = hypot(x - SHAFT.e, n - SHAFT.n);
  if (sd < 11.2) h = lerp(58, h, smoothstep(8.7, 9.7, sd));
  for (const p of POOLS) {
    const d = hypot(x - p.e, n - p.n);
    if (d < p.r + 1.4) h = Math.min(h, lerp(73.1, h, smoothstep(p.r - 0.8, p.r + 1, d)));
  }
  // Ground meets the bridges at the same height and stays below the planks.
  for (const d of DECKS) {
    const vx = d.bx - d.ax, vz = d.bz - d.az, L = hypot(vx, vz);
    const u = ((x - d.ax) * vx + (z - d.az) * vz) / L, side = Math.abs(((x - d.ax) * vz - (z - d.az) * vx) / L);
    if (side > d.w / 2 + 2.2 || u < -3 || u > L + 3) continue;
    const k = smoothstep(d.w / 2 + 0.7, d.w / 2 + 2.2, side);
    if (u > 0.7 && u < L - 0.7) h = Math.min(h, lerp(deckPoint(d, u / L, 0).y - 0.4, Math.max(h, d.ay), k));
    else {
      const out = u < 1 ? 0.7 - u : u - (L - 0.7);
      h = lerp(u < 1 ? d.ay : d.by, h, Math.max(k, smoothstep(0.6, 3.4, out)));
    }
  }
  const right = (x - near.x) * -near.tz + (z - near.z) * near.tx;
  return { h, lat: right, dm, caveD: sw > 0 ? caveW / sw : 0, w: near.w, slope: near.slope, path: im, s: near.s };
}

const t0 = Date.now();
const { nx, nz } = GRID;
const FIELDS = ['h', 'lat', 'dm', 'caveD', 'w', 'slope', 'path', 's'] as const;
if (!isMainThread) {
  const { from, to } = workerData;
  const out = new Float32Array((to - from) * nx * FIELDS.length);
  let o = 0;
  for (let j = from; j < to; j++) for (let i = 0; i < nx; i++) {
    const c = ground(GRID.x0 + i, GRID.z0 + j);
    for (const f of FIELDS) out[o++] = c[f];
  }
  parentPort.postMessage(out, [out.buffer]);
  process.exit(0);
}
const H = new Float32Array(nx * nz);
const info: Cell[] = new Array(nx * nz);
const JOBS = 4;
await Promise.all(Array.from({ length: JOBS }, (_, w) => new Promise<void>((done, fail) => {
  const from = Math.floor((nz * w) / JOBS), to = Math.floor((nz * (w + 1)) / JOBS);
  const wk = new Worker(fileURLToPath(import.meta.url), { workerData: { from, to } });
  wk.on('error', fail);
  wk.on('message', (a: Float32Array) => {
    for (let k = 0, o = 0; k < (to - from) * nx; k++) {
      const c: any = {};
      for (const f of FIELDS) c[f] = a[o++];
      info[from * nx + k] = c;
      H[from * nx + k] = c.h;
    }
    done();
  });
})));
const at = (i: number, j: number) => H[clamp(j, 0, nz - 1) * nx + clamp(i, 0, nx - 1)];

/** Occlusion from the average height around each cell. */
function blur(src: Float32Array, r: number) {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    let s = 0; for (let k = -r; k <= r; k++) s += src[j * nx + clamp(i + k, 0, nx - 1)];
    tmp[j * nx + i] = s / (2 * r + 1);
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    let s = 0; for (let k = -r; k <= r; k++) s += tmp[clamp(j + k, 0, nz - 1) * nx + i];
    out[j * nx + i] = s / (2 * r + 1);
  }
  return out;
}
const B1 = blur(H, 2), B2 = blur(H, 6);

const m1 = new Uint8Array(nx * nz * 4), m2 = new Uint8Array(nx * nz * 4);
for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
  const k = j * nx + i, c = info[k];
  const x = GRID.x0 + i, n = -(GRID.z0 + j), h = H[k];
  const gx = (at(i + 1, j) - at(i - 1, j)) / 2, gz = (at(i, j + 1) - at(i, j - 1)) / 2;
  const steep = hypot(gx, gz);
  const p = all[c.path];
  const zone = p.zone;
  const nz1 = fbm(x / 7, n / 7, 3, 60), nz2 = fbm(x / 26, n / 26, 3, 61);
  const cave = c.caveD * smoothstep(446, 453, n) * (1 - smoothstep(540, 549, n)) * (1 - smoothstep(18, 30, c.dm - c.w / 2));
  const snow = clamp01(smoothstep(538, 556, n + nz1 * 10) + smoothstep(150, 185, h + nz1 * 14)) * (1 - cave);
  const pathHalf = Math.min(c.w / 2, 2.5);
  let onPath = 1 - smoothstep(pathHalf - 0.6, pathHalf + 0.5, Math.abs(c.lat) + (c.dm > Math.abs(c.lat) + 1 ? 9 : 0) + nz1 * 0.9);
  const yard = 1 - smoothstep(9, 12.5, hypot(x, (n - 2) * 0.86) + nz1 * 2.4);
  const court = n > 712 ? (1 - smoothstep(c.w / 2 - 0.2, c.w / 2 + 0.4, c.dm)) : 0;
  let forest = smoothstep(188, 208, n + nz2 * 24) * (1 - smoothstep(334, 354, n + nz2 * 24));
  forest *= clamp01(0.75 + nz2 * 0.9);
  const cliff = smoothstep(366, 374, n) * (1 - smoothstep(436, 446, n)) * smoothstep(-0.12, 0.25, nz2 + nz1 * 0.5) * 0.8;
  let ring = 0;
  for (const cp of CAMPS) ring = Math.max(ring, 1 - smoothstep(3.0, 5.2, hypot(x - cp.e, n - cp.n) + nz1 * 1.6));
  const ice = 1 - smoothstep(LAKE.r - 2.6, LAKE.r - 1.4, hypot(x - LAKE.e, n - LAKE.n) + noise2(x / 9, n / 9, 40) * -2.5);
  const st = poly(STREAM, x, n), cn = poly(CANYON, x, n);
  const wet = Math.max(1 - smoothstep(st.w0 - 0.4, st.w1 + 0.2, st.d), 1 - smoothstep(cn.w0 - 0.4, cn.w0 + 2.4, cn.d));
  let grass = 1 - smoothstep(0.62, 1.0, steep);
  grass *= 1 - Math.max(onPath, yard, ring, wet, court, cave, snow, ice);
  grass *= 1 - forest * 0.55;
  grass *= 1 - cliff * 0.6;
  grass *= clamp01(1.05 + nz1 * 0.9);
  const ao = clamp01(1 - Math.max(0, B1[k] - h) * 0.5 - Math.max(0, B2[k] - h) * 0.09);
  m1[k * 4] = Math.round(clamp01((c.dm > Math.abs(c.lat) + 1.5 ? Math.sign(c.lat || 1) * 6 : c.lat) / 12 + 0.5) * 255);
  m1[k * 4 + 1] = Math.round(clamp01(grass) * 255);
  m1[k * 4 + 2] = Math.round(snow * 255);
  m1[k * 4 + 3] = Math.round(ao * 255);
  m2[k * 4] = Math.round(clamp01(forest) * 255);
  m2[k * 4 + 1] = Math.round(clamp01(Math.max(cave, court * 0.55)) * 255);
  m2[k * 4 + 2] = Math.round(clamp01(Math.max(wet, ice)) * 255);
  m2[k * 4 + 3] = Math.round(clamp01(Math.max(onPath * (n > 712 ? 0 : 1), yard, ring)) * 255);
}

const F = new Float32Array(FAR.n * FAR.n);
for (let j = 0; j < FAR.n; j++) for (let i = 0; i < FAR.n; i++) F[j * FAR.n + i] = macro(FAR.x0 + i * FAR.cell, -(FAR.z0 + j * FAR.cell));

// Cave roof: inner ceiling and outer skin. A height of 0 means "no roof here".
const caveS = ROUTE.filter((p) => p.cave);
const RC = new Float32Array(ROOF.nx * ROOF.nz), RO = new Float32Array(ROOF.nx * ROOF.nz);
for (let j = 0; j < ROOF.nz; j++) for (let i = 0; i < ROOF.nx; i++) {
  const x = ROOF.x0 + i * ROOF.cell, z = ROOF.z0 + j * ROOF.cell, n = -z;
  let dm = 1e9, sw = 0, sh = 0;
  for (const p of caveS) dm = Math.min(dm, hypot(x - p.x, z - p.z));
  for (const p of caveS) { const d = hypot(x - p.x, z - p.z); const w = Math.exp(-(d - dm) / 2.5); sw += w; sh += w * p.y; }
  const floor = sh / sw;
  const hall = Math.exp(-(((x - 33) / 24) ** 2) - ((n - 471) / 18) ** 2);
  const sd = hypot(x - SHAFT.e, n - SHAFT.n);
  const shaft = 1 - smoothstep(14, 21, sd);
  const mouthN = (x - 65) * 0.894 + -(n - 455) * 0.447; // positive in front of the entrance
  let inside = dm < 24 && mouthN < 0.5 && n < 545 + noise2(x / 4, 7, 3) * 1.5;
  const hole = 6.6 + noise2(Math.atan2(n - SHAFT.n, x - SHAFT.e) * 1.6, 3, 8) * 1.6;
  if (sd < hole) inside = false;
  const bump = fbm(x / 6, n / 6, 3, 70) * 2.2;
  let ceil = floor + 9.5 + hall * 6 + bump - 0.012 * dm * dm;
  ceil = lerp(ceil, 103 + (sd > 8 ? (8 - sd) * 0.35 : 0) + bump, shaft);
  let outer = Math.max(ceil + 2.4, lerp(91, 101, smoothstep(496, 516, n)) + fbm(x / 15, n / 15, 3, 71) * 4);
  if (n < 505) outer = Math.min(outer, 93.5 + bump * 0.4);
  ceil = Math.min(ceil, outer - 1.6);
  RC[j * ROOF.nx + i] = inside ? ceil : 0;
  RO[j * ROOF.nx + i] = inside ? outer : 0;
}

/** Height arrays are stored as differences along each row, which compresses far better. */
const pack = (a: Float32Array, w: number) => {
  const q = new Uint16Array(a.length);
  let prev = 0;
  for (let i = 0; i < a.length; i++) {
    const v = Math.round(clamp01((a[i] - H_MIN) / H_RANGE) * 65535);
    q[i] = (v - (i % w === 0 ? 0 : prev)) & 65535;
    prev = v;
  }
  const lo = new Uint8Array(a.length), hi = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i++) { lo[i] = q[i] & 255; hi[i] = q[i] >> 8; }
  return Buffer.concat([lo, hi]);
};
const planes = (m: Uint8Array) => {
  const c = m.length / 4, out = new Uint8Array(m.length);
  for (let ch = 0; ch < 4; ch++) for (let i = 0; i < c; i++) out[ch * c + i] = m[i * 4 + ch];
  return Buffer.from(out);
};
// Far peaks exceed the near range, so they are stored at half precision.
const farHalf = F.map((v) => v / 2);
const buf = Buffer.concat([pack(H, nx), planes(m1), planes(m2), pack(farHalf, FAR.n), pack(RC, ROOF.nx), pack(RO, ROOF.nx)]);
mkdirSync(new URL('../public/', import.meta.url), { recursive: true });
const gz = gzipSync(buf, { level: 9 });
writeFileSync(new URL('../public/world.bin', import.meta.url), gz);
console.log(`world.bin ${(gz.length / 1024).toFixed(0)} KB (raw ${(buf.length / 1024 / 1024).toFixed(1)} MB) in ${Date.now() - t0} ms`);

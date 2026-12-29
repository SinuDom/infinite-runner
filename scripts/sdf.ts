/** Solid shapes described by distance, and the way from there to a light, smooth mesh. */
import { MeshoptSimplifier } from 'meshoptimizer';

export type P3 = [number, number, number];
export type F = (x: number, y: number, z: number) => number;
const { min, max, abs, sqrt, hypot } = Math;
export const c01 = (v: number) => min(1, max(0, v)), mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const ss = (a: number, b: number, v: number) => { const t = c01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const smin = (a: number, b: number, k: number) => { if (k <= 0) return min(a, b); const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * 0.25; };

// ---------------------------------------------------------------- shapes
export const el = (c: P3, r: P3, rot = 0, axis: 'x' | 'y' | 'z' = 'x'): F => {
  const s = Math.sin(rot), q = Math.cos(rot);
  return (x, y, z) => {
    let a = x - c[0], b = y - c[1], d = z - c[2];
    if (rot) { if (axis === 'x') { const t = b * q + d * s; d = d * q - b * s; b = t; } else if (axis === 'y') { const t = a * q + d * s; d = d * q - a * s; a = t; } else { const t = a * q + b * s; b = b * q - a * s; a = t; } }
    const k0 = hypot(a / r[0], b / r[1], d / r[2]), k1 = hypot(a / (r[0] * r[0]), b / (r[1] * r[1]), d / (r[2] * r[2]));
    return k1 < 1e-9 ? -min(r[0], r[1], r[2]) : (k0 * (k0 - 1)) / k1;
  };
};
/** Rod from a to b that may get thinner. */
export const rod = (a: P3, b: P3, ra: number, rb = ra): F => {
  const X = b[0] - a[0], Y = b[1] - a[1], Z = b[2] - a[2], L = X * X + Y * Y + Z * Z || 1e-9;
  return (x, y, z) => { const p = x - a[0], q = y - a[1], r = z - a[2], t = c01((p * X + q * Y + r * Z) / L); return hypot(p - X * t, q - Y * t, r - Z * t) - (ra + (rb - ra) * t); };
};
export const box = (c: P3, h: P3, r: number): F => (x, y, z) => { const a = abs(x - c[0]) - h[0] + r, b = abs(y - c[1]) - h[1] + r, d = abs(z - c[2]) - h[2] + r; return hypot(max(a, 0), max(b, 0), max(d, 0)) + min(max(a, b, d), 0) - r; };
/** Upright form from rows of [height, half width, half depth, z]. */
export const loft = (rows: [number, number, number, number?][], fold: (a: number, y: number) => number = () => 0): F => {
  const R = [...rows].sort((a, b) => a[0] - b[0]);
  return (x, y, z) => {
    let i = 0; while (i < R.length - 2 && y > R[i + 1][0]) i++;
    const A = R[i], B = R[i + 1], u = c01((y - A[0]) / (B[0] - A[0])), t = u * u * (3 - 2 * u) * 0.5 + u * 0.5, rx = mix(A[1], B[1], t), rz = mix(A[2], B[2], t), zz = z - mix(A[3] ?? 0, B[3] ?? 0, t);
    const k0 = hypot(x / rx, zz / rz), k1 = hypot(x / (rx * rx), zz / (rz * rz)), d = k1 < 1e-9 ? -min(rx, rz) : (k0 * (k0 - 1)) / k1;
    return d - fold(Math.atan2(x, -zz), y);
  };
};
// ---------------------------------------------------------------- joining and cutting
export const U = (k: number, ...f: F[]): F => (x, y, z) => { let d = f[0](x, y, z); for (let i = 1; i < f.length; i++) d = smin(d, f[i](x, y, z), k); return d; };
export const cut = (k: number, a: F, ...b: F[]): F => (x, y, z) => { let d = a(x, y, z); for (const f of b) d = -smin(-d, f(x, y, z), k); return d; };
export const both = (k: number, a: F, ...b: F[]): F => (x, y, z) => { let d = a(x, y, z); for (const f of b) d = -smin(-d, -f(x, y, z), k); return d; };
export const grow = (a: F, v: number): F => (x, y, z) => a(x, y, z) - v;
export const shell = (a: F, t: number): F => (x, y, z) => abs(a(x, y, z)) - t;
export const bump = (a: F, g: F): F => (x, y, z) => a(x, y, z) - g(x, y, z);
export const above = (y0: number, slope = 0): F => (_x, y, z) => (y0 - slope * z - y) / sqrt(1 + slope * slope);
export const below = (y0: number, slope = 0): F => (_x, y, z) => (y - y0 + slope * z) / sqrt(1 + slope * slope);
export const mirror = (a: F): F => (x, y, z) => a(abs(x), y, z);

// ---------------------------------------------------------------- hair
export interface Lock { f: F; c: P3; r: number; path: P3[] }
/** Smooth path through points. */
export const curve = (p: P3[], n = 9): P3[] => {
  const o: P3[] = []; for (let k = 0; k <= n; k++) { const t = (k / n) * (p.length - 1), i = min(p.length - 2, Math.floor(t)), u = t - i, a = p[max(0, i - 1)], b = p[i], c = p[i + 1], d = p[min(p.length - 1, i + 2)]; o.push([0, 1, 2].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * u + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * u * u + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * u * u * u)) as P3); }
  return o;
};
/** One solid clump, thick in the first half and running out to a tip. */
export const lock = (pts: P3[], r: number, tip = 0.08, root = 0.65, n = 9): Lock => {
  const p = curve(pts, n), w = p.map((_, i) => { const t = i / n; return r * (root + (1 - root) * ss(0, 0.38, t)) * (1 - (1 - tip) * Math.pow(t, 2.1)); }), rods = p.slice(1).map((b, i) => rod(p[i], b, w[i], w[i + 1]));
  const c: P3 = [0, 1, 2].map((q) => p.reduce((s, v) => s + v[q], 0) / p.length) as P3, R = max(...p.map((v, i) => hypot(v[0] - c[0], v[1] - c[1], v[2] - c[2]) + w[i]));
  return { f: (x, y, z) => { let d = 1e9; for (const q of rods) d = min(d, q(x, y, z)); return d; }, c, r: R, path: p };
};
/** Clumps melt together a little, so the grooves between them stay. */
export const locks = (base: F | null, list: Lock[], k = 0.006): F => (x, y, z) => { let d = base ? base(x, y, z) : 1e9; for (const l of list) { if (hypot(x - l.c[0], y - l.c[1], z - l.c[2]) - l.r > d + k) continue; d = smin(d, l.f(x, y, z), k); } return d; };
export const whichLock = (list: Lock[]) => (x: number, y: number, z: number): [number, number] => { let b = 0, d = 1e9, t = 0; list.forEach((l, i) => { const v = l.f(x, y, z); if (v < d) { d = v; b = i; let e = 1e9; l.path.forEach((q, j) => { const w = hypot(q[0] - x, q[1] - y, q[2] - z); if (w < e) { e = w; t = j / (l.path.length - 1); } }); } }); return [b, t]; };

// ---------------------------------------------------------------- to a mesh
export interface Mesh { pos: number[]; nor: number[]; idx: number[] }
const grad = (f: F, x: number, y: number, z: number, e: number): P3 => { const a = f(x + e, y, z) - f(x - e, y, z), b = f(x, y + e, z) - f(x, y - e, z), c = f(x, y, z + e) - f(x, y, z - e), l = hypot(a, b, c) || 1; return [a / l, b / l, c / l]; };
/** Surface nets inside the given limits, then fitted onto the true surface and thinned out to about `tris`. */
export async function polygon(f: F, lo: P3, hi: P3, h: number, tris: number, soft = 1): Promise<Mesh> {
  await MeshoptSimplifier.ready;
  const n = [0, 1, 2].map((q) => Math.ceil((hi[q] - lo[q]) / h / 4) * 4 + 1), N = n[0] * n[1] * n[2], D = new Float32Array(N).fill(1), at = (i: number, j: number, k: number) => i + n[0] * (j + n[1] * k);
  const reach = h * 2 * sqrt(3) * 1.6 + h * 2; for (let k = 0; k < n[2] - 1; k += 4) for (let j = 0; j < n[1] - 1; j += 4) for (let i = 0; i < n[0] - 1; i += 4) { const m = f(lo[0] + (i + 2) * h, lo[1] + (j + 2) * h, lo[2] + (k + 2) * h), far = abs(m) > reach; for (let c = 0; c <= 4; c++) for (let b = 0; b <= 4; b++) for (let a = 0; a <= 4; a++) { const q = at(i + a, j + b, k + c); if (far) { if (D[q] === 1) D[q] = m > 0 ? 0.999 : -0.999; } else D[q] = f(lo[0] + (i + a) * h, lo[1] + (j + b) * h, lo[2] + (k + c) * h) || 1e-9; } }
  const id = new Int32Array(N).fill(-1), P: number[] = [], C = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]], E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < n[2] - 1; k++) for (let j = 0; j < n[1] - 1; j++) for (let i = 0; i < n[0] - 1; i++) {
    const v = C.map((c) => D[at(i + c[0], j + c[1], k + c[2])]); let neg = 0; for (const q of v) if (q < 0) neg++; if (!neg || neg === 8) continue;
    let x = 0, y = 0, z = 0, m = 0; for (const [a, b] of E) if (v[a] < 0 !== v[b] < 0) { const t = v[a] / (v[a] - v[b]); x += mix(C[a][0], C[b][0], t); y += mix(C[a][1], C[b][1], t); z += mix(C[a][2], C[b][2], t); m++; }
    id[at(i, j, k)] = P.length / 3; P.push(lo[0] + (i + x / m) * h, lo[1] + (j + y / m) * h, lo[2] + (k + z / m) * h);
  }
  const I: number[] = []; const quad = (a: number, b: number, c: number, d: number, flip: boolean) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) I.push(a, c, b, a, d, c); else I.push(a, b, c, a, c, d); };
  for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) {
    const s = D[at(i, j, k)] < 0; if (s !== D[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], !s);
    if (s !== D[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i - 1, j, k)], s);
    if (s !== D[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], !s);
  }
  if (!I.length) return { pos: [], nor: [], idx: [] };
  const NN: number[] = []; for (let i = 0; i < P.length; i += 3) { for (let r = 0; r < 3; r++) { const d = f(P[i], P[i + 1], P[i + 2]), g = grad(f, P[i], P[i + 1], P[i + 2], h * 0.3), s = max(-h, min(h, d)) * 0.8; P[i] -= g[0] * s; P[i + 1] -= g[1] * s; P[i + 2] -= g[2] * s; } NN.push(...grad(f, P[i], P[i + 1], P[i + 2], h * 0.55 * soft)); }
  const pos = new Float32Array(P), nor = new Float32Array(NN); let idx: Uint32Array = new Uint32Array(I);
  if (idx.length > tris * 3) idx = MeshoptSimplifier.simplifyWithAttributes(idx, pos, 3, nor, 3, [0.35, 0.35, 0.35], null, tris * 3, 0.03)[0] as Uint32Array;
  const map = new Map<number, number>(), o: Mesh = { pos: [], nor: [], idx: [] }; for (const v of idx) { let q = map.get(v); if (q === undefined) { q = o.pos.length / 3; map.set(v, q); o.pos.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); o.nor.push(nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]); } o.idx.push(q); }
  return o;
}

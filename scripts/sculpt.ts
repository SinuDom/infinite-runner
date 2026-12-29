/** Sculpts the four porters and writes public/porters.bin. Run: npx tsx scripts/sculpt.ts [only this one] */
import { gzipSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { above, below, both, box, bump, c01, curve, cut, el, grow, loft, lock, locks, mirror, mix, polygon, rod, shell, smin, ss, U, whichLock, type F, type Lock, type P3 } from './sdf.ts';

const { sin, cos, abs, max, min, PI, hypot } = Math, TAU = PI * 2, D = PI / 180;
const B = { pelvis: 0, belly: 1, chest: 2, neck: 3, head: 4, uaL: 5, faL: 6, haL: 7, uaR: 8, faR: 9, haR: 10, thL: 11, shL: 12, ftL: 13, thR: 14, shR: 15, ftR: 16, fiL: 17, fiR: 18, skF: 19, skB: 20 };
/** Material codes read by the shader. */
const M = { cloth: 0, skin: 0.2, face: 0.4, hair: 0.5, leather: 0.7, straw: 0.8, metal: 1 };
type W = [number, number][];
interface Part { name: string; f: F; lo: P3; hi: P3; h: number; tris: number; col: number | ((x: number, y: number, z: number) => number); k: number; skin: (x: number, y: number, z: number) => W; uv?: (x: number, y: number, z: number) => [number, number]; soft?: number; ao?: number }

// ---------------------------------------------------------------- weights
const trunk = (x: number, y: number, z: number): W => {
  void x; void z; const a = ss(0.98, 1.10, y), b = ss(1.12, 1.26, y), n = ss(1.43, 1.50, y), h = ss(1.52, 1.57, y);
  return [[B.pelvis, 1 - a], [B.belly, a * (1 - b)], [B.chest, a * b * (1 - n)], [B.neck, n * (1 - h)], [B.head, n * h]];
};
/** Cloth below the belt follows the front or back flap. */
const skirt = (x: number, y: number, z: number): W => { const t = trunk(x, y, z), s = ss(0.96, 0.80, y), f = ss(0.06, -0.06, z); return [...t.map(([b, w]) => [b, w * (1 - s)] as [number, number]), [B.skF, s * f], [B.skB, s * (1 - f)]]; };
const armW = (s: number, shoulder = 0) => (x: number, y: number): W => { const A = s < 0 ? B.uaL : B.uaR, e = ss(1.18, 1.08, y), w = ss(0.915, 0.875, y), c = shoulder * ss(0.185, 0.115, abs(x)) * ss(1.28, 1.40, y); return [[B.chest, c], [A, (1 - e) * (1 - c)], [A + 1, e * (1 - w)], [A + 2, w]]; };
const legW = (s: number) => (_x: number, y: number): W => { const T = s < 0 ? B.thL : B.thR, h = ss(0.86, 0.96, y), k = ss(0.55, 0.43, y), f = ss(0.15, 0.09, y); return [[B.pelvis, h], [T, (1 - h) * (1 - k)], [T + 1, k * (1 - f)], [T + 2, f]]; };
const one = (b: number) => (): W => [[b, 1]];

interface Look { w: number; belly: number; sh: number; jaw: number; cheek: number; chin: number; skin: number; hair: number; main: number; light: number; shirt: number; trouser: number; boot: number }
const L: Look[] = [
  { w: 1.17, belly: 1.04, sh: 1.22, jaw: 1.09, cheek: 1, chin: 1.1, skin: 0xeab58c, hair: 0x9c4a22, main: 0xdc6226, light: 0xf2a65c, shirt: 0xe2c591, trouser: 0x5b4a45, boot: 0x5c3d2b },
  { w: 0.90, belly: 0.84, sh: 0.98, jaw: 0.93, cheek: 0.94, chin: 0.9, skin: 0xb87a52, hair: 0x2c2733, main: 0x1f8f8d, light: 0x9fdcc6, shirt: 0xf3ead6, trouser: 0x474f66, boot: 0x4d392f },
  { w: 0.92, belly: 0.90, sh: 0.93, jaw: 0.96, cheek: 1.06, chin: 0.85, skin: 0xf4cba8, hair: 0xe6c37a, main: 0x82418a, light: 0xd09fd0, shirt: 0xeee3dc, trouser: 0x4f4a66, boot: 0x5a4433 },
  { w: 1.16, belly: 1.34, sh: 1.04, jaw: 1.07, cheek: 1.14, chin: 1.0, skin: 0xdc9f70, hair: 0x4b3222, main: 0xd99a1f, light: 0xf6d67c, shirt: 0xf1e6cd, trouser: 0x62503f, boot: 0x55402f },
];
const LEATHER = 0x7c5036, DARK = 0x52382a, GOLD = 0xe0aa3c, IRON = 0x8b8f9c;

// ---------------------------------------------------------------- head
const HC: P3 = [0, 1.735, 0.012], HR: P3 = [0.146, 0.150, 0.160];
/** A place on the skull: 0 is the front, 90 the right side, 180 the back. */
const S = (az: number, e: number, lift = 0): P3 => { const a = az * D, q = e * D; return [HC[0] + sin(a) * cos(q) * (HR[0] + lift), HC[1] + sin(q) * (HR[1] + lift), HC[2] - cos(a) * cos(q) * (HR[2] + lift)]; };
/** A path over the skull along the shortest way. */
const over = (a0: number, e0: number, a1: number, e1: number, lift: (t: number) => number, n = 5): P3[] => { const dir = (a: number, e: number) => [sin(a * D) * cos(e * D), sin(e * D), -cos(a * D) * cos(e * D)], p = dir(a0, e0), q = dir(a1, e1); return Array.from({ length: n }, (_, i) => { const t = i / (n - 1), v = p.map((s, k) => mix(s, q[k], t)), l = hypot(...(v as P3)) || 1, u = lift(t); return [HC[0] + (v[0] / l) * (HR[0] + u), HC[1] + (v[1] / l) * (HR[1] + u), HC[2] + (v[2] / l) * (HR[2] + u)] as P3; }); };
const rnd = (seed: number) => { let s = seed * 7919 + 13; return () => ((s = (s * 16807) % 2147483647) / 2147483647); };

function head(o: Look): F {
  const j = o.jaw, c = o.cheek;
  const face = U(0.055, el(HC, HR), el([0, 1.655, -0.030], [0.114 * j, 0.128, 0.118]), el([0, 1.700, -0.060], [0.118, 0.085, 0.100]));
  let f = U(0.05, face, el([0, 1.553 + (1 - o.chin) * 0.02, -0.098], [0.040 * j, 0.028, 0.034]), mirror(el([0.070, 1.640, -0.088], [0.046 * c, 0.042 * c, 0.044 * c])), mirror(el([0.092 * j, 1.600, -0.010], [0.030, 0.040, 0.050])));
  f = cut(0.035, f, mirror(el([0.056, 1.690, -0.190], [0.040, 0.030, 0.030])));
  f = U(0.018, f, rod([0, 1.692, -0.146], [0, 1.655, -0.170], 0.007, 0.0135), mirror(el([0.0115, 1.650, -0.158], [0.0085, 0.007, 0.010])));
  f = U(0.012, f, el([0, 1.598, -0.140], [0.021, 0.0055, 0.010]));
  const ear = cut(0.008, el([0.146, 1.680, 0.012], [0.017, 0.043, 0.029], 0.22), el([0.160, 1.682, 0.004], [0.012, 0.028, 0.017], 0.22));
  f = U(0.012, f, mirror(ear));
  return U(0.03, f, rod([0, 1.42, 0.016], [0, 1.60, 0.022], 0.060 * mix(1, o.w, 0.6), 0.052 * mix(1, o.w, 0.6)));
}
/** Skull with a small lead, cut along the hairline: high over the brow, low in the neck. */
const cap = (lead: number, front = 1.800, back = 1.610): F => { const s = (front - back) / 0.29; return both(0.012, el(HC, [HR[0] + lead, HR[1] + lead, HR[2] + lead]), (x, y, z) => { const edge = front - (z + 0.145) * s + ss(0.075, 0.115, abs(x)) * ss(0.02, -0.10, z) * -0.055; return (edge - y) * 0.8; }); };

function hair(i: number): { list: Lock[]; base: F } {
  const r = rnd(i + 3), list: Lock[] = [], j = (v: number, k = 1) => v + (r() * 2 - 1) * k, add = (p: P3[], w: number, tip = 0.08, root = 0.65) => list.push(lock(p, w, tip, root));
  if (i === 0) {
    // Everything combed back into a knot.
    const top = 1.80;
    for (const [n, w, lift] of [[13, 0.030, 0.006], [11, 0.026, 0.017]] as const) for (let k = 0; k < n; k++) { const a = mix(-128, 128, (k + (lift > 0.01 ? 0.5 : 0)) / (n - 1)); if (abs(a) > 128) continue; const e0 = mix(24, -16, ss(18, 88, abs(a))) - ss(90, 128, abs(a)) * 6; add(over(a, e0 + (lift > 0.01 ? 9 : 0), 178, 47, (t) => lift + sin(t * PI) * (abs(a) < 50 ? 0.024 : 0.010) + j(0, 0.003)), w * j(1, 0.16), 0.55, 0.55); }
    for (const a of [150, 170, 190, 210]) add(over(a, -42, 180, 40, () => 0.008), 0.030, 0.6);
    const K: P3 = [0, 1.868, 0.142]; for (let k = 0; k < 5; k++) { const q = (k / 5) * TAU, P = (t: number): P3 => [K[0] + cos(q + t * 2.6) * 0.036, K[1] + 0.012 + sin(q + t * 2.6) * 0.036, K[2] + mix(-0.018, 0.034, t)]; add([P(0), P(0.35), P(0.7), P(1)], 0.029, 0.4, 0.8); }
    add([S(-16, 27, 0.004), S(-20, 40, 0.036), [-0.045, 1.868, -0.150], [-0.066, 1.820, -0.176]], 0.018); add([S(10, 27, 0.004), S(12, 42, 0.040), [0.040, 1.880, -0.145], [0.070, 1.838, -0.170]], 0.016);
    return { list, base: both(0.01, cap(0.007, top, 1.62), () => -1) };
  }
  if (i === 1) {
    // Parted on one side, gathered low behind.
    const G: P3 = [0, 1.655, 0.176];
    for (const s of [-1, 1]) for (let k = 0; k < 9; k++) { const t = k / 8, a = s < 0 ? mix(-24, -168, t) : mix(-20, 168, t), e0 = mix(74, 80, t); const p = over(-22 + (s < 0 ? -6 : 10), mix(30, 86, t), a === 0 ? 1 : mix(a, s * 150, 0.45), mix(2, -8, t), (q) => 0.010 + sin(q * PI) * 0.012, 4); void e0; add([...p, [mix(p[3][0], G[0], 0.75), 1.665 + j(0, 0.006), mix(p[3][2], G[2], 0.75)], G], 0.034 * j(1, 0.12), 0.5, 0.5); }
    for (const a of [130, 155, 180, 205, 230]) add([S(a, -46, 0.004), S(mix(a, 180, 0.4), -28, 0.013), G], 0.030, 0.6);
    // Fringe swept across the brow, under the band.
    for (const [a, x, y, w] of [[-14, -0.118, 1.706, 0.026], [-8, -0.088, 1.735, 0.024], [2, 0.030, 1.748, 0.022], [10, 0.082, 1.728, 0.026], [18, 0.124, 1.700, 0.024]] as const) add([S(-20, 52, 0.006), S(a * 1.6, 34, 0.020), [x * 0.85, y + 0.045, -0.172 + abs(x) * 0.25], [x, y, -0.158 + abs(x) * 0.45]], w, 0.06, 0.6);
    for (const s of [-1, 1]) add([S(s * 74, 24, 0.010), [s * 0.158, 1.715, -0.050], [s * 0.153, 1.640, -0.066], [s * 0.128, 1.562, -0.074], [s * 0.136, 1.520, -0.060]], 0.020, 0.05);
    return { list, base: cap(0.008, 1.812, 1.60) };
  }
  if (i === 2) {
    // A bob that never lies still.
    for (let k = 0; k < 15; k++) { const a = mix(62, 298, k / 14), s = Math.sign(sin(a * D)) || 1, bk = ss(0.1, -0.5, cos(a * D)); add([S(a, 62, 0.004), S(a, 28, 0.016), S(a, -8, 0.020), [sin(a * D) * 0.156, 1.612 + bk * 0.045 + j(0, 0.008), -cos(a * D) * 0.156 + 0.012], [sin(a * D) * (0.178 - bk * 0.03) + s * 0.006, 1.560 + bk * 0.080 + j(0, 0.012), -cos(a * D) * (0.170 - bk * 0.02) + 0.012]], 0.035 * j(1, 0.15), 0.06, 0.7); }
    for (const [a0, a1, y, w, l] of [[-46, -52, 1.690, 0.028, 0.022], [-28, -34, 1.722, 0.030, 0.034], [-8, -16, 1.728, 0.030, 0.040], [10, 2, 1.742, 0.026, 0.044], [26, 20, 1.722, 0.030, 0.036], [44, 48, 1.692, 0.028, 0.022]] as const) add([S(a0 * 0.4, 72, 0.006), S(a0, 42, l), S(a1, 18, l * 0.85), [sin(a1 * D) * 0.150, y, -cos(a1 * D) * 0.168 + 0.004]], w, 0.06, 0.7);
    for (const s of [-1, 1]) add([S(s * 62, 34, 0.012), [s * 0.146, 1.700, -0.094], [s * 0.138, 1.620, -0.112], [s * 0.112, 1.560, -0.118], [s * 0.124, 1.528, -0.124]], 0.024, 0.05);
    return { list, base: cap(0.008, 1.812, 1.60) };
  }
  // Curls that escape from under the hat.
  for (let row = 0; row < 2; row++) for (let k = 0; k < 11; k++) { const a = mix(72, 288, (k + row * 0.5) / 10.5), e = -2 - row * 16, c = S(a, e, 0.014), out: P3 = [sin(a * D), 0, -cos(a * D)], q = r() * TAU, d = r() < 0.5 ? 1 : -1, tan: P3 = [cos(a * D), 0, sin(a * D)], P = (t: number): P3 => { const R = mix(0.026, 0.007, t), g = q + d * t * 4.6; return [0, 1, 2].map((n) => c[n] + tan[n] * cos(g) * R + (n === 1 ? sin(g) * R - 0.018 * t : 0) + out[n] * (0.004 + t * 0.016)) as P3; }; add([P(0), P(0.25), P(0.5), P(0.75), P(1)], 0.0175, 0.4, 0.8); }
  for (const s of [-1, 1]) add([S(s * 80, 4, 0.006), [s * 0.150, 1.690, -0.040], [s * 0.139, 1.645, -0.052], [s * 0.124, 1.600, -0.062]], 0.021, 0.2);
  for (const [x, y] of [[-0.052, 1.768], [-0.018, 1.756], [0.022, 1.764]] as const) add([S(x * 260, 40, 0.004), [x * 0.9, 1.800, -0.156], [x + 0.012, y, -0.166], [x + 0.026, y + 0.006, -0.172]], 0.017, 0.08);
  return { list, base: cap(0.007, 1.800, 1.60) };
}
function beard(i: number): { list: Lock[]; base: F } {
  const r = rnd(i + 31), list: Lock[] = [], add = (p: P3[], w: number, tip = 0.07, root = 0.6) => list.push(lock(p, w, tip, root));
  if (i === 0) {
    // Three layers rooted along the jaw, from ear to ear.
    for (const [n, y0, len, w, out] of [[11, 1.640, 0.085, 0.024, 0.004], [10, 1.602, 0.135, 0.029, 0.004], [8, 1.572, 0.165, 0.031, 0.000]] as const) for (let k = 0; k < n; k++) { const a = mix(-86, 86, k / (n - 1)) * D, m = cos(a), l = len * (0.62 + 0.52 * m) * (0.9 + r() * 0.2), x = sin(a) * 0.128, z = -cos(a) * 0.120 - 0.010, y = y0 - 0.052 * m + 0.030; if (n === 11 && abs(a) < 0.42) continue; add([[x * 0.90, y + 0.012, z * 0.90], [x * 1.08, y - l * 0.34, z * 1.12 - out], [x * 0.92, y - l * 0.72, z * 1.18 - out], [x * 0.60 + (r() - 0.5) * 0.02, y - l, z * 1.02 - 0.012]], w * (0.9 + r() * 0.22)); }
    // The middle is plaited through a ring.
    add([[0, 1.565, -0.128], [0.006, 1.510, -0.168], [-0.004, 1.455, -0.170], [0, 1.415, -0.160]], 0.034, 0.75, 0.8); add([[0, 1.412, -0.160], [0.010, 1.385, -0.168], [-0.004, 1.350, -0.158]], 0.024, 0.06, 0.6);
    for (const s of [-1, 1]) { add([[s * 0.006, 1.638, -0.160], [s * 0.040, 1.632, -0.166], [s * 0.078, 1.600, -0.144], [s * 0.094, 1.552, -0.128]], 0.022, 0.06, 0.75); add([[s * 0.004, 1.630, -0.158], [s * 0.030, 1.618, -0.166], [s * 0.056, 1.588, -0.154], [s * 0.062, 1.556, -0.150]], 0.018, 0.06, 0.75); add([S(s * 84, 6, 0.004), [s * 0.146, 1.700, -0.034], [s * 0.140, 1.655, -0.040], [s * 0.128, 1.605, -0.050]], 0.024, 0.3, 0.8); }
    return { list, base: both(0.012, U(0.03, el([0, 1.555, -0.062], [0.108, 0.072, 0.078])), (_x, y, z) => (1.655 - z * 0.4 - 0.055 - (1.655 - 0.055 + 0.03) + (y - 1.600)) * 0.9) };
  }
  for (const s of [-1, 1]) { add([[s * 0.004, 1.636, -0.158], [s * 0.030, 1.626, -0.166], [s * 0.060, 1.618, -0.152], [s * 0.086, 1.634, -0.136], [s * 0.094, 1.656, -0.134]], 0.0165, 0.12, 0.8); add([[s * 0.004, 1.630, -0.158], [s * 0.024, 1.619, -0.164], [s * 0.050, 1.612, -0.156]], 0.012, 0.1, 0.8); }
  add([[0, 1.578, -0.138], [0.003, 1.558, -0.146], [0, 1.536, -0.140]], 0.013, 0.1, 0.8);
  return { list, base: el([0, 1.632, -0.150], [0.018, 0.008, 0.010]) };
}

// ---------------------------------------------------------------- body
function build(i: number): Part[] {
  const o = L[i], w = o.w, bl = o.belly, sh = o.sh, P: Part[] = [], part = (p: Part) => P.push(p);
  const BX: [P3, P3] = [[-0.36, 0.5, -0.30], [0.36, 1.56, 0.32]];
  // The trunk under the clothes.
  const trunkRows = (g: number): [number, number, number, number][] => [
    [0.84, 0.150 * w + g, 0.118 * w + g, 0], [0.93, 0.156 * w * mix(1, bl, 0.35) + g, 0.122 * w * mix(1, bl, 0.4) + g, -0.012 * (bl - 0.9)], [1.03, 0.134 * w * mix(1, bl, 0.75) + g, 0.106 * w * mix(1, bl, 0.95) + g, -0.075 * (bl - 0.9)], [1.10, 0.136 * w * mix(1, bl, 0.6) + g, 0.107 * w * mix(1, bl, 0.85) + g, -0.065 * (bl - 0.9)],
    [1.22, 0.162 * w * mix(1, sh, 0.55) + g, 0.118 * w + g, -0.006], [1.31, 0.166 * w * mix(1, sh, 0.8) + g, 0.114 * w + g, 0.0], [1.38, 0.142 * w * sh + g, 0.092 * w + g, 0.006], [1.425, 0.098 * w * sh + g, 0.072 * w + g, 0.010], [1.465, 0.068 * w + g, 0.064 * w + g, 0.012], [1.50, 0.062 * w + g, 0.060 * w + g, 0.014]];
  const folds = (amt: number) => (a: number, y: number) => amt * (sin(a * 5 + y * 26 + 1.3) * ss(1.24, 1.06, y) * ss(0.92, 1.0, y) + 0.7 * sin(a * 3 - y * 34) * ss(1.12, 1.24, y) * ss(1.40, 1.30, y));
  const caps = mirror(el([0.150 * sh * mix(1, w, 0.4), 1.372, 0.010], [0.058 * mix(1, w, 0.6), 0.050, 0.060 * mix(1, w, 0.6)]));
  const trunkF = (g: number, f = 0.004): F => U(0.045, loft(trunkRows(g), folds(f)), grow(caps, g));
  const shoulderCut = 1.452;

  // ---- head, face and hair
  part({ name: 'head', f: head(o), lo: [-0.18, 1.40, -0.20], hi: [0.18, 1.92, 0.20], h: 0.0052, tris: 2600, col: o.skin, k: M.skin, skin: (x, y, z) => (z > 0.02 || y < 1.50 ? trunk(x, y, z) : y < 1.535 && z > -0.03 ? trunk(x, y, z) : [[B.head, 1]]), soft: 2.2, ao: 0.75 });
  const H = hair(i), which = whichLock(H.list), hf = locks(H.base, H.list, 0.007);
  part({ name: 'hair', f: hf, lo: [-0.23, 1.48, -0.23], hi: [0.23, 1.99, 0.25], h: 0.0052, tris: [4200, 4200, 4200, 2600][i], col: o.hair, k: M.hair, skin: one(B.head), uv: (x, y, z) => { const [a, t] = which(x, y, z); return [((a * 0.618) % 1), t]; }, ao: 0.9 });
  if (i === 0 || i === 3) { const q = beard(i), wh = whichLock(q.list); part({ name: 'beard', f: locks(q.base, q.list, 0.006), lo: [-0.19, 1.31, -0.22], hi: [0.19, 1.74, 0.05], h: i ? 0.0042 : 0.005, tris: i ? 700 : 3000, col: i ? o.hair : 0xa9522a, k: M.hair, skin: one(B.head), uv: (x, y, z) => { const [a, t] = wh(x, y, z); return [((a * 0.618) % 1), t * 0.7]; }, ao: 0.9 }); }
  if (i === 0) { part({ name: 'ring', f: (x, y, z) => hypot(hypot(x, z + 0.160) - 0.026, (y - 1.412) * 0.7) - 0.0085, lo: [-0.05, 1.38, -0.21], hi: [0.05, 1.44, -0.11], h: 0.004, tris: 260, col: GOLD, k: M.metal, skin: one(B.head) }); part({ name: 'tie', f: (x, y, z) => { const a = y - 1.852, b = z - 0.112, u = a * 0.42 + b * 0.907, v = a * 0.907 - b * 0.42; return hypot(hypot(x, v) - 0.030, u * 0.8) - 0.010; }, lo: [-0.06, 1.78, 0.05], hi: [0.06, 1.92, 0.18], h: 0.0045, tris: 260, col: o.main, k: M.cloth, skin: one(B.head) }); }
  if (i === 1) { const band = (g: number): F => both(0.004, shell(el([HC[0], HC[1] + 0.004, HC[2]], [HR[0] + 0.041, HR[1] + 0.036, HR[2] + 0.040]), 0.008 + g), (_x, y, z) => abs(y - 1.795 + (z + 0.0) * 0.30) - 0.021 - g); part({ name: 'band', f: band(0.001), lo: [-0.21, 1.67, -0.23], hi: [0.21, 1.91, 0.24], h: 0.0052, tris: 900, col: o.main, k: M.cloth, skin: one(B.head) }); part({ name: 'gem', f: U(0.004, el([0, 1.846, -0.204], [0.019, 0.021, 0.010]), el([0.0, 1.846, -0.209], [0.010, 0.012, 0.010])), lo: [-0.04, 1.80, -0.24], hi: [0.04, 1.89, -0.17], h: 0.004, tris: 200, col: GOLD, k: M.metal, skin: one(B.head) }); }
  if (i === 2) {
    // A hood much too big, with a tip that falls back.
    const tip = lock([[0, 1.905, 0.08], [0.004, 1.955, 0.20], [0.012, 1.900, 0.315], [0.020, 1.800, 0.352], [0.026, 1.735, 0.335]], 0.088, 0.16, 1.0, 10).f;
    const solid = bump(U(0.06, el([0, 1.752, 0.040], [0.214, 0.216, 0.216]), el([0, 1.610, 0.050], [0.178, 0.130, 0.170]), tip), (x, y, z) => 0.0035 * sin(y * 46 + abs(x) * 20) * ss(0.02, 0.16, z) + 0.004 * sin(Math.atan2(x, z) * 9) * ss(1.66, 1.56, y));
    const hole: F = el([0, 1.700, -0.240], [0.158, 0.186, 0.200], -0.10), hood = cut(0.008, cut(0.004, solid, grow(solid, -0.015)), hole, (_x, y) => y - 1.545 < 0 ? -(1.545 - y) : y - 1.545);
    part({ name: 'hood', f: cut(0.006, cut(0.004, solid, grow(solid, -0.016)), hole, below(1.52)), lo: [-0.26, 1.47, -0.22], hi: [0.26, 2.02, 0.42], h: 0.0078, tris: 3400, col: o.main, k: M.cloth, skin: (_x, y) => { const q = ss(1.54, 1.63, y); return [[B.chest, (1 - q) * 0.5], [B.neck, (1 - q) * 0.5], [B.head, q]]; }, uv: (x, y) => [x * 3 + 0.5, y * 3] }); void hood;
    part({ name: 'hoodrim', f: both(0.006, shell(grow(solid, -0.006), 0.0165), shell(hole, 0.0135), above(1.525)), lo: [-0.24, 1.47, -0.24], hi: [0.24, 1.96, 0.12], h: 0.006, tris: 1500, col: o.light, k: M.cloth, skin: (_x, y) => { const q = ss(1.54, 1.63, y); return [[B.chest, (1 - q) * 0.5], [B.neck, (1 - q) * 0.5], [B.head, q]]; } });
    part({ name: 'clasp', f: el([0, 1.470, -0.128], [0.021, 0.021, 0.011]), lo: [-0.04, 1.43, -0.16], hi: [0.04, 1.51, -0.10], h: 0.0045, tris: 160, col: GOLD, k: M.metal, skin: one(B.chest) });
  }
  if (i === 3) {
    // The straw hat, pushed back a little, with a rim that has seen rain.
    const q = 0.10, HY = 1.825, T = (f: F): F => (x, y, z) => { const a = y - HY, b = z - 0.01; return f(x, a * cos(q) + b * sin(q), b * cos(q) - a * sin(q)); }, wave = (x: number, z: number) => { const a = Math.atan2(x, z), r = hypot(x, z); return ss(0.14, 0.36, r) * (0.016 * sin(a * 2 + 0.6) + 0.007 * sin(a * 5 + 1)) - ss(0.2, 0.36, r) * 0.012; };
    const brim: F = (x, y, z) => { const r = hypot(x, z), h = y - wave(x, z), e = r - 0.345 - 0.004 * sin(Math.atan2(x, z) * 23); return max(abs(h) - 0.0062 - 0.0016 * sin(r * 310), e, 0.10 - r) * 0.8; }, crown: F = (x, y, z) => { const t = c01(y / 0.15), rx = mix(0.166, 0.128, t * t); return max(smin(1, 1, 0) * (hypot(x, z) - rx) * 0.9, -y - 0.012, y - 0.150 + 0.022 * ss(0.10, 0.0, hypot(x * 1.5, z)) ) - 0.004 - 0.0014 * sin(y * 330); };
    part({ name: 'hat', f: T(U(0.022, brim, crown)), lo: [-0.40, 1.74, -0.40], hi: [0.40, 2.03, 0.42], h: 0.0074, tris: 3600, col: 0xe6c06a, k: M.straw, skin: one(B.head), uv: (x, y, z) => [hypot(x, z) * 2, Math.atan2(x, z) / TAU + 0.5 + y * 0] });
    part({ name: 'hatband', f: T((x, y, z) => { const rx = mix(0.166, 0.128, c01(y / 0.15) ** 2) + 0.007; return max(abs(hypot(x, z) - rx) - 0.007, abs(y - 0.036) - 0.024) - 0.002; }), lo: [-0.21, 1.79, -0.21], hi: [0.21, 1.93, 0.23], h: 0.006, tris: 700, col: 0xb8412c, k: M.cloth, skin: one(B.head) });
    part({ name: 'feather', f: T(U(0.004, lock([[0.170, 0.03, 0.03], [0.188, 0.10, 0.07], [0.190, 0.18, 0.13], [0.176, 0.235, 0.20]], 0.024, 0.1, 0.5).f)), lo: [0.12, 1.80, -0.02], hi: [0.25, 2.12, 0.28], h: 0.0055, tris: 320, col: 0x2f8f8d, k: M.cloth, skin: one(B.head) });
  }

  // ---- shirt, sleeves
  const shirt = both(0.01, trunkF(0.006), above(0.90), below(shoulderCut + 0.012, -0.2));
  part({ name: 'shirt', f: shirt, lo: BX[0], hi: BX[1], h: 0.0095, tris: 1500, col: o.shirt, k: M.cloth, skin: trunk });
  const aw = mix(1, w, 0.75), rolled = i === 0 || i === 3;
  for (const s of [-1, 1]) {
    const X = (y: number) => s * mix(0.185, 0.225, c01((1.40 - y) / 0.51)), J = (y: number, z = 0.01): P3 => [X(y), y, z];
    // Skin of the forearm.
    if (rolled) part({ name: 'forearm', f: U(0.02, rod(J(1.17), J(1.06), 0.043 * aw, 0.046 * aw), rod(J(1.06), J(0.90, 0.004), 0.045 * aw, 0.029 * aw)), lo: [min(X(0.9), X(1.2)) - 0.07, 0.84, -0.08], hi: [max(X(0.9), X(1.2)) + 0.07, 1.26, 0.10], h: 0.0075, tris: 420, col: o.skin, k: M.skin, skin: armW(s) });
    const puff = [1, 1.0, 1.42, 1.0][i], endY = rolled ? 1.115 : 0.925, sl: [number, number, number][] = rolled ? [[1.428, 0.014, 0.016], [1.408, 0.042, 0.046], [1.37, 0.063, 0.067], [1.28, 0.060, 0.064], [1.19, 0.056, 0.060], [1.14, 0.058, 0.061], [1.10, 0.058, 0.060]] : [[1.425, 0.012, 0.014], [1.403, 0.038, 0.042], [1.36, 0.057, 0.061], [1.27, 0.055, 0.060], [1.15, 0.050, 0.054], [1.05, 0.050 * puff, 0.054 * puff], [0.97, 0.046 * puff * mix(1, puff, 0.3), 0.048 * puff * mix(1, puff, 0.3)], [0.93, 0.036, 0.038], [0.90, 0.034, 0.036]];
    const sleeveCol = i === 1 ? o.main : i === 2 ? o.shirt : o.shirt, along = loft(sl.map(([y, a, b]) => [y, a * aw, b * aw, 0] as [number, number, number, number]), (a, y) => 0.0042 * (sin(y * 92 + sin(a + s) * 2.6) * (0.35 + 0.9 * ss(1.24, 1.14, y) * ss(1.02, 1.12, y)) + 0.5 * sin(y * 60 - a * 2) * ss(1.34, 1.24, y)));
    const sleeve: F = (x, y, z) => along(x - X(y), y, z - 0.01);
    part({ name: 'sleeve', f: both(0.008, U(0.02, sleeve, el(J(1.375), [0.066 * aw, 0.056 * aw, 0.069 * aw])), above(endY - 0.02), below(1.432)), lo: [min(X(0.9), X(1.4)) - 0.10, 0.88, -0.11], hi: [max(X(0.9), X(1.4)) + 0.10, 1.46, 0.13], h: 0.0078, tris: 1150, col: i === 3 ? (x, y) => { void x; return fract(y * 17) > 0.5 ? 0xb8412c : o.shirt; } : sleeveCol, k: M.cloth, skin: armW(s, 0.5) });
    if (rolled) part({ name: 'roll', f: (x, y, z) => hypot(max(0, abs(hypot(x - X(y), z - 0.01) - 0.054 * aw) - 0.004), max(0, abs(y - 1.115 - (x - X(y)) * s * 0.12) - 0.012)) - 0.0085, lo: [X(1.1) - 0.10, 1.07, -0.10], hi: [X(1.1) + 0.10, 1.17, 0.12], h: 0.0065, tris: 420, col: i === 3 ? 0xf7eeda : 0xeed5a6, k: M.cloth, skin: armW(s) });
    // Bracers or cuffs.
    const cy = i === 0 ? 0.985 : 0.955, ch = i === 0 ? 0.050 : i === 2 ? 0.018 : 0.040, cr = (y: number) => mix(0.036, 0.047, c01((y - 0.90) / 0.14)) * aw + (i === 0 || i === 3 ? 0.006 : 0.010) + (i === 2 ? 0.004 : 0);
    if (i !== 3) part({ name: 'cuff', f: (x, y, z) => { const v = abs(y - cy) - ch, r = hypot(x - X(y), z - 0.006) - cr(y); return hypot(max(r, 0), max(v, 0)) + min(max(r, v), 0) - 0.005 - (abs(y - cy) > ch - 0.010 ? 0.0028 : 0); }, lo: [X(cy) - 0.09, cy - 0.08, -0.08], hi: [X(cy) + 0.09, cy + 0.08, 0.09], h: 0.0065, tris: 420, col: i === 0 ? LEATHER : i === 1 ? DARK : o.light, k: i === 2 ? M.cloth : M.leather, skin: armW(s) });
    // Hands: a palm, four fingers and a thumb, the palm toward the body.
    const hs = 1.14 * mix(1, w, 0.45), hx = X(0.88), hp = (a: number, y: number, z: number): P3 => [hx - s * a * hs, 0.885 + (y - 0.885) * hs, z * hs + 0.002], glove = i === 1;
    const palm = U(0.02, el(hp(0.002, 0.838, -0.001), [0.0205 * hs, 0.044 * hs, 0.041 * hs]), rod(hp(0, 0.895, 0), hp(0, 0.860, 0), 0.026 * hs, 0.026 * hs), el(hp(0.012, 0.846, -0.024), [0.016 * hs, 0.028 * hs, 0.018 * hs]));
    const fingers = [[-0.029, 0.052, 0.0118], [-0.010, 0.060, 0.0124], [0.010, 0.056, 0.0120], [0.028, 0.044, 0.0106]].map(([z, l, r]) => U(0.006, rod(hp(0.001, 0.812, z), hp(0.004, 0.812 - l * 0.52, z * 1.04), r * hs, r * hs * 0.98), rod(hp(0.004, 0.812 - l * 0.52, z * 1.04), hp(0.014, 0.812 - l, z * 1.02), r * hs * 0.98, r * hs * 0.80)));
    const thumb = U(0.006, rod(hp(0.010, 0.858, -0.032), hp(0.018, 0.828, -0.056), 0.0145 * hs, 0.0135 * hs), rod(hp(0.018, 0.828, -0.056), hp(0.024, 0.800, -0.060), 0.0135 * hs, 0.0105 * hs));
    const FI = s < 0 ? B.fiL : B.fiR, HA = s < 0 ? B.haL : B.haR, FA = HA - 1;
    part({ name: 'hand', f: U(0.010, palm, thumb, (x, y, z) => { let d = 1e9; for (const f of fingers) d = smin(d, f(x, y, z), 0.0022); return d; }), lo: [hx - 0.09, 0.70, -0.10], hi: [hx + 0.09, 0.93, 0.08], h: 0.0046, tris: 1000, col: (x, y) => { void x; return glove && y > 0.795 ? DARK : o.skin; }, k: glove ? M.skin : M.skin, skin: (_x, y, z) => { const f = ss(0.822, 0.798, y) * (z < -0.052 * hs ? 0 : 1), a = ss(0.885, 0.915, y); return [[FA, a], [HA, (1 - a) * (1 - f)], [FI, f]]; }, soft: 0.8 });
  }

  // ---- legs and boots
  const hips = loft([[0.30, 0.40, 0.40, 0], [0.70, 0.40, 0.40, 0], [0.80, 0.172 * w, 0.140 * w, 0], ...trunkRows(0.002).slice(1)]);
  for (const s of [-1, 1]) {
    const lw = mix(1, w, 0.65), x0 = s * 0.095, x1 = s * 0.100, bag = [1.10, 1.0, 1.06, 1.14][i];
    const leg = loft([[0.96, 0.088 * lw, 0.096 * lw], [0.84, 0.087 * lw, 0.094 * lw], [0.68, 0.081 * lw * bag, 0.085 * lw * bag], [0.54, 0.073 * lw * bag, 0.077 * lw * bag], [0.44, 0.072 * lw * bag, 0.077 * lw * bag], [0.36, 0.064 * lw, 0.070 * lw], [0.32, 0.055 * lw, 0.060 * lw]], (a, y) => 0.0045 * (sin(y * 74 + sin(a) * 2.4 + s) * (0.3 + ss(0.62, 0.50, y)) + sin(a * 4 + y * 20) * 0.4));
    part({ name: 'leg', f: both(0.01, (x, y, z) => leg(x - mix(x1, x0, c01((y - 0.5) / 0.4)), y, z), above(0.33), below(0.965), hips), lo: [x0 - 0.14, 0.30, -0.14], hi: [x0 + 0.14, 1.0, 0.14], h: 0.0095, tris: 900, col: o.trouser, k: M.cloth, skin: legW(s) });
    // Boot with a turned cuff, a heel and a proper sole.
    const shaft = loft([[0.40, 0.076 * lw, 0.082 * lw], [0.30, 0.066 * lw, 0.074 * lw], [0.16, 0.053 * lw, 0.062 * lw], [0.08, 0.052 * lw, 0.070 * lw]], (a, y) => 0.003 * sin(y * 95 + sin(a + s) * 2) * ss(0.28, 0.12, y));
    const toe = U(0.045, el([x1, 0.066, 0.004], [0.056 * lw, 0.058, 0.068]), el([x1 - s * 0.002, 0.052, -0.088], [0.060 * lw, 0.048, 0.088]), el([x1, 0.085, -0.046], [0.046 * lw, 0.045, 0.062]));
    part({ name: 'boot', f: both(0.006, U(0.03, both(0.01, (x, y, z) => shaft(x - x1, y, z - 0.002), below(0.385), above(0.06)), toe), above(0.022)), lo: [x1 - 0.12, 0.0, -0.21], hi: [x1 + 0.12, 0.42, 0.12], h: 0.0088, tris: 900, col: o.boot, k: M.leather, skin: legW(s) });
    part({ name: 'sole', f: (x, y, z) => { const t = c01((0.075 - z) / 0.26), hw = mix(0.047, 0.066, ss(0, 0.62, t)) * lw * (1 - 0.35 * ss(0.80, 1.0, t)), dx = abs(x - x1) - hw, dz = max(z - 0.080, -z - 0.182), heel = z > 0.012 ? 0 : 0.010; return max(dx * 0.9, dz, y - 0.034, heel - y) - 0.004; }, lo: [x1 - 0.11, -0.02, -0.21], hi: [x1 + 0.11, 0.06, 0.11], h: 0.0085, tris: 300, col: 0x33272a, k: M.leather, skin: one(s < 0 ? B.ftL : B.ftR) });
    part({ name: 'bootcuff', f: (x, y, z) => { const r = hypot((x - x1) / 0.95, z - 0.002) - mix(0.075, 0.088, c01((y - 0.33) / 0.07)) * lw, v = abs(y - 0.372) - 0.026; return hypot(max(abs(r) - 0.006, 0), max(v, 0)) - 0.006; }, lo: [x1 - 0.13, 0.32, -0.13], hi: [x1 + 0.13, 0.43, 0.13], h: 0.0085, tris: 420, col: [0xa9744c, o.main, 0x8a6a4e, 0x86613f][i], k: M.leather, skin: legW(s) });
  }

  // ---- what each of them wears over it
  const hemFold = (n: number, amt: number, p = 0) => (a: number, y: number) => amt * ss(0.96, 0.66, y) * (sin(a * n + p) * 0.8 + 0.35 * sin(a * (n * 2 + 1) + p * 2)) + folds(0.004)(a, y);
  const coat = (g: number, flare: number, hem: number, n: number, amt: number): F => U(0.035, loft([[hem - 0.06, 0.196 * w * flare + g, 0.176 * w * flare + g, 0.006], [0.80, 0.180 * w * mix(1, flare, 0.6) + g, 0.152 * w * mix(1, flare, 0.6) + g, 0.002], ...trunkRows(g).slice(1)], hemFold(n, amt, i)), grow(caps, g));
  const hollow = (f: F, t: number): F => cut(0.004, f, grow(f, -t)), belt = (y: number, hh: number, t: number): F => { const r = coat(0.016, 1, 0.6, 5, 0); return both(0.004, hollow(grow(r, t), t + 0.010), (_x, q, z) => abs(q - y - z * 0.05) - hh); };
  const LO: P3 = [-0.36, 0.44, -0.34], HI: P3 = [0.36, 1.54, 0.36], open = (x0: number, x1: number, y0: number, y1: number): F => (x, y, z) => max(abs(x) - mix(x0, x1, c01((y - y0) / (y1 - y0))), z + 0.02) * 0.9;
  const collar = (col: number, r: number, t: number, y: number, tilt = 0.18, seed = 0) => part({ name: 'scarf', f: (x, q, z) => { const a = Math.atan2(x, -z), rr = hypot(x / 1.08, z - 0.012); return hypot(rr - r - 0.006 * sin(a * 3 + seed), (q - y - (z - 0.012) * tilt - 0.006 * sin(a * 2 + seed)) * 0.82) - t - 0.0045 * sin(a * 7 + q * 60 + seed); }, lo: [-0.19, 1.34, -0.19], hi: [0.19, 1.56, 0.20], h: 0.0072, tris: 1100, col, k: M.cloth, skin: (x, q, z) => { const n = ss(1.44, 1.52, q) * 0.6; void x; void z; return [[B.chest, 1 - n], [B.neck, n]]; } });
  if (i === 0) {
    // Smith's apron: leather in front, straps crossing on the back, a sash in orange.
    const c = coat(0.017, 1.05, 0.60, 6, 0.012), front: F = (x, y, z) => max(abs(x) - (y > 1.0 ? mix(0.170, 0.095, ss(1.04, 1.33, y)) : 0.185) * w, z + 0.015 - ss(1.0, 0.8, y) * 0.03, y - 1.335);
    part({ name: 'apron', f: both(0.006, hollow(c, 0.017), front, above(0.585)), lo: LO, hi: HI, h: 0.0064, tris: 2000, col: 0x8a5232, k: M.leather, skin: skirt });
    part({ name: 'kilt', f: both(0.006, hollow(coat(0.012, 1.02, 0.66, 7, 0.014), 0.017), above(0.655), below(0.985), (x, y, z) => -(z + 0.015 - ss(1.0, 0.8, y) * 0.03) - 0.02 - 0 * x), lo: LO, hi: HI, h: 0.0064, tris: 1300, col: o.main, k: M.cloth, skin: skirt });
    const hug = coat(0.023, 1, 0.6, 5, 0), strapF = (p: P3[]): F => { const c2 = curve(p, 12); return both(0.004, hollow(grow(hug, 0.004), 0.016), (x, y, z) => { let d = 1e9; for (let k = 0; k < c2.length - 1; k++) d = min(d, rod(c2[k], c2[k + 1], 0.021)(x, y, z * 0 + c2[k][2])); return d; }, (_x, _y, z) => -z - 0.13); };
    for (const s of [-1, 1]) part({ name: 'strap', f: strapF([[s * 0.085 * w, 1.33, -0.1], [s * 0.115 * w, 1.42, 0], [s * 0.060 * w, 1.33, 0.1], [-s * 0.060 * w, 1.16, 0.1], [-s * 0.145 * w, 1.01, 0.1]]), lo: [-0.30, 0.96, -0.24], hi: [0.30, 1.50, 0.26], h: 0.0078, tris: 700, col: DARK, k: M.leather, skin: trunk });
    part({ name: 'sash', f: bump(belt(0.985, 0.040, 0.014), (x, y) => 0.003 * sin(y * 210 + x * 14)), lo: LO, hi: HI, h: 0.0085, tris: 1100, col: o.main, k: M.cloth, skin: trunk });
    part({ name: 'sashends', f: U(0.004, lock([[0.175, 0.985, -0.115], [0.205, 0.90, -0.135], [0.210, 0.80, -0.140], [0.222, 0.70, -0.148]], 0.030, 0.75, 0.8).f, lock([[0.170, 0.985, -0.115], [0.170, 0.91, -0.160], [0.176, 0.83, -0.172], [0.170, 0.76, -0.182]], 0.028, 0.75, 0.8).f), lo: [0.12, 0.64, -0.24], hi: [0.28, 1.03, -0.06], h: 0.0075, tris: 520, col: o.main, k: M.cloth, skin: skirt });
    collar(o.main, 0.098 * w, 0.034, 1.452, 0.20, 1);
    // A coil of rope on the hip and a hammer loop.
    part({ name: 'rope', f: (x, y, z) => { let d = 1e9; for (let q = 0; q < 3; q++) { const X = x + 0.212 + q * 0.004, Y = y - 0.885 + q * 0.008, Z = z - 0.045; d = smin(d, hypot(hypot(Y * 0.86, Z) - 0.076 + q * 0.007, X - (q - 1) * 0.021) - 0.0125 - 0.0022 * sin(Math.atan2(Y, Z) * 30 + X * 200), 0.004); } return d; }, lo: [-0.29, 0.76, -0.07], hi: [-0.15, 1.00, 0.16], h: 0.006, tris: 1400, col: 0xc4954c, k: M.straw, skin: one(B.pelvis) });
  } else if (i === 1) {
    // Wrap coat, closed on her left, with a slanted hem.
    const hem = (x: number) => 0.60 + (x + 0.2) * 0.42, c = coat(0.014, 1.10, 0.56, 6, 0.016);
    const body = both(0.006, hollow(c, 0.017), (x, y) => hem(x) - y, below(shoulderCut + 0.010, -0.2)), vee: F = (x, y, z) => max((abs(x - 0.012) - max(0, (y - 1.255) * 0.42)) * 0.9, z + 0.02);
    const slit: F = (x, y, z) => max(abs(x - 0.105) - max(0, (0.90 - y) * 0.16), z);
    part({ name: 'coat', f: cut(0.006, body, vee, slit), lo: LO, hi: HI, h: 0.0064, tris: 3600, col: o.main, k: M.cloth, skin: skirt });
    part({ name: 'hem', f: both(0.004, hollow(grow(c, 0.004), 0.020), (x, y) => abs(y - hem(x) - 0.013) - 0.015, (x, y, z) => -slit(x, y, z)), lo: LO, hi: [0.36, 0.95, 0.36], h: 0.0085, tris: 1300, col: o.light, k: M.cloth, skin: skirt });
    part({ name: 'lapel', f: both(0.004, hollow(grow(c, 0.005), 0.020), (x, y, z) => max(abs(abs(x - 0.012) - max(0, (y - 1.255) * 0.42) - 0.014) - 0.014, z + 0.01, 1.235 - y, y - shoulderCut - 0.02)), lo: [-0.20, 1.18, -0.24], hi: [0.20, 1.50, 0.06], h: 0.0075, tris: 700, col: o.light, k: M.cloth, skin: trunk });
    part({ name: 'sash', f: bump(belt(1.035, 0.046, 0.012), (x, y) => 0.003 * sin(y * 190 + x * 18)), lo: LO, hi: HI, h: 0.0085, tris: 1000, col: 0xf0c25a, k: M.cloth, skin: trunk });
    part({ name: 'knot', f: U(0.008, el([-0.085, 1.030, -0.128], [0.026, 0.028, 0.022]), lock([[-0.085, 1.02, -0.130], [-0.100, 0.93, -0.152], [-0.098, 0.84, -0.168], [-0.108, 0.74, -0.176]], 0.027, 0.7, 0.7).f, lock([[-0.080, 1.02, -0.132], [-0.066, 0.94, -0.158], [-0.060, 0.87, -0.172], [-0.050, 0.80, -0.176]], 0.024, 0.7, 0.7).f), lo: [-0.17, 0.68, -0.23], hi: [0.0, 1.08, -0.08], h: 0.0072, tris: 620, col: 0xf0c25a, k: M.cloth, skin: skirt });
    part({ name: 'pouch', f: U(0.006, box([0.150, 0.945, -0.070], [0.032, 0.042, 0.030], 0.012), box([0.152, 0.970, -0.074], [0.035, 0.018, 0.033], 0.008)), lo: [0.09, 0.88, -0.13], hi: [0.21, 1.01, -0.01], h: 0.0065, tris: 300, col: LEATHER, k: M.leather, skin: one(B.pelvis) });
  } else if (i === 2) {
    // Knee-long coat, buttoned, with a wide mantle under the hood.
    const c = coat(0.015, 1.24, 0.50, 7, 0.020), gap: F = (x, y, z) => max(abs(x) - 0.004 - max(0, (0.93 - y) * 0.26), z);
    part({ name: 'coat', f: cut(0.006, both(0.006, hollow(c, 0.017), above(0.50), below(shoulderCut + 0.010, -0.2)), gap), lo: LO, hi: HI, h: 0.0064, tris: 3600, col: o.main, k: M.cloth, skin: skirt });
    part({ name: 'hem', f: both(0.004, hollow(grow(c, 0.004), 0.021), (_x, y) => abs(y - 0.514) - 0.017, (x, y, z) => -gap(x, y, z)), lo: LO, hi: [0.36, 0.60, 0.36], h: 0.0085, tris: 1100, col: o.light, k: M.cloth, skin: skirt });
    const mant = loft([[1.20, 0.262, 0.205, 0.012], [1.30, 0.246, 0.185, 0.012], [1.385, 0.192, 0.150, 0.012], [1.45, 0.125, 0.118, 0.012], [1.51, 0.112, 0.112, 0.012]], (a, y) => 0.010 * ss(1.42, 1.22, y) * sin(a * 8 + 0.6));
    part({ name: 'mantle', f: both(0.006, hollow(mant, 0.017), above(1.245, -0.2)), lo: [-0.31, 1.15, -0.26], hi: [0.31, 1.55, 0.28], h: 0.0064, tris: 1900, col: 0x6f3678, k: M.cloth, skin: (x, y, z) => { const a = ss(0.13, 0.24, abs(x)) * 0.45, t = trunk(x, y, z); return [...t.map(([b, q]) => [b, q * (1 - a)] as [number, number]), [x < 0 ? B.uaL : B.uaR, a]]; } });
    part({ name: 'buttons', f: (x, y, z) => { let d = 1e9; for (const q of [0.985, 1.065, 1.145]) d = min(d, el([0.030, q, -0.118 - (q > 1.1 ? 0.008 : 0)], [0.0115, 0.0115, 0.010])(x, y, z)); return d; }, lo: [0.0, 0.95, -0.15], hi: [0.06, 1.18, -0.08], h: 0.0045, tris: 240, col: GOLD, k: M.metal, skin: trunk });
    part({ name: 'belt', f: belt(1.020, 0.019, 0.007), lo: LO, hi: HI, h: 0.008, tris: 700, col: DARK, k: M.leather, skin: trunk });
    part({ name: 'tube', f: U(0.002, both(0.004, (x, y, z) => hypot((x * 0.83 + (y - 1.12) * 0.557) * 1, z - 0.168) - 0.040, (x, y) => abs(-x * 0.557 + (y - 1.12) * 0.83) - 0.225), ...[-0.215, -0.10, 0.10, 0.215].map((q): F => both(0.003, (x, y, z) => hypot(x * 0.83 + (y - 1.12) * 0.557, z - 0.168) - 0.045, (x, y) => abs(-x * 0.557 + (y - 1.12) * 0.83 - q) - 0.012))), lo: [-0.21, 0.88, 0.11], hi: [0.21, 1.36, 0.23], h: 0.0072, tris: 900, col: (x, y) => { const q = abs(-x * 0.557 + (y - 1.12) * 0.83); return abs(q - 0.215) < 0.014 || abs(q - 0.10) < 0.014 ? DARK : 0xd8b27a; }, k: M.leather, skin: trunk });
  } else {
    // Long vest over a proud belly, apron pocket, neckerchief, and a bedroll across the back.
    const c = coat(0.014, 1.06, 0.64, 6, 0.013), gap: F = (x, y, z) => max(abs(x) - mix(0.052, 0.080, ss(0.9, 1.4, y)) - max(0, (0.92 - y) * 0.30), z + 0.01);
    part({ name: 'vest', f: cut(0.006, both(0.006, hollow(c, 0.017), above(0.625), below(shoulderCut + 0.004, -0.2)), gap), lo: LO, hi: HI, h: 0.0064, tris: 3200, col: o.main, k: M.cloth, skin: skirt });
    part({ name: 'vestrim', f: both(0.004, hollow(grow(c, 0.004), 0.021), (x, y, z) => { const g = gap(x, y, z); return max(abs(g - 0.011) - 0.012, z + 0.012, 0.64 - y, y - shoulderCut); }), lo: [-0.24, 0.60, -0.32], hi: [0.24, 1.50, 0.06], h: 0.0078, tris: 1300, col: o.light, k: M.cloth, skin: skirt });
    part({ name: 'belt', f: belt(0.950, 0.026, 0.007), lo: LO, hi: HI, h: 0.008, tris: 800, col: DARK, k: M.leather, skin: trunk });
    part({ name: 'buckle', f: (x, y, z) => { const a = max(abs(x) - 0.030, abs(y - 0.945) - 0.026), q = max(a, -max(abs(x) - 0.018, abs(y - 0.945) - 0.014)); return max(q, abs(z + 0.218) - 0.022); }, lo: [-0.05, 0.90, -0.26], hi: [0.05, 0.99, -0.17], h: 0.0055, tris: 260, col: GOLD, k: M.metal, skin: one(B.pelvis) });
    collar(0xb8412c, 0.094 * w, 0.026, 1.455, 0.22, 2);
    part({ name: 'kerchief', f: both(0.006, hollow(grow(trunkF(0.022), 0.002), 0.014), (x, y, z) => max(abs(x) - max(0, (y - 1.300) * 0.62), z + 0.02, y - 1.45)), lo: [-0.14, 1.26, -0.22], hi: [0.14, 1.47, 0.0], h: 0.0072, tris: 420, col: 0xb8412c, k: M.cloth, skin: trunk });
    const RY = 1.200, RZ = 0.205; part({ name: 'roll', f: (x, y, z) => { const a = Math.atan2(y - RY, z - RZ), r = hypot(y - RY, z - RZ), e = abs(x) - 0.225; const sp = 0.0045 * sin(r * 170 - a * 1) * ss(0.215, 0.222, abs(x)), sq = 0.010 * (Math.exp(-(((abs(x) - 0.125) / 0.016) ** 2))); const d = r - 0.074 + sq - 0.0018 * sin(a * 9); return hypot(max(d, 0), max(e + sp, 0)) + min(max(d, e + sp), 0) - 0.006; }, lo: [-0.26, 1.10, 0.10], hi: [0.26, 1.31, 0.31], h: 0.0085, tris: 1500, col: (x) => (abs(abs(x) - 0.175) < 0.012 ? 0xb8412c : 0xefe1bf), k: M.cloth, skin: trunk });
    for (const s of [-1, 1]) part({ name: 'rollstrap', f: (x, y, z) => { const r = hypot(y - RY, z - RZ); return hypot(max(0, abs(r - 0.074) - 0.003), max(0, abs(x - s * 0.125) - 0.013)) - 0.004; }, lo: [s * 0.125 - 0.03, 1.10, 0.10], hi: [s * 0.125 + 0.03, 1.31, 0.31], h: 0.006, tris: 320, col: DARK, k: M.leather, skin: trunk });
    part({ name: 'pan', f: U(0.004, (x, y, z) => { const a = x - 0.268, r = hypot(y - 0.850, z - 0.040); return max(abs(a) - 0.010 - 0.010 * ss(0.05, 0.075, r), r - 0.078) - 0.003; }, rod([0.262, 0.915, 0.040], [0.236, 1.000, 0.040], 0.0085)), lo: [0.21, 0.74, -0.07], hi: [0.31, 1.03, 0.15], h: 0.0065, tris: 700, col: IRON, k: M.metal, skin: one(B.pelvis) });
  }
  return P;
}
const fract = (v: number) => v - Math.floor(v);

// ---------------------------------------------------------------- packing
interface Out { pos: number[]; nor: number[]; uv: number[]; col: number[]; si: number[]; sw: number[]; idx: number[] }
async function make(i: number): Promise<Out> {
  const parts = build(i), o: Out = { pos: [], nor: [], uv: [], col: [], si: [], sw: [], idx: [] }, meshes = await Promise.all(parts.map((p) => polygon(p.f, p.lo, p.hi, p.h, p.tris, p.soft)));
  const near = (x: number, y: number, z: number) => { let d = 1; for (const p of parts) { if (x < p.lo[0] - 0.12 || x > p.hi[0] + 0.12 || y < p.lo[1] - 0.12 || y > p.hi[1] + 0.12 || z < p.lo[2] - 0.12 || z > p.hi[2] + 0.12) continue; const v = p.f(x, y, z); if (v < d) d = v; } return d; };
  if (process.argv[4]) parts.forEach((p, q) => { const m = meshes[q]; let w = 0, bad = 0; for (let t = 0; t < m.idx.length; t += 3) { const c = [0, 1, 2].map((k) => (m.pos[m.idx[t] * 3 + k] + m.pos[m.idx[t + 1] * 3 + k] + m.pos[m.idx[t + 2] * 3 + k]) / 3), d = abs(p.f(c[0], c[1], c[2])); w = max(w, d); if (d > 0.004) bad++; } console.log('  ', p.name, 'off by', (w * 1000).toFixed(1), 'mm,', bad, 'of', m.idx.length / 3, 'over 4 mm'); });
  parts.forEach((p, q) => {
    const m = meshes[q], base = o.pos.length / 3; if (!m.idx.length) { console.log('  empty:', p.name); return; }
    for (let v = 0; v < m.pos.length; v += 3) {
      const x = m.pos[v], y = m.pos[v + 1], z = m.pos[v + 2]; let nx = m.nor[v], ny = m.nor[v + 1], nz = m.nor[v + 2];
      // Soft contact shadow, looked up along the normal and slightly upward.
      let ao = 0, wt = 0; for (const [e, g] of [[0.012, 1], [0.030, 0.8], [0.065, 0.55]] as const) { const d = near(x + nx * e, y + ny * e + e * 0.25, z + nz * e); ao += g * c01(1 - d / e); wt += g; } const shade = 1 - (p.ao ?? 1) * c01(ao / wt);
      let k = p.k, u = p.uv?.(x, y, z) ?? [Math.atan2(x, -z) / TAU + 0.5, y];
      if (p.name === 'head') { u = [0.5 + x / 0.30, 0.5 - (y - 1.668) / 0.30]; if (z < -0.035 && nz < -0.12 && y > 1.52) k = M.face; const t = ss(-0.03, -0.09, z) * ss(1.53, 1.57, y) * 0.66; if (t > 0) { nx = mix(nx, sin(x * 5.2) * 0.75, t); ny = mix(ny, 0.10, t); nz = mix(nz, -0.92, t); const l = hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l; } }
      const c = typeof p.col === 'function' ? p.col(x, y, z) : p.col; o.pos.push(x, y, z); o.nor.push(nx, ny, nz); o.uv.push(u[0], u[1]); o.col.push((c >> 16) & 255, (c >> 8) & 255, c & 255, Math.round(k * 100) + (Math.round(shade * 15) << 8));
      let ws = p.skin(x, y, z).filter((s) => s[1] > 0.004).sort((a, b) => b[1] - a[1]).slice(0, 4); const s = ws.reduce((a, b) => a + b[1], 0) || 1; ws = ws.map(([b, w]) => [b, w / s]); while (ws.length < 4) ws.push([0, 0]); o.si.push(...ws.map((s) => s[0])); o.sw.push(...ws.map((s) => s[1]));
    }
    // Faces that lie inside another part are never seen, and would shine through when the body bends.
    const inside: boolean[] = []; for (let v = 0; v < m.pos.length; v += 3) { const x = m.pos[v] + m.nor[v] * 0.005, y = m.pos[v + 1] + m.nor[v + 1] * 0.005, z = m.pos[v + 2] + m.nor[v + 2] * 0.005; inside.push(parts.some((q2) => q2 !== p && !(p.k === M.hair && q2.name === 'head') && x > q2.lo[0] && x < q2.hi[0] && y > q2.lo[1] && y < q2.hi[1] && z > q2.lo[2] && z < q2.hi[2] && q2.f(x, y, z) < -0.0015)); }
    for (let t = 0; t < m.idx.length; t += 3) { const [a, b, c] = [m.idx[t], m.idx[t + 1], m.idx[t + 2]]; if (!(inside[a] && inside[b] && inside[c])) o.idx.push(a + base, b + base, c + base); }
  });
  tidy(o); console.log(i, 'triangles', o.idx.length / 3, 'vertices', o.pos.length / 3); if (process.argv[3]) parts.forEach((p, q) => console.log('  ', p.name, meshes[q].idx.length / 3)); return o;
}
/** Drops points no triangle uses. */
function tidy(o: Out) { const n = o.pos.length / 3, map = new Int32Array(n).fill(-1); let k = 0; for (const t of o.idx) if (map[t] < 0) map[t] = k++; const move = (a: number[], s: number) => { const c = new Array(k * s); for (let i = 0; i < n; i++) if (map[i] >= 0) for (let j = 0; j < s; j++) c[map[i] * s + j] = a[i * s + j]; return c; }; o.pos = move(o.pos, 3); o.nor = move(o.nor, 3); o.uv = move(o.uv, 2); o.col = move(o.col, 4); o.si = move(o.si, 4); o.sw = move(o.sw, 4); o.idx = o.idx.map((t) => map[t]); }
/** Every channel on its own, as differences: small after compression. */
function pack(o: Out): Buffer {
  const n = o.pos.length / 3, B: Buffer[] = [], head = Buffer.alloc(8); head.writeUInt32LE(n, 0); head.writeUInt32LE(o.idx.length, 4); B.push(head);
  const i16 = (f: (i: number) => number) => { const lo = Buffer.alloc(n), hi = Buffer.alloc(n); let p = 0; for (let i = 0; i < n; i++) { const v = Math.round(f(i)) & 65535, d = (v - p) & 65535; p = v; lo[i] = d & 255; hi[i] = d >> 8; } B.push(lo, hi); }, u8 = (f: (i: number) => number) => { const b = Buffer.alloc(n); let p = 0; for (let i = 0; i < n; i++) { const v = Math.round(f(i)) & 255; b[i] = (v - p) & 255; p = v; } B.push(b); };
  for (let k = 0; k < 3; k++) i16((i) => o.pos[i * 3 + k] * 12000); for (let k = 0; k < 3; k++) u8((i) => o.nor[i * 3 + k] * 127); for (let k = 0; k < 2; k++) i16((i) => max(-3.9, min(3.9, o.uv[i * 2 + k])) * 8000);
  for (let k = 0; k < 3; k++) u8((i) => o.col[i * 4 + k]); u8((i) => o.col[i * 4 + 3] & 255); u8((i) => (o.col[i * 4 + 3] >> 8) * 17); for (let k = 0; k < 4; k++) u8((i) => o.si[i * 4 + k]); for (let k = 0; k < 3; k++) u8((i) => o.sw[i * 4 + k + 1] * 255);
  const m = o.idx.length, a = Buffer.alloc(m), b = Buffer.alloc(m); let p = 0; for (let i = 0; i < m; i++) { const d = (o.idx[i] - p) & 65535; p = o.idx[i]; a[i] = d & 255; b[i] = d >> 8; } B.push(a, b); return Buffer.concat(B);
}
const t0 = Date.now(), all: Buffer[] = [], file = (i: number) => new URL(`../shots/porter${i}.raw`, import.meta.url);
const only = process.argv[2] !== undefined && process.argv[2] !== '' ? +process.argv[2] : -1; const { existsSync, readFileSync, mkdirSync } = await import('node:fs'); mkdirSync(new URL('../shots/', import.meta.url), { recursive: true });
const work = async (i: number) => { const b = pack(await make(i)); writeFileSync(file(i), b); return b; };
if (only >= 0) await work(only); for (let i = 0; i < 4; i++) all.push(only >= 0 && existsSync(file(i)) ? readFileSync(file(i)) : only === i ? readFileSync(file(i)) : only >= 0 ? Buffer.alloc(8) : await work(i));
const sizes = Buffer.alloc(16); all.forEach((b, i) => sizes.writeUInt32LE(b.length, i * 4)); const z = gzipSync(Buffer.concat([sizes, ...all]), { level: 9 }); writeFileSync(new URL('../public/porters.bin', import.meta.url), z); console.log(`porters.bin ${(z.length / 1024).toFixed(0)} KB in ${Date.now() - t0} ms`);

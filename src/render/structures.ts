/** Everything built by hands: foundry, walls, bridges, lifting frames, camps, ruins and the temple. */
import * as THREE from 'three';
import { hypot, lerp, noise2, rng, TAU } from '../core/math.ts';
import { ladderOf } from '../sim/actions.ts';
import { LIFTS, POOLS, TOWER, CAVE_WATER } from '../world/layout.ts';
import { DARK_GAPS, DECKS, deckPoint, GAP_W, type Props } from '../world/props.ts';
import { beside, routeS, sampleAt, SHAFT } from '../world/route.ts';
import type { Terrain } from '../world/terrain.ts';
import { Builder, M, paintMaterial } from './builder.ts';
import { cutRock } from './rocks.ts';
import { Scatter } from './scatter.ts';
import { toonMaterial, type ToonMat } from './toon.ts';
import { uni } from './env.ts';

export const C = {
  dark: 0x5a4030, timber: 0x7d5a3e, pale: 0xa98359, plank: 0x9a754e, rope: 0xcdb384, iron: 0x4d5157, stone: 0xb2a991, stoneD: 0x8f8a7c, brick: 0xa85f43,
  thatch: 0xc7a253, tile: 0x6f7f8e, red: 0xc2503c, cream: 0xf0e6cd, teal: 0x3c9c98, gold: 0xd9a63a, plum: 0x8a4a86, bronze: 0xb87a34, ember: 0xff9a3d, blue: 0x7fe6ff, moss: 0x7d9440, clay: 0xb98d68,
};
type P3 = [number, number, number];

export interface Spot { x: number; y: number; z: number; r: number; c: [number, number, number]; on: () => number }
export interface Built { mat: ToonMat; gate: THREE.Group[]; fires: THREE.Vector3[]; smoke: THREE.Vector3[]; lights: Spot[]; bigFlames: { p: THREE.Vector3; s: number }[] }

export function buildStructures(scene: THREE.Object3D, P: Props, t: Terrain): Built {
  const mat = paintMaterial();
  const G = (x: number, z: number) => t.height(x, z);
  const out: Built = { mat, gate: [], fires: [], smoke: [], lights: [], bigFlames: [] };
  const put = (b: Builder, far = 0, cast = true) => { const m = b.mesh(mat, cast); m.userData.far = far; m.matrixAutoUpdate = false; scene.add(m); return m; };
  const flame = (x: number, y: number, z: number, s: number) => out.bigFlames.push({ p: new THREE.Vector3(x, y, z), s });
  const gable = (b: Builder, w: number, d: number, rise: number, over: number, hex: number) => {
    // Layered courses give the roof its soft, thatched steps.
    const n = 5, L = hypot(w / 2 + over, rise), a = Math.atan2(rise, w / 2 + over);
    for (const s of [-1, 1]) for (let i = 0; i < n; i++) {
      const k = (i + 0.5) / n; b.ink(i % 2 ? hex : hex + 0x080806, M.wood);
      b.at(s * (w / 2 + over) * k, rise * (1 - k) + 0.02 * i, 0, 0, 0, -s * a); b.box(0, 0, 0, L / n + 0.16, 0.16, d + over * 1.6 + (i % 2) * 0.1, 0.05); b.pop();
    }
    b.ink(C.dark, M.wood).box(0, rise + 0.12, 0, 0.26, 0.2, d + over * 1.9, 0.05);
  };

  // ================================================================ foundry
  {
    const b = new Builder();
    b.at(-9.2, 0, -4.5, 0.25);
    b.ink(C.brick, M.brick).box(0, 0.35, 0, 3.8, 0.7, 3.8, 0.08);
    for (const [y, w] of [[1.2, 3.2], [2.2, 3.0], [3.0, 2.5]]) b.box(0, y, 0, w, 1.02, w, 0.10);
    b.box(0, 4.2, 0, 1.5, 1.6, 1.5, 0.08, 0.86); b.box(0, 5.9, 0, 1.15, 2.2, 1.15, 0.06, 0.9);
    b.ink(C.stoneD, M.stone).box(0, 7.1, 0, 1.5, 0.28, 1.5, 0.06); b.box(0, 3.55, 0, 2.7, 0.2, 2.7, 0.05);
    // Mouth of the furnace, facing the yard.
    b.at(1.62, 0.95, 0.1, Math.PI / 2);
    b.ink(0xffa23e, M.glow).box(0, 0.42, -0.06, 1.0, 0.85, 0.12, 0.02);
    b.ink(0xffe08a, M.glow).box(0, 0.26, 0.0, 0.62, 0.42, 0.1, 0.02);
    b.ink(C.stoneD, M.stone); for (let i = 0; i < 7; i++) { const a = Math.PI * (i / 6); b.at(Math.cos(a) * 0.72, 0.62 + Math.sin(a) * 0.62, 0, 0, 0, a); b.box(0, 0, 0, 0.36, 0.36, 0.34, 0.05); b.pop(); }
    b.box(-0.74, 0.2, 0, 0.36, 0.9, 0.34, 0.05); b.box(0.74, 0.2, 0, 0.36, 0.9, 0.34, 0.05); b.box(0, -0.12, 0.12, 1.9, 0.22, 0.6, 0.05);
    b.pop();
    b.ink(C.iron, M.metal); for (const y of [1.72, 2.72]) b.box(0, y, 0, y < 2 ? 3.28 : 2.8, 0.09, y < 2 ? 3.28 : 2.8, 0.02);
    b.pop();
    out.smoke.push(new THREE.Vector3(-9.2, 7.4, -4.5));
    out.lights.push({ x: -7.2, y: 1.6, z: -4.0, r: 8, c: [1.0, 0.52, 0.18], on: () => 1 });
    // Timber roof over the work place.
    b.at(-9, 0, -3.4);
    b.ink(C.timber, M.wood);
    for (const x of [-3.4, 3.4]) { for (const z of [-6, 6]) { b.beam([x, -0.3, z], [x, 4.1, z], 0.3, 0.3, 0.04); b.ink(C.stoneD, M.stone).box(x, 0.12, z, 0.56, 0.4, 0.56, 0.06); b.ink(C.timber, M.wood); for (const s of [-1, 1]) if (Math.abs(z + s * 1.0) < 6) b.beam([x, 3.0, z], [x, 4.0, z + s * 1.0], 0.15); b.beam([x, 3.0, z], [x - Math.sign(x) * 1, 4.0, z], 0.15); } b.beam([x, 4.05, -6.9], [x, 4.05, 6.9], 0.28, 0.26); }
    for (const z of [-6, 0, 6]) b.beam([-4.2, 4.3, z], [4.2, 4.3, z], 0.24, 0.24);
    b.pop();
    // The furnace stack passes through the open middle of the roof.
    b.at(-9, 4.3, 1.4); gable(b, 7.2, 3.2, 1.9, 0.8, C.thatch); b.pop();
    b.at(-9, 4.3, -8.4); gable(b, 7.2, 2.4, 1.9, 0.8, C.thatch); b.pop();
    // Moulds, crates, anvil and ingots.
    const mould = (x: number, z: number, y: number, s: number) => { b.at(x, y, z, x, 0, 0, s); b.ink(C.clay, M.stone).lathe([[0.001, 1.02], [0.2, 1.0], [0.42, 0.86], [0.5, 0.55], [0.62, 0.2], [0.74, 0.0], [0.001, 0]].reverse() as [number, number][], 14); b.ink(C.iron, M.metal).lathe([[0.55, 0.42], [0.60, 0.42], [0.60, 0.50], [0.53, 0.50]], 14, false); b.pop(); };
    mould(8.2, -3.5, 0, 1.05); mould(9.3, -2.7, 0, 0.9); mould(8.9, -3.3, 0.98, 0.8); mould(9.6, 1.4, 0, 1.1); mould(10.6, 0.5, 0, 0.85);
    b.at(8.2, 0, 6.4, 0.1); b.ink(C.plank, M.wood); for (let i = 0; i < 3; i++) b.box(-0.95 + i * 0.95, 0.42, 0, 0.85, 0.84, 0.9, 0.05); b.box(-0.4, 1.16, 0, 0.8, 0.62, 0.8, 0.05);
    b.ink(C.bronze, M.metal); for (let i = 0; i < 5; i++) b.box(0.62 + (i % 2) * 0.05, 0.92 + (i >> 1) * 0.13, -0.24 + (i % 3) * 0.24, 0.62, 0.12, 0.18, 0.03, 0.85); b.pop();
    b.at(-4.6, 0, -0.6, 0.5); b.ink(C.dark, M.wood).lathe([[0.36, 0], [0.32, 0.55], [0.001, 0.55]], 10, false); b.ink(C.iron, M.metal).box(0, 0.62, 0, 0.42, 0.14, 0.26, 0.03); b.box(0, 0.80, 0, 0.72, 0.18, 0.24, 0.04); b.at(0.36, 0.80, 0, 0, 0, -Math.PI / 2); b.lathe([[0.11, 0], [0.02, 0.3], [0.001, 0.3]], 8); b.pop(); b.pop();
    // Coal, buckets, a cooling trough.
    b.ink(0x3b3a40, M.matte); for (let i = 0; i < 16; i++) { const a = b.R() * TAU, r = b.R() * 0.8; b.ball(-11.6 + Math.cos(a) * r, 0.05 + (0.8 - r) * 0.45, -7.4 + Math.sin(a) * r, 0.16 + b.R() * 0.12, 0.8, 0); }
    b.at(-6.2, 0, -8.2, 0.2); b.ink(C.plank, M.wood).box(0, 0.35, 0, 1.9, 0.6, 0.8, 0.05); b.ink(0x3f8ea0, M.matte).box(0, 0.62, 0, 1.66, 0.08, 0.58, 0.01); b.pop();
    // Banners with the porters' colours.
    [[-6.3, 3.9, 3.05, C.red], [-11.7, 3.9, 3.05, C.gold]].forEach(([x, y, z, c]) => b.ink(c, M.cloth).cloth([x - 0.4, y, z], [x + 0.4, y, z], [x + 0.32, y - 1.5, z], [x - 0.32, y - 1.5, z], 3, 6, 0, 0.5));
    put(b, 260);

    // Gate frame. The two leaves swing open.
    const g = new Builder(), gy = G(0, -30);
    g.ink(C.timber, M.wood);
    for (const x of [-2.7, 2.7]) { g.beam([x, gy - 0.3, -30], [x, gy + 3.9, -30], 0.42, 0.42, 0.05); g.ink(C.stoneD, M.stone).box(x, gy + 0.1, -30, 0.85, 0.5, 0.85, 0.08); g.ink(C.timber, M.wood).beam([x, gy + 2.9, -30], [x - Math.sign(x) * 0.9, gy + 3.75, -30], 0.18); }
    g.beam([-3.6, gy + 3.95, -30], [3.6, gy + 3.95, -30], 0.36, 0.36, 0.05); g.beam([-3.1, gy + 4.4, -30], [3.1, gy + 4.4, -30], 0.24, 0.2, 0.04);
    g.ink(C.bronze, M.metal); g.at(0, gy + 3.3, -30); g.lathe([[0.001, 0.42], [0.10, 0.40], [0.16, 0.26], [0.18, 0.12], [0.26, 0.0], [0.22, 0.0]].reverse() as [number, number][], 14); g.pop();
    put(g, 260);
    for (const s of [-1, 1]) {
      const l = new Builder(); l.ink(C.plank, M.wood);
      for (let i = 0; i < 5; i++) l.box(-s * (0.28 + i * 0.47), 1.0 + (i % 2) * 0.05, 0, 0.43, 1.75, 0.09, 0.02);
      l.ink(C.timber, M.wood).box(-s * 1.2, 0.5, 0.08, 2.35, 0.17, 0.08, 0.02); l.box(-s * 1.2, 1.5, 0.08, 2.35, 0.17, 0.08, 0.02); l.beam([-s * 0.2, 0.5, 0.1], [-s * 2.2, 1.5, 0.1], 0.08, 0.15);
      l.ink(C.iron, M.metal); for (const y of [0.5, 1.5]) l.box(-s * 0.3, y, 0.14, 0.55, 0.08, 0.04, 0.01);
      const m = l.mesh(mat), grp = new THREE.Group(); grp.position.set(s * 2.46, gy + 0.05, -30); grp.add(m); scene.add(grp); out.gate.push(grp);
    }
  }

  // ================================================================ dry stone walls and fences (instanced)
  {
    const wall = (seed: number, det: number) => { const b = new Builder(), R = rng(seed); b.ink(C.stone, M.stone); for (let r = 0; r < 3; r++) { let x = -0.86 + (r % 2) * 0.1; while (x < 0.72) { const w = 0.34 + R() * 0.34, h = 0.33; b.at(x + w / 2, 0.12 + r * 0.29, (R() - 0.5) * 0.06, (R() - 0.5) * 0.3, 0, (R() - 0.5) * 0.12); b.m.multiply(new THREE.Matrix4().makeScale(w * 0.62, h * 0.60, 0.36 - r * 0.03)); b.add(cutRock((seed * 7 + r * 13 + (x * 10 | 0)) & 255, det, 7, [1, 1, 1], 0.42)); b.pop(); x += w * 0.92; } } return b.geo(); };
    const w0 = P.walls.filter((w) => w.v === 0), w2 = P.walls.filter((w) => w.v === 2);
    for (let v = 0; v < 2; v++) new Scatter(scene, w0.filter((_, i) => i % 2 === v), mat, [{ geo: wall(3 + v, 2), to: 26 }, { geo: wall(3 + v, 1), to: 260 }], 2);
    const f = new Builder(); f.ink(C.timber, M.wood).beam([-1.05, -0.4, 0], [-1.05, 1.3, 0], 0.17); f.ink(C.pale, M.wood).beam([-1.2, 0.98, 0.1], [1.2, 0.93, 0.1], 0.06, 0.16); f.beam([-1.2, 0.5, 0.1], [1.2, 0.56, 0.1], 0.06, 0.16);
    new Scatter(scene, w2, mat, [{ geo: f.geo(), to: 260 }], 2);
    // Small stacked stones.
    const cairn = (d: number) => { const b = new Builder(); b.ink(C.stone, M.stone); let y = 0; [[0.34, 0.15], [0.27, 0.12], [0.2, 0.1], [0.13, 0.09]].forEach(([r, h], i) => { b.at((i % 2 - 0.5) * 0.05, y + h, 0.02 * i, i * 1.3); b.m.multiply(new THREE.Matrix4().makeScale(r, h, r * 0.85)); b.add(cutRock(60 + i, d, 7, [1, 1, 1], 0.3)); b.pop(); y += h * 1.75; }); return b.geo(); };
    new Scatter(scene, P.cairns, mat, [{ geo: cairn(2), to: 30 }, { geo: cairn(1), to: 160 }], 1);
    const st = new Builder(); st.ink(0x6b4b36, M.wood).at(0, 0.26, 0, 0, 0, Math.PI / 2); st.lathe([[0.26, -0.72], [0.28, 0], [0.26, 0.72]], 10); st.ink(0xc79f6c, M.wood); st.lathe([[0.001, -0.72], [0.26, -0.72]], 10, false); st.lathe([[0.26, 0.72], [0.001, 0.72]], 10, false); st.pop();
    new Scatter(scene, P.stumps, mat, [{ geo: st.geo(), to: 140 }], 1);
    // Worn cubes to climb: carved, asleep until the cart arrives.
    for (const k of P.blocks) { const b = new Builder(); b.R = rng((k.x * 10) & 255); b.at(k.x, k.y, k.z, k.yaw); const h = k.sy, s = routeS(k.x, k.y, -k.z); b.ink(C.stone, M.stone).box(0, h / 2, 0, 1.98, h, 1.98, 0.12); b.relic(s + 12, 1).box(0, h * 0.52, 0, 2.03, h * 0.42, 2.03, 0.03); b.pop(); put(b, 200); }
    for (const q of P.benches) { const b = new Builder(); b.at(q.x, q.y, q.z, q.yaw); b.ink(C.stone, M.stone).box(0, 0.42, 0, 1.9, 0.16, 0.56, 0.04); for (const x of [-0.65, 0.65]) b.box(x, 0.18, 0, 0.26, 0.36, 0.44, 0.04); b.pop(); put(b, 160); }
  }

  // ================================================================ roots and the fallen log
  {
    const b = new Builder();
    b.ink(0x6d4c38, M.wood);
    for (const r of P.roots) { b.at(r.x, r.y - 0.03, r.z, r.yaw); const pts: P3[] = []; for (let i = 0; i <= 10; i++) { const k = i / 10; pts.push([Math.sin(k * 7 + r.v) * 0.14, 0.02 - Math.pow(Math.abs(k - 0.5) * 2, 4) * 0.3 + Math.sin(k * 11) * 0.02, lerp(-2.7, 2.7, k)]); } b.tube(pts, pts.map((_, i) => 0.10 + 0.06 * Math.sin(i * 1.3 + r.v) ** 2), 7); b.tube([[0, 0, -0.6], [0.5, 0.0, -1.2], [0.9, -0.2, -1.5]], [0.09, 0.07, 0.03], 6); b.pop(); }
    put(b, 160);
    const l = new Builder(), k = P.log;
    l.at(k.x, k.y, k.z, k.yaw); l.at(0, 0, 0, 0, Math.PI / 2);
    l.ink(0x70503b, M.wood).lathe([[0.86, -5.2], [0.93, -3], [0.88, 0], [0.92, 3], [1.05, 5]], 14); l.ink(0xc79f6c, M.wood).lathe([[0.001, -5.2], [0.86, -5.2]], 14, false); l.lathe([[1.05, 5], [0.001, 5]], 14, false); l.pop();
    l.ink(0x70503b, M.wood); for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU; l.tube([[Math.cos(a) * 0.7, Math.sin(a) * 0.7, 4.8], [Math.cos(a) * 1.3, Math.sin(a) * 1.3, 5.35], [Math.cos(a) * 1.8, Math.sin(a) * 1.8 + 0.1, 5.2]], [0.26, 0.15, 0.04], 6); }
    for (const [z, a] of [[-2, 1.1], [1, 2.2], [-3.6, 2.6]]) l.tube([[Math.cos(a) * 0.7, Math.sin(a) * 0.7, z], [Math.cos(a) * 1.7, Math.sin(a) * 1.7, z - 0.4]], [0.18, 0.10], 6);
    l.ink(C.moss, M.matte); for (let i = 0; i < 9; i++) l.ball((l.R() - 0.5) * 0.9, 0.80, -4.4 + i * 1.05, 0.42 + l.R() * 0.22, 0.26, 1);
    l.pop(); put(l, 200);
  }

  // ================================================================ bridges
  for (const d of DECKS) {
    const b = new Builder(), len = hypot(d.bx - d.ax, d.bz - d.az), yaw = Math.atan2(-(d.bx - d.ax), -(d.bz - d.az));
    const pt = (q: number, lat: number, y = 0): P3 => { const p = deckPoint(d, q, lat); return [p.x, p.y + y, p.z]; };
    if (d.id === 'meadow') {
      const n = 26;
      for (let i = 0; i < n; i++) { const p = pt((i + 0.5) / n, 0); b.ink([C.plank, 0xa57f56, 0x8d6b48][i % 3], M.wood); b.at(p[0], p[1] - 0.06, p[2], yaw + (b.R() - 0.5) * 0.02, 0, (b.R() - 0.5) * 0.012); b.box(0, (b.R() - 0.5) * 0.02, 0, d.w + 0.15 + b.R() * 0.2, 0.12, len / n - 0.03, 0.02); b.pop(); }
      b.ink(C.timber, M.wood);
      for (const s of [-1, 1]) {
        b.beam(pt(-0.03, s * 1.6, -0.3), pt(1.03, s * 1.6, -0.3), 0.3, 0.36);
        for (let i = 0; i <= 4; i++) { const p = pt(i / 4, s * 2.12, 0); b.beam([p[0], p[1] - (i % 4 ? 2.6 : 0.8), p[2]], [p[0], p[1] + 1.12, p[2]], 0.2); if (i % 4 === 2) b.beam(pt(i / 4, -2.1, -1.3), pt(i / 4, 2.1, -0.4), 0.14); }
        b.beam(pt(0, s * 2.12, 1.05), pt(1, s * 2.12, 1.05), 0.12, 0.14); b.beam(pt(0, s * 2.12, 0.55), pt(1, s * 2.12, 0.55), 0.08, 0.11);
      }
      put(b, 300);
    } else if (d.id === 'log') {
      // A giant trunk with a worn, flat top.
      const c = pt(0.5, 0); b.at(c[0], c[1], c[2], yaw);
      const R0 = 2.05, half = len / 2 + 1.6, sides = 18, a0 = Math.asin(0.62);
      b.at(0, -R0 * 0.62, 0, 0, Math.PI / 2);
      b.ink(0x70503b, M.wood).lathe([[R0 * 0.98, -half], [R0, -half * 0.5], [R0 * 1.02, 0], [R0, half * 0.5], [R0 * 1.12, half]], sides, true, Math.PI + 2 * a0, -a0 + 0);
      b.pop();
      b.ink(0xb68b5c, M.wood); const n = 20; for (let i = 0; i < n; i++) { const z = lerp(-len / 2 - 0.4, len / 2 + 0.4, (i + 0.5) / n); b.box((b.R() - 0.5) * 0.05, -0.05, z, 3.16, 0.10, (len + 0.8) / n - 0.015, 0.012); }
      b.ink(0x8a6546, M.wood).box(0, -0.6, 0, 3.0, 1.1, len + 2.6, 0.05);
      for (const [z, s, a] of [[-5, -1, 0.5], [2, 1, 0.9], [6.5, -1, 0.2], [-1, -1, 1.2], [-7.5, 1, 0.4]]) b.ink(0x70503b, M.wood).tube([[s * 1.6, -1.2, z], [s * 2.8, -0.9 + a * 0.4, z + 0.4], [s * 3.6, -0.6 + a, z + 0.2]], [0.3, 0.2, 0.08], 7);
      for (let i = 0; i < 11; i++) { const a = (i / 11) * TAU; b.tube([[Math.cos(a) * 1.5, -1.3 + Math.sin(a) * 1.5, half - 0.4], [Math.cos(a) * 2.6, -1.3 + Math.sin(a) * 2.3, half + 0.6], [Math.cos(a + 0.2) * 3.3, -1.5 + Math.sin(a + 0.2) * 2.9, half + 0.2]], [0.42, 0.24, 0.06], 6); }
      b.ink(C.moss, M.matte); for (let i = 0; i < 16; i++) { const s = i % 2 ? 1 : -1; b.ball(s * (1.75 + b.R() * 0.2), -0.24 - b.R() * 0.3, lerp(-len / 2, len / 2, i / 16), 0.42 + b.R() * 0.3, 0.4, 1); }
      b.pop(); put(b, 300);
    } else if (d.id === 'rope') {
      const n = 52;
      for (let i = 0; i < n; i++) { const q = (i + 0.5) / n, p = pt(q, 0), a = pt(q - 0.01, 0), e = pt(q + 0.01, 0); b.ink([C.plank, 0xa57f56, 0x8d6b48][(i * 7) % 3], M.wood); b.at(p[0], p[1] - 0.05, p[2], yaw, Math.atan2(e[1] - a[1], len * 0.02)); b.box(0, 0, 0, 3 + b.R() * 0.16, 0.09, len / n - 0.07, 0.015); b.pop(); }
      for (const s of [-1, 1]) {
        const rail: P3[] = [], low: P3[] = []; for (let i = 0; i <= 24; i++) { const q = i / 24; rail.push(pt(q, s * 1.62, 1.12 - 0.12 * Math.sin(q * Math.PI))); low.push(pt(q, s * 1.45, -0.12)); }
        b.ink(C.rope, M.matte).tube(rail, 0.05, 6); b.tube(low, 0.06, 6);
        for (let i = 1; i < 24; i++) b.tube([rail[i], [lerp(rail[i][0], low[i][0], 0.5), lerp(rail[i][1], low[i][1], 0.5), lerp(rail[i][2], low[i][2], 0.5)], low[i]], 0.022, 4);
        for (const e of [0, 1]) { const p = pt(e, s * 1.75); b.ink(C.timber, M.wood).beam([p[0], p[1] - 1, p[2]], [p[0], p[1] + 1.9, p[2]], 0.32, 0.32, 0.04); b.ink(C.rope, M.matte); for (const y of [1.02, 1.12, 1.22]) { b.at(p[0], p[1] + y, p[2]); b.lathe([[0.22, -0.04], [0.25, 0], [0.22, 0.04]], 8); b.pop(); } b.ink(s > 0 ? C.red : C.gold, M.cloth).cloth([p[0], p[1] + 1.85, p[2]], [p[0], p[1] + 1.45, p[2]], [p[0] + 0.02, p[1] + 1.5, p[2] - 0.9], [p[0] + 0.02, p[1] + 1.8, p[2] - 0.9], 2, 6, 0, 1); }
      }
      put(b, 300);
    } else {
      // Ancient stone bridge. Two bites are missing from its edges.
      const s0 = routeS(0, 74, 480);
      const cuts = [0, ...DARK_GAPS.flatMap((g) => [g.a, g.b]), 1];
      for (let i = 0; i < cuts.length - 1; i++) {
        const a = cuts[i], e = cuts[i + 1], gap = DARK_GAPS.find((g) => g.a === a), w = gap ? d.w - GAP_W : d.w, k = Math.max(1, Math.round(((e - a) * len) / 1.3));
        for (let j = 0; j < k; j++) { const q = lerp(a, e, (j + 0.5) / k), p = pt(q, gap ? (-gap.side * GAP_W) / 2 : 0); b.at(p[0], p[1], p[2], yaw); b.ink(j % 2 ? C.stoneD : 0x9c9684, M.stone).box(0, -0.22, 0, w, 0.44, ((e - a) * len) / k - 0.03, 0.05); b.pop(); }
        const m = pt((a + e) / 2, gap ? (-gap.side * GAP_W) / 2 : 0); b.at(m[0], m[1], m[2], yaw); b.relic(s0 + (a + e) * 0.5 * len - 2, i).box(0, -0.72, 0, w - 0.3, 0.56, (e - a) * len, 0.03); b.pop();
      }
      for (const q of [0.1, 0.5, 0.9]) { const p = pt(q, 0); b.at(p[0], CAVE_WATER - 5, p[2], yaw); b.ink(C.stoneD, M.stone).box(0, 7, 0, 2.5, 14.0, 1.5, 0.12, 0.92); b.relic(s0 + q * len, q * 5).box(0, 12.4, 0, 2.5, 2.2, 1.55, 0.04); b.pop(); }
      put(b, 260);
    }
  }

  // ================================================================ lifting frames and ladders
  LIFTS.forEach((L, i) => {
    const b = new Builder(), zt = -(L.inN - 1.2), Y = L.top;
    b.ink(C.timber, M.wood);
    for (const sx of [-2.6, 2.6]) {
      const x = L.e + sx, z = -L.n + 1.9;
      b.beam([x, L.bottom - 0.4, z], [x, L.bottom + 4, z], 0.36, 0.36, 0.05); b.ink(C.stoneD, M.stone).box(x, L.bottom + 0.1, z, 0.75, 0.46, 0.75, 0.07); b.ink(C.timber, M.wood);
      b.beam([x, L.bottom + 0.3, z + 1.3], [x, L.bottom + 2.7, z], 0.2);
      b.ink(C.iron, M.metal).box(x, L.bottom + 3.3, z, 0.42, 0.12, 0.42, 0.02); b.box(x, L.bottom + 1.0, z, 0.42, 0.1, 0.42, 0.02); b.ink(C.timber, M.wood);
      b.beam([x, Y - 0.5, zt], [x, Y + 4.8, zt], 0.38, 0.38, 0.05); b.ink(C.stoneD, M.stone).box(x, Y + 0.15, zt, 0.8, 0.5, 0.8, 0.07); b.ink(C.timber, M.wood);
      // Booms reach out over the edge.
      b.beam([x, Y + 4.7, zt + 1.6 - 3.4], [x, Y + 5.0, -L.n + 0.5], 0.3, 0.34, 0.04); b.beam([x, Y + 2.4, zt], [x, Y + 4.7, zt + 3.0], 0.2); b.beam([x, Y + 2.8, zt], [x, Y + 4.6, zt - 1.6], 0.18);
    }
    b.beam([L.e - 3.1, Y + 5.2, -L.n], [L.e + 3.1, Y + 5.2, -L.n], 0.34, 0.34, 0.05); b.beam([L.e - 3.2, Y + 4.95, zt], [L.e + 3.2, Y + 4.95, zt], 0.34, 0.34, 0.05); b.beam([L.e - 2.6, Y + 5.05, zt - 1.7], [L.e + 2.6, Y + 5.05, zt - 1.7], 0.26, 0.26, 0.04);
    b.ink(C.iron, M.metal); b.box(L.e, Y + 4.86, -L.n, 0.1, 0.4, 0.4, 0.03);
    for (const s of [-1, 1]) b.ink([C.red, C.teal, C.gold, C.cream][i * 2 + (s + 1) / 2], M.cloth).cloth([L.e + s * 2.9, Y + 5.3, -L.n], [L.e + s * 2.9, Y + 4.7, -L.n], [L.e + s * 2.9, Y + 4.8, -L.n + 1.5], [L.e + s * 2.9, Y + 5.2, -L.n + 1.5], 2, 6, 0, 1);
    // Ladder with rungs.
    const l = ladderOf(i); b.ink(C.pale, M.wood);
    for (const s of [-0.3, 0.3]) b.beam([l.x + s, l.y0 - 0.2, l.z + 0.05], [l.x + s, l.y1 + 1.1, l.z + 0.05], 0.09, 0.12);
    for (let y = l.y0 + 0.2; y < l.y1 + 0.9; y += 0.36) b.beam([l.x - 0.34, y, l.z + 0.05], [l.x + 0.34, y, l.z + 0.05], 0.06, 0.06, 0.01);
    for (let y = l.y0 + 2; y < l.y1; y += 4) b.ink(C.timber, M.wood).beam([l.x, y, l.z], [l.x, y, l.z - 1.4], 0.12);
    // A plank landing at the top of the ladder.
    b.ink(C.plank, M.wood); for (let k = 0; k < 5; k++) b.box(l.x - 0.1, Y - 0.02, l.z - 0.45 - k * 0.42, 1.5, 0.1, 0.38, 0.02);
    put(b, 420);
  });

  // ================================================================ cave: pillars, roots, stalactites
  {
    for (const p of P.pillars) {
      const b = new Builder(); b.R = rng((p.x * 13) & 1023); b.at(p.x, p.y, p.z, p.yaw);
      const h = p.s, s = p.v === 3 ? routeS(0, 152, -p.z) : routeS(p.x, p.y, -p.z);
      if (p.v === 3) {
        b.ink(C.stone, M.stone).box(0, 0.3, 0, 1.8, 0.7, 1.8, 0.1); b.relic(s + 4, 2).lathe([[0.72, 0.6], [0.62, 2.0], [0.60, 4.2], [0.70, 4.8]], 12); b.ink(C.stone, M.stone).lathe([[0.7, 4.75], [1.0, 5.0], [1.15, 5.5], [0.95, 5.55], [0.80, 5.3], [0.001, 5.25]], 12, false);
        for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; b.at(Math.cos(a) * 1.02, 5.4, Math.sin(a) * 1.02, -a); b.box(0.05, 0.25, 0, 0.16, 0.7, 0.34, 0.05, 0.5); b.pop(); }
        flame(p.x, p.y + 5.5, p.z, 0.8); out.lights.push({ x: p.x, y: p.y + 5.8, z: p.z, r: 13, c: [1.0, 0.62, 0.28], on: () => 1 });
      } else {
        b.ink(C.stoneD, M.stone).box(0, 0.18, 0, 2.1, 0.8, 2.1, 0.12);
        b.relic(s, p.v).lathe([[0.86, 0.5], [0.80, 1.2], [0.78, h * 0.55], [0.82, h * (p.v === 1 ? 0.86 : 0.93)]], 12);
        if (p.v === 1) { // broken off, with its head lying beside it
          b.ink(C.stoneD, M.stone).lathe([[0.82, h * 0.86], [0.70, h * 0.86 + 0.25], [0.3, h * 0.86 + 0.12], [0.001, h * 0.86 + 0.3]], 9, false); b.at(1.9, 0.62, 0.7, 0.6, 0, 1.45); b.relic(s, 0).lathe([[0.8, -0.8], [0.78, 0.7]], 12); b.ink(C.stoneD, M.stone).lathe([[0.001, -0.8], [0.8, -0.8]], 12, false); b.lathe([[0.78, 0.7], [0.001, 0.6]], 12, false); b.pop();
        } else { b.ink(C.stone, M.stone).lathe([[0.84, h * 0.92], [1.12, h * 0.95], [1.24, h * 0.98], [1.05, h], [0.001, h]], 12, false); for (let i = 0; i < 7; i++) { const a = (i / 7) * TAU; if (b.R() < 0.25) continue; b.at(Math.cos(a) * 1.05, h * 0.99, Math.sin(a) * 1.05, -a); b.box(0, 0.22, 0, 0.18, 0.55, 0.42, 0.05, 0.55); b.pop(); } }
      }
      b.pop(); put(b, p.v === 3 ? 500 : 130);
    }
    const st = (seed: number, d: number) => { const b = new Builder(), R = rng(seed); b.ink(0x8f8c82, M.stone); b.lathe([[0.02, -2.6 - R()], [0.12, -1.9], [0.26, -1.0], [0.46, -0.3], [0.8, 0.3]], d); b.at(0.5, 0.1, 0.2, 1, 0, 0, 0.55); b.lathe([[0.02, -2.6], [0.12, -1.9], [0.3, -0.8], [0.8, 0.3]], d); b.pop(); return b.geo(); };
    const items: any[] = [], R = rng(91);
    for (let z = -543; z < -450; z += 2.6) for (let x = -62; x < 76; x += 2.6) {
      const px = x + R() * 2, pz = z + R() * 2, c = t.ceiling(px, pz), r = R(), k = R(), yaw = R() * 6;
      if (!c || r > 0.30 + noise2(px / 9, pz / 9, 4) * 0.35 || hypot(px - SHAFT.e, pz + SHAFT.n) < 12) continue;
      if (c - G(px, pz) > 6.5) items.push({ x: px, y: c + 0.1, z: pz, yaw, s: 0.45 + k * k * 1.1, v: 0 });
    }
    const half = (v: number) => items.filter((_, i) => i % 2 === v);
    for (const v of [0, 1]) new Scatter(scene, half(v), mat, [{ geo: st(5 + v, 7), to: 30 }, { geo: st(5 + v, 4), to: 90, cast: false }], 2);
    // Hanging roots at the cave mouth.
    const b = new Builder(); b.ink(0x6d4c38, M.wood);
    for (let i = 0; i < 22; i++) {
      const lat = -5.4 + i * 0.5, q = beside(routeS(65, 80, 455) + 1.5 + b.R() * 1.8, lat), c = t.ceiling(q.x, q.z); if (!c) continue;
      const L = 1.2 + b.R() * (Math.abs(lat) > 2.4 ? 4.2 : 1.8), pts: P3[] = []; for (let j = 0; j <= 6; j++) { const k = j / 6; pts.push([q.x + Math.sin(k * 4 + i) * 0.18 * k, c + 0.5 - k * (L + 0.5), q.z + Math.cos(k * 3 + i * 2) * 0.18 * k]); }
      b.tube(pts, pts.map((_, j) => 0.10 * (1 - j / 6.6)), 5);
      if (i % 3 === 0) { b.ink(C.moss, M.cloth).cloth([q.x - 0.25, c + 0.2, q.z], [q.x + 0.25, c + 0.2, q.z], [q.x + 0.1, c - L * 0.7, q.z], [q.x - 0.1, c - L * 0.7, q.z], 1, 4, 0, 0.4); b.ink(0x6d4c38, M.wood); }
    }
    // Boulders frame the arch.
    b.ink(C.stone, M.stone); const sm = routeS(65, 80, 455);
    for (let i = 0; i < 17; i++) {
      const a = Math.PI * (i / 16), lat = -Math.cos(a) * 9.2, q = beside(sm - 0.9 + b.R() * 1.2, lat), c = t.ceiling(q.x, q.z) || G(q.x, q.z) + 7, top = Math.sin(a), g0 = G(q.x, q.z);
      const y = lerp(g0 + 0.5, Math.max(c, g0 + 6.5) + 1.7, Math.min(1, top * 1.35)), r = 1.7 + b.R() * 0.8;
      b.at(q.x, y, q.z, i * 1.7); b.m.multiply(new THREE.Matrix4().makeScale(r * 1.25, r, r)); b.add(cutRock(100 + i, 3, 8, [1, 1, 1], 0.36)); b.pop();
    }
    put(b, 260);
    void POOLS;
  }

  // ================================================================ camps
  P.camps.forEach((c, i) => {
    const b = new Builder(); b.R = rng(40 + i);
    const big = i === 3 ? 1.45 : 1;
    b.at(c.fx, c.fy, c.fz, 0, 0, 0, big);
    b.ink(C.stone, M.stone); for (let k = 0; k < 9; k++) { const a = (k / 9) * TAU; b.at(Math.cos(a) * 0.78, 0.08, Math.sin(a) * 0.78, a * 2); b.m.multiply(new THREE.Matrix4().makeScale(0.24, 0.18, 0.2)); b.add(cutRock(70 + k, 1, 7)); b.pop(); }
    b.ink(0x5b3f2e, M.wood); for (let k = 0; k < 5; k++) { const a = (k / 5) * TAU + 0.3; b.beam([Math.cos(a) * 0.62, 0.04, Math.sin(a) * 0.62], [-Math.cos(a) * 0.08, 0.62, -Math.sin(a) * 0.08], 0.12, 0.12, 0.02); }
    b.ink(0x3a2c26, M.matte).lathe([[0.6, 0.02], [0.3, 0.09], [0.001, 0.12]], 10); b.pop();
    out.fires.push(new THREE.Vector3(c.fx, c.fy, c.fz));
    // Workbench: thick top, vice, mallet and a rack of tools.
    b.at(c.bx, c.by, c.bz, c.byaw);
    b.ink(C.plank, M.wood).box(0, 0.86, 0, 1.9, 0.12, 0.86, 0.03); b.ink(C.timber, M.wood); for (const x of [-0.8, 0.8]) for (const z of [-0.3, 0.3]) b.beam([x, 0, z], [x * 0.96, 0.82, z], 0.14); b.box(0, 0.3, 0, 1.6, 0.07, 0.6, 0.02);
    for (const x of [-0.85, 0.85]) b.beam([x, 0.8, -0.38], [x, 1.9, -0.38], 0.09); b.box(0, 1.75, -0.38, 1.8, 0.10, 0.06, 0.02); b.box(0, 1.35, -0.38, 1.8, 0.08, 0.06, 0.02);
    b.ink(C.iron, M.metal).box(0.62, 1.02, 0.12, 0.2, 0.2, 0.3, 0.03); b.beam([0.62, 1.02, 0.36], [0.62, 1.02, 0.5], 0.06); for (const x of [-0.6, -0.35, -0.1, 0.2]) { b.ink(C.pale, M.wood).beam([x, 1.72, -0.32], [x, 1.42, -0.32], 0.045); b.ink(C.iron, M.metal).box(x, 1.36, -0.32, 0.15, 0.12, 0.05, 0.015); }
    b.ink(C.pale, M.wood).beam([-0.5, 0.97, 0.2], [-0.2, 0.97, 0.05], 0.05); b.ink(C.stoneD, M.wood).box(-0.55, 0.99, 0.22, 0.13, 0.13, 0.22, 0.02); b.ink(C.bronze, M.metal).ball(0.1, 0.98, 0.15, 0.07, 0.9, 1); b.ball(0.2, 0.96, 0.02, 0.05, 0.9, 1);
    b.pop();
    const s = c.s, side = i === 2 ? 1 : -1;
    const place = (ds: number, lat: number, turn = 0, f = () => {}) => { const q = beside(s + ds, lat); b.at(q.x, G(q.x, q.z), q.z, q.yaw + turn, 0, 0, 1, f); };
    if (i === 1) place(-5.5, side * 7.2, side * -Math.PI / 2, () => { // lean-to
      b.ink(C.timber, M.wood); for (const x of [-2.2, 0, 2.2]) { b.beam([x, -0.2, 1.4], [x, 2.5, 1.4], 0.2); b.beam([x, -0.2, -1.5], [x, 1.3, -1.5], 0.2); b.beam([x, 2.75, 1.9], [x, 1.05, -2.0], 0.16); }
      b.ink(C.thatch, M.wood); for (let k = 0; k < 6; k++) { const q = (k + 0.5) / 6; b.at(0, lerp(2.8, 1.15, q) + 0.1, lerp(1.95, -2.0, q), 0, -0.41); b.box(0, 0.02 * k, 0, 5.4 + (k % 2) * 0.14, 0.14, 0.84, 0.04); b.pop(); }
      b.ink(0x70503b, M.wood); for (let r = 0; r < 4; r++) for (let k = 0; k < 6 - r; k++) { b.at(-1.25 + k * 0.42 + r * 0.21, 0.2 + r * 0.35, -0.7, 0, Math.PI / 2); b.lathe([[0.2, -0.7], [0.2, 0.7]], 8); b.ink(0xc79f6c, M.wood).lathe([[0.2, 0.7], [0.001, 0.7]], 8, false); b.ink(0x70503b, M.wood); b.pop(); }
      b.ink(0x6b4b36, M.wood).lathe([[0.45, 0], [0.4, 0.5]], 10); b.ink(0xc79f6c, M.wood).lathe([[0.4, 0.5], [0.001, 0.5]], 10, false); b.ink(C.pale, M.wood).beam([0, 0.55, 0.05], [0.3, 1.15, 0.2], 0.05); b.ink(C.iron, M.metal).box(0.02, 0.56, 0.05, 0.3, 0.16, 0.05, 0.01);
    });
    if (i === 2) place(3.5, 7.6, -Math.PI / 2, () => { // small ruined shrine
      b.ink(C.stone, M.stone).box(0, 0.15, 0, 4.6, 0.5, 3.4, 0.1); b.box(0, 0.45, -0.2, 3.8, 0.3, 2.7, 0.08);
      for (const [x, z, h] of [[-1.5, 0.8, 2.6], [1.5, 0.8, 2.6], [-1.5, -1.1, 2.6], [1.5, -1.1, 1.2]]) { b.relic(s, x > 0 ? 1 : 0).lathe([[0.28, 0.55], [0.24, h * 0.5], [0.27, 0.5 + h]], 9); b.ink(C.stone, M.stone).box(x * 0, 0, 0, 0.01, 0.01, 0.01, 0); b.at(x, 0.5, z); b.relic(s, x > 0 ? 1 : 0).lathe([[0.30, 0.0], [0.25, h * 0.5], [0.29, h]], 9); b.ink(C.stone, M.stone).box(0, h + 0.08, 0, 0.72, 0.2, 0.72, 0.04); b.pop(); }
      b.ink(C.stone, M.stone).box(0, 3.45, 0.8, 4.3, 0.4, 0.72, 0.08); b.at(-1.5, 3.42, -0.2, 0, 0.0, 0.02); b.box(0, 0, 0, 0.6, 0.36, 2.9, 0.08); b.pop(); b.at(1.7, 0.75, -0.9, 0.6, 0.5, 0.2); b.box(0, 0, 0, 0.6, 0.36, 2.2, 0.08); b.pop();
      b.at(0, 0.62, -0.5); b.ink(C.stoneD, M.stone).box(0, 0.35, 0, 1.1, 0.7, 0.7, 0.07); b.ink(C.bronze, M.metal).lathe([[0.02, 1.15], [0.12, 1.12], [0.2, 0.95], [0.26, 0.72]].reverse() as [number, number][], 12); b.pop();
    });
    if (i === 3) for (const [ds, lat, r] of [[-3, -7.5, 1.6], [2, -8.4, 2.1], [7, -7.6, 1.5]]) place(ds, lat, lat, () => { b.m.multiply(new THREE.Matrix4().makeScale(r, r * 1.3, r)); b.ink(C.stoneD, M.stone).add(cutRock(80 + ds + 5, 3, 8, [1, 1, 1], 0.35)); });
    // A pole with cloth flags in the four colours marks every camp.
    place(-6.4, -side * 5.4, 0, () => { b.ink(C.timber, M.wood).beam([0, -0.3, 0], [0, 4.2, 0], 0.13); [C.red, C.teal, C.plum, C.gold].forEach((h, k) => b.ink(h, M.cloth).cloth([0, 4.1 - k * 0.5, 0], [0, 3.72 - k * 0.5, 0], [0.02, 3.78 - k * 0.5, -0.95], [0.02, 4.02 - k * 0.5, -0.95], 2, 5, 0, 1)); });
    put(b, 220);
  });

  // ================================================================ flags and chimes
  {
    for (const f of P.flags.filter((q) => q.v === 1)) { const b = new Builder(); b.at(f.x, f.y, f.z); b.ink(C.pale, M.wood).beam([0, -0.4, 0], [0, 4.4, 0], 0.11); b.ink(C.stoneD, M.stone).box(0, 0.1, 0, 0.5, 0.4, 0.5, 0.06); b.ink(C.red, M.cloth).cloth([0, 4.3, 0], [0, 3.6, 0], [0.03, 3.75, 1.9], [0.03, 4.15, 1.9], 3, 9, 0, 1.5); b.ink(C.cream, M.cloth).cloth([0, 3.5, 0], [0, 3.1, 0], [0.03, 3.15, 1.3], [0.03, 3.4, 1.3], 2, 7, 0, 1.2); b.pop(); put(b, 240); }
    const pf = P.flags.filter((q) => q.v === 0), b = new Builder();
    for (const f of pf) { b.ink(C.timber, M.wood).beam([f.x, f.y - 0.3, f.z], [f.x, f.y + 5, f.z], 0.16); b.ink(C.stoneD, M.stone).box(f.x, f.y + 0.1, f.z, 0.55, 0.4, 0.55, 0.06); b.ink(C.gold, M.metal).ball(f.x, f.y + 5.1, f.z, 0.13, 1.2, 1); }
    for (let i = 0; i < pf.length; i += 2) { const a = pf[i], e = pf[i + 1], pts: P3[] = []; for (let k = 0; k <= 16; k++) { const q = k / 16; pts.push([lerp(a.x, e.x, q), a.y + 4.8 - 1.0 * 4 * q * (1 - q), a.z]); } b.ink(C.rope, M.matte).tube(pts, 0.025, 4); for (let k = 0; k < 16; k++) { const p = pts[k], q = pts[k + 1]; b.ink([C.red, C.cream, C.teal, C.gold, C.plum][k % 5], M.cloth).cloth([p[0] + 0.05, p[1], p[2]], [q[0] - 0.05, q[1], q[2]], [q[0] - 0.05, q[1] - 0.62, q[2]], [p[0] + 0.05, p[1] - 0.62, p[2]], 2, 3, 0, 0.55); } }
    put(b, 300);
    for (const c of P.chimes) { const h = new Builder(), y = G(c.x, c.z); h.at(c.x, y, c.z); h.ink(C.timber, M.wood).beam([0, -0.5, 0], [0, 2.9, 0], 0.15); h.beam([0, 2.75, 0], [-Math.sign(c.x) * 1.1, 2.9, 0], 0.11); h.ink(C.bronze, M.metal); for (let k = 0; k < 4; k++) { h.at(-Math.sign(c.x) * (0.42 + k * 0.2), 2.05 - k * 0.12, 0); h.lathe([[0.035, 0], [0.035, 0.55 + k * 0.12]], 6); h.pop(); } h.pop(); put(h, 160); }
  }

  // ================================================================ steps, guardians and temple
  {
    const flights = [[725, 760, 114, 126], [772, 810, 126, 140], [822, 852, 140, 152]];
    for (const [n0, n1, h0, h1] of flights) {
      const b = new Builder(), k = Math.round((h1 - h0) / 0.32), run = (n1 - n0) / k;
      for (let i = 0; i < k; i++) { const y = h0 + ((i + 1) / k) * (h1 - h0), z = -(n0 + (i + 0.5) * run); for (const s of [-1, 1]) { b.ink(i % 3 ? C.stone : 0xa79e88, M.stone).box(s * 4.33, y - 0.36, z, 3.3, 0.62, run + 0.06, 0.03); } }
      // Kerbs along the ramp, a low wall outside.
      for (const s of [-1, 1]) for (let i = 0; i < 12; i++) { const q0 = i / 12, q1 = (i + 1) / 12, y = (q: number) => lerp(h0, h1, q), z = (q: number) => -lerp(n0, n1, q); b.ink(C.stoneD, M.stone).beam([s * 2.62, y(q0) + 0.02, z(q0)], [s * 2.62, y(q1) + 0.02, z(q1)], 0.26, 0.42, 0.05); b.ink(C.stone, M.stone).beam([s * 6.25, y(q0) + 0.35, z(q0)], [s * 6.25, y(q1) + 0.35, z(q1)], 0.55, 1.1, 0.08); }
      // Resting notches in the ramp.
      for (let q = 12; q < n1 - n0; q += 12) { const y = lerp(h0, h1, q / (n1 - n0)); b.at(0, y, -(n0 + q), 0, Math.atan2(h1 - h0, n1 - n0)); b.ink(0x77726a, M.stone).box(0, 0.005, 0, 4.4, 0.06, 0.34, 0.01); b.relic(routeS(0, y, n0 + q), 0).box(0, 0.012, -0.34, 4.4, 0.05, 0.10, 0.005); b.pop(); }
      for (const e of [n0, n1]) for (const s of [-1, 1]) { const y = e === n0 ? h0 : h1; b.ink(C.stone, M.stone).box(s * 6.25, y + 0.8, -e, 0.95, 2.1, 0.95, 0.1); b.box(s * 6.25, y + 1.95, -e, 1.15, 0.22, 1.15, 0.05); if (n0 > 725 || e === n1) { b.ink(0xffc46a, M.glow).box(s * 6.25, y + 2.3, -e, 0.36, 0.5, 0.36, 0.05); b.ink(C.iron, M.metal).box(s * 6.25, y + 2.62, -e, 0.62, 0.12, 0.62, 0.03, 0.4); out.lights.push({ x: s * 6.0, y: y + 2.4, z: -e, r: 9, c: [1.0, 0.62, 0.28], on: () => 1 }); } }
      put(b, 420);
    }
    // Two giant porters of stone hold up the lamps.
    for (const s of [-1, 1]) {
      const b = new Builder(), sw = routeS(0, 114, 725) - 4; b.at(s * 8.6, 113.6, -724, s * -0.30);
      b.ink(C.stoneD, M.stone).box(0, 0.5, 0, 3.6, 1.2, 3.2, 0.16); b.box(0, 1.3, 0, 3.0, 0.5, 2.7, 0.1);
      b.relic(sw, 1).lathe([[1.38, 1.5], [1.30, 2.4], [1.12, 3.8], [1.20, 4.9], [1.30, 5.4]], 14);
      b.ink(C.stone, M.stone).lathe([[1.32, 5.35], [1.42, 5.6], [1.0, 6.0], [0.45, 6.2], [0.001, 6.2]], 14);
      // Head: a smooth helmet with a flame-shaped rim and calm, closed eyes.
      b.at(0, 6.75, 0.1); b.ink(C.stone, M.stone).ball(0, 0, 0, 0.92, 0.95, 2); b.ink(C.stoneD, M.stone).lathe([[0.98, 0.12], [1.08, 0.28], [0.90, 0.72], [0.5, 1.06], [0.001, 1.14]], 14);
      for (let i = 0; i < 9; i++) { const a = -0.25 + (i / 8) * (Math.PI + 0.5); b.at(Math.cos(a) * 0.98, 0.5 + Math.sin(a) * 0.25, -Math.sin(a) * 0.62, 0, 0, a - Math.PI / 2); b.box(0, 0.16, 0, 0.42, 0.62 + (i % 2) * 0.22, 0.26, 0.07, 0.5); b.pop(); }
      b.ink(0x5f5b54, M.matte); for (const e of [-1, 1]) { b.at(e * 0.34, -0.05, 0.84, e * 0.36); b.box(0, 0, 0, 0.36, 0.07, 0.10, 0.02); b.pop(); } b.box(0, -0.42, 0.84, 0.34, 0.06, 0.08, 0.01); b.relic(sw, 0).box(0, 0.2, 0.92, 0.14, 0.3, 0.10, 0.02); b.pop();
      // Arms carry a bowl of light.
      for (const e of [-1, 1]) { b.ink(C.stone, M.stone).ball(e * 1.38, 5.2, 0.05, 0.62, 0.95, 2); b.tube([[e * 1.5, 5.1, 0.1], [e * 1.66, 4.1, 0.55], [e * 1.2, 3.55, 1.3], [e * 0.5, 3.7, 1.75]], [0.5, 0.42, 0.36, 0.30], 9); }
      b.at(0, 3.72, 1.85); b.relic(sw, 2).lathe([[0.001, 0], [0.45, 0.05], [0.82, 0.42], [0.92, 0.8], [0.78, 0.8], [0.6, 0.55], [0.001, 0.5]], 14, false); b.ink(0xffb552, M.glow).lathe([[0.72, 0.68], [0.001, 0.78]], 12); b.pop();
      b.pop(); put(b, 420);
      const lx = s * 8.6 + Math.sin(s * -0.30) * 1.85, lz = -724 + Math.cos(s * -0.30) * 1.85;
      flame(lx, 118.1, lz, 1.5); out.lights.push({ x: lx, y: 118.6, z: lz, r: 17, c: [1.0, 0.64, 0.28], on: () => 1 });
    }
    // Bell tower: four stone legs, an empty hook, and three flared roofs that can be seen from the foundry.
    const b = new Builder(), H = TOWER.h, sc = routeS(0, 152, 860) + 6;
    b.at(TOWER.e, H, -TOWER.n);
    for (const x of [-1, 1]) for (const z of [-1, 1]) {
      b.ink(C.stoneD, M.stone).box(x * 3.4, 0.35, z * 3.4, 2.1, 0.9, 2.1, 0.12); b.ink(C.stone, M.stone).box(x * 3.4, 7.2, z * 3.4, 1.5, 13.2, 1.5, 0.14, 0.94);
      b.relic(sc, 1).box(x * 3.4, 4.6, z * 3.4, 1.56, 5.4, 1.56, 0.04);
      b.ink(C.timber, M.wood).beam([x * 3.3, 10.6, z * 3.3], [x * 1.2, 13.4, z * 3.3], 0.42, 0.42, 0.05); b.beam([x * 3.3, 10.6, z * 3.3], [x * 3.3, 13.4, z * 1.2], 0.42, 0.42, 0.05);
    }
    for (const s of [-1, 1]) { b.ink(C.timber, M.wood).beam([-5.2, 13.7, s * 3.4], [5.2, 13.7, s * 3.4], 0.8, 0.8, 0.08); b.beam([s * 3.4, 13.9, -5.2], [s * 3.4, 13.9, 5.2], 0.8, 0.8, 0.08); }
    b.beam([-3.6, 13.75, 0], [3.6, 13.75, 0], 0.62, 0.7, 0.06); b.ink(C.iron, M.metal).box(0, 13.3, 0, 0.5, 0.35, 0.5, 0.05); b.tube([[0, 13.2, 0], [0, 12.9, 0], [0.2, 12.7, 0], [0.18, 12.48, 0], [0, 12.42, 0], [-0.16, 12.5, 0]], 0.07, 8);
    const roof = (y: number, w: number, rise: number, top: number) => {
      // Flared hip roof: each side is a curved sheet, corners sweep up like a pot's rim.
      const n = 8, rows = 6, hx = (v: number) => lerp(w / 2, top / 2, v), curve = (v: number) => Math.pow(v, 1.55) * rise;
      for (let side = 0; side < 4; side++) {
        const a = side * Math.PI / 2, c = Math.cos(a), s = Math.sin(a), base: number[][] = [];
        const at = (u: number, v: number, d = 0) => { const q = hx(v), lift = Math.pow(Math.abs(u), 3.2) * (1 - v) * w * 0.115; const X = u * q, Z = q; return new THREE.Vector3(X * c + Z * s, y + curve(v) + lift - d, -X * s + Z * c); };
        b.ink(C.tile, M.wood);
        for (let j = 0; j <= rows; j++) { base.push([]); for (let i = 0; i <= n; i++) { const u = (i / n) * 2 - 1, v = j / rows, p = at(u, v), du = at(Math.min(1, u + 0.05), v).sub(at(Math.max(-1, u - 0.05), v)), dv = at(u, Math.min(1, v + 0.05)).sub(at(u, Math.max(0, v - 0.05))); base[j].push(b.v(p, du.cross(dv).normalize(), v * 6, u * w)); } }
        for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) b.idx.push(base[j][i], base[j][i + 1], base[j + 1][i], base[j][i + 1], base[j + 1][i + 1], base[j + 1][i]);
        b.ink(C.red, M.wood); const e: P3[] = []; for (let i = 0; i <= n; i++) { const p = at((i / n) * 2 - 1, 0, 0.12); e.push([p.x, p.y, p.z]); } b.tube(e, 0.17 * (w / 14) + 0.06, 6);
        b.ink(C.dark, M.wood); for (let i = 0; i < n; i++) { const p0 = at((i / n) * 2 - 1, 0, 0.2), p1 = at(((i + 1) / n) * 2 - 1, 0, 0.2); b.face([p1, p0, new THREE.Vector3(p0.x * 0.4, y + 0.1, p0.z * 0.4), new THREE.Vector3(p1.x * 0.4, y + 0.1, p1.z * 0.4)]); }
        // Rim flames on the corners.
        b.ink(C.gold, M.metal); const k = at(1, 0); b.at(k.x, k.y, k.z, a + Math.PI / 4); b.box(0, 0.3 * w / 14, 0.1, 0.2, 1.0 * w / 14, 0.34, 0.04, 0.4); b.pop();
      }
    };
    // Five storeys, each a little narrower than the one below.
    let y = 14.4;
    for (let k = 0; k < 5; k++) {
      const w = 16.6 - k * 1.7, body = 8.6 - k * 0.95, tall = 5.2 - k * 0.25;
      roof(y, w, 3.2, body); y += 2.7;
      if (k === 4) break;
      b.ink(C.cream, M.matte).box(0, y + tall / 2, 0, body, tall, body, 0.1);
      b.ink(C.red, M.wood); for (const x of [-1, 1]) for (const z of [-1, 1]) b.beam([(x * body) / 2, y - 0.4, (z * body) / 2], [(x * body) / 2, y + tall + 0.6, (z * body) / 2], 0.5, 0.5, 0.06);
      const n = k < 2 ? 3 : 2, sp = body / (n + 0.6);
      for (let i = 0; i < 4; i++) { b.at(0, 0, 0, (i * Math.PI) / 2); b.ink(0xffd27a, M.glow); for (let j = 0; j < n; j++) b.box((j - (n - 1) / 2) * sp, y + tall * 0.5, body / 2, sp * 0.58, tall * 0.5, 0.14, 0.02); b.ink(C.dark, M.wood); for (const q of [0.24, 0.5, 0.76]) b.box(0, y + tall * q, body / 2 + 0.06, body * 0.97, 0.15, 0.1, 0.01); b.pop(); }
      y += tall;
    }
    y += 0.6; b.at(0, y, 0);
    b.ink(C.gold, M.metal).lathe([[1.6, -0.6], [1.2, 0.6], [0.55, 1.6], [0.9, 2.8], [0.42, 3.8], [0.7, 5.0], [0.32, 6.0], [0.5, 7.2], [0.2, 8.2], [0.12, 11.4]], 10); b.ink(0xfff0c0, M.glow).ball(0, 12.2, 0, 1.0, 1.15, 2);
    b.ink(C.gold, M.metal); b.at(0, 12.2, 0); b.tube(Array.from({ length: 25 }, (_, i) => [Math.cos((i / 24) * TAU) * 2.1, Math.sin((i / 24) * TAU) * 2.1, 0] as P3), 0.15, 6, true); b.pop(); b.pop();
    b.pop();
    // Clearer than plain distance would allow, so the goal can always be recognised.
    const far = b.mesh(paintMaterial({ frag: 'haze = 0.55;' })); far.matrixAutoUpdate = false; scene.add(far);
    out.lights.push({ x: 0, y: H + 9, z: -TOWER.n, r: 15, c: [1.0, 0.72, 0.40], on: () => 1 });
    // Low walls close the court.
    const w = new Builder(); w.ink(C.stone, M.stone);
    for (const s of [-1, 1]) for (let i = 0; i < 8; i++) { const z = -(862 + i * 5); w.box(s * 18.9, H + 0.5, z, 0.7, 1.3, 4.8, 0.1); w.box(s * 18.9, H + 1.24, z, 0.95, 0.2, 4.95, 0.05); }
    for (let i = 0; i < 8; i++) { const x = -17.5 + i * 5; if (Math.abs(x) > 3) { w.box(x, H + 0.5, -901.5, 4.8, 1.3, 0.7, 0.1); w.box(x, H + 1.24, -901.5, 4.95, 0.2, 0.95, 0.05); } if (Math.abs(x) > 8.2) w.box(x, H + 0.5, -859.5, 4.8, 1.3, 0.7, 0.1); }
    put(w, 420);
  }

  // ================================================================ odds and ends
  {
    // Half-buried cart of an earlier attempt.
    const q = beside(routeS(45, 106, 600) - 6, 6.2), b = new Builder(); b.at(q.x, G(q.x, q.z) - 0.15, q.z, 0.7, 0.32, 0.28);
    b.ink(0x6f6258, M.wood).box(0, 0.45, 0, 1.9, 0.16, 3.0, 0.03); for (const s of [-1, 1]) { b.box(s * 0.9, 0.62, 0, 0.12, 0.3, 3.1, 0.02); b.beam([s * 0.6, 0.5, -0.6], [s * 0.45, 2.2, -0.6], 0.14); } b.beam([-0.6, 2.15, -0.6], [0.6, 2.05, -0.6], 0.16);
    b.at(1.0, 0.45, 1.1, 0, 0, Math.PI / 2); b.lathe([[0.45, -0.06], [0.45, 0.06]], 14, false); b.lathe([[0.36, 0.06], [0.36, -0.06]], 14, false); b.pop(); for (let k = 0; k < 4; k++) { const a = k * Math.PI / 4; b.beam([1.0, 0.45 + Math.sin(a) * 0.4, 1.1 + Math.cos(a) * 0.4], [1.0, 0.45 - Math.sin(a) * 0.4, 1.1 - Math.cos(a) * 0.4], 0.07); }
    b.pop(); put(b, 160);
    // Shelter rocks lean over the path side like cresting waves and carry pale blue marks.
    for (const s of P.shelters) {
      const d = new Builder(), y = s.ry; d.at(s.rx, y, s.rz, Math.atan2(s.x - s.rx, s.z - s.rz));
      d.at(0, 1.2, -0.4); d.m.multiply(new THREE.Matrix4().makeScale(3.3, 2.9, 1.9)); d.ink(0x8b8f99, M.stone).add(cutRock(91, 4, 9, [1, 1, 1], 0.36)); d.pop();
      d.at(0, 3.3, 0.9, 0, 0.35); d.m.multiply(new THREE.Matrix4().makeScale(3.0, 0.85, 2.1)); d.add(cutRock(93, 4, 8, [1, 1, 1], 0.36)); d.pop();
      d.ink(C.blue, M.glow); d.at(0, 1.55, 1.42, 0, -0.12); for (const [x, yy, w] of [[0, 0.75, 0.32], [0, 0.45, 0.72], [0.05, 0.15, 0.42], [-0.03, -0.15, 0.72], [0, -0.45, 0.32]]) d.box(x, yy, 0.12, w, 0.15, 0.5, 0.05); d.pop();
      d.pop(); put(d, 260);
    }
  }
  void sampleAt; void uni; void toonMaterial;
  return out;
}

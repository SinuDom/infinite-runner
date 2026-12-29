/** Old boards, cranes, the poles with the swinging bell, and two mules. */
import * as THREE from 'three';
import { clamp01, damp, hypot, lerp, rng, smoothstep } from '../core/math.ts';
import { HOIST, rigAt, rigPoint } from '../sim/carry.ts';
import { PS, type GameEvent, type World } from '../sim/types.ts';
import { boardLat, PLACES, spot, type Place } from '../world/places.ts';
import { sampleAt } from '../world/route.ts';
import type { Phys } from '../sim/phys.ts';
import { Builder, M } from './builder.ts';
import { Rope, ropeMaterial, type CartModel } from './cartmodel.ts';
import { K, type Particles } from './fx.ts';
import { Mule } from './mule.ts';
import { C } from './structures.ts';
import { toonMaterial, type ToonMat } from './toon.ts';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
type P3 = [number, number, number];
/** Height of the poles above the ground on the shoulders, and set down. */
export const POLE = 1.44, LOW = 0.50;
const HOOK = 0.56;

/** What lies below the boards: mud, a crack in the floor, or a hole in the ramp. */
function pitMaterial() {
  return toonMaterial({
    name: 'pit', color: true, rim: 0.1, depth: false, cut: 'float ed = min(vUv.x, 1.0 - vUv.x) * 2.0; float en = min(vUv.y, 1.0 - vUv.y) * vColor.g * 60.0; if (min(ed * 2.6, en * 0.55) + (nz(vWp.xz * 0.075).r - 0.5) * 1.7 + (nz(vWp.xz * 0.33).g - 0.5) * 0.35 < 0.30) discard;',
    frag: `float e = min(min(vUv.x, 1.0 - vUv.x) * 5.2, min(vUv.y, 1.0 - vUv.y) * vColor.g * 33.0) + (nz(wp.xz * 0.075).r - 0.5) * 1.7 + (nz(wp.xz * 0.33).g - 0.5) * 0.35, deep = smoothstep(0.45, 1.3, e); vec4 q = nz(wp.xz * 0.16), q2 = nz(wp.xz * 0.05 + uTime * 0.004);
      if (vColor.r < 0.2) { albedo = mix(vec3(0.42, 0.33, 0.21), vec3(0.21, 0.18, 0.12), deep); albedo = mix(albedo, vec3(0.34, 0.41, 0.18), smoothstep(0.60, 0.64, q.g) * 0.7); n = normalize(vec3((q2.r - 0.5) * 0.35, 1.0, (q2.g - 0.5) * 0.35)); specS = 0.5; vec2 c = floor(wp.xz * 1.6), f = fract(wp.xz * 1.6) - 0.5; float h = fract(sin(dot(c, vec2(12.98, 78.2))) * 43758.5), t = fract(uTime * 0.35 + h), b = length(f) - t * 0.32; albedo = mix(albedo, vec3(0.55, 0.47, 0.33), (1.0 - smoothstep(0.015, 0.05, abs(b))) * step(0.72, h) * (1.0 - t) * deep); }
      else { albedo = mix(vec3(0.30, 0.31, 0.33), vec3(0.035, 0.045, 0.065), smoothstep(0.35, 0.62, e)); if (vColor.r < 0.5) emit = vec3(0.04, 0.26, 0.30) * smoothstep(0.8, 2.0, e) * (0.6 + 0.4 * sin(uTime * 0.8 + wp.x * 0.4)); edge = 0.3; rimS = 0.0; }`,
  });
}

interface Site { p: Place; bars: { d: number; g: THREE.Group; k: number }[]; cranes: { s: number; g: THREE.Group; tip: THREE.Vector3; yaw: number; at: THREE.Vector3 }[]; parts: THREE.Object3D[]; mid: { x: number; z: number } }

export class CarryView {
  group = new THREE.Group(); private bell: THREE.Object3D; private spare: THREE.Object3D; private legs: THREE.Group; private mules: Mule[]; private sites: Site[] = []; private rope: Rope; private strap: Rope; private strap2: Rope; private hang = V(); private roll = 0; private away = 0; private low = 0; private gy = -999; private lastS = 0; private clap = V(); private duck = 0; at = V(); swing = 0; pole = POLE;
  constructor(private sc: THREE.Scene, mat: ToonMat, private cart: CartModel) {
    const b = new Builder(); b.R = rng(31);
    // Two long poles, three cross pieces and an arch with the hook. The origin lies between the poles.
    for (const s of [-1, 1]) { b.ink(C.timber, M.wood); b.at(s * 0.60, 0, 0, 0, Math.PI / 2).lathe([[0.001, -2.52], [0.050, -2.50], [0.062, -1.2], [0.066, 0], [0.062, 1.2], [0.050, 2.50], [0.001, 2.52]], 9).pop(); b.ink(C.red, M.cloth); for (const z of [-1.75, 1.75]) b.at(s * 0.60, 0, z, 0, Math.PI / 2).lathe([[0.066, -0.26], [0.092, -0.22], [0.092, 0.22], [0.066, 0.26]], 9).pop(); b.ink(C.iron, M.metal); for (const z of [-2.46, 2.46]) b.at(s * 0.60, 0, z, 0, Math.PI / 2).lathe([[0.058, -0.05], [0.064, -0.05], [0.064, 0.05], [0.058, 0.05]], 9, false).pop(); }
    b.ink(C.dark, M.wood); for (const z of [-0.92, 0.92]) b.box(0, 0.045, z, 1.42, 0.10, 0.13, 0.02);
    for (const s of [-1, 1]) { b.ink(C.dark, M.wood); for (const z of [-0.92, 0.92]) b.beam([s * 0.60, 0.06, z], [s * 0.30, HOOK + 0.10, 0], 0.09, 0.11, 0.015); } b.ink(C.dark, M.wood).box(0, HOOK + 0.12, 0, 0.82, 0.15, 0.17, 0.03); b.ink(C.iron, M.metal); for (const x of [-0.31, 0.31]) b.box(x, HOOK + 0.12, 0, 0.08, 0.18, 0.20, 0.01); b.tube([[0, HOOK + 0.05, 0], [0, HOOK - 0.02, 0.04], [0, HOOK - 0.07, 0], [0, HOOK - 0.03, -0.05]], 0.024, 6);
    b.ink(C.rope, M.matte); for (const s of [-1, 1]) for (const z of [-0.92, 0.92]) for (let i = 0; i < 3; i++) b.at(s * 0.60, 0.02, z + (i - 1) * 0.05, 0, Math.PI / 2, 0).lathe([[0.075, -0.02], [0.095, 0], [0.075, 0.02]], 8).pop();
    this.group.add(b.mesh(mat)); const l = new Builder(); l.ink(C.timber, M.wood); for (const s of [-1, 1]) for (const z of [-1.18, 1.18]) l.beam([0.60 * s, 0, z], [0.70 * s, -LOW, z * 1.05], 0.075, 0.075, 0.012); l.ink(C.iron, M.metal); for (const s of [-1, 1]) for (const z of [-1.18, 1.18]) l.box(0.70 * s, -LOW + 0.02, z * 1.05, 0.10, 0.05, 0.10, 0.01); this.legs = new THREE.Group(); this.legs.add(l.mesh(mat)); this.group.add(this.legs);
    this.bell = cart.bell.clone(true); this.bell.position.set(0, 0, 0); this.spare = this.bell.children[1]; this.sc.add(this.bell); this.bell.visible = false; this.group.visible = false; sc.add(this.group);
    const rm = ropeMaterial(); this.rope = new Rope(sc, rm, 10, 0.030); this.strap = new Rope(sc, rm, 8, 0.026); this.strap2 = new Rope(sc, rm, 8, 0.026); this.mules = [new Mule(sc, 0), new Mule(sc, 1)];
  }
  /** Boards and everything around them need the finished ground, so this comes after the physics exists. */
  build(phys: Phys, mat: ToonMat) {
    const fl = (x: number, y: number, z: number) => { const f = phys.floor(x, y + 1.6, z, 4); return f > -900 ? f : y; }, pit = pitMaterial();
    PLACES.forEach((p, n) => {
      const mid = spot((p.a + p.b) / 2, 0), site: Site = { p, bars: [], cranes: [], parts: [], mid }, R = rng(50 + n), b = new Builder(); b.R = R;
      // The bad ground follows the real one.
      const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [], len = p.b - p.a + 1.6, ns = Math.round(len / 0.45), nl = 14; for (let i = 0; i <= ns; i++) { const s = p.a - 0.8 + (i / ns) * len, w = Math.min(sampleAt(s).w + 1.6, 9.5); for (let j = 0; j <= nl; j++) { const lat = (j / nl - 0.5) * w, q = spot(s, lat); pos.push(q.x, fl(q.x, q.y, q.z) + 0.035, q.z); nor.push(0, 1, 0); uv.push(j / nl, i / ns); col.push([0, 0.4, 0.8][n], len / 60, 0, 0); if (i && j) { const a = i * (nl + 1) + j, c = a - nl - 1; idx.push(c - 1, c, a - 1, c, a, a - 1); } } }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aColor', new THREE.Float32BufferAttribute(col, 4)); g.setIndex(idx); const pm = new THREE.Mesh(g, pit); this.sc.add(pm); site.parts.push(pm);
      // Boards, each a little crooked, some broken, on two long runners.
      const dir = (s: number) => { const q = spot(s, boardLat(p, s)); const d = boardLat(p, s + 0.3) - boardLat(p, s - 0.3); return { ...q, yaw: q.yaw - Math.atan2(d, 0.6) }; };
      for (let s = p.a - 0.3; s < p.b + 0.3; s += 0.40) { const q = dir(s), y = fl(q.x, q.y, q.z), bad = R() < 0.13; b.ink([C.timber, 0x8a6a49, 0x755a42, 0x96785a][(R() * 4) | 0], M.wood); const w = 2 * (p.half + 1.0) + (R() - 0.5) * 0.30 - (bad ? 0.75 : 0); b.at(q.x, y + 0.075, q.z, q.yaw + (R() - 0.5) * 0.09, Math.atan(q.slope), (R() - 0.5) * 0.035); b.box((bad ? (R() < 0.5 ? -1 : 1) * 0.35 : 0) + (R() - 0.5) * 0.1, 0, 0, w, 0.06, 0.30 + R() * 0.05, 0.014); if (R() < 0.5) { b.ink(C.iron, M.metal); for (const e of [-1, 1]) b.box(e * (w / 2 - 0.22), 0.034, 0, 0.05, 0.015, 0.05, 0.004); } b.pop(); }
      // Posts with a rope mark the edge.
      const E = p.half + 1.22; for (const sd of [-1, 1]) { const pts: P3[] = []; for (let s = p.a; s <= p.b + 0.1; s += 2.4) { const q = dir(s), x = q.x + Math.cos(q.yaw) * sd * E, z = q.z - Math.sin(q.yaw) * sd * E, y = fl(x, q.y, z); b.ink(C.timber, M.wood).beam([x, y - 0.3, z], [x + (R() - 0.5) * 0.12, y + 0.66, z + (R() - 0.5) * 0.12], 0.10, 0.10, 0.015); if (R() < 0.45) { b.ink(C.red, M.cloth); b.at(x, y + 0.5, z, q.yaw); b.box(0, 0, 0, 0.13, 0.10, 0.13, 0.02); b.pop(); } if (pts.length) { const a = pts[pts.length - 1]; pts.push([(a[0] + x) / 2, (a[1] + y + 0.58) / 2 - 0.13, (a[2] + z) / 2]); } pts.push([x, y + 0.58, z]); } b.ink(C.rope, M.matte).tube(pts, 0.022, 5); }
      // Rubble where the ramp broke away.
      if (n) for (let i = 0; i < 22; i++) { const s = lerp(p.a, p.b, R()), w = sampleAt(s).w / 2, sd = R() < 0.5 ? -1 : 1, lat = boardLat(p, s) + sd * lerp(E + 0.5, Math.max(E + 0.7, w - 0.3), R()); if (Math.abs(lat) > w) continue; const q = spot(s, lat), y = fl(q.x, q.y, q.z), k = 0.22 + R() * 0.42; b.ink(n === 2 ? C.stone : C.stoneD, M.stone); b.at(q.x, y + k * 0.2, q.z, R() * 6, R() * 0.5, R() * 0.5); b.box(0, 0, 0, k * 1.5, k, k * 1.1, k * 0.16); b.pop(); }
      // A sign for everybody who still believes the cart can pass.
      { const q = spot(p.s0 + 0.6, -Math.min(sampleAt(p.s0).w / 2 + 0.2, 3.4)), y = fl(q.x, q.y, q.z); b.at(q.x, y, q.z, q.yaw + 0.25); b.ink(C.timber, M.wood).beam([0, -0.4, 0], [0.04, 1.75, 0], 0.13, 0.13, 0.02); b.ink(0xc7a571, M.wood).box(0, 1.52, 0.10, 1.02, 0.74, 0.07, 0.02); b.ink(0x4a3a30, M.matte); b.box(0, 1.50, 0.145, 0.46, 0.07, 0.02, 0.004); for (const x of [-0.15, 0.15]) b.at(x, 1.42, 0.145, 0, Math.PI / 2).lathe([[0.045, -0.01], [0.085, -0.01], [0.085, 0.012], [0.045, 0.012]], 12, false).pop(); b.at(0, 1.61, 0.145, 0, Math.PI / 2).lathe([[0.001, 0.012], [0.11, 0.012], [0.11, -0.01]], 12, false).pop(); b.ink(0xc2412e, M.matte); b.at(0, 1.52, 0.165, 0, 0, 0.62); b.box(0, 0, 0, 1.0, 0.075, 0.02, 0.004); b.pop(); b.pop(); }
      // Low trunks on a hinge. A stone pulls them up again once the bell is through.
      for (const d of p.duck) { const w = Math.max(3.1, sampleAt(d).w / 2 + 0.5), q = spot(d, w), y0 = fl(spot(d, 0).x, q.y, spot(d, 0).z), g2 = new THREE.Group(), t = new Builder(); t.R = R; t.ink(0x6b5140, M.wood).at(0, 0, 0, 0, 0, Math.PI / 2).lathe([[0.001, -0.9], [0.24, -0.88], [0.22, 0], [0.20, w], [0.17, w * 2 - 0.4], [0.001, w * 2 - 0.35]], 11).pop(); t.ink(0x7f9a4a, M.cloth); for (let i = 0; i < 9; i++) { const x = -(0.4 + R() * (w * 2 - 1)); t.box(x, 0.19, (R() - 0.5) * 0.16, 0.35 + R() * 0.4, 0.07, 0.24, 0.03); } t.ink(0x91ab58, M.cloth); for (let i = 0; i < 11; i++) { const x = -(0.6 + R() * (w * 2 - 1.6)), l2 = 0.16 + R() * 0.22; t.tube([[x, -0.14, 0.05], [x + 0.03, -0.18 - l2 * 0.5, 0.06], [x, -0.20 - l2, 0.03]], [0.035, 0.025, 0.006], 4); } t.ink(C.rope, M.matte).tube([[0.72, -0.1, 0], [0.72, -0.42, 0]], 0.025, 5); t.ink(C.stoneD, M.stone).box(0.72, -0.68, 0, 0.55, 0.52, 0.50, 0.08); t.ink(n === 1 ? 0xffc45a : C.red, n === 1 ? M.glow : M.cloth); for (const x of [-w + 0.8, -w - 0.8]) t.at(x, 0, 0, 0, 0, Math.PI / 2).lathe([[0.225, -0.10], [0.235, -0.09], [0.235, 0.09], [0.225, 0.10]], 11, false).pop(); g2.add(t.mesh(mat)); g2.position.set(q.x, y0 + 1.92, q.z); g2.rotation.y = q.yaw; this.sc.add(g2); b.ink(C.timber, M.wood); b.at(q.x, fl(q.x, q.y, q.z), q.z, q.yaw); for (const z of [-0.32, 0.32]) b.beam([0.05, -0.4, z * 1.5], [0, y0 + 2.12 - fl(q.x, q.y, q.z), z], 0.15, 0.15, 0.02); b.pop(); site.parts.push(g2); site.bars.push({ d, g: g2, k: 0 }); }
      // Two cranes that lift the bell across.
      for (const [s, e] of [[p.s0 + 0.7, 0], [p.s1 - 2.0, 1]]) { const w = Math.min(sampleAt(s).w / 2 + 0.9, 4.2), q = spot(s, w), y = fl(q.x, q.y, q.z), a = new Builder(), f = b; f.at(q.x, y, q.z, q.yaw); f.ink(C.stoneD, M.stone).box(0, 0.12, 0, 1.1, 0.4, 1.1, 0.08); f.ink(C.timber, M.wood).beam([0, 0, 0], [0, 4.5, 0], 0.30, 0.30, 0.04); for (const [x, z] of [[0.95, 0], [0.2, 0.95], [0.2, -0.95]]) f.beam([x, 0.05, z], [0, 1.7, 0], 0.13, 0.13, 0.02); f.ink(C.iron, M.metal); for (const yy of [0.5, 2.9, 4.3]) f.box(0, yy, 0, 0.35, 0.09, 0.35, 0.01); f.pop(); const L = w + 0.1; a.ink(C.dark, M.wood).beam([0.7, 4.35, 0], [-L, 4.62, 0], 0.20, 0.22, 0.03); a.beam([-0.05, 3.1, 0], [-L * 0.62, 4.44, 0], 0.13, 0.14, 0.02); a.ink(C.iron, M.metal).box(-L + 0.05, 4.60, 0, 0.16, 0.30, 0.27, 0.02); a.ink(C.timber, M.wood).at(-L + 0.05, 4.42, 0, 0, Math.PI / 2).lathe([[0.001, -0.07], [0.15, -0.07], [0.11, 0], [0.15, 0.07], [0.001, 0.07]], 12, false).pop(); a.ink(C.stoneD, M.stone).box(0.78, 4.12, 0, 0.5, 0.46, 0.46, 0.06); a.ink(C.iron, M.metal).at(0, 1.25, 0.24, 0, Math.PI / 2).lathe([[0.001, -0.12], [0.17, -0.12], [0.17, 0.12], [0.001, 0.12]], 10, false).pop(); a.ink(C.rope, M.matte).tube([[0, 1.42, 0.24], [0, 4.30, 0.15], [-L * 0.5, 4.60, 0.12], [-L + 0.05, 4.58, 0.02]], 0.022, 5); const ag = new THREE.Group(); ag.add(a.mesh(mat)); ag.position.set(q.x, y, q.z); ag.rotation.y = q.yaw; this.sc.add(ag); site.parts.push(ag); site.cranes[e] = { s, g: ag, tip: V(-L + 0.05, 4.30, 0), yaw: q.yaw, at: V(q.x, y, q.z) }; }
      const m = b.mesh(mat); this.sc.add(m); site.parts.push(m); this.sites.push(site);
    });
  }
  private poleY = LOW;
  update(w: World, phys: Phys, dt: number, time: number, cam: THREE.Vector3, P: Particles) {
    const S = w.S, c = S.carry, r = w.rig, q = rigAt(r), on = c.step > 0, fl = (x: number, z: number, y: number) => { const f = phys.floor(x, y + 1.0, z, 2.4); return f > -900 ? f : y; };
    for (const st of this.sites) { const far = hypot(cam.x - st.mid.x, cam.z - st.mid.z), i = PLACES.indexOf(st.p); for (const o of st.parts) o.visible = far < 130; if (far > 130) continue; const mine = on && c.i === i, done = (c.done >> i & 1) === 1; for (const b of st.bars) { const open = done || (mine && r.s > b.d + 2.9) ? 1 : 0; b.k = lerp(b.k, open, damp(1.7, dt)); b.g.rotation.z = -b.k * 1.22 + Math.sin(time * 0.9 + b.d) * 0.006; } st.cranes.forEach((cr) => { cr.g.rotation.y = lerp(cr.g.rotation.y, cr.yaw - 1.75 + Math.sin(time * 0.4 + cr.s) * 0.03, damp(1.5, dt)); }); }
    this.bell.children.forEach((c, i) => { c.visible = this.cart.bell.children[i].visible; }); this.cart.bell.visible = !on; this.group.visible = this.bell.visible = on; this.rope.hide(); this.strap.hide(); this.strap2.hide(); if (!on) { this.mules.forEach((m) => m.show(false)); this.gy = -999; this.swing = 0; return; }
    const cg = this.cart.group.matrixWorld, onCart = V(0, 2.44, 0).applyMatrix4(cg), pitch = Math.atan(q.slope), hands = w.players.filter((p) => S.players[p.id]?.on && p.st === PS.Carry), steady = hands.length ? hands.filter((p) => p.b & 4).length / hands.length : 0;
    // The frame: on the shoulders, or standing on its legs.
    const g0 = fl(q.x, q.z, q.y); this.gy = this.gy < -900 ? g0 : lerp(this.gy, g0, damp(14, dt)); this.duck = lerp(this.duck, steady * r.h, damp(9, dt)); this.poleY = lerp(LOW + 0.02, POLE - this.duck * 0.42, smoothstep(0, 1, r.h)); this.pole = this.poleY; const bob = Math.abs(Math.sin(r.s * 4.4)) * 0.022 * r.h * clamp01(Math.abs(r.v));
    const g = this.group; g.position.set(q.x, this.gy + this.poleY + bob, q.z); g.rotation.set(pitch, q.yaw, -r.b * 0.07 * r.h, 'YXZ'); g.updateMatrixWorld(true); this.at.copy(g.position); this.swing = hypot(r.a, r.b);
    const hook = V(0, HOOK - 0.07 - 0.08, 0).applyMatrix4(g.matrixWorld), t = w.time - c.t, h = clamp01(t / HOIST), bell = this.bell; let mode = 0;
    if (c.step === 1 && t < HOIST || c.step === 2) { mode = 1; const k = smoothstep(0, 1, h), a = c.step === 2 ? hook : onCart, b = c.step === 2 ? onCart : hook; bell.position.lerpVectors(a, b, k); bell.position.y += Math.sin(k * Math.PI) * 1.0; bell.rotation.set(Math.sin(t * 5) * 0.10 * Math.sin(k * 3.14), q.yaw, Math.sin(t * 4.1) * 0.08, 'YXZ'); const cr = this.sites[c.i]?.cranes[c.step === 2 ? 1 : 0]; if (cr) { const a2 = Math.atan2(-(bell.position.z - cr.at.z) * -1, -(bell.position.x - cr.at.x)); cr.g.rotation.y = lerp(cr.g.rotation.y, a2, damp(9, dt)); cr.g.updateMatrixWorld(true); this.rope.set([cr.tip.clone().applyMatrix4(cr.g.matrixWorld), bell.position.clone().add(V(0, 0.08, 0))], 0); } }
    else if (c.fall) { // It rolls away on its side.
      mode = 2; const ds = r.s - this.lastS; this.roll += ds / 0.66; const e = clamp01((w.time - c.fall) / 0.25), top = V(0, 0.72, 0); bell.rotation.set(0, q.yaw + Math.PI / 2, 0, 'YXZ'); bell.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2 * e))); bell.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(V(Math.cos(q.yaw), 0, -Math.sin(q.yaw)), 0)); const ax = V(0, 1, 0).applyQuaternion(bell.quaternion); bell.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(ax, this.roll)); const hop = Math.abs(Math.sin((w.time - c.fall) * 7)) * 0.25 * Math.max(0, 1 - (w.time - c.fall) / 1.0); bell.position.set(q.x, this.gy + top.y + hop, q.z).addScaledVector(ax, 0.75); if (Math.random() < dt * 30) P.burst(K.Puff, { x: q.x, y: this.gy + 0.1, z: q.z }, 1, 1, 0.8, [0.15, 0.7], 0.7, 0xb9a88c, { a: 0.6 });
    } else { const want = hook; if (this.away > 0) bell.position.lerp(want, damp(12, dt)); else bell.position.copy(want); bell.rotation.set(r.a, q.yaw, r.b, 'YXZ'); }
    this.away = mode ? 0.4 : Math.max(0, this.away - dt); this.lastS = r.s; this.clap.x += (-this.clap.x * 40 - (r.a * 34)) * dt; this.spare.rotation.set(mode === 2 ? 0 : -r.a * 0.7, 0, mode === 2 ? 0 : -r.b * 0.7); bell.updateMatrixWorld(true);
    // One mule fills the empty end, the other one pulls the cart.
    const front = hands.some((p) => p.handle < 2), back = hands.some((p) => p.handle > 1), need = c.step === 1 && !c.fall && !(front && back), end = !front ? -1 : 1, mz = need ? end * 1.62 : 0; const m0 = this.mules[0];
    if (need) { const p = rigPoint(r, 0, hands.length ? mz : mz * 1.62); m0.show(true); const fy = fl(p.x, p.z, p.y); m0.update(p.x, fy, p.z, p.yaw, hands.length ? clamp01(1.0 - r.h) * 0.6 + this.duck * 0.95 : 0, fl, dt, time); } else m0.show(false);
    const a = w.cart, m1 = this.mules[1], f = V(0, 0, -3.95).applyMatrix4(cg); m1.show(hypot(f.x - cam.x, f.z - cam.z) > 2.3); m1.update(f.x, fl(f.x, f.z, a.y), f.z, Math.atan2(2 * (a.qx * a.qz + a.qw * a.qy), 1 - 2 * (a.qx * a.qx + a.qy * a.qy)), 0, fl, dt, time); const mg = m1.rig.group.matrixWorld; for (const [rp, sd] of [[this.strap, -1], [this.strap2, 1]] as [Rope, number][]) rp.set([V(sd * 0.30, 1.02, -0.30).applyMatrix4(mg), V(sd * 0.32, 0.92, 0.62).applyMatrix4(mg), V(sd * 0.62, 1.05, -2.56).applyMatrix4(cg)], 0.03);
  }
  startle() { for (const m of this.mules) m.startle = 1.2; }
  event(e: GameEvent, w: World, P: Particles) {
    const at = { x: e.x ?? w.cart.x, y: e.y ?? w.cart.y, z: e.z ?? w.cart.z };
    switch (e.k) {
      case 'belldrop': this.startle(); P.add(K.Ring, { x: at.x, y: at.y + 0.6, z: at.z }, [0, 0, 0], [0.8, 11], 1.0, 0xfff4da, { a: 0.6, drag: 0 }); P.burst(K.Puff, at, 18, 3, 1.6, [0.25, 1.2], 1, 0xc9bda5, { a: 0.75 }); P.burst(K.Spark, { ...at, y: at.y + 0.4 }, 16, 4, 3, [0.05, 0.01], 0.6, 0xffc060, { g: 9 }); break;
      case 'loaded': P.burst(K.Star, at, e.v ? 34 : 12, 2.6, 2.6, [0.16, 0.02], 1.2, [0xffd27a, 0xffeeb8], {}, 0.9); break;
      case 'slip': P.burst(K.Flake, at, 16, 2, 2.4, [0.10, 0.05], 0.8, 0x6b573a, { g: 9 }); P.burst(K.Leaf, at, 5, 2, 2.4, [0.16, 0.12], 0.9, 0x8a6a49, { g: 9 }); break;
      case 'quake': case 'twitch': this.startle(); break;
    }
  }
}

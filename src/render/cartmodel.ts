/** The cart, the bell and the four tools. */
import * as THREE from 'three';
import { clamp01, damp, lerp, TAU } from '../core/math.ts';
import { HOOKS, RING } from '../sim/cart.ts';
import { Up } from '../sim/types.ts';
import { Builder, M, paintMaterial } from './builder.ts';
import { C } from './structures.ts';
import { toonMaterial, type ToonMat } from './toon.ts';

type P3 = [number, number, number];
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Bell with its wave relief. Dents and burning cracks follow its condition. */
function bellMaterial(hp: { value: number }) {
  return paintMaterial({
    uniforms: { uHp: hp, uHit: { value: 0 }, uBlue: { value: 0 } }, fhead: 'uniform float uHp, uHit, uBlue;',
    frag: /* glsl */ `
      vec2 u = vUv; float band = smoothstep(0.62, 0.64, u.y) * (1.0 - smoothstep(1.10, 1.12, u.y));
      vec2 rl = relicLines(vec2(u.x * 0.92, u.y * 2.2 + 0.4), 1.0);
      float wv = abs(fract(u.x * 0.9 + 0.30 * sin(u.y * 9.0)) - 0.5), line = 1.0 - smoothstep(0.035, 0.05, wv);
      albedo *= 1.0 - 0.20 * rl.x * band * (1.0 - line); albedo = mix(albedo, vec3(0.98, 0.78, 0.42), line * band * 0.75);
      float hurt = 1.0 - uHp;
      // Dents turn patches of the surface away from the light.
      vec4 d = nz(u * 0.17 + 0.2); float dm = smoothstep(0.80 - hurt * 0.42, 0.84 - hurt * 0.42, d.r * 0.6 + d.g * 0.4) * smoothstep(0.02, 0.12, hurt);
      n = normalize(n + vec3(d.b - 0.5, (d.a - 0.5) * 1.6, d.r - 0.5) * 1.7 * dm); albedo *= 1.0 - 0.16 * dm;
      // Cracks open from the rim upwards.
      float reach = hurt * 2.3 - 0.42, c1 = abs(nz(vec2(u.x * 0.13, u.y * 0.045 + 0.13)).r - 0.5), c2 = abs(nz(vec2(u.x * 0.16 + 0.4, u.y * 0.11)).g - 0.5);
      float w = 0.006 + 0.016 * hurt, open = (1.0 - smoothstep(reach - 0.35, reach + 0.1, u.y + (nz(vec2(u.x * 0.08, 0.3)).b - 0.5) * 1.6));
      float ck = max(1.0 - smoothstep(w, w * 1.8, c1), (1.0 - smoothstep(w * 0.6, w * 1.2, c2)) * step(0.45, hurt)) * open * step(0.18, hurt);
      albedo *= 1.0 - ck * 0.8; emit += vec3(1.0, 0.46, 0.12) * ck * (1.25 + 0.25 * sin(uTime * 3.0 + u.x * 4.0));
      emit += vec3(1.0, 0.85, 0.5) * uHit * 0.35 + vec3(1.0, 0.82, 0.42) * uBlue * (0.15 + line * band);
      specS = 0.0; rimS = 0.55; { vec3 vv = normalize(uCam - wp), hh = normalize(uSunDir + vv); float sp = pow(max(dot(n, hh), 0.0), 140.0); albedo = mix(albedo, vec3(1.0, 0.95, 0.80), smoothstep(0.42, 0.5, sp) * 0.75 * (1.0 - uFocus.w)); }`,
  });
}

export class Rope {
  mesh: THREE.Mesh; private g = new THREE.BufferGeometry(); private n: number; private s = 5;
  constructor(scene: THREE.Object3D, mat: ToonMat, n = 22, private r = 0.028) {
    this.n = n; const S = this.s, c = (n + 1) * (S + 1), idx: number[] = [];
    this.g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(c * 3), 3)); this.g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(c * 3), 3)); this.g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(c * 2), 2));
    for (let i = 0; i < n; i++) for (let k = 0; k < S; k++) { const a = i * (S + 1) + k, b = a + S + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
    this.g.setIndex(idx); this.mesh = new THREE.Mesh(this.g, mat); this.mesh.frustumCulled = false; this.mesh.userData.cast = true; this.mesh.visible = false; scene.add(this.mesh);
  }
  hide() { this.mesh.visible = false; }
  /** Hang between points. sag in metres in the middle; more points make a path. */
  set(pts: THREE.Vector3[], sag = 0, floor?: (x: number, z: number) => number) {
    this.mesh.visible = true;
    const n = this.n, S = this.s, P: THREE.Vector3[] = [];
    let L = 0; const seg = pts.slice(1).map((p, i) => { const l = p.distanceTo(pts[i]); L += l; return l; });
    for (let i = 0; i <= n; i++) { let d = (i / n) * L, k = 0; while (k < seg.length - 1 && d > seg[k]) d -= seg[k++]; const t = seg[k] ? d / seg[k] : 0, p = pts[k].clone().lerp(pts[k + 1], Math.min(1, t)); p.y -= sag * 4 * t * (1 - t); if (floor) { const f = floor(p.x, p.z); if (f > -900 && p.y < f + 0.03) p.y = f + 0.03; } P.push(p); }
    const pos = this.g.attributes.position as THREE.BufferAttribute, nor = this.g.attributes.normal as THREE.BufferAttribute, uv = this.g.attributes.uv as THREE.BufferAttribute; let len = 0;
    for (let i = 0; i <= n; i++) {
      const d = P[Math.min(n, i + 1)].clone().sub(P[Math.max(0, i - 1)]).normalize(), x = (Math.abs(d.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0)); x.addScaledVector(d, -x.dot(d)).normalize(); const y = d.clone().cross(x);
      if (i) len += P[i].distanceTo(P[i - 1]);
      for (let k = 0; k <= S; k++) { const a = (k / S) * TAU, c = Math.cos(a), s = Math.sin(a), q = i * (S + 1) + k, nx = x.x * c + y.x * s, ny = x.y * c + y.y * s, nz = x.z * c + y.z * s; pos.setXYZ(q, P[i].x + nx * this.r, P[i].y + ny * this.r, P[i].z + nz * this.r); nor.setXYZ(q, nx, ny, nz); uv.setXY(q, k / S, len); }
    }
    pos.needsUpdate = nor.needsUpdate = uv.needsUpdate = true;
  }
}
export const ropeMaterial = () => toonMaterial({ name: 'rope', uniforms: { uTight: { value: 0 } }, fhead: 'uniform float uTight;', rim: 0.3, frag: 'albedo = mix(vec3(0.80, 0.69, 0.49), vec3(0.62, 0.50, 0.34), step(0.55, fract(vUv.y * 9.0 + vUv.x * 2.0))); albedo = mix(albedo, vec3(0.95, 0.55, 0.35), uTight * 0.4);' });

export function toolModels(mat: ToonMat) {
  const rope = (n: number) => { const b = new Builder(), pts: P3[] = []; b.ink(C.rope, M.matte); for (let i = 0; i <= n * 14; i++) { const a = (i / 14) * TAU, r = 0.21 + 0.03 * Math.sin(i * 1.7); pts.push([((i / 14) - n / 2) * 0.052, Math.cos(a) * r * 1.15 - 0.2, Math.sin(a) * r]); } b.tube(pts, 0.030, 5); b.ink(0xa88455, M.matte); for (const y of [-0.42, 0.03]) b.box(0, y, 0, n * 0.052 + 0.09, 0.09, 0.09, 0.03); b.ink(C.iron, M.metal).tube([[0, 0.05, 0], [0, 0.12, 0.04], [0, 0.16, 0], [0, 0.12, -0.05]], 0.016, 5); return b.mesh(mat); };
  const wedge = () => { const b = new Builder(); b.ink(0xa87443, M.wood); const w = 0.17, L = 0.24, h = 0.30, a = V(-w, 0, -L), c = V(w, 0, -L), d = V(w, 0, L), e = V(-w, 0, L), f = V(-w, h, L), g = V(w, h, L), a2 = V(-w, 0.03, -L), c2 = V(w, 0.03, -L); b.face([a2, f, g, c2]); b.face([e, d, g, f]); b.face([a, e, f, a2]); b.face([c, c2, g, d]); b.face([a, c, d, e]); b.face([a, a2, c2, c]); b.ink(C.iron, M.metal).box(0, h * 0.55, L + 0.005, 0.37, 0.06, 0.03, 0.01); b.ink(C.rope, M.matte).tube([[-0.10, 0.24, L], [-0.08, 0.36, L + 0.08], [0.08, 0.36, L + 0.08], [0.10, 0.24, L]], 0.018, 5); return b.mesh(mat); };
  const lantern = () => { const b = new Builder(); b.ink(C.iron, M.metal).box(0, -0.40, 0, 0.24, 0.05, 0.24, 0.015); b.box(0, -0.10, 0, 0.24, 0.05, 0.24, 0.015); b.box(0, -0.05, 0, 0.15, 0.07, 0.15, 0.02, 0.5); for (const x of [-1, 1]) for (const z of [-1, 1]) b.box(x * 0.10, -0.25, z * 0.10, 0.022, 0.28, 0.022, 0.004); b.tube(Array.from({ length: 13 }, (_, i) => [Math.cos((i / 12) * TAU) * 0.055, Math.sin((i / 12) * TAU) * 0.055 + 0.03, 0] as P3), 0.012, 5); b.ink(0xffc766, M.glow).box(0, -0.25, 0, 0.165, 0.25, 0.165, 0.03); b.ink(0xfff0b8, M.glow).box(0, -0.27, 0, 0.175, 0.12, 0.09, 0.03); return b.mesh(mat); };
  const pulley = (teeth: boolean) => { const b = new Builder(); b.at(0, -0.2, 0, 0, 0, Math.PI / 2); b.ink(0x9a6d42, M.wood).lathe([[0.001, -0.05], [0.17, -0.05], [0.13, 0], [0.17, 0.05], [0.001, 0.05]], 16, false); b.ink(C.iron, M.metal).lathe([[0.001, -0.10], [0.04, -0.10], [0.04, 0.10], [0.001, 0.10]], 8, false); if (teeth) { b.ink(C.gold, M.metal).lathe([[0.001, 0.07], [0.19, 0.07], [0.19, 0.10], [0.001, 0.10]], 16, false); for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; b.at(Math.cos(a) * 0.20, 0.085, Math.sin(a) * 0.20, -a + 0.3); b.box(0, 0, 0, 0.06, 0.03, 0.04, 0.005); b.pop(); } } b.pop(); b.ink(C.dark, M.wood); for (const s of [-1, 1]) b.box(s * 0.085, -0.17, 0, 0.035, 0.46, 0.13, 0.015); b.ink(C.iron, M.metal).box(0, 0.05, 0, 0.21, 0.05, 0.13, 0.01); b.tube([[0, 0.07, 0], [0, 0.13, 0.05], [0, 0.18, 0], [0, 0.13, -0.05], [0, 0.08, -0.03]], 0.018, 6); return b.mesh(mat); };
  return { rope: [rope(3.5), rope(6)], wedge: wedge(), lantern: lantern(), pulley: [pulley(false), pulley(true)] };
}

export class CartModel {
  group = new THREE.Group(); body = new THREE.Group(); wheels: THREE.Group[] = []; bell = new THREE.Group(); clapper: THREE.Mesh; handles: THREE.Mesh[] = []; edge: THREE.Mesh;
  loose = -1; clap = 0; private lk = 0;
  hp = { value: 1 }; bellMat: ToonMat; private ups: THREE.Object3D[][] = [[], [], [], [], [], []];
  roll = 0; sway = V(); private sv = V(); private last = V(); private lv = V(); private glow: ToonMat[] = [];
  constructor(scene: THREE.Object3D, mat: ToonMat) {
    scene.add(this.group); this.group.add(this.body);
    const b = new Builder();
    // Chassis: long beams, cross beams, axles.
    b.ink(C.dark, M.wood); for (const x of [-0.52, 0.52]) b.box(x, 0.74, 0, 0.17, 0.2, 3.1, 0.025); for (const z of [-1.45, -0.5, 0.5, 1.45]) b.box(0, 0.76, z, 1.5, 0.16, 0.16, 0.025); for (const z of [-1.08, 1.08]) { b.box(0, 0.47, z, 1.62, 0.15, 0.16, 0.03); b.box(-0.52, 0.60, z, 0.15, 0.2, 0.3, 0.03); b.box(0.52, 0.60, z, 0.15, 0.2, 0.3, 0.03); }
    // Deck boards, side rails with iron bands.
    for (let i = 0; i < 9; i++) { b.ink([C.timber, 0x876344, 0x73533a][(i * 5) % 3], M.wood); b.box(-0.80 + i * 0.2, 0.935, (b.R() - 0.5) * 0.04, 0.188, 0.09, 3.08 + b.R() * 0.06, 0.015); }
    b.ink(C.timber, M.wood); for (const x of [-0.95, 0.95]) b.box(x, 1.02, 0, 0.12, 0.17, 3.2, 0.03); for (const z of [-1.55, 1.55]) b.box(0, 1.02, z, 1.86, 0.17, 0.12, 0.03);
    b.ink(C.iron, M.metal); for (const x of [-0.95, 0.95]) for (const z of [-1.45, -0.55, 0.55, 1.45]) b.box(x, 1.02, z, 0.15, 0.20, 0.09, 0.012); for (const x of [-0.6, 0.6]) for (const z of [-1.55, 1.55]) b.box(x, 1.02, z, 0.09, 0.20, 0.15, 0.012);
    // Bell frame: two braced posts and a heavy yoke.
    for (const s of [-1, 1]) {
      b.ink(C.timber, M.wood).beam([s * 0.86, 0.9, 0], [s * 0.84, 2.46, 0], 0.19, 0.21, 0.03); for (const z of [-1, 1]) b.beam([s * 0.86, 1.05, z * 0.98], [s * 0.85, 2.08, z * 0.06], 0.13, 0.13, 0.02);
      b.ink(C.iron, M.metal).box(s * 0.85, 1.42, 0, 0.22, 0.08, 0.24, 0.012); b.box(s * 0.85, 2.28, 0, 0.22, 0.09, 0.24, 0.012); b.box(s * 0.86, 1.10, 0, 0.23, 0.18, 0.26, 0.015);
    }
    b.ink(C.dark, M.wood).box(0, 2.52, 0, 1.98, 0.22, 0.26, 0.04); b.ink(C.iron, M.metal); for (const x of [-0.86, -0.16, 0.16, 0.86]) b.box(x, 2.52, 0, 0.09, 0.25, 0.29, 0.012);
    // Drawbar in front, push bar behind.
    b.ink(C.timber, M.wood);
    for (const s of [-1, 1]) { b.beam([s * 0.52, 0.76, -1.40], [s * 0.93, 1.05, -2.56], 0.11, 0.13, 0.02); b.beam([s * 0.93, 1.02, 1.45], [s * 0.95, 1.05, 2.14], 0.11, 0.13, 0.02); b.beam([s * 0.52, 0.76, 1.5], [s * 0.92, 1.0, 1.98], 0.08, 0.1, 0.015); }
    b.at(0, 1.05, -2.56, 0, 0, Math.PI / 2).lathe([[0.001, -1.08], [0.045, -1.08], [0.05, 0], [0.045, 1.08], [0.001, 1.08]], 9).pop(); b.at(0, 1.05, 2.08, 0, 0, Math.PI / 2).lathe([[0.001, -1.08], [0.045, -1.08], [0.05, 0], [0.045, 1.08], [0.001, 1.08]], 9).pop();
    b.ink(C.iron, M.metal); for (const z of [-2.56, 2.08]) for (const x of [-0.94, 0.94, -1.05, 1.05]) { b.at(x, 1.05, z, 0, 0, Math.PI / 2); b.lathe([[0.064, -0.03], [0.064, 0.03]], 9, false); b.pop(); }
    // Ring for the rope, hooks for the tools, lantern bracket.
    b.box(0, 0.76, -1.58, 0.16, 0.14, 0.1, 0.02); b.tube(Array.from({ length: 17 }, (_, i) => [Math.cos((i / 16) * TAU) * 0.10 + RING.x, Math.sin((i / 16) * TAU) * 0.10 + RING.y, RING.z] as P3), 0.022, 6);
    for (const h of [HOOKS[0], HOOKS[1], HOOKS[3]]) { const s = Math.sign(h.x); b.tube([[s * 0.98, h.y + 0.08, h.z], [s * 1.08, h.y + 0.10, h.z], [s * 1.16, h.y + 0.05, h.z], [s * 1.18, h.y + 0.13, h.z]], 0.02, 6); }
    b.tube([[0.62, 1.05, -1.6], [0.62, 1.40, -1.62], [0.62, 1.46, -1.68], [0.62, 1.40, -1.74]], 0.022, 6);
    // Travel things tied to the deck.
    b.ink(0xb9a27a, M.cloth); b.at(0, 1.10, 1.22, 0, 0, Math.PI / 2); b.ink(0xc9b48a, M.matte).lathe([[0.001, -0.62], [0.13, -0.62], [0.15, -0.5], [0.15, 0.5], [0.13, 0.62], [0.001, 0.62]], 10); b.pop(); b.ink(C.red, M.matte); for (const x of [-0.34, 0.34]) { b.at(x, 1.10, 1.22, 0, 0, Math.PI / 2); b.lathe([[0.158, -0.045], [0.158, 0.045]], 10, false); b.pop(); }
    b.ink(0x8d6b48, M.wood).box(-0.55, 1.15, -1.18, 0.46, 0.34, 0.42, 0.03); b.ink(C.iron, M.metal).box(-0.55, 1.18, -1.18, 0.48, 0.05, 0.44, 0.01);
    this.body.add(b.mesh(mat));
    // Wheels.
    for (const [x, z] of [[-0.86, -1.08], [0.86, -1.08], [-0.86, 1.08], [0.86, 1.08]]) {
      const w = new Builder(), g = new THREE.Group(); w.at(0, 0, 0, 0, 0, Math.PI / 2);
      w.ink(C.timber, M.wood).lathe([[0.33, -0.055], [0.425, -0.055], [0.425, 0.055], [0.33, 0.055], [0.33, -0.055]], 20, false); w.ink(C.iron, M.metal).lathe([[0.42, -0.06], [0.45, -0.06], [0.45, 0.06], [0.42, 0.06]], 20, false);
      w.ink(C.dark, M.wood).lathe([[0.001, -0.11], [0.09, -0.11], [0.11, 0], [0.09, 0.11], [0.001, 0.11]], 10); w.ink(C.iron, M.metal).lathe([[0.001, -0.14], [0.05, -0.14], [0.05, 0.14], [0.001, 0.14]], 8, false); w.ink(0x8c6847, M.wood); for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU; w.beam([Math.cos(a) * 0.07, 0, Math.sin(a) * 0.07], [Math.cos(a) * 0.35, 0, Math.sin(a) * 0.35], 0.06, 0.07, 0.01); } w.pop();
      g.add(w.mesh(mat)); const st = new Builder(); st.at(0, 0, 0, 0, 0, Math.PI / 2); st.ink(0x8b929b, M.metal).lathe([[0.445, -0.085], [0.468, -0.085], [0.468, 0.085], [0.445, 0.085]], 20, false); for (let k = 0; k < 16; k++) { const a = (k / 16) * TAU; st.at(Math.cos(a) * 0.475, (k % 2 ? 1 : -1) * 0.04, Math.sin(a) * 0.475, -a); st.box(0, 0, 0, 0.035, 0.05, 0.05, 0.008); st.pop(); } st.pop(); const sm = st.mesh(mat); g.add(sm); this.ups[Up.Rims].push(sm);
      g.position.set(x, 0.45, z); this.wheels.push(g); this.body.add(g);
    }
    // Bell, hanging from its yoke.
    this.bellMat = bellMaterial(this.hp);
    const e = new Builder(); e.ink(0xc98a3a, M.metal).lathe([[0.60, -1.38], [0.70, -1.38], [0.715, -1.32], [0.665, -1.20], [0.60, -1.02], [0.555, -0.80], [0.535, -0.55], [0.515, -0.36], [0.45, -0.19], [0.31, -0.09], [0.001, -0.05]], 32);
    e.ink(0xb5752e, M.metal).lathe([[0.60, -1.38], [0.52, -1.0], [0.47, -0.5], [0.001, -0.2]], 24); for (const [y, r] of [[-1.24, 0.688], [-0.86, 0.572], [-0.34, 0.518]]) e.ink(0xe0a950, M.metal).lathe([[r - 0.01, y - 0.028], [r + 0.022, y - 0.012], [r + 0.022, y + 0.012], [r - 0.012, y + 0.028]], 32);
    e.ink(0xc98a3a, M.metal); for (const a of [0, Math.PI / 2]) { e.at(0, 0, 0, a); e.tube([[-0.13, -0.09, 0], [-0.12, 0.03, 0], [0, 0.09, 0], [0.12, 0.03, 0], [0.13, -0.09, 0]], 0.038, 7); e.pop(); }
    this.bell.add(e.mesh(this.bellMat)); const cl = new Builder(); cl.ink(0x55504c, M.metal).tube([[0, -0.15, 0], [0, -1.18, 0]], 0.03, 6); cl.ball(0, -1.28, 0, 0.12); this.clapper = cl.mesh(mat); this.bell.add(this.clapper); this.bell.position.set(0, 2.44, 0); this.body.add(this.bell);
    const wool = new Builder(); wool.ink(0xf3ead6, M.matte); for (let k = 0; k < 5; k++) for (let i = 0; i < 20; i++) { const a = (i / 20) * TAU + k * 0.157, r = 0.615 - k * 0.012; wool.ball(Math.cos(a) * r, -1.02 + k * 0.118, Math.sin(a) * r, 0.118 + wool.R() * 0.02, 0.8, 1); } wool.ink(C.red, M.matte); for (const y of [-0.88, -0.68]) wool.lathe([[0.745, y - 0.022], [0.755, y], [0.745, y + 0.022]], 24); const wm = wool.mesh(mat); this.bell.add(wm); this.ups[Up.Wool].push(wm);
    // Hand brake lever and springs.
    const br = new Builder(); br.ink(C.iron, M.metal).box(1.03, 0.95, 1.36, 0.06, 0.3, 0.2, 0.015); br.beam([1.05, 0.9, 1.36], [1.10, 1.62, 1.62], 0.05, 0.07, 0.01); br.ink(C.red, M.matte).ball(1.105, 1.66, 1.635, 0.065); br.ink(C.dark, M.wood).box(0.93, 0.55, 0.60, 0.13, 0.3, 0.08, 0.02); br.box(-0.93, 0.55, 0.60, 0.13, 0.3, 0.08, 0.02); br.ink(C.iron, M.metal).beam([-0.9, 0.62, 0.62], [0.9, 0.62, 0.62], 0.05); const bm = br.mesh(mat); this.body.add(bm); this.ups[Up.Brake].push(bm);
    const sp = new Builder(); for (const x of [-0.70, 0.70]) for (const z of [-1.08, 1.08]) for (let k = 0; k < 4; k++) { const l = 0.52 - k * 0.11, pts: P3[] = []; for (let i = 0; i <= 8; i++) { const t = i / 4 - 1; pts.push([x, 0.50 + k * 0.035 + t * t * 0.16 * (l / 0.52) ** 2, z + t * l]); } sp.ink(k % 2 ? 0x6b737c : 0x8b939d, M.metal).tube(pts, 0.022, 4); } const spm = sp.mesh(mat); this.body.add(spm); this.ups[Up.Springs].push(spm);
    // Leather grips glow softly while free.
    for (const [x, z] of [[-0.55, -2.56], [0.55, -2.56], [-0.55, 2.08], [0.55, 2.08]]) {
      const m = toonMaterial({ name: 'grip', uniforms: { uOn: { value: 0 }, uCol: { value: V(1, 0.85, 0.5) } }, fhead: 'uniform float uOn; uniform vec3 uCol;', frag: 'albedo = vec3(0.47, 0.30, 0.20) * (0.9 + 0.2 * step(0.5, fract(vUv.y * 11.0))); emit = uCol * uOn * (0.55 + 0.25 * sin(uTime * 3.2)); rimS = 0.5;' }); const g = new Builder(); g.at(0, 0, 0, 0, 0, Math.PI / 2); g.lathe([[0.05, -0.25], [0.068, -0.23], [0.068, 0.23], [0.05, 0.25]], 10); g.pop(); const h = g.mesh(m); h.position.set(x, 1.05, z); this.handles.push(h); this.glow.push(m); this.body.add(h);
    }
    const ed = new Builder(); ed.ink(0xffc46a, M.glow); for (const x of [-1.02, 1.02]) ed.box(x, 1.02, 0, 0.035, 0.10, 3.2, 0.01); for (const z of [-1.62, 1.62]) ed.box(0, 1.02, z, 2.0, 0.10, 0.035, 0.01); this.edge = ed.mesh(mat, false); this.edge.visible = false; this.body.add(this.edge);
  }
  setGlow(i: number, on: number, col?: THREE.Vector3) { const u = this.glow[i].uniforms as any; u.uOn.value = lerp(u.uOn.value, on, 0.12); if (col) u.uCol.value.copy(col); }
  hit(v: number, dx: number, dz: number) { this.sv.x += dz * v * 0.5; this.sv.z -= dx * v * 0.5; (this.bellMat.uniforms as any).uHit.value = Math.min(1, v * 0.3); }
  update(c: { x: number; y: number; z: number; qx: number; qy: number; qz: number; qw: number; vx: number; vy: number; vz: number; speed: number; steer: number }, up: number, bell: number, dt: number, time: number) {
    const g = this.group; g.position.set(c.x, c.y, c.z); g.quaternion.set(c.qx, c.qy, c.qz, c.qw);
    this.roll -= (c.speed / 0.45) * dt; this.wheels.forEach((w, i) => { w.rotation.set(this.roll, (i < 2 ? -c.steer * 0.22 : 0) + (i === this.loose ? Math.sin(this.roll * 0.5) * 0.10 : 0), i === this.loose ? (i % 2 ? -1 : 1) * 0.10 + Math.sin(this.roll) * 0.20 : 0, 'YXZ'); w.position.x = (i % 2 ? 0.86 : -0.86) + (i === this.loose ? (i % 2 ? 0.09 : -0.09) : 0); }); this.lk = lerp(this.lk, this.loose >= 0 ? 1 : 0, damp(6, dt)); this.body.rotation.z = this.lk * ((this.loose % 2 ? -1 : 1) * 0.022 + Math.sin(this.roll) * 0.03 * Math.min(1, Math.abs(c.speed)));
    this.ups.forEach((o, i) => o.forEach((m) => { m.visible = (up >> i & 1) === 1; }));
    this.hp.value = lerp(this.hp.value, clamp01(bell / 100), damp(3, dt));
    // The bell sways a little when the cart speeds up, brakes or bumps.
    const inv = g.quaternion.clone().invert(), v = V(c.vx, c.vy, c.vz).applyQuaternion(inv), a = v.clone().sub(this.lv).divideScalar(Math.max(dt, 1 / 120)).clampLength(0, 14); this.lv.copy(v);
    this.sv.x += (a.z * 0.10 - this.sway.x * 46 - this.sv.x * 1.6) * dt; this.sv.z += (-a.x * 0.10 - this.sway.z * 46 - this.sv.z * 1.6) * dt; this.sway.addScaledVector(this.sv, dt).clampLength(0, 0.16);
    this.bell.rotation.set(this.sway.x, 0, this.sway.z); this.clapper.rotation.set(-this.sway.x * 2.2, 0, -this.sway.z * 2.2 + Math.sin(time * 5.0) * 0.42 * this.clap);
    const u = this.bellMat.uniforms as any; u.uHit.value *= Math.exp(-5 * dt); void time;
    g.updateMatrixWorld(true);
  }
}

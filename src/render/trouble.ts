/** What the trouble on the road looks like: the storm behind the team, lightning, rolling boulders and the thief. */
import * as THREE from 'three';
import { clamp, clamp01, damp, hypot, lerp, noise2, rng, smoothstep, TAU } from '../core/math.ts';
import { GALE, galeAt, rollAt, thiefAt } from '../sim/trouble.ts';
import type { World } from '../sim/types.ts';
import { along, sampleAt } from '../world/route.ts';
import type { Terrain } from '../world/terrain.ts';
import { Builder, M } from './builder.ts';
import { uni } from './env.ts';
import { K, type Particles } from './fx.ts';
import { cutRock, rockMat } from './rocks.ts';
import { toonMaterial, type ToonMat } from './toon.ts';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Cloud: many round swellings melted into one soft body. */
function billow() {
  const g = new THREE.IcosahedronGeometry(1, 7), p = g.attributes.position, nn = g.attributes.normal, r = rng(5), v = V(), B: [THREE.Vector3, number][] = []; for (let i = 0; i < 15; i++) { const a = r() * TAU, y = r() * 1.7 - 0.75, q = Math.sqrt(Math.max(0, 1 - y * y)); B.push([V(Math.cos(a) * q, y, Math.sin(a) * q).multiplyScalar(0.62), 0.36 + r() * 0.26]); }
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); let R = 0.70, c: [THREE.Vector3, number] = null; for (const b of B) { const d = v.dot(b[0]), h = b[1] * b[1] - (b[0].lengthSq() - d * d); if (h > 0 && d + Math.sqrt(h) > R) { R = d + Math.sqrt(h); c = b; } } const q = v.clone().multiplyScalar(R), n = c ? q.clone().sub(c[0]).normalize().lerp(v, 0.25).normalize() : v; p.setXYZ(i, q.x, Math.max(q.y, -0.7), q.z); nn.setXYZ(i, n.x, n.y, n.z); }
  return g;
}
/** A bank of dark cloud that rolls up the path. */
export class Storm {
  mesh: THREE.InstancedMesh; s = -999; near = 0; inside = 0; flash = 0; private R: number[][] = []; private next = 2; private bolts: { m: THREE.Mesh; t: number }[] = []; private u = { uFlash: { value: 0 } }; static N = 190;
  onThunder: (d: number) => void = () => {};
  constructor(scene: THREE.Object3D, private t: Terrain) {
    const r = rng(1234); for (let i = 0; i < Storm.N; i++) { const h = r() ** 1.5; this.R.push([r() ** 1.3 * 62, (r() - 0.5) * 84, h * 33, 4.4 + r() * 5 + h * 3, r() * TAU, r()]); }
    const m = toonMaterial({ name: 'storm', rim: 0.12, edge: 0.34, depth: false, uniforms: this.u, fhead: 'uniform float uFlash;', vworld: 'w += vec3(sin(uTime * 0.7 + vSeed * 40.0), 0.6 * sin(uTime * 0.9 + vSeed * 23.0), cos(uTime * 0.6 + vSeed * 31.0)) * 0.8;', frag: 'float q = nz(wp.xz * 0.022 + vSeed + uTime * 0.02).g; n = normalize(n + (vec3(q, nz(wp.xy * 0.03 - uTime * 0.015).r, nz(wp.yz * 0.025).b) - 0.5) * 0.45); float up = clamp(n.y * 0.5 + 0.5, 0.0, 1.0); albedo = mix(vec3(0.30, 0.30, 0.44), vec3(0.42, 0.42, 0.56), smoothstep(0.52, 0.56, up + (q - 0.5) * 0.2)); tintMul = vec3(1.15); emit = vec3(0.55, 0.60, 0.95) * uFlash * smoothstep(0.35, 0.75, nz(wp.xy * 0.012 + vSeed).r); haze = 0.55;' });
    this.mesh = new THREE.InstancedMesh(billow(), m, Storm.N); this.mesh.frustumCulled = false; this.mesh.visible = false; scene.add(this.mesh);
    // Lightning: a jagged ribbon that always faces the camera.
    for (let k = 0; k < 4; k++) { const pos: number[] = [], side: number[] = [], idx: number[] = [], q = rng(k + 9); let x = 0, z = 0; const n = 15; for (let i = 0; i <= n; i++) { const y = (i / n) * 46; if (i) { x += (q() - 0.5) * 4.6; z += (q() - 0.5) * 4.6; } for (const s of [-1, 1]) { pos.push(x, y, z); side.push(s * (0.10 + 0.24 * (i / n))); } if (i) { const a = i * 2; idx.push(a - 2, a - 1, a, a, a - 1, a + 1); } } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aS', new THREE.Float32BufferAttribute(side, 1)); g.setIndex(idx);
      const bm = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, side: THREE.DoubleSide, transparent: true, depthWrite: false, uniforms: { uK: { value: 0 } }, vertexShader: 'in float aS; void main() { vec4 v = modelViewMatrix * vec4(position, 1.0); v.x += aS * 1.8; gl_Position = projectionMatrix * v; }', fragmentShader: 'uniform float uK; layout(location = 0) out vec4 o; void main() { o = vec4(1.0, 0.98, 1.0, uK); }' });
      const b = new THREE.Mesh(g, bm); b.visible = false; b.frustumCulled = false; b.renderOrder = 22; scene.add(b); this.bolts.push({ m: b, t: 0 }); }
  }
  bolt(x: number, y: number, z: number, near = true) { const b = this.bolts.reduce((a, c) => (c.t < a.t ? c : a)); b.m.position.set(x, y, z); b.m.rotation.y = Math.random() * 6; b.t = 0.34; b.m.visible = true; this.flash = near ? 1 : 0.7; }
  update(w: World, dt: number, time: number, cam: THREE.Vector3, cartS: number, P: Particles) {
    const S = w.S; for (const b of this.bolts) if (b.t > 0) { b.t -= dt; (b.m.material as THREE.ShaderMaterial).uniforms.uK.value = b.t > 0.22 ? 1 : b.t > 0.17 ? 0.15 : clamp01(b.t / 0.17); if (b.t <= 0) b.m.visible = false; }
    this.flash *= Math.exp(-6 * dt); this.u.uFlash.value = this.flash;
    const on = S.storm > -900 && S.gate > 0 && S.end.step < 3 && S.phase !== 'lobby'; if (!on) { this.s = -999; this.near = lerp(this.near, 0, damp(1.5, dt)); this.inside = lerp(this.inside, 0, damp(1.5, dt)); this.mesh.visible = false; return; }
    if (this.s < -900 || Math.abs(this.s - S.storm) > 40) this.s = S.storm; this.s = lerp(this.s, S.storm, damp(1.6, dt));
    const gap = cartS - this.s, m0 = sampleAt(Math.max(0, this.s)); this.near = lerp(this.near, smoothstep(46, 4, gap), damp(0.9, dt)); this.inside = lerp(this.inside, gap < 0 && S.inCamp < 0 ? 1 : 0, damp(1.4, dt));
    this.mesh.visible = hypot(m0.x - cam.x, m0.z - cam.z) < 330; const c = w.cart, before = Math.min(0, this.s); if (this.mesh.visible) {
      const M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(); this.R.forEach((r, i) => {
        const s = this.s - r[0] - r[3] * 0.5, m = along(Math.max(0, s)), back = Math.min(0, s - before) + Math.min(0, before), x = m.x - m.tz * r[1] + (s < 0 ? m.tx * back : 0), z = m.z + m.tx * r[1] + (s < 0 ? m.tz * back : 0), g = this.t.height(x, z), y = Math.max(g - 1, m.y - 12) + r[2] + r[3] * 0.25;
        // Bends of the path must not hide the team before the storm really arrives.
        const d = Math.min(hypot(x - c.x, z - c.z), hypot(x - cam.x, z - cam.z)), free = smoothstep(r[3] * 1.2 + 2, r[3] * 1.2 + 9, d), k = r[3] * free * (0.92 + 0.08 * Math.sin(time * 0.8 + r[4])) * (1 - 0.35 * r[0] / 62); e.set(time * 0.06 + r[4], r[4] + time * 0.04, 0); this.mesh.setMatrixAt(i, M.compose(V(x, y, z), q.setFromEuler(e), V(k * 1.25, k * 0.82, k * 1.25)));
        if (i < 26 && k > 1 && Math.random() < dt * 0.5) P.add(K.Puff, { x, y: g + 0.8, z }, [m.tx * 4, 0.8, m.tz * 4], [1, 4.2], 2.4, 0x8d8ba8, { a: 0.4 });
      }); this.mesh.instanceMatrix.needsUpdate = true;
    }
    this.next -= dt; if (this.next < 0) { this.next = 2.5 + Math.random() * 6; if (gap < 130) { const s = Math.max(0, this.s - 6 - Math.random() * 30), m = sampleAt(s), l = (Math.random() - 0.5) * 50, x = m.x - m.tz * l, z = m.z + m.tx * l; this.bolt(x, this.t.height(x, z), z, gap < 30); this.onThunder(hypot(x - cam.x, z - cam.z)); } }
  }
  /** Darkens the daylight as the storm closes in. Call after setMood. */
  light() {
    const k = clamp01(this.near * 0.5 + this.inside * 0.42), f = this.flash * (0.3 + this.near * 0.7); if (k < 0.004 && f < 0.01) return; const mix = (v: THREE.Vector3, r: number, g: number, b: number, a: number) => { v.x = lerp(v.x, r, a); v.y = lerp(v.y, g, a); v.z = lerp(v.z, b, a); };
    mix(uni.uSunColor.value, 0.46, 0.48, 0.66, k); mix(uni.uTint.value, 0.33, 0.35, 0.54, k * 0.9); mix(uni.uZen.value, 0.13, 0.14, 0.26, k); mix(uni.uHor.value, 0.34, 0.34, 0.48, k); mix(uni.uHaze.value, 0.30, 0.31, 0.45, k); mix(uni.uCrest.value, 0.42, 0.42, 0.56, k); mix(uni.uBase.value, 0.24, 0.25, 0.38, k);
    uni.uDens.value = lerp(uni.uDens.value, 0.018, this.inside * 0.9) + this.near * 0.0015; uni.uTint.value.addScalar(f * 0.30); uni.uHaze.value.addScalar(f * 0.22);
  }
}

/** Round boulders that come down the path. */
export class Rolling {
  private m: THREE.Mesh[] = []; private seen = new Map<number, THREE.Mesh>(); near = 0; pos = V();
  constructor(scene: THREE.Object3D) { for (let i = 0; i < 6; i++) { const m = new THREE.Mesh(cutRock(60 + i, 2, 9, [1, 1, 1], 0.18), rockMat); m.scale.setScalar(0.82); m.visible = false; m.userData.cast = true; m.rotation.order = 'YXZ'; scene.add(m); this.m.push(m); } }
  update(w: World, dt: number, cam: THREE.Vector3, P: Particles) {
    this.near = 0; for (const [id, m] of this.seen) if (!w.S.rolls.some((r) => r.id === id)) { m.visible = false; this.seen.delete(id); }
    for (const r of w.S.rolls) {
      let m = this.seen.get(r.id); if (!m) { m = this.m.find((q) => !q.visible && ![...this.seen.values()].includes(q)); if (!m) continue; this.seen.set(r.id, m); } if (w.time < r.t) { m.visible = false; continue; }
      const q = rollAt(r, w.time), hop = r.off ? 0 : Math.abs(Math.sin(q.s * 0.9 + r.id)) * 0.16; m.visible = true; m.position.set(q.x, q.y + hop, q.z); m.rotation.set((r.s - q.s) / 0.75 * 1.0, Math.atan2(-q.tx, -q.tz) + Math.PI, r.off ? (w.time - r.off) * 5 * r.side : 0);
      const d = m.position.distanceTo(cam); if (!r.off && 1 - d / 60 > this.near) { this.near = 1 - d / 60; this.pos.copy(m.position); } if (Math.random() < dt * 18) P.burst(K.Puff, { x: q.x, y: q.y - 0.5, z: q.z }, 1, 0.8, 1, [0.2, 0.9], 0.9, 0xc9b38f, { a: 0.7 });
    }
  }
}

/** A round, shameless bird that likes shiny things. */
export class ThiefBird {
  g = new THREE.Group(); private body = new THREE.Group(); private head = new THREE.Group(); private wings: THREE.Group[] = []; private legs: THREE.Group[] = []; private yaw = 0; feet = V(); on = false; private look = 0;
  constructor(scene: THREE.Object3D, mat: ToonMat) {
    const b = new Builder(), INK = 0x33405f, BLUE = 0x4f86ad, WHITE = 0xf3eee2, GOLD = 0xf0b348;
    b.ink(INK, M.matte).lathe([[0.001, 0.02], [0.20, 0.06], [0.33, 0.22], [0.36, 0.42], [0.30, 0.62], [0.20, 0.76], [0.001, 0.82]], 16); b.ink(WHITE, M.matte).ball(0, 0.36, -0.10, 0.30, 1.05);
    for (let i = 0; i < 5; i++) { const a = (i - 2) * 0.16; b.ink(i % 2 ? BLUE : INK, M.matte).beam([a * 0.4, 0.34, 0.26], [a * 1.6, 0.42 + Math.abs(a) * -0.15, 0.92 - Math.abs(a) * 0.4], 0.12, 0.035, 0.012); }
    b.ink(0xb5452f, M.cloth); for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; b.ball(Math.cos(a) * 0.215, 0.70, Math.sin(a) * 0.215, 0.062); } b.beam([0.12, 0.68, -0.20], [0.16, 0.42, -0.36], 0.11, 0.03, 0.01);
    this.body.add(b.mesh(mat));
    const h = new Builder(); h.ink(INK, M.matte).ball(0, 0.16, 0, 0.255, 0.96, 3); h.ink(BLUE, M.matte); for (let i = 0; i < 3; i++) h.beam([0, 0.36, 0.02 + i * 0.05], [0.02 * i, 0.60 - i * 0.05, 0.12 + i * 0.12], 0.07, 0.035, 0.01);
    for (const s of [-1, 1]) { h.ink(WHITE, M.matte).ball(s * 0.125, 0.215, -0.165, 0.105); h.ink(0x1f2230, M.matte).ball(s * 0.118, 0.215, -0.247, 0.044); h.ink(0xffffff, M.matte).ball(s * 0.105, 0.236, -0.284, 0.014); h.ink(INK, M.matte).beam([s * 0.03, 0.30, -0.24], [s * 0.21, 0.345, -0.17], 0.05, 0.04, 0.01); }
    h.at(0, 0.10, -0.20, 0, -Math.PI / 2 + 0.12); h.ink(GOLD, M.matte).lathe([[0.095, 0], [0.085, 0.10], [0.05, 0.24], [0.001, 0.36]], 10); h.pop(); this.head.add(h.mesh(mat)); this.head.position.set(0, 0.76, -0.02); this.body.add(this.head);
    for (const s of [-1, 1]) { const w = new Builder(), g = new THREE.Group(); for (let i = 0; i < 6; i++) { w.ink(i > 3 ? WHITE : i % 2 ? BLUE : INK, M.matte).beam([0, 0, -0.10 + i * 0.05], [s * (0.96 - i * 0.09), 0.02, -0.12 + i * 0.13], 0.15, 0.032, 0.012); } w.ink(INK, M.matte).ball(s * 0.05, 0, 0, 0.12); g.add(w.mesh(mat)); g.position.set(s * 0.26, 0.56, 0); this.wings.push(g); this.body.add(g); const l = new Builder(), lg = new THREE.Group(); l.ink(GOLD, M.matte).beam([0, 0, 0], [0, -0.22, 0], 0.04); for (const a of [-0.5, 0, 0.5]) l.beam([0, -0.22, 0.02], [Math.sin(a) * 0.14, -0.235, -Math.cos(a) * 0.15], 0.035, 0.025, 0.006); lg.add(l.mesh(mat)); lg.position.set(s * 0.11, 0.08, 0); this.legs.push(lg); this.body.add(lg); }
    this.body.position.y = 0.16; this.g.add(this.body); this.g.scale.setScalar(1.25); this.g.visible = false; scene.add(this.g);
  }
  update(w: World, dt: number, time: number, near: { x: number; z: number } | null, P: Particles) {
    const b = w.S.thief; this.on = this.g.visible = !!b; if (!b) return; const q = thiefAt(b, w.time), sit = b.st === 1 && q.k >= 1, fly = sit ? 0 : 1, dx = b.tx - b.x, dz = b.tz - b.z;
    const goal = sit && near ? Math.atan2(-(near.x - q.x), -(near.z - q.z)) : Math.atan2(-dx, -dz), d = ((goal - this.yaw + Math.PI * 3) % TAU) - Math.PI; this.yaw += d * damp(sit ? 5 : 9, dt); const hop = sit ? Math.max(0, Math.sin(time * 7)) * (Math.sin(time * 1.1) > 0.2 ? 0.16 : 0) : 0;
    this.g.position.set(q.x, q.y + 0.08 + hop, q.z); this.g.rotation.set(0, this.yaw, 0); this.body.rotation.set(fly * -0.45, 0, Math.sin(time * 5) * 0.05); const f = Math.sin(time * (fly ? 21 : 3)); this.wings.forEach((g, i) => { const s = i ? 1 : -1; g.rotation.set(0, sit ? s * -1.15 : 0, s * (fly ? f * 0.95 : -0.62 + (hop > 0 ? 0.4 : 0))); });
    this.look = Math.floor(time * 1.6) % 4; this.head.rotation.set(fly * 0.35 + (sit && this.look === 3 ? 0.4 : 0), sit ? [-0.5, 0.1, 0.55, 0][this.look] : 0, sit ? [0.3, 0, -0.35, 0][this.look] : 0); this.legs.forEach((l) => { l.rotation.x = fly * 0.9; }); this.feet.set(q.x, q.y + (fly ? -0.25 : 0.25), q.z); if (b.st === 0 && Math.random() < dt * 3) P.add(K.Feather, q, [0, -0.3, 0], [0.09, 0.09], 2.2, 0x4f86ad, { g: 0.8, drag: 1.6 });
  }
}

/** Streaks of dust and leaves for a gale, and the wind everybody has to lean against. */
export function galeFx(w: World, dt: number, cam: THREE.Vector3, m: { tx: number; tz: number }, P: Particles) {
  const S = w.S; if (!S.gale) return 0; const q = w.time - S.gale, warn = clamp01(q / GALE.warn) * (q < GALE.warn ? 1 : 0), k = Math.max(galeAt(S, w.time), warn * 0.28);
  for (let i = 0; i < 4; i++) if (Math.random() < dt * 60 * k) { const a = V((Math.random() - 0.5) * 18 + m.tx * 9, Math.random() * 5 - 1, (Math.random() - 0.5) * 18 + m.tz * 9).add(cam); P.add(Math.random() < 0.4 ? K.Leaf : K.Puff, a, [-m.tx * 17, 0.2, -m.tz * 17], Math.random() < 0.5 ? [0.07, 0.07] : [0.12, 0.6], 0.9, [0xcfd8c0, 0xd9c9a0, 0x9aa95a][(Math.random() * 3) | 0], { drag: 0, vr: 9, a: 0.45 }); }
  return k;
}
void clamp; void noise2;

/** Wolves with far too much head, and birds. */
import * as THREE from 'three';
import { clamp, clamp01, damp, lerp, lerpAngle, rng, TAU } from '../core/math.ts';
import type { Props } from '../world/props.ts';
import type { Terrain } from '../world/terrain.ts';
import { WS, type Wolf } from '../sim/types.ts';
import { skinMaterial } from './porter.ts';
import { aim, reach, Rig, SkinBuilder, type P3 } from './skin.ts';
import { toonMaterial, type ToonMat } from './toon.ts';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const E = (x: number, y: number, z: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));
const FUR = 0x6d7690, DARK = 0x4b5068, PALE = 0xd9d4cf;
const HIP: P3[] = [[-0.13, 0.74, -0.30], [0.13, 0.74, -0.30], [-0.13, 0.76, 0.36], [0.13, 0.76, 0.36]];

function wolfFace() {
  const S = 256, c = document.createElement('canvas'); c.width = S * 4; c.height = S * 2; const g = c.getContext('2d');
  // Sly, crouching, biting, startled.
  for (let i = 0; i < 4; i++) {
    g.save(); g.translate(i * S, 0);
    for (const s of [-1, 1]) {
      const x = 128 + s * 46, y = 104; g.save(); g.translate(x, y); g.rotate(s * (i === 3 ? -0.05 : 0.30));
      const h = [19, 13, 17, 34][i], w = i === 3 ? 30 : 33; g.fillStyle = '#ffe27a'; g.beginPath(); if (i === 3) g.ellipse(0, 0, w, h, 0, 0, TAU); else { g.moveTo(-w, 4); g.quadraticCurveTo(0, -h * 0.5, w, -4); g.quadraticCurveTo(6 * s, h * 1.5, -w, 4); } g.fill(); g.save(); g.clip(); g.fillStyle = '#2a2230'; g.beginPath(); g.ellipse(-s * 6, 5, i === 3 ? 6 : 9, i === 3 ? 7 : 14, 0, 0, TAU); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.ellipse(-s * 6 - 4, -1, 3.5, 4, 0, 0, TAU); g.fill(); g.restore();
      g.strokeStyle = '#2f3042'; g.lineWidth = 7; g.lineCap = 'round'; g.beginPath(); if (i === 3) { g.moveTo(-w * 0.8, -44); g.quadraticCurveTo(0, -56, w * 0.8, -44); } else { g.moveTo(-w - 3, 2); g.quadraticCurveTo(0, -h * 0.7, w + 5, -7); } g.stroke(); g.restore();
    }
    g.restore();
  }
  const t = new THREE.CanvasTexture(c); t.flipY = false; t.premultiplyAlpha = true; return t;
}
let geo: THREE.BufferGeometry, face: THREE.Texture;
function wolfGeo() {
  const b = new SkinBuilder(), r = (z: number, y: number, rx: number, ry: number, col = FUR) => ({ c: [0, y, z] as P3, rx, rz: ry, b: [0, 0, 0] as P3, col });
  b.hose([r(0.56, 0.84, 0.05, 0.06), r(0.48, 0.82, 0.13, 0.14), r(0.30, 0.80, 0.165, 0.18), r(0.05, 0.80, 0.150, 0.165), r(-0.20, 0.83, 0.18, 0.215), r(-0.40, 0.90, 0.17, 0.20), r(-0.52, 0.99, 0.12, 0.14)], 11);
  // Ruff and spiky back.
  for (let i = 0; i < 9; i++) { const a = -1.9 + (i / 8) * 3.8; b.lock([[Math.sin(a) * 0.13, 0.95 + Math.cos(a) * 0.13, -0.46], [Math.sin(a) * 0.21, 0.92 + Math.cos(a) * 0.20, -0.36], [Math.sin(a) * 0.24, 0.86 + Math.cos(a) * 0.21, -0.20]], 0.085, 0.7, 0, i % 2 ? DARK : 0x7f89a5); }
  for (let i = 0; i < 4; i++) b.lock([[0, 0.98 - i * 0.02, -0.18 + i * 0.16], [0, 1.06 - i * 0.02, -0.08 + i * 0.16], [0, 1.06 - i * 0.03, 0.04 + i * 0.16]], 0.055, 0.7, 0, DARK);
  // Head: wide, with a short muzzle and enormous ears.
  const h: P3 = [0, 1.18, -0.66]; b.blob(h, [0.27, 0.235, 0.235], 1, FUR, 0.4, 18, (d, p) => { if (d.y < 0) p.x *= 1 - 0.2 * -d.y; }, (p) => [0.5 + p.x / 0.5, 0.5 - (p.y - 0.02) / 0.5, p.z < -0.02 ? 0.4 : 0]);
  b.blob([0, 1.095, -0.89], [0.115, 0.085, 0.145], 1, PALE, 0, 10); b.blob([0, 1.135, -1.025], [0.042, 0.032, 0.03], 1, 0x2b2733, 0, 7); b.blob([0, 1.035, -0.86], [0.085, 0.035, 0.12], 1, 0xb9b1b0, 0, 8); for (const s of [-1, 1]) b.lock([[s * 0.055, 1.055, -0.975], [s * 0.055, 1.02, -0.985], [s * 0.05, 0.985, -0.985]], 0.016, 1, 1, 0xfff8ea, 0, 0.1, 5);
  for (const s of [-1, 1]) { for (let i = 0; i < 3; i++) b.lock([[s * 0.20, 1.17 - i * 0.05, -0.66], [s * 0.29, 1.14 - i * 0.07, -0.60], [s * (0.36 - i * 0.03), 1.06 - i * 0.08, -0.52]], 0.055, 0.7, 1, i % 2 ? PALE : FUR); const B = s < 0 ? 2 : 3; b.lock([[s * 0.13, 1.33, -0.60], [s * 0.21, 1.52, -0.58], [s * 0.30, 1.86, -0.55]], 0.135, 0.42, B, FUR, 0, 0.05, 8); b.lock([[s * 0.135, 1.36, -0.635], [s * 0.21, 1.53, -0.63], [s * 0.285, 1.78, -0.585]], 0.085, 0.36, B, 0xd99a94, 0, 0.05, 7); }
  b.lock([[0, 1.36, -0.72], [0.02, 1.47, -0.70], [0.07, 1.50, -0.80]], 0.05, 0.7, 1, DARK);
  // Tail.
  b.lock([[0, 0.84, 0.52], [0, 0.90, 0.72], [0, 0.86, 0.95], [0, 0.72, 1.14]], 0.125, 0.95, 4, FUR); b.lock([[0, 0.85, 0.93], [0, 0.76, 1.08], [0, 0.66, 1.20]], 0.085, 0.95, 4, PALE);
  HIP.forEach((p, i) => { const U = 5 + i * 2, L = U + 1, k = i < 2 ? 1 : 1.25; b.hose([{ c: [p[0], p[1] + 0.05, p[2]], rx: 0.075 * k, rz: 0.10 * k, b: [U, 0, 0.3], col: FUR }, { c: [p[0], p[1] - 0.12, p[2]], rx: 0.062 * k, rz: 0.080 * k, b: [U, U, 0], col: FUR }, { c: [p[0], p[1] - 0.33, p[2]], rx: 0.042, rz: 0.048, b: [U, L, 0.4], col: DARK }, { c: [p[0], p[1] - 0.40, p[2]], rx: 0.038, rz: 0.043, b: [L, U, 0.4], col: DARK }, { c: [p[0], p[1] - 0.64, p[2]], rx: 0.034, rz: 0.040, b: [L, L, 0], col: DARK }, { c: [p[0], p[1] - 0.69, p[2]], rx: 0.036, rz: 0.042, b: [L, L, 0], col: DARK }], 8); b.blob([p[0], p[1] - 0.71, p[2] - 0.035], [0.058, 0.04, 0.085], L, PALE, 0, 8); });
  return b.geo();
}
const BIND: P3[] = [[0, 0.80, 0], [0, 1.10, -0.55], [-0.14, 1.33, -0.60], [0.14, 1.33, -0.60], [0, 0.84, 0.52], ...HIP.flatMap((p) => [p, [p[0], p[1] - 0.36, p[2]] as P3])];

export class WolfModel {
  rig: Rig; mat: ToonMat; phase = Math.random(); private crouch = 0; yaw = 0; private p = V(); fresh = true; private t = 0;
  constructor(scene: THREE.Object3D) { geo ??= wolfGeo(); face ??= wolfFace(); this.mat = skinMaterial(face); this.rig = new Rig(BIND, geo, this.mat); this.rig.group.scale.setScalar(1.08); scene.add(this.rig.group); this.show(false); }
  show(v: boolean) { this.rig.group.visible = v; if (!v) this.fresh = true; }
  update(w: Wolf, dt: number, time: number, floor: (x: number, z: number) => number, nx: number) {
    if (this.fresh) { this.p.set(w.x, w.y, w.z); this.yaw = w.yaw; this.fresh = false; } else { const k = damp(16, dt); this.p.x = lerp(this.p.x, w.x, k); this.p.z = lerp(this.p.z, w.z, k); this.p.y = lerp(this.p.y, floor(this.p.x, this.p.z), damp(12, dt)); this.yaw = lerpAngle(this.yaw, w.yaw, damp(12, dt)); }
    const g = this.rig.group, sp = w.sp, run = clamp01((sp - 3) / 4), drag = w.st === WS.Drag; this.t += dt; g.position.copy(this.p); g.rotation.set(0, this.yaw, 0);
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw), front = floor(this.p.x - s * 0.4, this.p.z - c * 0.4), back = floor(this.p.x + s * 0.4, this.p.z + c * 0.4), pitch = Math.atan2(front - back, 0.8);
    this.crouch = lerp(this.crouch, w.st === WS.Crouch ? 1 : w.st === WS.Creep && sp < 3 ? 0.45 : drag ? 0.35 : 0, damp(9, dt)); this.phase = (this.phase + (sp * dt) / lerp(1.1, 2.3, run)) % 1;
    const wiggle = w.st === WS.Crouch ? Math.sin(time * 17) : 0, a = this.phase * TAU, leap = w.st === WS.Leap ? Math.sin(clamp01(w.t / 0.5) * Math.PI) : 0;
    const P = V(wiggle * 0.03, 0.80 - this.crouch * 0.27 + Math.sin(a * 2) * 0.03 * (run + 0.3) + leap * 0.35, drag ? 0.12 : 0), Q = E(pitch + this.crouch * -0.16 + Math.sin(a) * 0.10 * run + (drag ? 0.25 : 0) + leap * 0.3, wiggle * 0.05, wiggle * 0.05), at = (p: P3) => V(p[0], p[1] - 0.80, p[2]).applyQuaternion(Q).add(P);
    this.rig.set(0, P, Q); const sniff = Math.sin(time * 1.7 + nx * 2) * 0.12, hq = E((drag ? -0.35 : this.crouch * 0.10 + sniff * (1 - run)) - pitch * 0.6, w.st === WS.Creep && w.t < 0 ? Math.sin(time * 0.9 + nx) * 0.5 : drag ? Math.sin(time * 15) * 0.22 : 0, Math.sin(time * 2.1 + nx) * 0.09);
    const hp = at([0, 1.10 - this.crouch * 0.06, -0.55]), HQ = Q.clone().multiply(hq); this.rig.set(1, hp, HQ); const flat = w.st === WS.Flee ? 1.1 : run * 0.6 + this.crouch * 0.15, fl = Math.sin(time * 9 + nx * 3) * 0.05; for (const e of [-1, 1]) this.rig.set(e < 0 ? 2 : 3, V(e * 0.14, 0.23, -0.05).applyQuaternion(HQ).add(hp), HQ.clone().multiply(E(flat + fl, 0, e * -(0.10 + flat * 0.25))));
    this.rig.set(4, at([0, 0.84, 0.52]), Q.clone().multiply(E(w.st === WS.Flee ? 0.9 : 0.15 - run * 0.3 - this.crouch * 0.2, Math.sin(time * (w.st === WS.Crouch ? 14 : 4) + nx) * 0.45, 0)));
    HIP.forEach((h, i) => { const off = run > 0.5 ? [0, 0.12, 0.5, 0.62][i] : [0, 0.5, 0.75, 0.25][i], f = (this.phase + off) % 1, st = lerp(0.62, 0.45, run), len = lerp(0.26, 0.48, run) * clamp01(sp * 1.5), k = f < st ? lerp(1, -1, f / st) : lerp(-1, 1, (f - st) / (1 - st)), up = f < st ? 0 : Math.sin(((f - st) / (1 - st)) * Math.PI) * lerp(0.12, 0.26, run) * clamp01(sp * 2); const x = h[0] * 1.1, z = h[2] - k * len + (drag ? (i < 2 ? -0.1 : 0.15) : 0) - leap * (i < 2 ? 0.4 : -0.4); const wy = floor(this.p.x + c * x + s * z, this.p.z - s * x + c * z) - this.p.y, foot = V(x, clamp(wy, -0.4, 0.4) + 0.06 + up + leap * 0.45, z), hip = at(h), mid = V(), end = V(), pole = V(0, 0, i < 2 ? 1 : -1); reach(hip, foot, 0.36, 0.36, pole, mid, end); this.rig.set(5 + i * 2, hip, aim(mid.clone().sub(hip), V(0, 0, -1))); this.rig.set(6 + i * 2, mid, aim(end.clone().sub(mid), V(0, 0, -1))); });
    (this.mat.uniforms as any).uMood.value = w.st === WS.Flee ? 3 : w.st === WS.Crouch ? 1 : drag || w.st === WS.Leap ? 2 : 0; g.updateMatrixWorld(true);
  }
}

/** Birds sit on the wall at the meadow bend, and a few circle high above. */
export class Birds {
  mesh: THREE.InstancedMesh; private b: { p: THREE.Vector3; v: THREE.Vector3; home: THREE.Vector3; fly: number; ph: number; soar: boolean; yaw: number }[] = []; private col: THREE.InstancedBufferAttribute;
  constructor(scene: THREE.Object3D, P: Props, t: Terrain) {
    const g = new THREE.BufferGeometry(), pos: number[] = [], nor: number[] = [], uv: number[] = [], tri = (a: P3, b: P3, c: P3, k: number) => { const n = V(...b).sub(V(...a)).cross(V(...c).sub(V(...a))).normalize(); for (const q of [a, b, c]) { pos.push(...q); nor.push(n.x, n.y, n.z); uv.push(k, 0); } };
    const ring = (z: number, r: number, y: number): P3[] => [0, 1, 2, 3, 4].map((i) => { const a = (i / 5) * TAU; return [Math.cos(a) * r, y + Math.sin(a) * r, z]; }), rs = [ring(-0.2, 0.005, 0.03), ring(-0.13, 0.05, 0.03), ring(0.0, 0.065, 0), ring(0.13, 0.03, 0), ring(0.27, 0.035, 0.0)]; for (let j = 0; j < 4; j++) for (let i = 0; i < 5; i++) { const a = rs[j][i], b2 = rs[j][(i + 1) % 5], c = rs[j + 1][i], d = rs[j + 1][(i + 1) % 5]; tri(a, b2, c, 0); tri(b2, d, c, 0); }
    for (const s of [-1, 1]) { tri([s * 0.03, 0.03, -0.09], [s * 0.26, 0.03, -0.07], [s * 0.03, 0.03, 0.10], 1); tri([s * 0.26, 0.03, -0.07], [s * 0.22, 0.03, 0.09], [s * 0.03, 0.03, 0.10], 1); tri([s * 0.26, 0.03, -0.07], [s * 0.50, 0.03, 0.05], [s * 0.22, 0.03, 0.09], 1); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const R = rng(12), walls = P.walls.filter((w) => w.v === 0 && w.z < -50 && w.z > -90), n = 30; this.col = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2); g.setAttribute('aFlap', this.col);
    const m = toonMaterial({ name: 'bird', side: THREE.DoubleSide, vhead: 'attribute vec2 aFlap;', vlocal: 'if (uv.x > 0.5) { float k = abs(p.x); float f = sin(aFlap.x) * aFlap.y; p.y += k * f * 1.1 + max(0.0, k - 0.25) * f * 0.6; p.x *= mix(0.25, 1.0, clamp(aFlap.y * 1.2 + 0.0, 0.0, 1.0)); }', frag: 'albedo = mix(vec3(0.93, 0.92, 0.88), vec3(0.42, 0.50, 0.62), step(0.5, vUv.x) * 0.85); rimS = 0.4;' });
    this.mesh = new THREE.InstancedMesh(g, m, n); this.mesh.frustumCulled = false; this.mesh.userData.cast = true; scene.add(this.mesh);
    for (let i = 0; i < n; i++) { const soar = i >= 18, w = walls[(R() * walls.length) | 0], h = soar || !w ? V((R() - 0.5) * 60, 45 + R() * 20, -90 - R() * 700) : V(w.x + (R() - 0.5) * 1.4, w.y + 0.98, w.z + (R() - 0.5) * 0.3); if (soar) h.y = t.height(h.x, h.z) + 28 + R() * 18; this.b.push({ p: h.clone(), v: V(), home: h, fly: soar ? 1 : 0, ph: R() * 9, soar, yaw: R() * TAU }); }
  }
  /** Everything takes off. */
  startle(x: number, y: number, z: number, r = 40) { for (const b of this.b) if (!b.soar && !b.fly && b.p.distanceTo(V(x, y, z)) < r) { b.fly = 0.001; const a = Math.atan2(b.p.x - x, b.p.z - z) + (Math.random() - 0.5) * 1.5; b.v.set(Math.sin(a) * 5, 5 + Math.random() * 3, Math.cos(a) * 5); } }
  /** A flock bursts out of a tree. */
  burst(p: { x: number; y: number; z: number }) { for (const b of this.b) if (!b.soar) { if (b.fly) { if (b.fly < 9) continue; } b.p.set(p.x + (Math.random() - 0.5) * 3, p.y + (Math.random() - 0.5) * 2, p.z + (Math.random() - 0.5) * 3); b.fly = 0.001; const a = Math.random() * TAU; b.v.set(Math.sin(a) * 5, 5 + Math.random() * 3, Math.cos(a) * 5); } }
  update(dt: number, time: number, cam: THREE.Vector3) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion();
    this.b.forEach((b, i) => {
      let flap = 0, amp = 0, roll = 0;
      if (b.soar) { const r = 14 + (i % 5) * 4, a = time * (0.18 + (i % 3) * 0.04) + b.ph; b.p.set(b.home.x + Math.cos(a) * r, b.home.y + Math.sin(time * 0.3 + b.ph) * 2, b.home.z + Math.sin(a) * r); b.yaw = -a + Math.PI; roll = 0.35; amp = 0.75; flap = Math.sin(time * 0.7 + b.ph) > 0.5 ? time * 11 : 0.35; }
      else if (b.fly) { b.fly += dt; b.v.y += (b.fly < 2.5 ? 2.2 : 0.4) * dt - b.v.y * 0.25 * dt; const a = 0.5 * dt; b.v.set(b.v.x * Math.cos(a) - b.v.z * Math.sin(a), b.v.y, b.v.x * Math.sin(a) + b.v.z * Math.cos(a)).multiplyScalar(1 + 0.12 * dt); b.p.addScaledVector(b.v, dt); b.yaw = lerpAngle(b.yaw, Math.atan2(-b.v.x, -b.v.z), damp(8, dt)); amp = 1; flap = time * 24 + b.ph; if (b.fly > 14) { b.fly = 0; b.p.copy(b.home); if (b.home.distanceTo(cam) < 30) b.fly = 14; } }
      else { const h = Math.max(0, Math.sin(time * 1.3 + b.ph * 4) - 0.93) * 0.8; b.yaw += Math.sin(time * 0.6 + b.ph) * dt * 0.5; b.p.y = b.home.y + h; amp = 0.02; flap = 0; }
      this.col.setXY(i, flap, amp); q.copy(E(b.fly && !b.soar ? 0.3 : 0, b.yaw, roll)); const s = b.soar ? 1.7 : 1.15; this.mesh.setMatrixAt(i, m.compose(b.p, q, V(s, s, s)));
    }); this.col.needsUpdate = true; this.mesh.instanceMatrix.needsUpdate = true;
  }
}

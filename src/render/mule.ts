/** A patient mule with sleepy eyes. It takes whatever corner nobody else wants. */
import * as THREE from 'three';
import { clamp, clamp01, damp, lerp, lerpAngle, TAU } from '../core/math.ts';
import { skinMaterial } from './porter.ts';
import { aim, reach, Rig, SkinBuilder, type P3 } from './skin.ts';
import type { ToonMat } from './toon.ts';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const E = (x: number, y: number, z: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));
const COAT = 0x8d6f58, DARK = 0x54413a, PALE = 0xe6d8c4, BLANKET = 0xb5483a, TRIM = 0xe6b45c, STRAP = 0x5f4030;
const HIP: P3[] = [[-0.17, 0.92, -0.46], [0.17, 0.92, -0.46], [-0.17, 0.94, 0.50], [0.17, 0.94, 0.50]], TOP = 1.12;

function muleFace() {
  const S = 256, c = document.createElement('canvas'); c.width = S * 4; c.height = S * 2; const g = c.getContext('2d');
  // Sleepy, blinking, startled, pleased.
  for (let i = 0; i < 4; i++) { g.save(); g.translate(i * S, 0); for (const s of [-1, 1]) { g.save(); g.translate(128 + s * 62, 100); g.lineCap = 'round';
    if (i === 1 || i === 3) { g.strokeStyle = '#2e2428'; g.lineWidth = 10; g.beginPath(); g.moveTo(-22, 0); g.quadraticCurveTo(0, i === 3 ? -18 : 16, 22, 0); g.stroke(); }
    else { const h = i === 2 ? 34 : 27; g.fillStyle = '#2e2428'; g.beginPath(); g.ellipse(0, 0, 23, h, 0, 0, TAU); g.fill(); g.fillStyle = '#7a4a2c'; g.beginPath(); g.ellipse(0, 7, 15, h * 0.55, 0, 0, TAU); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.ellipse(-7, -8, 6, 8, 0, 0, TAU); g.fill(); g.beginPath(); g.ellipse(8, 10, 3, 4, 0, 0, TAU); g.fill(); if (i === 0) { g.fillStyle = '#6f5545'; g.beginPath(); g.ellipse(0, -20, 30, 19, 0, 0, TAU); g.fill(); g.strokeStyle = '#2e2428'; g.lineWidth = 7; g.beginPath(); g.moveTo(-25, -9); g.quadraticCurveTo(0, 2, 25, -9); g.stroke(); } }
    g.restore(); } g.restore(); }
  const t = new THREE.CanvasTexture(c); t.flipY = false; t.premultiplyAlpha = true; return t;
}
let geo: THREE.BufferGeometry, face: THREE.Texture;
function muleGeo() {
  const b = new SkinBuilder(), r = (z: number, y: number, rx: number, ry: number, col = COAT) => ({ c: [0, y, z] as P3, rx, rz: ry, b: [0, 0, 0] as P3, col });
  b.hose([r(0.74, 1.08, 0.08, 0.10), r(0.64, 1.10, 0.20, 0.23), r(0.42, 1.09, 0.255, 0.275), r(0.05, 1.03, 0.275, 0.285), r(-0.30, 1.05, 0.255, 0.275), r(-0.54, 1.14, 0.215, 0.255), r(-0.68, 1.24, 0.15, 0.20)], 14);
  // Blanket, girth and saddle pad for the pole.
  b.hose([r(0.30, 1.075, 0.285, 0.295, TRIM), r(0.26, 1.07, 0.292, 0.300, BLANKET), r(-0.24, 1.068, 0.282, 0.298, TRIM), r(-0.28, 1.068, 0.275, 0.292, TRIM)], 14, false, false); b.hose([r(0.06, 1.05, 0.298, 0.315, STRAP), r(-0.02, 1.05, 0.298, 0.315, STRAP)], 14, false, false);
  b.blob([0, 1.375, 0.02], [0.30, 0.055, 0.17], 0, STRAP, 0.7, 10);
  // Neck on its own bone, mane as short tufts.
  const n = (y: number, z: number, rx: number, rz: number, w: number) => ({ c: [0, y, z] as P3, rx, rz, b: [0, 1, w] as P3, col: COAT }); b.hose([n(1.06, -0.50, 0.20, 0.25, 0), n(1.20, -0.66, 0.185, 0.22, 0.5), n(1.34, -0.80, 0.17, 0.19, 1), n(1.46, -0.88, 0.155, 0.16, 1)], 11);
  for (let i = 0; i < 7; i++) { const t = i / 6, y = lerp(1.34, 1.70, t), z = lerp(-0.50, -0.78, t); b.lock([[0, y - 0.05, z - 0.03], [((i % 2) - 0.5) * 0.06, y + 0.08, z + 0.05], [((i % 2) - 0.5) * 0.10, y + 0.10, z + 0.15]], 0.06, 0.7, i < 2 ? 0 : 1, DARK); }
  // Head: big, long and very patient.
  const h: P3 = [0, 1.520, -0.960]; b.blob(h, [0.255, 0.245, 0.265], 2, COAT, 0.4, 18, (d, p) => { if (d.z < 0) p.y -= 0.05 * -d.z; }, (p) => [0.5 + p.x / 0.52, 0.5 - (p.y - 0.02) / 0.52, p.z < -0.02 ? 0.4 : 0]);
  b.hose([{ c: [0, 1.490, -1.020], rx: 0.205, rz: 0.185, b: [2, 2, 0], col: COAT }, { c: [0, 1.410, -1.170], rx: 0.165, rz: 0.155, b: [2, 2, 0], col: PALE }, { c: [0, 1.340, -1.300], rx: 0.170, rz: 0.145, b: [2, 2, 0], col: PALE }, { c: [0, 1.300, -1.380], rx: 0.125, rz: 0.10, b: [2, 2, 0], col: PALE }], 12); for (const s of [-1, 1]) b.blob([s * 0.08, 1.365, -1.395], [0.024, 0.018, 0.016], 2, 0x5b4640, 0, 7);
  b.hose([{ c: [0, 1.380, -1.200], rx: 0.176, rz: 0.163, b: [2, 2, 0], col: STRAP }, { c: [0, 1.365, -1.230], rx: 0.176, rz: 0.163, b: [2, 2, 0], col: STRAP }], 12, false, false);
  for (const s of [-1, 1]) { const B = s < 0 ? 3 : 4; b.lock([[s * 0.10, 1.660, -0.910], [s * 0.17, 1.860, -0.880], [s * 0.22, 2.140, -0.860]], 0.095, 0.5, B, COAT, 0, 0.12, 8); b.lock([[s * 0.103, 1.690, -0.942], [s * 0.17, 1.860, -0.918], [s * 0.212, 2.060, -0.890]], 0.052, 0.4, B, 0xd9a48f, 0, 0.12, 7); }
  b.lock([[0, 1.710, -0.930], [0.02, 1.750, -1.080], [0.05, 1.640, -1.170]], 0.07, 0.7, 2, DARK); b.lock([[0.01, 1.720, -0.960], [-0.05, 1.740, -1.080], [-0.08, 1.640, -1.150]], 0.055, 0.7, 2, DARK);
  // Tail with a tuft, little bell at the neck.
  b.lock([[0, 1.16, 0.72], [0, 1.08, 0.86], [0, 0.84, 0.92]], 0.045, 1, 5, COAT, 0, 0.6); b.lock([[0, 0.88, 0.91], [0, 0.72, 0.94], [0, 0.50, 0.92]], 0.085, 0.9, 5, DARK); b.blob([0, 1.06, -0.86], [0.060, 0.070, 0.060], 0, 0xe0a950, 1, 9);
  HIP.forEach((p, i) => { const U = 6 + i * 2, L = U + 1, k = i < 2 ? 1 : 1.25, q = (y: number, rx: number, rz: number, bb: P3, col: number) => ({ c: [p[0], p[1] + y, p[2]] as P3, rx, rz, b: bb, col }); b.hose([q(0.08, 0.10 * k, 0.14 * k, [U, 0, 0.35], COAT), q(-0.12, 0.085 * k, 0.11 * k, [U, U, 0], COAT), q(-0.38, 0.058, 0.066, [U, L, 0.4], DARK), q(-0.46, 0.055, 0.062, [L, U, 0.4], DARK), q(-0.76, 0.045, 0.050, [L, L, 0], DARK), q(-0.80, 0.066, 0.075, [L, L, 0], 0x3a2f30), q(-0.90, 0.078, 0.092, [L, L, 0], 0x3a2f30)], 9); });
  return b.geo();
}
const BIND: P3[] = [[0, 1.05, 0], [0, 1.14, -0.56], [0, 1.44, -0.86], [-0.10, 1.66, -0.91], [0.10, 1.66, -0.91], [0, 1.16, 0.72], ...HIP.flatMap((p) => [p, [p[0], p[1] - 0.42, p[2]] as P3])];

export class Mule {
  rig: Rig; mat: ToonMat; private p = V(); private yaw = 0; private phase = 0; private fresh = true; private low = 0; private lx = V(); private sp = 0; startle = 0;
  constructor(scene: THREE.Object3D, private nr: number) { geo ??= muleGeo(); face ??= muleFace(); this.mat = skinMaterial(face); this.rig = new Rig(BIND, geo, this.mat); this.rig.group.scale.setScalar(0.94); scene.add(this.rig.group); this.show(false); }
  get height() { return TOP; }
  show(v: boolean) { this.rig.group.visible = v; if (!v) this.fresh = true; }
  /** low: how far it goes down on its knees, 0 to 1. */
  update(x: number, y: number, z: number, yaw: number, low: number, floor: (x: number, z: number, y: number) => number, dt: number, time: number) {
    const f = this.fresh || Math.hypot(this.p.x - x, this.p.z - z) > 4; if (f) { this.p.set(x, y, z); this.yaw = yaw; this.lx.copy(this.p); this.fresh = false; }
    const k = damp(18, dt); this.p.x = lerp(this.p.x, x, k); this.p.z = lerp(this.p.z, z, k); this.p.y = lerp(this.p.y, y, damp(14, dt)); this.yaw = lerpAngle(this.yaw, yaw, damp(9, dt)); const c = Math.cos(this.yaw), s = Math.sin(this.yaw), dx = this.p.x - this.lx.x, dz = this.p.z - this.lx.z, fwd = (-s * dx - c * dz) / Math.max(dt, 1e-3); this.lx.copy(this.p); this.sp = lerp(this.sp, clamp(fwd, -3, 3), damp(8, dt));
    const g = this.rig.group, sp = this.sp, w = clamp01(Math.abs(sp) * 1.4); this.phase = (this.phase + (sp * dt) / 1.25 + 1) % 1; this.low = lerp(this.low, low, damp(7, dt)); this.startle = Math.max(0, this.startle - dt); g.position.copy(this.p); g.rotation.set(0, this.yaw, 0);
    const fl = (lx: number, lz: number) => clamp(floor(this.p.x + c * lx + s * lz, this.p.z - s * lx + c * lz, this.p.y) - this.p.y, -0.5, 0.5), pitch = Math.atan2(fl(0, -0.5) - fl(0, 0.5), 1), a = this.phase * TAU, i = this.nr * 2.1, sh = this.startle > 0 ? Math.sin(time * 40) * 0.05 : 0;
    const P = V(Math.sin(a) * 0.015 * w, 1.05 - this.low * 0.26 + Math.cos(a * 2) * 0.012 * w + Math.sin(time * 1.6 + i) * 0.006, 0), Q = E(pitch + Math.sin(a * 2) * 0.015 * w, 0, Math.sin(a) * 0.025 * w), at = (p: P3, o = V(...p).sub(V(0, 1.05, 0))) => o.applyQuaternion(Q).add(P); this.rig.set(0, P, Q);
    const nq = Q.clone().multiply(E(-pitch * 0.5 + 0.10 - Math.sin(a * 2 + 0.6) * 0.07 * w + this.low * 0.10 + (this.startle > 0 ? 0.22 : 0), Math.sin(time * 0.37 + i) * 0.22 * (1 - w), sh)), np = at([0, 1.14, -0.56]); this.rig.set(1, np, nq); const hp = V(0, 0.30, -0.30).applyQuaternion(nq).add(np), hq = nq.clone().multiply(E(-0.05 + Math.sin(a * 2) * 0.05 * w + Math.sin(time * 0.9 + i) * 0.03, Math.sin(time * 0.53 + i) * 0.16, Math.sin(time * 0.7 + i) * 0.05)); this.rig.set(2, hp, hq);
    const flick = (q: number) => Math.max(0, Math.sin(time * 1.1 + q * 2.6 + i) - 0.93) * 9 * Math.sin(time * 26); for (const e of [-1, 1]) this.rig.set(e < 0 ? 3 : 4, V(e * 0.10, 0.22, -0.05).applyQuaternion(hq).add(hp), hq.clone().multiply(E(0.10 + Math.sin(a * 2 + 0.4) * 0.10 * w + (this.startle > 0 ? -0.2 : 0) + flick(e) * 0.2, 0, -e * (0.22 + Math.sin(time * 0.8 + e + i) * 0.12 + flick(e) * 0.2))));
    this.rig.set(5, at([0, 1.16, 0.72]), Q.clone().multiply(E(-0.1, 0, Math.sin(time * 1.9 + i) * 0.30)));
    HIP.forEach((h, j) => { const f2 = (this.phase + [0, 0.5, 0.75, 0.25][j]) % 1, st = 0.64, k2 = f2 < st ? lerp(1, -1, f2 / st) : lerp(-1, 1, (f2 - st) / (1 - st)), up = f2 < st ? 0 : Math.sin(((f2 - st) / (1 - st)) * Math.PI) * 0.15 * w, x2 = h[0] * 1.05, z2 = h[2] - k2 * 0.26 * w; const hip = at(h), foot = V(x2, fl(x2, z2) + 0.05 + up, z2), mid = V(), end = V(); reach(hip, foot, 0.44, 0.45, V(0, 0, j < 2 ? -1 : 1), mid, end); this.rig.set(6 + j * 2, hip, aim(mid.clone().sub(hip), V(0, 0, -1))); this.rig.set(7 + j * 2, mid, aim(end.clone().sub(mid), V(0, 0, -1))); });
    (this.mat.uniforms as any).uMood.value = this.startle > 0 ? 2 : (time * 0.31 + i) % 1 < 0.05 ? 1 : 0; g.updateMatrixWorld(true);
  }
}

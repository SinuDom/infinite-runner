/** Many copies of a few shapes, with detail levels picked by distance. */
import * as THREE from 'three';
import type { Prop } from '../world/props.ts';
import type { ToonMat } from './toon.ts';

export interface Lod { geo: THREE.BufferGeometry; to: number; cast?: boolean }
export class Scatter {
  static all: Scatter[] = [];
  static detail = 1;
  private meshes: THREE.InstancedMesh[] = [];
  private mats: Float32Array;
  private n: number;
  private P: Float32Array;
  constructor(scene: THREE.Object3D, items: Prop[], mat: ToonMat, private lods: Lod[], private radius = 4) {
    this.n = items.length;
    this.mats = new Float32Array(this.n * 16); this.P = new Float32Array(this.n * 4);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
    items.forEach((it, i) => {
      e.set(it.pitch ?? 0, it.yaw, it.roll ?? 0, 'YXZ'); q.setFromEuler(e);
      s.set(it.s, it.sy ? it.sy * it.s : it.s, it.s); p.set(it.x, it.y, it.z);
      m.compose(p, q, s).toArray(this.mats, i * 16);
      this.P.set([it.x, it.y, it.z, it.s], i * 4);
    });
    if (!this.n) return;
    for (const l of lods) {
      const im = new THREE.InstancedMesh(l.geo, mat, this.n);
      im.frustumCulled = false; im.count = 0; im.visible = false;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.userData.cast = l.cast !== false;
      scene.add(im);
      this.meshes.push(im);
    }
    Scatter.all.push(this);
  }
  update(cam: THREE.Vector3, fx: number, fz: number, cone: number) {
    const cnt = this.lods.map(() => 0), k = Scatter.detail;
    const limits = this.lods.map((l, i) => (i === this.lods.length - 1 ? l.to * (0.4 + 0.6 * k) : l.to * k));
    const P = this.P, last = limits.length - 1;
    for (let i = 0; i < this.n; i++) {
      const dx = P[i * 4] - cam.x, dz = P[i * 4 + 2] - cam.z, dy = P[i * 4 + 1] - cam.y;
      const d = Math.sqrt(dx * dx + dz * dz + dy * dy);
      if (d > limits[last]) continue;
      // Behind the camera only near things matter, for their shadows.
      if (d > 40 + this.radius && (dx * fx + dz * fz) < d * cone - this.radius) continue;
      let l = 0;
      while (l < last && d > limits[l]) l++;
      this.meshes[l].instanceMatrix.array.set(this.mats.subarray(i * 16, i * 16 + 16), cnt[l]++ * 16);
    }
    this.meshes.forEach((m, l) => {
      m.count = cnt[l]; m.visible = cnt[l] > 0;
      if (cnt[l]) { m.instanceMatrix.clearUpdateRanges(); m.instanceMatrix.addUpdateRange(0, cnt[l] * 16); m.instanceMatrix.needsUpdate = true; }
    });
  }
}
let last = new THREE.Vector3(1e9, 0, 0), lastYaw = 0;
export function updateScatter(cam: THREE.PerspectiveCamera, force = false) {
  const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion), yaw = Math.atan2(f.x, f.z);
  let dy = Math.abs(yaw - lastYaw); if (dy > Math.PI) dy = Math.PI * 2 - dy;
  if (!force && last.distanceToSquared(cam.position) < 4 && dy < 0.12) return;
  last.copy(cam.position); lastYaw = yaw;
  const l = Math.hypot(f.x, f.z) || 1;
  const half = Math.atan(Math.tan((cam.fov * Math.PI) / 360) * cam.aspect) + 0.24;
  const cone = l < 0.5 ? -1 : Math.cos(Math.min(half, 3));
  for (const s of Scatter.all) s.update(cam.position, f.x / l, f.z / l, cone);
}

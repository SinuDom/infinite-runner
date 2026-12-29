/** Bodies with bones. All bones sit side by side in the figure's own space, so poses are set directly. */
import * as THREE from 'three';
import { TAU } from '../core/math.ts';

export type P3 = [number, number, number];
export interface Ring { c: P3; rx: number; rz: number; b: [number, number, number]; col: number; k?: number; tilt?: number; fold?: number; legs?: number }
const rgb = (h: number) => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];

export class SkinBuilder {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; col: number[] = []; si: number[] = []; sw: number[] = []; idx: number[] = [];
  /** Closed hose through rings. b = [bone, second bone, share of the second]. The colour of a ring paints the piece after it. */
  hose(rings: Ring[], sides = 10, cap0 = true, cap1 = true) {
    const N = rings.length, P: THREE.Vector3[][] = [], up = new THREE.Vector3(), X = new THREE.Vector3(), Z = new THREE.Vector3();
    let px = new THREE.Vector3(1, 0, 0);
    rings.forEach((r, i) => {
      const a = rings[Math.max(0, i - 1)].c, b = rings[Math.min(N - 1, i + 1)].c;
      up.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      X.copy(px).addScaledVector(up, -px.dot(up)).normalize(); Z.crossVectors(X, up); px = X.clone();
      const row: THREE.Vector3[] = [];
      for (let s = 0; s < sides; s++) { const q = (s / sides) * TAU, fo = 1 + (r.fold ?? 0) * Math.cos(q * 7 + 0.6) , c = Math.cos(q) * r.rx * fo, d = Math.sin(q) * r.rz * fo; row.push(new THREE.Vector3(r.c[0] + X.x * c + Z.x * d, r.c[1] + X.y * c + Z.y * d + (r.tilt ?? 0) * d, r.c[2] + X.z * c + Z.z * d)); }
      P.push(row);
    });
    const nrm = P.map((row, i) => row.map((_, s) => {
      const u = P[Math.min(N - 1, i + 1)][s].clone().sub(P[Math.max(0, i - 1)][s]), v = row[(s + 1) % sides].clone().sub(row[(s + sides - 1) % sides]);
      const n = v.cross(u).normalize(), o = row[s].clone().sub(new THREE.Vector3(...rings[i].c));
      return n.dot(o) < 0 ? n.negate() : n;
    }));
    const put = (i: number, s: number, src: Ring) => { const p = P[i][s % sides], n = nrm[i][s % sides]; const R = rings[i], bb: P3 = R.legs ? [R.b[0], p.x < 0 ? 11 : 14, R.legs * Math.min(1, Math.abs(p.x) / 0.10)] : R.b; this.vert(p, n, bb, src.col, src.k ?? 0, s / sides, i); return this.pos.length / 3 - 1; };
    for (let i = 0; i < N - 1; i++) for (let s = 0; s < sides; s++) {
      const a = put(i, s, rings[i]), b = put(i, s + 1, rings[i]), c = put(i + 1, s, rings[i]), d = put(i + 1, s + 1, rings[i]);
      this.tri(a, c, b); this.tri(b, c, d);
    }
    for (const [on, i] of [[cap0, 0], [cap1, N - 1]] as const) if (on) {
      const n = new THREE.Vector3(...rings[i].c).sub(new THREE.Vector3(...rings[i ? i - 1 : 1].c)).normalize(), src = rings[i ? N - 1 : 0];
      this.vert(new THREE.Vector3(...rings[i].c).addScaledVector(n, Math.min(rings[i].rx, rings[i].rz) * 0.35), n, rings[i].b, src.col, src.k ?? 0, 0, 0);
      const c = this.pos.length / 3 - 1;
      for (let s = 0; s < sides; s++) this.tri(c, put(i, s, src), put(i, s + 1, src));
    }
    return this;
  }
  private vert(p: THREE.Vector3, n: THREE.Vector3, b: [number, number, number], col: number, k: number, u: number, v: number) {
    this.pos.push(p.x, p.y, p.z); this.nor.push(n.x, n.y, n.z); this.uv.push(u, v); this.col.push(...rgb(col), k); this.si.push(b[0], b[1], 0, 0); this.sw.push(1 - b[2], b[2], 0, 0);
  }
  /** Adds a triangle and turns it outward by its normals. */
  private tri(a: number, b: number, c: number) {
    const v = (i: number) => new THREE.Vector3(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]), n = new THREE.Vector3(this.nor[a * 3] + this.nor[b * 3] + this.nor[c * 3], this.nor[a * 3 + 1] + this.nor[b * 3 + 1] + this.nor[c * 3 + 1], this.nor[a * 3 + 2] + this.nor[b * 3 + 2] + this.nor[c * 3 + 2]);
    const A = v(a), f = v(b).sub(A).cross(v(c).sub(A));
    if (f.dot(n) >= 0) this.idx.push(a, b, c); else this.idx.push(a, c, b);
  }
  blob(c: P3, r: P3, bone: number, col: number, k = 0, seg = 10, f?: (d: THREE.Vector3, p: THREE.Vector3) => void, uv?: (p: THREE.Vector3) => [number, number, number]) {
    const rows = Math.max(5, Math.round(seg * 0.7)), P: THREE.Vector3[][] = [];
    for (let j = 0; j <= rows; j++) { P.push([]); for (let i = 0; i <= seg; i++) { const t = (j / rows) * Math.PI, a = (i / seg) * TAU, d = new THREE.Vector3(Math.sin(t) * Math.cos(a), Math.cos(t), Math.sin(t) * Math.sin(a)), p = new THREE.Vector3(d.x * r[0], d.y * r[1], d.z * r[2]); f?.(d, p); P[j].push(p); } }
    const base = this.pos.length / 3;
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= seg; i++) {
      const p = P[j][i], w = (q: number) => (q + seg) % seg;
      const n = (j === 0 ? new THREE.Vector3(0, 1, 0) : j === rows ? new THREE.Vector3(0, -1, 0) : P[j][w(i + 1)].clone().sub(P[j][w(i - 1)]).cross(P[j + 1][i].clone().sub(P[j - 1][i])).normalize());
      if (n.dot(p) < 0) n.negate();
      const q = uv ? uv(p) : [i / seg, j / rows, k];
      this.vert(p.clone().add(new THREE.Vector3(...c)), n, [bone, bone, 0], col, q[2], q[0], q[1]);
    }
    for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) { const a = base + j * (seg + 1) + i, b = a + seg + 1; this.tri(a, b, a + 1); this.tri(a + 1, b, b + 1); }
    return this;
  }
  /** Solid clump of hair: a flat, pointed hose. */
  lock(pts: P3[], r: number, flat: number, bone: number, col: number, k = 0, tip = 0.06, sides = 7) {
    const n = pts.length - 1;
    return this.hose(pts.map((c, i) => { const t = i / n, w = r * Math.max(tip, Math.sin(Math.PI * (0.22 + 0.78 * t)) * (1 - t * 0.25)); return { c, rx: w, rz: w * flat, b: [bone, bone, 0] as P3, col, k }; }), sides);
  }
  box(c: P3, s: P3, bone: number, col: number, k = 0) {
    const [x, y, z] = c, [w, h, d] = s, e = 0.86;
    return this.hose([{ c: [x, y - h, z], rx: w * e * 1.2, rz: d * e * 1.2, b: [bone, bone, 0], col, k }, { c: [x, y - h * 0.6, z], rx: w * 1.3, rz: d * 1.3, b: [bone, bone, 0], col, k }, { c: [x, y + h * 0.6, z], rx: w * 1.3, rz: d * 1.3, b: [bone, bone, 0], col, k }, { c: [x, y + h, z], rx: w * e * 1.2, rz: d * e * 1.2, b: [bone, bone, 0], col, k }], 4);
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2)); g.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(this.col), 4));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(this.si), 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array(this.sw), 4));
    g.setIndex(this.idx.slice()); return g;
  }
}

/** Skinned mesh whose bones are children of one group, each with a place and a turn. */
export class Rig {
  group = new THREE.Group();
  bones: THREE.Bone[];
  mesh: THREE.SkinnedMesh;
  constructor(bind: P3[], geo: THREE.BufferGeometry, mat: THREE.Material) {
    this.bones = bind.map((p) => { const b = new THREE.Bone(); b.position.set(...p); this.group.add(b); return b; });
    this.mesh = new THREE.SkinnedMesh(geo, mat);
    this.mesh.frustumCulled = false; this.mesh.userData.cast = true;
    this.group.add(this.mesh);
    this.group.updateMatrixWorld(true);
    this.mesh.bind(new THREE.Skeleton(this.bones));
  }
  set(i: number, p: THREE.Vector3, q: THREE.Quaternion) { this.bones[i].position.copy(p); this.bones[i].quaternion.copy(q); }
}

const _d = new THREE.Vector3(), _x = new THREE.Vector3(), _z = new THREE.Vector3(), _m = new THREE.Matrix4();
/** Turn a bone so that its -y runs along d and its -z looks toward front as well as possible. */
export function aim(d: THREE.Vector3, front: THREE.Vector3, out = new THREE.Quaternion()) {
  _d.copy(d).normalize().negate(); // +y
  _x.crossVectors(front, _d); if (_x.lengthSq() < 1e-6) _x.set(1, 0, 0); _x.normalize();
  _z.crossVectors(_x, _d);
  return out.setFromRotationMatrix(_m.makeBasis(_x, _d, _z));
}
/** Two-bone reach. Returns the middle joint; the end is pulled back when the target is too far away. */
export function reach(s: THREE.Vector3, t: THREE.Vector3, a: number, b: number, pole: THREE.Vector3, mid: THREE.Vector3, end: THREE.Vector3) {
  const d = new THREE.Vector3().subVectors(t, s); let l = d.length() || 1e-4; const L = Math.min(l, (a + b) * 0.998); d.multiplyScalar(1 / l); l = L;
  end.copy(s).addScaledVector(d, l);
  const k = (a * a - b * b + l * l) / (2 * l), h = Math.sqrt(Math.max(0, a * a - k * k));
  const p = pole.clone().addScaledVector(d, -pole.dot(d)); if (p.lengthSq() < 1e-6) p.set(0, 0, 1); p.normalize();
  mid.copy(s).addScaledVector(d, k).addScaledVector(p, h);
}

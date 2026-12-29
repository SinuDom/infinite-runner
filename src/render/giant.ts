/** The sleeping mountain: a hand across the road, an ear around the cave, and two eyes beside the stairs. */
import * as THREE from 'three';
import { clamp, clamp01, damp, hypot, lerp, rng, smoothstep, TAU } from '../core/math.ts';
import { breathAt, chestAt, eyeAt, EYE, fingerUp } from '../sim/giant.ts';
import type { GameEvent, World } from '../sim/types.ts';
import { CHEST, EAR, EYES, HAND, spot } from '../world/places.ts';
import { sampleAt } from '../world/route.ts';
import type { Terrain } from '../world/terrain.ts';
import { uni } from './env.ts';
import { K, type Particles } from './fx.ts';
import { cutRock, ROCK_FRAG, rockMat } from './rocks.ts';
import type { Stage } from './stage.ts';
import { toonMaterial, type ToonMat } from './toon.ts';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
type P3 = [number, number, number];

/** Living rock. The painted pattern sticks to each piece while it moves. Place moves the pattern into the right climate. */
function skinRock(name: string, place: P3, extra = '', uniforms: any = {}): ToonMat {
  return toonMaterial({
    name, color: true, uniforms, vhead: 'attribute vec2 aPiece; varying vec3 vLp; varying float vNail, vEnd;', fhead: 'varying vec3 vLp; varying float vNail, vEnd; uniform float uHear;',
    vlocal: `vSeed = aPiece.x; vNail = aPiece.y; vEnd = p.z; vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vLp = p * sc + vec3(${place.map((q) => q.toFixed(1)).join(', ')}) + vSeed * vec3(17.0, 9.0, 13.0);`,
    frag: `vec3 real = wp; wp = vLp; ${ROCK_FRAG} wp = real; if (vNail > 0.5) { albedo = vec3(0.93, 0.86, 0.70) * (0.94 + 0.08 * step(0.5, nz(vLp.xy * 0.2).r)); specS = 0.3; } ${extra}`,
  });
}

/** Many pieces of one rock shape, each lying between two points. */
class Bones {
  mesh: THREE.InstancedMesh; private i = 0; private piece: THREE.InstancedBufferAttribute; private m = new THREE.Matrix4(); private x = V(); private y = V(); private z = V();
  constructor(parent: THREE.Object3D, mat: ToonMat, geo: THREE.BufferGeometry, n: number) {
    const g = geo.clone(), R = rng(n * 7 + 1); this.piece = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2); for (let i = 0; i < n; i++) this.piece.setXY(i, R(), 0); g.setAttribute('aPiece', this.piece);
    this.mesh = new THREE.InstancedMesh(g, mat, n); this.mesh.frustumCulled = false; this.mesh.userData.cast = true; parent.add(this.mesh);
  }
  start() { this.i = 0; }
  nail(i: number) { this.piece.setY(i, 1); }
  /** From a to b with half width w and half height h, turned by roll about its length. */
  put(a: THREE.Vector3, b: THREE.Vector3, w: number, h: number, over = 1.2, roll = 0) {
    this.z.subVectors(b, a); const l = this.z.length() || 1e-3; this.z.divideScalar(l); this.x.set(0, 1, 0).cross(this.z); if (this.x.lengthSq() < 1e-4) this.x.set(1, 0, 0); this.x.normalize(); this.y.crossVectors(this.z, this.x);
    if (roll) { const c = Math.cos(roll), s = Math.sin(roll), x = this.x.clone(); this.x.multiplyScalar(c).addScaledVector(this.y, s); this.y.multiplyScalar(c).addScaledVector(x, -s); }
    this.m.makeBasis(this.x.multiplyScalar(w), this.y.multiplyScalar(h), this.z.multiplyScalar((l / 2) * over)).setPosition((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); this.mesh.setMatrixAt(this.i++, this.m);
  }
  knob(p: THREE.Vector3, r: number, turn = 0) { const c = Math.cos(turn) * r, s = Math.sin(turn) * r; this.m.set(c, 0, s, p.x, 0, r * 0.94, 0, p.y, -s, 0, c, p.z, 0, 0, 0, 1); this.mesh.setMatrixAt(this.i++, this.m); }
  done() { this.mesh.instanceMatrix.needsUpdate = true; }
}

/** The hand. Space: u along the road, h up from it, v to the right. */
class Hand {
  group = new THREE.Group(); private b: Bones; private q = spot(HAND.s, 0); private up = [0, 0, 0, 0]; private vel = [0, 0, 0, 0]; private open = 0; private rest = 0; private slam = 0; fresh = true;
  constructor(scene: THREE.Object3D, private floor: (x: number, z: number) => number) { this.b = new Bones(this.group, skinRock('hand', [20, 24, -300], 'float kn = smoothstep(0.55, 1.0, abs(vEnd)); albedo *= mix(vec3(1.10, 0.95, 0.86), vec3(0.86, 0.66, 0.60), kn * (1.0 - step(0.5, vNail)));'), cutRock(71, 5, 13, [1, 1, 1], 0.24), 44); for (const i of [5, 11, 17, 23]) this.b.nail(i); this.b.nail(28); scene.add(this.group); }
  private p(u: number, h: number, v: number) { const q = this.q; return V(q.x + q.tx * u - q.tz * v, q.y + h, q.z + q.tz * u + q.tx * v); }
  hit() { this.slam = 1; }
  tip(i: number) { return this.p(0, 0.3, HAND.lat[i]); }
  update(w: World, dt: number, time: number, cam: THREE.Vector3, P: Particles) {
    const S = w.S, near = hypot(cam.x - this.q.x, cam.z - this.q.z) < 300; this.group.visible = near; if (!near) { this.fresh = true; return; }
    const g = S.giant, k0 = this.fresh ? 1 : 0; this.open = lerp(this.open, g.open && !g.done ? 1 : 0, k0 || damp(2.4, dt)); this.rest = lerp(this.rest, g.done ? 1 : 0, k0 || damp(1.0, dt)); this.slam *= Math.exp(-5 * dt);
    const mood = g.mood / 100, br = Math.sin(time * 0.7) * 0.05, scratch = this.open * Math.sin(time * 7), left = [0, 1, 2, 3].map((i) => (g.up[i] > 0 ? g.up[i] - w.time : 9));
    const lift = (u: number, h: number, v: number) => this.p(u + this.open * 1.8 + this.rest * 2.0, h + br + this.open * 3.0 + this.rest * 0.2 - this.slam * 0.2, v + this.open * 1.2 + this.rest * 9.2), B = this.b; B.start();
    const wrist = lift(13.4, 5.5, 5.4), hub = lift(11.6, 5.3, 2.4), roots: THREE.Vector3[] = [];
    for (let i = 0; i < 4; i++) {
      const goal = S.phase === 'run' && fingerUp(S, i, w.time) && !g.done ? 1 : 0; if (this.fresh) this.up[i] = goal; this.vel[i] += ((goal - this.up[i]) * 90 - this.vel[i] * (goal ? 9 : 17)) * Math.min(dt, 0.03); this.up[i] += this.vel[i] * Math.min(dt, 0.03);
      // A lifted finger wiggles, and trembles just before it comes down again.
      const k = clamp(this.up[i], -0.05, 1.15), lat = HAND.lat[i], mid = i - 1.5, len = [0.9, 1.05, 1.0, 0.82][i], tick = k * (Math.sin(time * 9 + i * 1.7) * 0.20 + (left[i] < 1.8 && !g.open ? Math.sin(time * 38) * 0.13 : 0)) + scratch * 0.35 * (i % 2 ? 1 : -1);
      const K = lift(7.4 + Math.abs(mid) * 0.35, 4.5 - Math.abs(mid) * 0.22, lat * 0.82 + 0.9), J1 = lift(lerp(4.1, 4.0, k), lerp(5.9, 6.4, k) * lerp(1, len, 0.4) + tick * 0.4, lat * 0.93 + 0.35), J2 = lift(lerp(1.5, 1.2, k), lerp(3.9, 6.4, k) + tick, lat), rest = this.floor(0, 0);
      let T = lift(lerp(-0.05, -1.6, k), lerp(0.42, 5.0, k) + tick * 1.5, lat + (1 - k) * 0); if (this.rest > 0.02 || this.open > 0.02) { const f = this.floor(T.x, T.z); if (f > -900) T.y = Math.max(T.y, f + 0.45); } void rest;
      const r = [0.70, 0.80, 0.78, 0.64][i]; B.put(K, J1, r * 1.10, r * 1.06, 1.24, i); B.put(J1, J2, r * 1.0, r * 0.98, 1.24, i * 2 + 1); B.put(J2, T, r * 0.92, r * 0.88, 1.20, i + 2); B.knob(J1, r * 1.22, i); B.knob(J2, r * 1.12, i + 1);
      // The nail lies on the outer side of the last joint.
      const d = T.clone().sub(J2).normalize(), out = V(-this.q.tx, 0.25, -this.q.tz).addScaledVector(d, V(this.q.tx, -0.25, this.q.tz).dot(d)).normalize(), n0 = J2.clone().lerp(T, 0.62).addScaledVector(out, r * 0.80), n1 = T.clone().addScaledVector(d, 0.25).addScaledVector(out, r * 0.66); B.put(n0, n1, r * 0.72, 0.16, 1.25); roots.push(K);
      if (k > 0.4 && Math.random() < dt * 3) P.add(K_LEAF, T, [(Math.random() - 0.5) * 1.5, -0.5, (Math.random() - 0.5) * 1.5], [0.10, 0.08], 1.2, 0xa59a84, { g: 9, drag: 0.1 });
    }
    // Thumb, back of the hand, wrist and arm.
    const t0 = lift(10.8, 4.9, -1.2), t1 = lift(9.4, 4.4 + this.open * 0.8, -3.7), t2 = lift(8.3, lerp(1.0, 3.2, this.open), -5.0 + this.open * 0.4 + this.rest * 1.5); B.put(t0, t1, 1.1, 1.05, 1.25, 1); B.knob(t1, 1.02); B.put(t1, t2, 0.95, 0.9, 1.15, 2); B.knob(t2, 0.85); { const d = t2.clone().sub(t1).normalize(), o = this.p(0, 0, 0).sub(this.p(1, 0, 0.5)).normalize(); B.put(t1.clone().lerp(t2, 0.7).addScaledVector(o, 0.8), t2.clone().addScaledVector(d, 0.35).addScaledVector(o, 0.72), 0.6, 0.13); }
    roots.forEach((r, i) => { B.put(r, wrist, 1.35, 1.0, 1.10, i); B.knob(r, 1.12, i * 2); }); B.put(lift(8.2, 4.9, 0.6), wrist, 3.1, 0.95, 1.1); B.knob(hub, 2.0, 1);
    const e1 = this.p(15.4 + this.rest, 6.4, 11.4 + this.open * 0.8 + this.rest * 2.4), e2 = this.p(17.6, 8.2, 18.5), e3 = this.p(20, 9.5, 27); B.knob(wrist, 1.9, 2); B.put(wrist, e1, 1.95, 1.8, 1.22); B.knob(e1, 2.25, 1); B.put(e1, e2, 2.5, 2.3, 1.22, 1); B.knob(e2, 2.9); B.put(e2, e3, 3.4, 3.1, 1.2, 2); while ((B as any).i < 44) B.put(e2, e3, 1, 1); B.done();
    // It is warm: a little mist rises between the fingers.
    if (Math.random() < dt * (1.2 + mood * 3)) { const m = lift(6 + Math.random() * 5, 3.4, (Math.random() - 0.5) * 6); P.add(K_PUFF, m, [0, 0.5, 0], [0.25, 1.3], 3, 0xf3e6d2, { a: 0.22, g: -0.05 }); }
    this.fresh = false;
  }
}
const K_LEAF = K.Leaf, K_PUFF = K.Puff;

/** A long shell between two curves, folded like an ear. */
function earGeometry() {
  // Outer rim and inner fold as seen from the road: to the right, up.
  const outer: P3[] = [[4.6, 6.6, 0], [6.6, 9.3, 0], [5.0, 12.0, 0], [1.0, 13.4, 0], [-3.6, 13.2, 0], [-7.4, 11.4, 0], [-9.6, 8.4, 0], [-10.2, 5.2, 0], [-9.6, 2.6, 0], [-8.8, 0.8, 0], [-7.6, -0.8, 0]], inner: P3[] = [[3.4, 6.4, 0], [4.0, 8.0, 0], [2.6, 9.4, 0], [0.2, 10.0, 0], [-2.4, 9.8, 0], [-4.6, 8.6, 0], [-5.9, 6.6, 0], [-6.3, 4.4, 0], [-6.3, 2.6, 0], [-6.2, 0.9, 0], [-6.0, -0.8, 0]];
  const H = new THREE.CatmullRomCurve3(outer.map((p) => V(...p))), A = new THREE.CatmullRomCurve3(inner.map((p) => V(...p))), N = 64, prof: [number, number][] = [[-0.42, 4.5], [-0.20, 1.6], [-0.06, 0.1], [0.06, -0.45], [0.18, -0.1], [0.30, 0.7], [0.45, 1.3], [0.60, 1.2], [0.74, 0.4], [0.86, -0.7], [0.97, -1.35], [1.08, -1.45], [1.20, -1.0], [1.28, 0.1], [1.26, 1.8], [1.10, 4.8]], R = rng(9), pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [], M1 = prof.length;
  const bump = Array.from({ length: 14 }, () => [R() * 6, R() * 1.4, R()]);
  for (let i = 0; i <= N; i++) { const t = i / N, h = H.getPoint(t), a = A.getPoint(t), end = Math.min(1, t * 8, (1 - t) * 14 + 0.5), lobe = smoothstep(0.78, 0.94, t); prof.forEach(([w, d], j) => { const f = Math.sin(t * 23 + j * 0.9) * 0.10 + Math.sin(t * 57 + j * 2.1) * 0.06 + (bump[(i >> 3) % 14][2] - 0.5) * 0.28, p = a.clone().lerp(h, w + (w > 0.8 ? f * 0.25 : 0)); pos.push(p.x, p.y + (w > 0.8 ? f * 0.4 : 0), (d < 0 ? d * end * (1 + f) - lobe * (w > 0.3 ? 0.7 : 0) : d + (w > 0.3 && w < 0.7 ? -lobe * 1.7 : 0)) + f * 0.4); uv.push(t * 26, w); col.push(w > 0.9 && w < 1.15 ? 0.35 : 0, R(), 0, 0); }); }
  for (let i = 0; i < N; i++) for (let j = 0; j < M1 - 1; j++) { const a = i * M1 + j, b = a + M1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aColor', new THREE.Float32BufferAttribute(col, 4)); g.setIndex(idx);
  // Half the faces keep their own plane, so it still looks hewn.
  const f = g.toNonIndexed(); g.computeVertexNormals(); f.computeVertexNormals(); const smooth = g.attributes.normal, flat = f.attributes.normal, n = V(), m = V(); for (let i = 0; i < idx.length; i++) { n.fromBufferAttribute(smooth, idx[i]).multiplyScalar(0.62).addScaledVector(m.fromBufferAttribute(flat, i), 0.38).normalize(); flat.setXYZ(i, n.x, n.y, n.z); } return f;
}

/** Half a stone ball with thick edges. */
function lidGeometry(seed: number) {
  const nu = 40, nv = 14, R = rng(seed), planes: [THREE.Vector3, number][] = []; for (let i = 0; i < 20; i++) { const y = i / 20, a = i * 2.39996 + R() * 0.6, q = Math.sqrt(1 - y * y); planes.push([V(Math.cos(a) * q, y, Math.sin(a) * q), 1.07 - 0.12 * R()]); }
  const pos: number[] = [], col: number[] = [], idx: number[] = []; const at = (u: number, v: number, inner: boolean) => { const a = (u / nu) * TAU, e = (v / nv) * (Math.PI / 2 + 0.05), d = V(Math.sin(e) * Math.cos(a), Math.cos(e), Math.sin(e) * Math.sin(a)); let r = 1.10; for (const [n, k] of planes) { const q = n.dot(d); if (q > 0.2) r = Math.min(r, k / q); } r = Math.max(r, 1.02); if (inner) r = 1.0; else if (v > nv - 2) r += 0.045; pos.push(d.x * r, d.y * r, d.z * r); col.push(v > nv - 3 && !inner ? 0.5 : 0.1, R(), 0, 0); };
  for (let v = 0; v <= nv; v++) for (let u = 0; u <= nu; u++) at(u, v, false); for (let u = 0; u <= nu; u++) at(u, nv, true);
  for (let v = 0; v <= nv; v++) for (let u = 0; u < nu; u++) { const a = v * (nu + 1) + u, b = a + nu + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aColor', new THREE.Float32BufferAttribute(col, 4)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}

class Eye {
  group = new THREE.Group(); private ball: THREE.Mesh; private up: THREE.InstancedMesh; private low: THREE.InstancedMesh; private u = { uLook: { value: V(0, 0, 1) }, uOpen: { value: 0 }, uAnger: { value: 0 }, uHear: { value: 0 } }; private look = V(0, -0.1, 1); at: THREE.Vector3; static R = 5.2; open = 0;
  constructor(scene: THREE.Object3D, private sd: number, lid: ToonMat) {
    const q = spot(EYES.s, sd * EYES.lat), R = Eye.R; this.at = V(q.x, q.y + 1.6, q.z); this.group.position.copy(this.at); this.group.rotation.y = -sd * 0.46; scene.add(this.group);
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(R, 40, 26), toonMaterial({ name: 'eye', uniforms: this.u, vhead: 'varying vec3 vD;', vlocal: 'vD = normalize(position);', fhead: 'varying vec3 vD; uniform vec3 uLook; uniform float uOpen, uAnger;', rim: 0.2, edge: 0.05, frag: `
      vec3 d = normalize(vD), l = normalize(uLook); float a = acos(clamp(dot(d, l), -1.0, 1.0)); vec3 sx = normalize(cross(vec3(0.0, 1.0, 0.0), l)), sy = cross(l, sx); vec2 q = vec2(dot(d, sx), dot(d, sy)); float an = atan(q.y, q.x);
      float iris = 1.0 - smoothstep(0.66, 0.685, a), ray = nz(vec2(an * 1.6, a * 0.35)).b * 0.6 + nz(vec2(an * 4.1, a * 0.2 + 0.4)).g * 0.4; vec3 amber = mix(vec3(1.0, 0.80, 0.30), vec3(0.93, 0.44, 0.10), smoothstep(0.16, 0.60, a + (ray - 0.5) * 0.24)); amber = mix(amber, vec3(1.0, 0.34, 0.12), uAnger * 0.45); amber = mix(amber, vec3(0.36, 0.13, 0.07), smoothstep(0.61, 0.64, a));
      float slit = mix(0.13, 0.055, uAnger), pupil = 1.0 - smoothstep(0.93, 1.02, length(vec2(q.x / slit, q.y / 0.40)));
      vec3 white = vec3(0.90, 0.82, 0.66); float vein = 1.0 - smoothstep(0.012, 0.03, abs(nz(d.xy * 0.21 + 0.3).r - 0.5)); white = mix(white, vec3(0.86, 0.50, 0.32), vein * smoothstep(0.7, 1.2, a) * 0.8);
      albedo = mix(white, amber, iris); albedo = mix(albedo, vec3(0.06, 0.03, 0.05), pupil * iris); emit = amber * iris * (1.0 - pupil) * (0.42 + 0.25 * ray) * uOpen + white * 0.12 * uOpen;
      float shine = 1.0 - smoothstep(0.10, 0.115, length(q - vec2(-0.20, 0.24))); shine = max(shine, 1.0 - smoothstep(0.04, 0.05, length(q - vec2(0.17, -0.20)))); albedo = mix(albedo, vec3(1.0), shine); emit += vec3(0.8) * shine * uOpen; edge = 0.0; haze = 0.75;` })); this.ball.userData.cast = true; this.group.add(this.ball);
    const mk = (seed: number) => { const g = lidGeometry(seed), m = new THREE.InstancedMesh(g, lid, 1); g.setAttribute('aPiece', new THREE.InstancedBufferAttribute(new Float32Array([seed * 0.13, 0]), 2)); m.setMatrixAt(0, new THREE.Matrix4().makeScale(R, R, R)); m.frustumCulled = false; m.userData.cast = true; this.group.add(m); return m; }; this.up = mk(3 + sd); this.low = mk(7 + sd);
    // Brow, cheeks and the shoulder of rock the eye lies in.
    const B = new Bones(this.group, lid, cutRock(77 + sd, 4, 12, [1.05, 0.95, 1], 0.32), 25), Q = rng(5); for (let i = 0; i < 8; i++) { const a = lerp(0.10, 0.93, i / 7) * Math.PI, r = 6.7 + Q() * 0.3; B.knob(V(Math.cos(a) * r * 1.04, Math.sin(a) * r * 0.92 + 0.6, 0.9 + Math.sin(a) * 1.0), 2.0 + Math.sin(a) * 0.75 + Q() * 0.3, Q() * 6); } for (let i = 0; i < 7; i++) { const a = -lerp(0.05, 0.95, i / 6) * Math.PI, r = 6.5; B.knob(V(Math.cos(a) * r * 1.05, Math.sin(a) * r * 0.95, 0.2 + Q() * 0.4), 2.2 + Q() * 0.5, Q() * 6); }
    for (const [x, y, z, r] of [[0, -3, -5.5, 7.6], [sd * 6, -6, -5, 8.0], [-sd * 3, -10, -4, 7.4], [sd * 2, -13, -1, 9.0], [sd * 9, -13, -6, 8.5], [0, 2.2, -5.4, 6.2], [sd * 6.6, 0.4, -4.4, 5.4], [-sd * 5.2, -1.6, -4.6, 4.6], [-sd * 1, -11, -10, 9.5], [sd * 5, -9, -12, 9]] as [number, number, number, number][]) B.knob(V(x, y, z), r, Q() * 6); B.done();
  }
  update(k: number, target: THREE.Vector3, dt: number, time: number, mood: number, k2: number) {
    const near = this.group.visible; if (!near) return; this.open = k; const l = target.clone().sub(this.at).applyAxisAngle(V(0, 1, 0), -this.group.rotation.y).normalize(); l.x = clamp(l.x, -0.62, 0.62); l.y = clamp(l.y, -0.45, 0.35); l.z = Math.max(l.z, 0.55); l.normalize(); this.look.lerp(l, damp(7, dt)).normalize(); this.u.uLook.value.copy(this.look).add(V(Math.sin(time * 13) * 0.012, Math.cos(time * 17) * 0.008, 0)).normalize();
    this.u.uOpen.value = clamp01(k * 1.6); this.u.uAnger.value = mood; const e = Math.sin(time * 0.62) * 0.012, angry = mood * 0.20;
    this.up.rotation.set(-k * 0.82 - e, 0, this.sd * angry * 0.8, 'ZXY'); this.up.rotation.x += angry * 0.6 * k; this.low.rotation.set(Math.PI + k * 0.42, 0, 0); void k2; this.ball.visible = k > 0.004;
  }
}

export class GiantView {
  private hand: Hand; private ear: THREE.Mesh; private earMat: ToonMat; private eyes: Eye[]; private lidMat: ToonMat; private k = 0; private rumble = 0; private snort = 0; private hear = { value: 0 }; breath = 0; private earAt = spot(EAR.s, 0);
  constructor(private stage: Stage, t: Terrain) {
    const sc = stage.scene; this.hand = new Hand(sc, (x, z) => t.height(x, z));
    this.earMat = toonMaterial({ name: 'ear', color: true, side: THREE.DoubleSide, uniforms: { uHear: this.hear }, fhead: 'uniform float uHear;', frag: `${ROCK_FRAG} float ew = vUv.y, fold = smoothstep(0.22, 0.42, ew) * (1.0 - smoothstep(0.62, 0.78, ew)); albedo *= 1.0 - 0.28 * fold; albedo *= mix(vec3(1.14, 0.94, 0.84), vec3(1.02, 0.74, 0.66), fold); float vn = abs(nz(vec2(vUv.x * 0.021, ew * 0.24)).r - 0.5), ve = (1.0 - smoothstep(0.010, 0.026, vn)) * smoothstep(0.02, 0.2, ew) * (1.0 - smoothstep(0.85, 1.0, ew)); emit += mix(vec3(0.16, 0.62, 0.70), vec3(1.0, 0.42, 0.14), uHear) * ve * (0.45 + 0.55 * uHear) * (0.65 + 0.35 * sin(uTime * (2.0 + uHear * 8.0) - vUv.x * 0.5));` });
    const g = earGeometry(), q = spot(EAR.s + 0.4, 0); this.ear = new THREE.Mesh(g, this.earMat); this.ear.position.set(q.x, q.y, q.z); this.ear.rotation.y = q.yaw; this.ear.scale.z = -1; this.ear.userData.cast = true; sc.add(this.ear); g.computeBoundingSphere();
    this.lidMat = skinRock('lid', [0, 135, -800], '', { uHear: this.hear }); (this.hand as any).b.mesh.material.uniforms.uHear = this.hear; this.eyes = [-1, 1].map((s) => new Eye(sc, s, this.lidMat)); void rockMat;
    for (const e of this.eyes) { const f = V(0, 0, 9).applyAxisAngle(V(0, 1, 0), e.group.rotation.y).add(e.at); stage.built.lights.push({ x: f.x, y: f.y, z: f.z, r: 26, c: [0.75, 0.42, 0.12], on: () => clamp01(this.k * 1.4) }); }
  }
  /** Where the ground lies right now because of the breathing. */
  static lift(x: number, z: number) { const b = uni.uBreath.value; if (b.w <= 0.0005) return 0; const k = Math.max(0, 1 - ((x - b.x) ** 2 + (z - b.y) ** 2) / (b.z * b.z)); return b.w * k * k * (3 - 2 * k); }
  update(w: World, dt: number, time: number, cam: THREE.Vector3, cartS: number, P: Particles) {
    const S = w.S, run = S.phase === 'run', mood = S.giant.mood / 100, b = breathAt(w.time), felt = chestAt(cartS); this.breath = run ? b.v * felt : 0;
    // The chest rises for everybody who looks at it, a little more once it is grumpy.
    const near = hypot(cam.x - CHEST.x, cam.z - CHEST.z) < 260 && S.phase !== 'lobby'; uni.uBreath.value.set(CHEST.x, CHEST.z, CHEST.r, near ? b.v * (0.42 + mood * 0.16) : 0);
    if (felt > 0.4 && b.dir < -0.3 && Math.random() < dt * 14) { const s = cartS + (Math.random() - 0.4) * 26, q = spot(clamp(s, CHEST.a, CHEST.b), 2.0 + Math.random() * 1.5), g = q.y; P.add(K.Puff, { x: q.x, y: g + 0.1, z: q.z }, [(Math.random() - 0.5) * 0.6, 1.5, (Math.random() - 0.5) * 0.6], [0.25, 1.7], 2.2, 0xffe9cf, { a: 0.34, g: -0.1 }); }
    this.hand.update(w, dt, time, cam, P);
    // Ear: listens harder the louder it gets, and twitches.
    const en = hypot(cam.x - this.earAt.x, cam.z - this.earAt.z) < 260; this.ear.visible = en; if (en) { this.hear.value = lerp(this.hear.value, clamp01(w.noise / 60), damp(5, dt)); const tw = S.giant.twitch ? w.time - S.giant.twitch : 9, k = tw >= 0 && tw < 1.2 ? Math.sin(tw * 34) * (1 - tw / 1.2) : 0; this.ear.rotation.z = k * 0.035 + Math.sin(time * 0.5) * 0.003; this.ear.rotation.x = k * 0.03; }
    // Eyes follow the team.
    const goal = eyeAt(S, w.time), look = S.carry.step === 1 ? V(sampleAt(w.rig.s).x, sampleAt(w.rig.s).y + 1, sampleAt(w.rig.s).z) : V(w.cart.x, w.cart.y + 1.4, w.cart.z); this.k = lerp(this.k, goal, damp(goal > this.k ? 16 : 9, dt)); if (goal === 0 && this.k < 0.003) this.k = 0; const fin = S.phase === 'ending' || S.phase === 'results';
    for (const e of this.eyes) { e.group.visible = fin || hypot(cam.x - e.at.x, cam.z - e.at.z) < 420; e.update(this.k, fin && S.end.step >= 4 ? cam : look, dt, time, fin ? 0 : mood, 0); if (S.giant.eye && w.time - S.giant.eye < EYE.warn && Math.random() < dt * 22) { const a = Math.random() * TAU; P.add(K.Puff, { x: e.at.x + Math.cos(a) * 5, y: e.at.y + (Math.random() - 0.3) * 5, z: e.at.z + 5 }, [0, -1.5, 1], [0.3, 1.4], 1.6, 0xf2f6ff, { a: 0.7, g: 2 }); } }
    this.snort -= dt; if (this.snort > 0) for (let i = 0; i < 3; i++) { const sd = Math.random() < 0.5 ? -1 : 1, q = spot(EYES.s + 4, sd * 5.5); P.add(K.Puff, { x: q.x, y: q.y + 0.8, z: q.z }, [sd * 2 + (Math.random() - 0.5) * 3, 1 + Math.random() * 2, 15 + Math.random() * 6], [0.5, 3.2], 1.5, 0xf6efe4, { a: 0.5, drag: 0.5 }); }
    this.rumble = Math.max(0, this.rumble - dt);
  }
  event(e: GameEvent, w: World, P: Particles) {
    const at = { x: e.x ?? w.cart.x, y: e.y ?? w.cart.y, z: e.z ?? w.cart.z };
    switch (e.k) {
      case 'fingerdown': { const q = this.hand.tip(e.i); this.hand.hit(); P.burst(K.Puff, q, 14, 2.6, 1.2, [0.2, 0.9], 0.9, 0xc9bda5, { a: 0.75 }); break; }
      case 'handslam': for (let i = 0; i < 4; i++) P.burst(K.Puff, this.hand.tip(i), 14, 3.2, 1.6, [0.25, 1.1], 1.1, 0xc9bda5, { a: 0.8 }); this.hand.hit(); break;
      case 'tickle': P.burst(K.Star, at, 12, 1.8, 1.8, [0.15, 0.02], 0.8, 0xffd9ec, { g: -0.5 }); break;
      case 'handopen': P.burst(K.Leaf, at, 40, 4, 2, [0.14, 0.10], 1.8, [0xa59a84, 0x7f9a55], { g: 9 }, 5); P.burst(K.Puff, at, 16, 3, 1, [0.4, 1.8], 1.4, 0xd8cdb6, { a: 0.6 }, 4); break;
      case 'quake': for (let i = 0; i < 22; i++) P.burst(K.Puff, { x: at.x + (Math.random() - 0.5) * 18, y: at.y + 0.2, z: at.z + (Math.random() - 0.5) * 18 }, 1, 0.8, 2.2, [0.3, 1.3], 1.3, 0xc9bda5, { a: 0.6 }); break;
      case 'twitch': for (let i = 0; i < 26; i++) P.add(K.Puff, { x: at.x + (Math.random() - 0.5) * 12, y: at.y + 2 + Math.random() * 3, z: at.z + (Math.random() - 0.5) * 12 }, [0, -2, 0], [0.12, 0.6], 2, 0x8d98a2, { a: 0.6, g: 1, drag: 0.4 }); break;
      case 'glare': this.snort = 1.6; break;
    }
  }
  reset() { this.k = 0; this.snort = 0; this.hand.fresh = true; }
}

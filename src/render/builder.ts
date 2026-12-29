/** A small workshop for hand-made shapes: bevelled boxes, beams, tubes and turned parts in one mesh. */
import * as THREE from 'three';
import { rng, TAU } from '../core/math.ts';
import { toonMaterial, type ToonMat, type ToonOpts } from './toon.ts';

export const M = { matte: 0, glow: 0.3, wood: 0.5, cloth: 0.6, stone: 0.7, brick: 0.8, relic: 0.9, metal: 1 } as const;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
type P3 = [number, number, number];

export class Builder {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; col: number[] = []; idx: number[] = [];
  m = new THREE.Matrix4(); private stack: THREE.Matrix4[] = [];
  private c: P3 = [0.8, 0.8, 0.8]; private k = 0;
  R = rng(7);
  /** Colour as hex and kind of surface. */
  ink(hex: number, kind: number = 0) { this.c = [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255]; this.k = kind; return this; }
  /** Relic stone that wakes when the cart has come this far. */
  relic(s: number, variant = 0) { this.c = [s / 1400, variant, 1]; this.k = M.relic; return this; }
  at(x: number, y: number, z: number, yaw = 0, pitch = 0, roll = 0, s = 1, f?: () => void) {
    this.stack.push(this.m.clone());
    this.m.multiply(new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ')), V(s, s, s)));
    if (f) { f(); this.pop(); }
    return this;
  }
  pop() { this.m = this.stack.pop(); return this; }
  v(p: THREE.Vector3, n: THREE.Vector3, u: number, v: number) {
    const q = p.clone().applyMatrix4(this.m), r = n.clone().transformDirection(this.m);
    this.pos.push(q.x, q.y, q.z); this.nor.push(r.x, r.y, r.z); this.uv.push(u, v); this.col.push(...this.c, this.k);
    return this.pos.length / 3 - 1;
  }
  face(ps: THREE.Vector3[], uvs?: number[][], n?: THREE.Vector3) {
    n ??= ps[1].clone().sub(ps[0]).cross(ps[2].clone().sub(ps[0])).normalize();
    const b = ps.map((p, i) => this.v(p, n, uvs ? uvs[i][0] : p.x + p.z, uvs ? uvs[i][1] : p.y));
    for (let i = 1; i < b.length - 1; i++) this.idx.push(b[0], b[i], b[i + 1]);
    return this;
  }
  /** Box with worn edges. Centre at the local origin plus (x, y, z). u runs along the longest side. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, bev = Math.min(w, h, d) * 0.12, taper = 1) {
    const H = [w / 2, h / 2, d / 2], ax = w >= h && w >= d ? 0 : h >= d ? 1 : 2, off = this.R() * 7;
    const corner = (sx: number, sy: number, sz: number, inset: number) => {
      // inset: which axis keeps its full reach
      const s = [sx, sy, sz], p = s.map((q, i) => q * (H[i] - (i === inset ? 0 : bev)));
      const t = sy > 0 ? taper : 1;
      return V(x + p[0] * t, y + p[1], z + p[2] * t);
    };
    const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d2: THREE.Vector3, n?: THREE.Vector3) => {
      const uvOf = (p: THREE.Vector3) => { if (this.k === M.relic || this.k === M.brick) return [p.x + p.z, p.y - y + h / 2]; const q = [p.x - x, p.y - y, p.z - z]; const o = [0, 1, 2].filter((i) => i !== ax); return [q[ax] + off, q[o[0]] + q[o[1]] * 1.0]; };
      let N = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
      const out = V((a.x + c.x) / 2 - x, (a.y + c.y) / 2 - y, (a.z + c.z) / 2 - z);
      let q = [a, b, c, d2]; if (N.dot(out) < 0) { q = [d2, c, b, a]; N.negate(); }
      this.face(q, q.map(uvOf), n ?? N);
    };
    for (let i = 0; i < 3; i++) for (const s of [-1, 1]) {
      const j = (i + 1) % 3, k = (i + 2) % 3;
      const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const q = [0, 0, 0]; q[i] = s; q[j] = a; q[k] = b; return corner(q[0], q[1], q[2], i); });
      quad(c[0], c[1], c[2], c[3]);
    }
    if (bev > 0.004) for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3, k = (i + 2) % 3;
      for (const a of [-1, 1]) for (const b of [-1, 1]) {
        const mk = (e: number, ins: number) => { const q = [0, 0, 0]; q[i] = e; q[j] = a; q[k] = b; return corner(q[0], q[1], q[2], ins); };
        quad(mk(-1, j), mk(1, j), mk(1, k), mk(-1, k));
      }
    }
    if (bev > 0.03) for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      const a = corner(sx, sy, sz, 0), b = corner(sx, sy, sz, 1), c = corner(sx, sy, sz, 2);
      this.face(sx * sy * sz > 0 ? [a, b, c] : [a, c, b]);
    }
    return this;
  }
  /** Square timber from a to b. */
  beam(a: P3, b: P3, w: number, h = w, bev = 0.02) {
    const A = V(...a), B = V(...b), d = B.clone().sub(A), l = d.length();
    this.stack.push(this.m.clone());
    const up = Math.abs(d.y) > l * 0.98 ? V(0, 0, 1) : V(0, 1, 0);
    const z = d.clone().normalize(), xx = up.clone().cross(z).normalize(), y = z.clone().cross(xx);
    this.m.multiply(new THREE.Matrix4().makeBasis(xx, y, z).setPosition(A.add(B).multiplyScalar(0.5)));
    this.box(0, 0, 0, w, h, l, bev);
    return this.pop();
  }
  /** Turned part around y. Points are [radius, height]. Sharp corners appear when smooth is off. */
  lathe(pts: [number, number][], sides = 12, smooth = true, arc = TAU, start = 0) {
    const ring = (i: number, n: [number, number]) => {
      const b = this.pos.length / 3;
      for (let s = 0; s <= sides; s++) { const a = start + (s / sides) * arc, c = Math.cos(a), q = Math.sin(a); this.v(V(c * pts[i][0], pts[i][1], q * pts[i][0]), V(c * n[0], n[1], q * n[0]).normalize(), (s / sides) * arc * Math.max(0.2, pts[i][0]), len[i]); }
      return b;
    };
    const len = [0]; for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const nrm = (i: number, j: number): [number, number] => { const dx = pts[j][0] - pts[i][0], dy = pts[j][1] - pts[i][1], l = Math.hypot(dx, dy) || 1; return [dy / l, -dx / l]; };
    let prev = -1;
    for (let i = 0; i < pts.length - 1; i++) {
      const n = nrm(i, i + 1);
      let n0 = n, n1 = n;
      if (smooth) {
        const mix = (a: [number, number], b: [number, number]): [number, number] => (a[0] * b[0] + a[1] * b[1] > 0.55 ? [a[0] + b[0], a[1] + b[1]] : a);
        if (i > 0) n0 = mix(n, nrm(i - 1, i)); if (i < pts.length - 2) n1 = mix(n, nrm(i + 1, i + 2));
      }
      const a = ring(i, n0), b = ring(i + 1, n1);
      for (let s = 0; s < sides; s++) this.idx.push(a + s, b + s, a + s + 1, a + s + 1, b + s, b + s + 1);
    }
    void prev;
    return this;
  }
  cyl(x: number, y: number, z: number, r0: number, r1: number, h: number, sides = 10) {
    this.at(x, y, z); this.lathe([[0.001, 0], [r0, 0], [r1, h], [0.001, h]], sides); return this.pop();
  }
  ball(x: number, y: number, z: number, r: number, sy = 1, detail = 2) {
    const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, b = this.pos.length / 3;
    for (let i = 0; i < p.count; i++) { const n = V(p.getX(i), p.getY(i), p.getZ(i)); this.v(V(x + n.x * r, y + n.y * r * sy, z + n.z * r), V(n.x, n.y / sy, n.z).normalize(), n.x * r, n.y * r); this.idx.push(b + i); }
    return this;
  }
  tube(pts: P3[], r: number | number[], sides = 6, closed = false) {
    const P = pts.map((p) => V(...p)), b = this.pos.length / 3; let len = 0;
    let side = V(0, 1, 0);
    P.forEach((p, i) => {
      const d = P[Math.min(i + 1, P.length - 1)].clone().sub(P[Math.max(0, i - 1)]).normalize();
      if (i === 0) side = Math.abs(d.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0);
      const x = side.clone().addScaledVector(d, -side.dot(d)); if (x.lengthSq() < 1e-3) { x.set(Math.abs(d.y) > 0.9 ? 1 : 0, Math.abs(d.y) > 0.9 ? 0 : 1, 0).addScaledVector(d, -(Math.abs(d.y) > 0.9 ? d.x : d.y)); } x.normalize(); const y = d.clone().cross(x); side = x;
      if (i) len += p.distanceTo(P[i - 1]);
      const rr = Array.isArray(r) ? r[i] : r;
      for (let s = 0; s <= sides; s++) { const a = (s / sides) * TAU, n = x.clone().multiplyScalar(Math.cos(a)).addScaledVector(y, Math.sin(a)); this.v(p.clone().addScaledVector(n, rr), n, len, (s / sides) * TAU * rr); }
    });
    for (let i = 0; i < P.length - 1; i++) for (let s = 0; s < sides; s++) { const a = b + i * (sides + 1) + s, c = a + sides + 1; this.idx.push(a, a + 1, c, a + 1, c + 1, c); }
    if (!closed) for (const e of [0, P.length - 1]) { const c = this.v(P[e], e ? P[e].clone().sub(P[e - 1]).normalize() : P[0].clone().sub(P[1]).normalize(), 0, 0), q = b + e * (sides + 1); for (let s = 0; s < sides; s++) this.idx.push(...(e ? [c, q + s, q + s + 1] : [c, q + s + 1, q + s])); }
    return this;
  }
  /** Double-sided cloth sheet from corner points: free is how far each row may flutter. */
  cloth(a: P3, b: P3, c: P3, d: P3, nx = 4, ny = 4, free0 = 0, free1 = 1) {
    const [A, B, C, D] = [a, b, c, d].map((q) => V(...q)), base = this.pos.length / 3;
    const n = B.clone().sub(A).cross(D.clone().sub(A)).normalize();
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const u = i / nx, v = j / ny; const p = A.clone().lerp(B, u).lerp(D.clone().lerp(C, u), v); this.v(p, n, u, free0 + (free1 - free0) * v); }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const q = base + j * (nx + 1) + i; this.idx.push(q, q + 1, q + nx + 1, q + 1, q + nx + 2, q + nx + 1); }
    return this;
  }
  add(g: THREE.BufferGeometry) {
    const p = g.attributes.position, n = g.attributes.normal, b = this.pos.length / 3;
    for (let i = 0; i < p.count; i++) this.v(V().fromBufferAttribute(p, i), V().fromBufferAttribute(n, i), p.getX(i) + p.getZ(i), p.getY(i));
    if (g.index) for (let i = 0; i < g.index.count; i++) this.idx.push(b + g.index.getX(i)); else for (let i = 0; i < p.count; i++) this.idx.push(b + i);
    return this;
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(this.col), 4));
    g.setIndex(this.idx.slice()); g.computeBoundingSphere();
    return g;
  }
  mesh(mat: THREE.Material, cast = true) {
    const m = new THREE.Mesh(this.geo(), mat);
    m.userData.cast = cast;
    return m;
  }
}

/** Carved wave pattern of the ancient builders. Returns dark cord lines in x and glowing lines in y. */
export const RELIC = /* glsl */ `
vec2 relicLines(vec2 u, float variant) {
  float cord = abs(fract(u.y * 5.2 + sin(u.x * 5.0) * 0.22) - 0.5);
  float dark = 1.0 - smoothstep(0.05, 0.10, cord);
  float s = abs(fract(u.x * 0.85 + 0.27 * sin(u.y * 2.1 + variant * 2.0)) - 0.5);
  float body = smoothstep(0.32, 0.36, fract(u.y * 0.36 + 0.1)) * (1.0 - smoothstep(0.93, 0.97, fract(u.y * 0.36 + 0.1)));
  float w = 0.030;
  float glow = (1.0 - smoothstep(w, w + 0.018, s)) * body;
  float ring = abs(fract(u.y * 0.36 + 0.1) - 0.15);
  glow = max(glow, 1.0 - smoothstep(0.020, 0.032, ring));
  return vec2(dark, glow);
}
vec3 relicGlow(float awake) { return mix(vec3(1.0, 0.62, 0.22), vec3(0.42, 0.90, 1.0), awake); }
`;

export function paintMaterial(extra: Partial<ToonOpts> = {}): ToonMat {
  return toonMaterial({
    name: 'paint', side: THREE.DoubleSide, ...extra, color: true,
    fhead: RELIC + (extra.fhead ?? ''),
    vworld: /* glsl */ `
      if (aColor.a > 0.55 && aColor.a < 0.65) { // cloth
        float g = uWind.z * 0.5 + uWind.w, t = uTime * (3.2 + g * 2.0) + w.x * 1.7 + w.z * 1.3;
        float k = uv.y;
        w.xz += uWind.xy * k * (0.10 + 0.45 * g) + vec2(-uWind.y, uWind.x) * sin(t - k * 3.0) * 0.12 * k * (0.5 + g);
        w.y += k * k * (0.18 * g) + sin(t * 1.3 - k * 4.0) * 0.05 * k;
        vN = normalize(vN + vec3(-uWind.y, 0.0, uWind.x) * cos(t - k * 3.0) * 0.35 * k);
      }
      ${extra.vworld ?? ''}`,
    frag: /* glsl */ `
      albedo = vColor.rgb; float kind = vColor.a;
      vec4 q = nz(vec2(wp.x + wp.z * 0.7, wp.y + wp.z * 0.3) * 0.19);
      float near = 1.0 - smoothstep(25.0, 70.0, distance(wp, uCam));
      float cold = smoothstep(-552.0, -562.0, wp.z) * (1.0 - uFocus.w);
      if (kind < 0.1) { albedo *= 0.96 + 0.08 * smoothstep(0.44, 0.56, q.b); rimS = 0.28; }
      else if (kind < 0.4) { emit = albedo * 1.15; albedo *= 0.2; rimS = 0.0; }
      else if (kind < 0.55) { // painted timber: long grain, a few dark splits
        float g = nz(vec2(vUv.x * 0.055, vUv.y * 0.75)).a, g2 = nz(vec2(vUv.x * 0.02, vUv.y * 0.45 + 0.3)).b;
        albedo *= 0.88 + 0.20 * smoothstep(0.42, 0.56, g2);
        albedo *= 1.0 - 0.30 * smoothstep(0.66, 0.70, g) * near;
        albedo = mix(albedo, vec3(0.90, 0.935, 0.985), smoothstep(0.80, 0.86, n.y + (q.g - 0.5) * 0.4) * cold * 0.9);
        rimS = 0.30;
      } else if (kind < 0.65) { albedo *= 0.95 + 0.08 * step(0.5, fract(vUv.y * 9.0)) * near; rimS = 0.18; tintMul = vec3(1.08, 1.0, 1.0); }
      else if (kind < 0.75) { // worn stone
        vec4 r = nz(vec2(wp.x * 0.8 + wp.z * 0.75, wp.y * 0.9) * 0.30);
        albedo *= 0.93 + 0.12 * smoothstep(0.44, 0.52, q.r);
        float dent = smoothstep(0.79, 0.81, r.b * 0.65 + r.a * 0.35) * near;
        edge += dent * 1.2; albedo *= 1.0 - 0.08 * dent;
        float cap = n.y + (q.b - 0.5) * 0.5, lowK = 1.0 - smoothstep(-430.0, -455.0, wp.z);
        float dry; vec3 g = grassRoot(wp.xz, vec4(0.0), dry);
        albedo = mix(albedo, mix(g, vec3(0.62, 0.74, 0.28), 0.5), smoothstep(0.78, 0.84, cap) * lowK * 0.95);
        albedo = mix(albedo, vec3(0.90, 0.935, 0.985), smoothstep(0.80, 0.86, cap) * cold);
        rimS = 0.32;
      } else if (kind < 0.85) { // bricks
        vec2 b = vec2(vUv.x, vUv.y) / vec2(0.46, 0.2); b.x += 0.5 * mod(floor(b.y), 2.0);
        vec2 e = abs(fract(b) - 0.5); float id = nz(floor(b) * 0.137 + 0.02).r;
        albedo *= 0.80 + 0.36 * id;
        albedo = mix(albedo, vec3(0.70, 0.64, 0.55), max(smoothstep(0.45, 0.475, e.x), smoothstep(0.40, 0.45, e.y)) * near);
      } else if (kind < 0.95) { // carved relic stone
        float awake = smoothstep(vColor.r * 1400.0 - 4.0, vColor.r * 1400.0 + 3.0, uWake) ;
        vec2 l = relicLines(vUv, vColor.g);
        albedo = mix(vec3(0.60, 0.545, 0.44), vec3(0.70, 0.645, 0.53), smoothstep(0.45, 0.55, q.r));
        albedo = mix(albedo, vec3(0.90, 0.935, 0.985), smoothstep(0.80, 0.86, n.y + (q.g - 0.5) * 0.4) * cold);
        albedo *= 1.0 - 0.30 * l.x * near;
        vec3 gl = relicGlow(awake);
        float on = mix(0.55, 1.0, awake) * (0.88 + 0.12 * sin(uTime * 1.7 + wp.x + wp.z)) * step(abs(n.y), 0.75);
        emit = gl * l.y * on * 1.25; albedo *= 1.0 - l.y * 0.7 * on;
        rimS = 0.3;
      } else { // polished metal: dark base, hard bands that slide with the view
        vec3 v = normalize(uCam - wp), r = reflect(-v, n);
        float b1 = smoothstep(0.34, 0.40, r.y) * (1.0 - smoothstep(0.62, 0.66, r.y)), b2 = smoothstep(-0.42, -0.36, r.y) * (1.0 - smoothstep(-0.12, -0.08, r.y));
        albedo = albedo * (0.80 + 0.55 * b1 + 0.18 * b2);
        specS = 0.7; rimS = 0.5;
        float warm = smoothstep(0.25, 0.45, vColor.r - vColor.b); tintMul = mix(tintMul, vec3(1.35, 1.10, 0.80), warm); emit += vColor.rgb * 0.10 * warm; // bronze stays golden in the dark
      }
      ${extra.frag ?? ''}`,
  });
}

/** Trees, ferns, bushes, mushrooms. Each leaf clump borrows one smooth normal, so it shades as one shape. */
import * as THREE from 'three';
import { rng, TAU, lerp } from '../core/math.ts';
import type { Props } from '../world/props.ts';
import { Scatter } from './scatter.ts';
import { fernTexture, leafTexture, pineTexture } from './textures.ts';
import { toonMaterial } from './toon.ts';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Collects triangles. kind: 0 leaves, 1 bark, 2 solid inner leaves. sway grows toward the tips. */
class Mesher {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; col: number[] = []; idx: number[] = [];
  v(p: THREE.Vector3, n: THREE.Vector3, u: number, v: number, kind: number, sway: number, shade = 0.5, r = 0) {
    this.pos.push(p.x, p.y, p.z); this.nor.push(n.x, n.y, n.z); this.uv.push(u, v); this.col.push(kind, sway, shade, r);
    return this.pos.length / 3 - 1;
  }
  quad(c: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, n: (p: THREE.Vector3) => THREE.Vector3, sway: number, shade: number, r: number, kind = 0) {
    const i = this.pos.length / 3;
    for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const p = c.clone().addScaledVector(a, s).addScaledVector(b, t); this.v(p, n(p), s * 0.5 + 0.5, t * 0.5 + 0.5, kind, sway, shade, r); }
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  tube(pts: THREE.Vector3[], rad: number[], sides: number, kind = 1) {
    const base = this.pos.length / 3;
    pts.forEach((p, i) => {
      const d = pts[Math.min(i + 1, pts.length - 1)].clone().sub(pts[Math.max(0, i - 1)]).normalize();
      const x = Math.abs(d.x) > 0.9 ? V(0, 0, 1) : V(1, 0, 0), a = x.clone().cross(d).normalize(), b = d.clone().cross(a);
      for (let s = 0; s <= sides; s++) { const q = (s / sides) * TAU, n = a.clone().multiplyScalar(Math.cos(q)).addScaledVector(b, Math.sin(q)); this.v(p.clone().addScaledVector(n, rad[i]), n, s / sides * 3, i, kind, 0); }
    });
    for (let i = 0; i < pts.length - 1; i++) for (let s = 0; s < sides; s++) { const a = base + i * (sides + 1) + s, b = a + sides + 1; this.idx.push(a, a + 1, b, a + 1, b + 1, b); }
  }
  blob(c: THREE.Vector3, r: THREE.Vector3, detail: number, n: (p: THREE.Vector3) => THREE.Vector3, sway: number, shade: number) {
    const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, base = this.pos.length / 3;
    for (let i = 0; i < p.count; i++) { const q = V(p.getX(i), p.getY(i), p.getZ(i)).multiply(r).add(c); this.v(q, n(q), 0, 0, 2, sway, shade); this.idx.push(base + i); }
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(this.col), 4));
    g.setIndex(this.idx);
    return g;
  }
}

const SWAY = /* glsl */ `
  { float g = nz(org.xz * 0.012 - uWind.xy * uTime * 0.045).r; float gust = smoothstep(0.40, 0.75, g) * uWind.z + uWind.w;
    float ph = uTime * 1.5 + org.x * 0.7 + org.z * 0.4;
    float k = aColor.y;
    w.xz += uWind.xy * k * (0.05 + 0.16 * gust + 0.05 * sin(ph));
    w += vec3(sin(ph * 2.3 + p.y * 3.0), cos(ph * 2.9 + p.x * 4.0) * 0.6, cos(ph * 2.1 + p.x * 3.0)) * k * (0.012 + 0.03 * gust); }`;

/** Broad, round tree: short thick trunk and a few big clumps with a ragged leafy edge. */
function roundTree(seed: number, lod: number, bush = false) {
  const R = rng(seed), m = new Mesher();
  const clumps: { c: THREE.Vector3; r: number }[] = [];
  if (bush) { clumps.push({ c: V(0, 0.42, 0), r: 0.62 }, { c: V(0.5, 0.3, 0.12), r: 0.44 }, { c: V(-0.42, 0.28, -0.22), r: 0.42 }); } else {
    clumps.push({ c: V(0, 4.9, 0), r: 1.75 });
    const k = 6, o = R() * TAU;
    for (let i = 0; i < k; i++) { const a = o + (i / k) * TAU + (R() - 0.5) * 0.4, d = 1.45 + R() * 0.35; clumps.push({ c: V(Math.cos(a) * d, 3.65 + R() * 0.9, Math.sin(a) * d), r: 1.2 + R() * 0.35 }); }
    const lean = (R() - 0.5) * 0.5, tp = [V(0, -0.3, 0), V(0.03, 0.5, 0), V(lean * 0.4, 1.7, 0.05), V(lean, 3.3, 0)];
    m.tube(lod > 1 ? [tp[0], tp[2], tp[3]] : tp, lod > 1 ? [0.36, 0.26, 0.2] : [0.52, 0.34, 0.27, 0.2], lod === 0 ? 8 : 5);
    if (lod < 2) for (const c of clumps.slice(1, 5)) m.tube([V(lean * 0.6, 2.2, 0), c.c.clone().lerp(V(lean, 2.9, 0), 0.45), c.c], [0.15, 0.10, 0.05], 5);
    if (lod < 2) for (let i = 0; i < 4; i++) { const a = i * 1.7 + R(); m.tube([V(0, 0.28, 0), V(Math.cos(a) * 0.55, -0.02, Math.sin(a) * 0.55), V(Math.cos(a) * 0.95, -0.3, Math.sin(a) * 0.95)], [0.22, 0.15, 0.06], 5); }
  }
  const mid = bush ? V(0, 0.1, 0) : V(0, 3.6, 0);
  for (const { c, r } of clumps) {
    // The normal mixes the clump's own sphere with the shape of the whole crown.
    const nn = (p: THREE.Vector3) => p.clone().sub(c).normalize().multiplyScalar(0.72).add(p.clone().sub(mid).normalize().multiplyScalar(0.45)).normalize();
    const sway = bush ? 0.35 : 0.8;
    m.blob(c, V(r * 0.86, r * 0.80, r * 0.86), lod === 0 ? 1 : 0, nn, sway, 0.3);
    const cards = lod === 0 ? (bush ? 16 : 30) : lod === 1 ? 13 : 6, sz = r * (lod === 0 ? 0.46 : lod === 1 ? 0.66 : 0.92);
    for (let i = 0; i < cards; i++) {
      const y = 1 - 1.72 * ((i + 0.5) / cards), a = i * 2.39996 + seed, q = Math.sqrt(Math.max(0, 1 - y * y));
      const d = V(Math.cos(a) * q, y, Math.sin(a) * q), at = c.clone().addScaledVector(d, r * (0.80 + R() * 0.12)); at.y -= (1 - 0.92) * r;
      // Cards stand partly upright to the surface, which gives the ragged outline.
      const face = d.clone().add(V(R() - 0.5, R() - 0.5, R() - 0.5).multiplyScalar(1.5)).normalize();
      const u = V(0, 1, 0).cross(face); if (u.lengthSq() < 0.01) u.set(1, 0, 0); u.normalize(); const v = face.clone().cross(u);
      const spin = R() * TAU, u2 = u.clone().multiplyScalar(Math.cos(spin)).addScaledVector(v, Math.sin(spin)), v2 = face.clone().cross(u2);
      m.quad(at, u2.multiplyScalar(sz), v2.multiplyScalar(sz), nn, sway * (0.9 + R() * 0.3), 0.35 + R() * 0.5, R());
    }
  }
  return m.geo();
}

/** Tall conifer: tiers of drooping branches around a straight trunk. */
function pine(seed: number, lod: number) {
  const R = rng(seed), m = new Mesher(), H = 10.6;
  m.tube(lod > 1 ? [V(0, -0.4, 0), V(0, 7, 0)] : [V(0, -0.4, 0), V(0, 0.5, 0), V(0.04, 5, 0.03), V(0, 9.6, 0)], lod > 1 ? [0.3, 0.1] : [0.44, 0.29, 0.2, 0.05], lod === 0 ? 8 : 5);
  const tiers = lod === 0 ? 9 : lod === 1 ? 6 : 4;
  const nn = (p: THREE.Vector3) => { const a = V(p.x, 0, p.z), l = a.length() || 1; return a.multiplyScalar(1 / l).multiplyScalar(0.9).add(V(0, 0.44, 0)).normalize(); };
  for (let t = 0; t < tiers; t++) {
    const k = t / (tiers - 1), y = lerp(2.5, H - 0.7, Math.pow(k, 0.92)), len = lerp(2.75, 0.62, Math.pow(k, 0.85)) * (0.92 + R() * 0.16), drop = len * lerp(0.52, 0.95, k);
    if (lod === 2) {
      // Far away: a ragged cone.
      const n = 9, base = m.pos.length / 3, top = V(0, y + len * 1.1, 0);
      m.v(top, V(0, 1, 0), 0, 0, 2, 0.3, 0.5);
      for (let i = 0; i <= n; i++) { const a = ((i % n) / n) * TAU + t, r = len * (i % 2 ? 1.0 : 0.7), p = V(Math.cos(a) * r, y - drop * (i % 2 ? 0.85 : 0.35), Math.sin(a) * r); m.v(p, nn(p), 0, 0, 2, 0.5, 0.5); if (i) m.idx.push(base, base + i + 1, base + i); }
      continue;
    }
    const n = lod === 0 ? Math.round(lerp(10, 5, k)) : Math.round(lerp(7, 4, k)), o = R() * TAU;
    for (let i = 0; i < n; i++) {
      const a = o + (i / n) * TAU + (R() - 0.5) * 0.25, L = len * (0.88 + R() * 0.24), dir = V(Math.cos(a), 0, Math.sin(a)), side = V(-Math.sin(a), 0, Math.cos(a));
      const w = L * lerp(0.52, 0.66, k) * (lod ? 1.35 : 1.1), yy = y + (R() - 0.5) * 0.35, sh = 0.3 + R() * 0.55, r = R(), base = m.pos.length / 3;
      // Three rows: branch root, the bend, and the hanging tip.
      for (const [q, dy, wk, vv] of [[0.04, 0.24, 0.55, 0.06], [0.58, 0.02, 1.0, 0.52], [1.02, -1, 0.8, 0.97]] as const) for (const s of [-1, 1]) {
        const p = dir.clone().multiplyScalar(L * q).addScaledVector(side, s * w * wk); p.y = yy + (dy < 0 ? -drop * 0.72 : dy * L) - Math.abs(s) * L * 0.10;
        m.v(p, nn(p).addScaledVector(side, s * 0.22).normalize(), s * 0.5 + 0.5, vv, 0, 0.25 + q * 0.75, sh, r);
      }
      m.idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2, base + 2, base + 3, base + 4, base + 3, base + 5, base + 4);
    }
    const c = 7, base = m.pos.length / 3, top = V(0, y + len * 0.55, 0);
    m.v(top, V(0, 1, 0), 0, 0, 2, 0.2, 0.1);
    for (let i = 0; i <= c; i++) { const a = ((i % c) / c) * TAU, p = V(Math.cos(a) * len * 0.62, y - drop * 0.30, Math.sin(a) * len * 0.62); m.v(p, nn(p), 0, 0, 2, 0.3, 0.1); if (i) m.idx.push(base, base + i + 1, base + i); }
  }
  return m.geo();
}

function fern(seed: number, lod: number) {
  const R = rng(seed), m = new Mesher(), n = lod ? 4 : 8;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + (R() - 0.5) * 0.5, L = 0.8 + R() * 0.35, dir = V(Math.cos(a), 0, Math.sin(a)), side = V(-Math.sin(a), 0, Math.cos(a)), base = m.pos.length / 3, sh = 0.4 + R() * 0.4;
    [[0, 0, 0], [0.42, 0.52, 0.5], [0.80, 0.50, 0.8], [1.05, 0.22, 1]].forEach(([d, y, v]) => { for (const s of [-1, 1]) { const p = dir.clone().multiplyScalar(d * L).addScaledVector(side, s * 0.22 * L); p.y = y * L; m.v(p, V(dir.x * 0.35, 0.9, dir.z * 0.35).normalize(), s * 0.5 + 0.5, v, 0, 0.1 + v * 0.5, sh, R()); } });
    for (let k = 0; k < 3; k++) { const b = base + k * 2; m.idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
  }
  return m.geo();
}

function mushroom(seed: number) {
  const m = new Mesher(), R = rng(seed);
  for (let i = 0; i < 3; i++) {
    const a = i * 2.2 + R(), d = i ? 0.2 : 0, h = [0.34, 0.22, 0.16][i], x = Math.cos(a) * d, z = Math.sin(a) * d;
    m.tube([V(x, -0.05, z), V(x, h, z)], [0.045, 0.035], 6, 3);
    const rings = [[0.02, 0.10], [0.10, 0.075], [0.15, 0.02], [0.13, -0.01], [0.03, 0]], base = m.pos.length / 3, k = h / 0.34 + 0.2;
    rings.forEach(([r, y], ri) => { for (let s = 0; s <= 9; s++) { const q = (s / 9) * TAU; m.v(V(x + Math.cos(q) * r * k, h + y * k, z + Math.sin(q) * r * k), V(Math.cos(q) * r * 6, ri < 2 ? 1 : ri === 2 ? 0.2 : -1, Math.sin(q) * r * 6).normalize(), s, ri, ri < 3 ? 4 : 3, 0); } });
    for (let ri = 0; ri < rings.length - 1; ri++) for (let s = 0; s < 9; s++) { const q = base + ri * 10 + s; m.idx.push(q, q + 1, q + 10, q + 1, q + 11, q + 10); }
  }
  return m.geo();
}

export function buildFlora(scene: THREE.Object3D, P: Props) {
  const leaves = leafTexture(), needles = pineTexture(), fronds = fernTexture();
  const cut = 'if (vColor.x < 0.5) { float a = texture(uLeaf, vUv).a; if (a < 0.5) discard; }';
  const mat = (tex: THREE.Texture, frag: string, name: string) => toonMaterial({
    name, color: true, side: THREE.DoubleSide, uniforms: { uLeaf: { value: tex } }, fhead: 'uniform sampler2D uLeaf;',
    vworld: SWAY, cut, edge: 0.10,
    frag: /* glsl */ `
      if (!gl_FrontFacing) n = -n; // keep the borrowed clump normal on both sides of a card
      if (vColor.x > 0.5 && vColor.x < 1.5) {
        float bark = nz(vec2(vUv.x * 0.33, wp.y * 0.05)).a;
        albedo = mix(vec3(0.36, 0.235, 0.165), vec3(0.50, 0.345, 0.235), smoothstep(0.42, 0.56, bark));
        if (vUv.y < 0.6) albedo = mix(albedo, vec3(0.42, 0.52, 0.22), smoothstep(0.55, 0.6, nz(wp.xz * 0.3 + wp.y * 0.2).g) * 0.8);
        rimS = 0.25;
      } else {
        float t = vColor.x < 0.5 ? texture(uLeaf, vUv).r : 0.42;
        float leaf = smoothstep(0.40, 0.48, t) * 0.5 + smoothstep(0.56, 0.64, t) * 0.5;
        ${frag}
      }`,
  });
  const oakM = mat(leaves, /* glsl */ `
        float hue = vSeed;
        vec3 a = mix(vec3(0.245, 0.455, 0.150), vec3(0.315, 0.49, 0.135), hue), b = mix(vec3(0.43, 0.665, 0.255), vec3(0.53, 0.695, 0.235), hue);
        albedo = mix(a, b, leaf * 0.75 + (vColor.z - 0.5) * 0.35);
        // Single leaves cross the line between light and shade at different moments.
        edge = 0.16 + (0.5 - t) * 0.62; rimS = 0.18;
        tintMul = vec3(0.86, 1.04, 0.92);
        ao = 0.72 + 0.28 * smoothstep(-0.4, 0.4, n.y + 0.2);`, 'oak');
  const pineM = mat(needles, /* glsl */ `
        vec3 a = mix(vec3(0.165, 0.345, 0.205), vec3(0.205, 0.365, 0.165), vSeed), b = mix(vec3(0.30, 0.52, 0.275), vec3(0.385, 0.555, 0.25), vSeed);
        albedo = mix(a, b, leaf * 0.7 + (vColor.z - 0.5) * 0.3);
        edge = 0.14 + (0.5 - t) * 0.5; rimS = 0.14; tintMul = vec3(0.88, 1.02, 0.96);
        ao = vColor.x < 0.5 ? 0.62 + 0.38 * vUv.y : 0.35;
        // Snow lies on the upper side of the branches from the snowfield on.
        float cold = smoothstep(-536.0, -556.0, wp.z);
        float cover = cold * smoothstep(0.42, 0.50, 1.0 - vUv.y * 0.72 + (t - 0.5) * 0.5) * step(vColor.x, 0.5);
        albedo = mix(albedo, vec3(0.90, 0.94, 0.99), cover);`, 'pine');
  const fernM = mat(fronds, /* glsl */ `
        albedo = mix(vec3(0.24, 0.46, 0.17), vec3(0.47, 0.67, 0.25), leaf * 0.5 + vUv.y * 0.5);
        ao = 0.55 + 0.45 * vUv.y; edge = 0.25; rimS = 0.1;`, 'fern');
  const V3 = [0, 1, 2];
  const G = (f: (s: number, l: number) => THREE.BufferGeometry, seed: number) => V3.map((l) => f(seed, l));
  const spread = (items: Props['oaks'], v: number, k: number) => items.filter((_, i) => i % k === v);
  for (let v = 0; v < 3; v++) {
    const g = G(roundTree, 11 + v * 7);
    new Scatter(scene, spread([...P.oaks, ...P.apples], v, 3), oakM, [{ geo: g[0], to: 34 }, { geo: g[1], to: 95 }, { geo: g[2], to: 900 }], 6);
    const p = G(pine, 5 + v * 9);
    new Scatter(scene, spread([...P.pines, ...P.snowPines], v, 3), pineM, [{ geo: p[0], to: 30 }, { geo: p[1], to: 85 }, { geo: p[2], to: 1100 }], 6);
  }
  new Scatter(scene, P.bushes, oakM, [{ geo: roundTree(3, 0, true), to: 40 }, { geo: roundTree(3, 2, true), to: 220 }], 2);
  new Scatter(scene, P.ferns, fernM, [{ geo: fern(3, 0), to: 22, cast: false }, { geo: fern(4, 1), to: 70, cast: false }], 1);
  const shroomM = toonMaterial({ name: 'shroom', color: true, side: THREE.DoubleSide, frag: 'albedo = vColor.x > 3.5 ? mix(vec3(0.80, 0.34, 0.20), vec3(0.94, 0.86, 0.72), smoothstep(0.62, 0.66, nz(wp.xz * 1.7).a)) : vec3(0.92, 0.86, 0.74);' });
  new Scatter(scene, P.mushrooms, shroomM, [{ geo: mushroom(1), to: 40, cast: false }], 1);
  return { oakM, pineM };
}

/** Ripe apples hang in the trees of the first camp. */
export function apples(P: Props): THREE.InstancedMesh {
  const R = rng(4), list: THREE.Matrix4[] = [];
  for (const t of P.apples) for (let i = 0; i < 16; i++) { const a = R() * TAU, y = 2.9 + R() * 1.6, r = (2.35 + R() * 0.35) * t.s; list.push(new THREE.Matrix4().makeScale(0.11, 0.11, 0.11).setPosition(t.x + Math.cos(a) * r, t.y + y * t.s, t.z + Math.sin(a) * r)); }
  const m = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), toonMaterial({ name: 'apple', frag: 'albedo = vec3(0.86, 0.20, 0.13); specS = 0.5;' }), list.length);
  list.forEach((q, i) => m.setMatrixAt(i, q)); m.computeBoundingSphere();
  return m;
}

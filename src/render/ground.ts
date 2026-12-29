/** Terrain, distant mountains, cave roof, water and grass. */
import * as THREE from 'three';
import { clamp, hypot, lerp, noise2, rng, smoothstep, TAU } from '../core/math.ts';
import { CANYON, CANYON_DEPTH, CAVE_WATER, FAR, GRID, LAKE, POOLS, ROOF, STREAM, STREAM_DEPTH } from '../world/layout.ts';
import { SHAFT } from '../world/route.ts';
import type { Terrain } from '../world/terrain.ts';
import { uni } from './env.ts';
import { toonMaterial, type ToonMat } from './toon.ts';

const TERRAIN_FRAG = /* glsl */ `
  vec4 a = mask1(wp.xz), b = mask2(wp.xz);
  float dist = distance(wp, uCam);
  float fine = 1.0 - smoothstep(30.0, 120.0, dist);
  vec3 q = nz(wp.xz * 0.23).rgb, q2 = nz(wp.xz * 0.051 + 0.4).rgb;
  float up = n.y; rimS = 0.0;
  edge = mix(0.12, 0.26, smoothstep(0.55, 0.9, up));
  // Grass and forest floor.
  float dry;
  vec3 g = grassRoot(wp.xz, b, dry);
  // Short brush strokes keep plain hills lively at a distance.
  float stroke = nz(vec2(wp.x * 0.35, wp.z * 0.12)).b;
  g *= 0.95 + 0.10 * smoothstep(0.40, 0.60, stroke) * (1.0 - fine * a.g);
  // Rock with strata bands, flat planes and painted cracks.
  float side = nz(vec2(wp.x + wp.z, wp.y) * 0.045).g;
  float band = nz(vec2((wp.x - wp.z) * 0.006, wp.y * 0.085 + side * 0.10)).r;
  vec3 rock = mix(vec3(0.60, 0.585, 0.515), vec3(0.745, 0.71, 0.615), smoothstep(0.44, 0.52, band));
  rock = mix(rock, vec3(0.53, 0.535, 0.52), smoothstep(0.60, 0.66, side) * 0.55);
  float steep0 = smoothstep(0.84, 0.70, up);
  if (steep0 > 0.01 && dist < 420.0) {
    float cave0 = smoothstep(0.3, 0.6, b.g);
    vec3 fc = facet(wp, n, steep0 * (1.0 - smoothstep(260.0, 420.0, dist)) * 0.9);
    rock *= 0.93 + 0.14 * fc.y;
    // Worn, light edges on one side and a painted crack in some of the joints.
    rock *= 1.0 + 0.10 * (1.0 - smoothstep(0.03, 0.09, fc.x)) * step(fc.z, 0.6) * steep0;
    rock *= 1.0 - 0.26 * (1.0 - smoothstep(0.0, 0.05 * fc.z, fc.x)) * step(0.78, fc.z) * steep0 * (1.0 - smoothstep(50.0, 130.0, dist));
    rimS = 0.22 * steep0;
  }
  g = mix(g, rock, smoothstep(-546.0, -558.0, wp.z + (q.r - 0.5) * 8.0));
  // Bare earth: worn middle, two cart tracks, ragged edge.
  float lat = (a.r - 0.5) * 12.0;
  vec3 earth = mix(vec3(0.70, 0.565, 0.375), vec3(0.79, 0.665, 0.46), smoothstep(0.42, 0.62, q2.r));
  earth *= 0.97 + 0.05 * smoothstep(0.46, 0.54, q.b);
  float rut = 1.0 - smoothstep(0.10, 0.22, abs(abs(lat + (q2.g - 0.5) * 0.5) - 0.88));
  earth *= 1.0 - 0.17 * rut * smoothstep(0.35, 0.65, b.a);
  // Pebbles.
  vec4 pb = nz(wp.xz * 0.33);
  earth = mix(earth, vec3(0.80, 0.745, 0.62), smoothstep(0.80, 0.83, pb.a * 0.6 + pb.b * 0.4) * 0.75 * fine);
  earth *= 1.0 - 0.13 * smoothstep(0.24, 0.20, pb.a * 0.6 + pb.g * 0.4) * fine;
  vec3 stone = mix(vec3(0.545, 0.53, 0.47), vec3(0.64, 0.62, 0.54), smoothstep(0.42, 0.58, q2.g));
  float steepK = smoothstep(0.80, 0.66, up + (q.g - 0.5) * 0.16);
  vec3 col = g;
  col = mix(col, earth, smoothstep(0.40, 0.56, b.a + (q.r - 0.5) * 0.55));
  // Damp banks and stream beds.
  vec3 bed = mix(vec3(0.60, 0.58, 0.47), vec3(0.45, 0.49, 0.43), smoothstep(0.45, 0.55, q.g));
  float ice = step(wp.z, -600.0) * b.b;
  col = mix(col, bed, smoothstep(0.35, 0.6, b.b) * (1.0 - step(wp.z, -600.0)));
  col = mix(col, rock, steepK);
  // Moss lip where grass meets the rock face.
  col = mix(col, g * 1.06, smoothstep(0.55, 0.62, up) * steepK * smoothstep(0.52, 0.58, q2.b) * (1.0 - b.g));
  // Cave floor and dressed stone.
  float court = step(wp.z, -712.0) * smoothstep(0.3, 0.5, b.g);
  col = mix(col, mix(stone, rock * 0.86, steepK), smoothstep(0.3, 0.6, b.g) * (1.0 - court));
  if (court > 0.0) {
    vec2 t = wp.xz / vec2(1.9, 1.25); t.x += 0.5 * mod(floor(t.y), 2.0);
    vec2 e = abs(fract(t) - 0.5);
    float seam = smoothstep(0.452, 0.478, max(e.x, e.y + 0.0));
    float id = nz(floor(t) * 0.137).r;
    vec3 slab = mix(vec3(0.66, 0.635, 0.575), vec3(0.77, 0.735, 0.655), smoothstep(0.35, 0.65, id));
    slab *= 0.96 + 0.07 * smoothstep(0.45, 0.55, q.g);
    slab *= 1.0 - 0.30 * seam * fine;
    slab = mix(slab, vec3(0.86, 0.90, 0.97), smoothstep(0.66, 0.74, q2.r) * 0.8);
    col = mix(col, slab, court * smoothstep(0.8, 0.9, up));
  }
  // Snow.
  float sn = smoothstep(0.42, 0.58, a.b + (q.r - 0.5) * 0.5) * smoothstep(0.50, 0.68, up + (q.g - 0.5) * 0.2) * (1.0 - court);
  vec3 snow = vec3(0.90, 0.935, 0.985) * (0.97 + 0.04 * smoothstep(0.45, 0.55, nz(wp.xz * vec2(0.035, 0.09)).g));
  vec4 tr = texture(uTrail, (wp.xz - uTrailPos.xy) * uTrailPos.z + 0.5);
  float inTrail = step(max(abs(wp.x - uTrailPos.x), abs(wp.z - uTrailPos.y)) * uTrailPos.z, 0.48);
  snow = mix(snow, vec3(0.66, 0.75, 0.90), smoothstep(0.15, 0.55, tr.r) * inTrail * 0.85);
  col = mix(col, snow, sn);
  float glit = step(0.985, nz(wp.xz * 1.9).a) * step(0.6, nz(wp.xz * 0.7 + uCam.xz * 0.05).b);
  emit += uSunColor * glit * sn * fine * 0.45;
  if (ice > 0.25) {
    float k = smoothstep(0.3, 0.55, ice + (q.r - 0.5) * 0.3);
    float l1 = abs(nz(wp.xz * 0.055).r - 0.5), l2 = abs(nz(wp.xz * 0.10 + 0.3).g - 0.5);
    vec3 ic = mix(vec3(0.46, 0.66, 0.78), vec3(0.60, 0.78, 0.87), smoothstep(0.45, 0.55, q2.r));
    ic = mix(ic, vec3(0.86, 0.95, 1.0), max(1.0 - smoothstep(0.0, 0.012, l1), 0.6 * (1.0 - smoothstep(0.0, 0.016, l2))));
    ic = mix(ic, vec3(0.90, 0.945, 0.99), smoothstep(0.58, 0.64, q2.g) * 0.85);
    col = mix(col, ic, k);
    vec3 r = reflect(normalize(wp - uCam), n);
    emit += (uSunColor * smoothstep(0.9965, 0.998, dot(r, uSunDir) + (nz(wp.xz * vec2(0.05, 0.4)).r - 0.5) * 0.006) * 0.55 + uZen * 0.12) * k;
    edge = mix(edge, 0.05, k);
  }
  albedo = col;
  ao = a.a;
`;

export const heightTextures = (t: Terrain, noise: THREE.Texture) => {
  const h = new THREE.DataTexture(t.h, GRID.nx, GRID.nz, THREE.RedFormat, THREE.FloatType);
  h.needsUpdate = true;
  const m = (d: Uint8Array) => {
    const x = new THREE.DataTexture(d, GRID.nx, GRID.nz, THREE.RGBAFormat);
    x.minFilter = x.magFilter = THREE.LinearFilter; x.needsUpdate = true;
    return x;
  };
  uni.uHeight.value = h; uni.uM1.value = m(t.m1); uni.uM2.value = m(t.m2); uni.uNoise.value = noise;
};

/** Near terrain in 48 m squares with three detail levels. */
export class Ground {
  group = new THREE.Group();
  mat: ToonMat;
  private chunks: { x: number; z: number; lods: THREE.Mesh[]; r: number }[] = [];
  detail = 1;
  constructor(t: Terrain) {
    this.mat = toonMaterial({ frag: TERRAIN_FRAG, name: 'ground', rim: 0 });
    this.mat.depthMat.side = THREE.DoubleSide;
    const S = 48;
    const { nx, nz, x0, z0 } = GRID, H = t.h;
    const at = (i: number, j: number) => H[clamp(j, 0, nz - 1) * nx + clamp(i, 0, nx - 1)];
    for (let cz = 0; cz < nz - 1; cz += S) for (let cx = 0; cx < nx - 1; cx += S) {
      const w = Math.min(S, nx - 1 - cx), d = Math.min(S, nz - 1 - cz);
      const lods: THREE.Mesh[] = [];
      for (const step of [1, 3, 8]) {
        const I: number[] = []; for (let i = 0; i < w; i += step) I.push(i); I.push(w);
        const J: number[] = []; for (let j = 0; j < d; j += step) J.push(j); J.push(d);
        // One extra ring hangs down as a skirt and hides cracks between detail levels.
        const cols = I.length + 2, rows = J.length + 2;
        const pos = new Float32Array(cols * rows * 3), nor = new Float32Array(cols * rows * 3);
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
          const ii = I[clamp(c - 1, 0, I.length - 1)], jj = J[clamp(r - 1, 0, J.length - 1)];
          const skirt = c === 0 || r === 0 || c === cols - 1 || r === rows - 1;
          const gi = cx + ii, gj = cz + jj, k = (r * cols + c) * 3;
          const border = gi === 0 || gj === 0 || gi === nx - 1 || gj === nz - 1;
          pos[k] = x0 + gi; pos[k + 1] = at(gi, gj) - (skirt ? (border ? 26 : 0.6 + step * 0.45) : 0); pos[k + 2] = z0 + gj;
          const e = step === 1 ? 1 : 2;
          const dx = (at(gi - e, gj) - at(gi + e, gj)) / (2 * e), dz = (at(gi, gj - e) - at(gi, gj + e)) / (2 * e), l = Math.hypot(dx, 1, dz);
          nor[k] = dx / l; nor[k + 1] = 1 / l; nor[k + 2] = dz / l;
        }
        const idx: number[] = [];
        for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
          const a = r * cols + c, b = a + 1, e = a + cols, f = e + 1;
          // Split along the shorter diagonal: cleaner cliffs.
          if (Math.abs(pos[a * 3 + 1] - pos[f * 3 + 1]) < Math.abs(pos[b * 3 + 1] - pos[e * 3 + 1])) idx.push(a, e, f, a, f, b); else idx.push(a, e, b, b, e, f);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
        g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(cols * rows * 2), 2));
        g.setIndex(idx.length > 65535 * 3 ? new THREE.BufferAttribute(new Uint32Array(idx), 1) : new THREE.BufferAttribute(new Uint16Array(idx), 1));
        g.computeBoundingSphere();
        const m = new THREE.Mesh(g, this.mat);
        m.matrixAutoUpdate = false; m.visible = false;
        m.userData.cast = true;
        this.group.add(m);
        lods.push(m);
      }
      this.chunks.push({ x: x0 + cx + w / 2, z: z0 + cz + d / 2, lods, r: 34 });
    }
  }
  update(cam: THREE.Vector3) {
    for (const c of this.chunks) {
      const d = hypot(cam.x - c.x, cam.z - c.z) - c.r;
      const l = d < 46 * this.detail ? 0 : d < 190 * this.detail ? 1 : 2;
      c.lods.forEach((m, i) => (m.visible = i === l));
    }
  }
}

/** Peaks and hills around the playable mountain, pale with distance. */
export function farLand(t: Terrain): THREE.Group {
  const grp = new THREE.Group();
  const mat = toonMaterial({
    name: 'far', depth: false, rim: 0, edge: 0.2,
    frag: /* glsl */ `
      float dry; vec4 none = vec4(0.0);
      vec3 g = grassRoot(wp.xz, none, dry);
      g *= 0.94 + 0.12 * smoothstep(0.42, 0.58, nz(vec2(wp.x * 0.021, wp.z * 0.009)).b);
      float q = nz(wp.xz * 0.006).g, q3 = nz(wp.xz * 0.02).b;
      g = mix(g, vec3(0.33, 0.50, 0.28), smoothstep(0.52, 0.60, q + (q3 - 0.5) * 0.2) * 0.7);
      vec3 rock = mix(vec3(0.60, 0.585, 0.53), vec3(0.70, 0.67, 0.59), smoothstep(0.45, 0.55, nz(vec2(wp.x * 0.001, wp.y * 0.012 + q * 0.08)).r));
      float hh = wp.y + (q - 0.5) * 60.0 + (q3 - 0.5) * 40.0;
      float rockK = smoothstep(0.80, 0.70, n.y + (q3 - 0.5) * 0.12 - smoothstep(120.0, 320.0, hh) * 0.20);
      albedo = mix(g, rock, rockK);
      float snowLine = mix(150.0, 235.0, smoothstep(900.0, 1500.0, distance(wp.xz, vec2(0.0, -420.0))));
      snowLine = mix(snowLine, 96.0, smoothstep(-530.0, -590.0, wp.z) * (1.0 - smoothstep(500.0, 900.0, abs(wp.x))) * step(-1500.0, wp.z));
      albedo = mix(albedo, vec3(0.90, 0.93, 0.98), smoothstep(snowLine - 8.0, snowLine + 14.0, hh) * smoothstep(0.42, 0.60, n.y + (q3 - 0.5) * 0.25));
      rimS = 0.0;
      // The great mountain keeps a little more of its colour than plain distance would allow.
      haze = mix(0.90, 0.80, (1.0 - smoothstep(500.0, 1000.0, distance(wp.xz, vec2(0.0, -900.0)))));
    `,
  });
  const make = (step: number, r0: number, r1: number) => {
    const n = Math.floor((FAR.n - 1) / step) + 1;
    const pos = new Float32Array(n * n * 3), nor = new Float32Array(n * n * 3);
    const H = (i: number, j: number) => t.far[clamp(j, 0, FAR.n - 1) * FAR.n + clamp(i, 0, FAR.n - 1)];
    const x1 = GRID.x0 + GRID.nx - 1, z1 = GRID.z0 + GRID.nz - 1;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const gi = i * step, gj = j * step, k = (j * n + i) * 3;
      const x = FAR.x0 + gi * FAR.cell, z = FAR.z0 + gj * FAR.cell;
      let h = H(gi, gj);
      // Meet the detailed ground from just below.
      const dx = Math.max(GRID.x0 - x, x - x1, 0), dz = Math.max(GRID.z0 - z, z - z1, 0), d = hypot(dx, dz);
      if (d === 0) h -= 14; else if (d < 40) h -= 2.5 * (1 - d / 40);
      const e = Math.max(1, step >> 1);
      const nx_ = (H(gi - e, gj) - H(gi + e, gj)) / (2 * e * FAR.cell), nz_ = (H(gi, gj - e) - H(gi, gj + e)) / (2 * e * FAR.cell), l = Math.hypot(nx_, 1, nz_);
      pos[k] = x; pos[k + 1] = h; pos[k + 2] = z; nor[k] = nx_ / l; nor[k + 1] = 1 / l; nor[k + 2] = nz_ / l;
    }
    const idx: number[] = [];
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
      const a = j * n + i, k = a * 3, S = step * FAR.cell;
      const x = pos[k], z = pos[k + 2], r = hypot(x + S / 2, z + S / 2 + 420);
      if (r < r0 - S * 0.75 || r > r1) continue;
      if (x > GRID.x0 + 2 && x + S < x1 - 2 && z > GRID.z0 + 2 && z + S < z1 - 2) continue;
      idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * n * 2), 2));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
    const m = new THREE.Mesh(g, mat);
    m.frustumCulled = false; m.matrixAutoUpdate = false;
    grp.add(m);
  };
  make(1, 0, 900);
  make(2, 900, 1e5);
  return grp;
}

/** Cave ceiling and the hill above it, closed at the edges. */
/** Ceiling height and coverage, spread outwards a little so that edges stay clean. */
export function roofTexture(t: Terrain) {
  const { nx, nz } = ROOF, d = new Float32Array(nx * nz * 2); let h = Float32Array.from(t.ceil, (v) => (v > 20 ? v : 0)); const on = Uint8Array.from(h, (v) => +(v > 0));
  for (let r = 0; r < 3; r++) { const q = h.slice(); for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i; if (h[k]) continue; let s = 0, n = 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) { const x = i + a, y = j + b; if (x < 0 || y < 0 || x >= nx || y >= nz) continue; const v = h[y * nx + x]; if (v) { s += v; n++; } } if (n) { q[k] = s / n; if (r < 1) on[k] = 1; } } h = q; }
  for (let k = 0; k < nx * nz; k++) { d[k * 2] = h[k]; d[k * 2 + 1] = on[k]; }
  const half = new Uint16Array(d.length); for (let k = 0; k < d.length; k++) half[k] = THREE.DataUtils.toHalfFloat(d[k]);
  const T = new THREE.DataTexture(half, nx, nz, THREE.RGFormat, THREE.HalfFloatType); T.minFilter = T.magFilter = THREE.LinearFilter; T.needsUpdate = true; uni.uRoof.value = T;
}

export function caveRoof(t: Terrain): THREE.Mesh {
  const { nx, nz, x0, z0, cell } = ROOF;
  const pos: number[] = [], idx: number[] = [];
  const has = (i: number, j: number) => i >= 0 && j >= 0 && i < nx && j < nz && t.ceil[j * nx + i] > 20;
  const vert = (i: number, j: number, top: boolean) => {
    const k = j * nx + i;
    pos.push(x0 + i * cell, top ? t.outer[k] : t.ceil[k], z0 + j * cell);
    return pos.length / 3 - 1;
  };
  const tops = new Map<number, number>(), lows = new Map<number, number>();
  const T = (i: number, j: number) => { const k = j * nx + i; if (!tops.has(k)) tops.set(k, vert(i, j, true)); return tops.get(k); };
  const L = (i: number, j: number) => { const k = j * nx + i; if (!lows.has(k)) lows.set(k, vert(i, j, false)); return lows.get(k); };
  const full = (i: number, j: number) => has(i, j) && has(i + 1, j) && has(i, j + 1) && has(i + 1, j + 1);
  const wall = (ai: number, aj: number, bi: number, bj: number) => {
    const a = vert(ai, aj, true), b = vert(bi, bj, true), c = vert(ai, aj, false), d = vert(bi, bj, false);
    idx.push(a, c, b, b, c, d);
  };
  for (let j = -1; j < nz; j++) for (let i = -1; i < nx; i++) {
    if (full(i, j)) {
      idx.push(T(i, j), T(i, j + 1), T(i + 1, j), T(i + 1, j), T(i, j + 1), T(i + 1, j + 1));
      idx.push(L(i, j), L(i + 1, j), L(i, j + 1), L(i + 1, j), L(i + 1, j + 1), L(i, j + 1));
      if (!full(i, j - 1)) wall(i + 1, j, i, j);
      if (!full(i, j + 1)) wall(i, j + 1, i + 1, j + 1);
      if (!full(i - 1, j)) wall(i, j, i, j + 1);
      if (!full(i + 1, j)) wall(i + 1, j + 1, i + 1, j);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  const m = new THREE.Mesh(g, toonMaterial({
    name: 'roof', rim: 0, side: THREE.DoubleSide,
    frag: /* glsl */ `
      float side = nz(vec2(wp.x + wp.z, wp.y) * 0.045).g, q = nz(wp.xz * 0.09).r;
      float band = nz(vec2((wp.x - wp.z) * 0.006, wp.y * 0.085 + side * 0.10)).r;
      vec3 rock = mix(vec3(0.56, 0.55, 0.49), vec3(0.70, 0.67, 0.585), smoothstep(0.44, 0.54, band));
      float dry; vec3 g = grassRoot(wp.xz, vec4(0.0), dry);
      float up0 = n.y; if (up0 < 0.8 && distance(wp, uCam) < 150.0) { vec3 fc = facet(up0 < -0.5 ? wp.xzy : wp, n, 0.8); rock *= 0.92 + 0.16 * fc.y; rock *= 1.0 - 0.3 * (1.0 - smoothstep(0.012, 0.03, fc.x)) * step(0.45, fc.z); }
      albedo = mix(rock, g, smoothstep(0.62, 0.74, up0 + (q - 0.5) * 0.2));
      albedo = mix(albedo, vec3(0.90, 0.93, 0.985), smoothstep(-508.0, -526.0, wp.z + (q - 0.5) * 16.0) * smoothstep(0.45, 0.6, up0));
      edge = 0.18;`,
  }));
  m.matrixAutoUpdate = false;
  m.userData.cast = true;
  return m;
}

/** Streams, pools and the waterfall. */
export class Water {
  group = new THREE.Group();
  constructor(t: Terrain) {
    const mat = toonMaterial({
      name: 'water', depth: false, transparent: true, depthWrite: true, rim: 0, uniforms: { uHeight: uni.uHeight },
      vhead: 'attribute vec3 aFlow; varying vec3 vFlow;', vlocal: 'vFlow = aFlow;',
      fhead: /* glsl */ `varying vec3 vFlow; uniform sampler2D uHeight;`,
      frag: /* glsl */ `
        float bed = texture(uHeight, gridUv(wp.xz)).r;
        { // smooth height lookup
          vec2 g = (wp.xz - vec2(-170.0, -960.0)); vec2 f = fract(g); ivec2 i = ivec2(floor(g));
          bed = mix(mix(texelFetch(uHeight, i, 0).r, texelFetch(uHeight, i + ivec2(1, 0), 0).r, f.x), mix(texelFetch(uHeight, i + ivec2(0, 1), 0).r, texelFetch(uHeight, i + ivec2(1, 1), 0).r, f.x), f.y);
        }
        float deep = clamp(wp.y - bed, 0.0, 6.0);
        vec2 fl = vFlow.xy; float sp = vFlow.z;
        vec2 along = wp.xz - fl * uTime * sp;
        float r1 = nz(along * 0.11).b, r2 = nz(along * 0.27 + 0.3).a;
        vec3 shallow = vec3(0.42, 0.78, 0.74), mid = vec3(0.16, 0.56, 0.68), dark = vec3(0.09, 0.34, 0.52);
        vec3 c = mix(shallow, mid, smoothstep(0.18, 0.62, deep)); c = mix(c, dark, smoothstep(0.8, 3.0, deep));
        c *= 0.95 + 0.10 * smoothstep(0.45, 0.55, r1);
        // Foam: a broken white line at the shore and streaks where the water runs.
        float foam = 1.0 - smoothstep(0.05, 0.13, deep + (r2 - 0.5) * 0.16);
        foam = max(foam, smoothstep(0.735, 0.76, r2) * smoothstep(0.1, 0.5, sp) * 0.9);
        foam = max(foam, (1.0 - smoothstep(0.0, 0.02, abs(deep - 0.24 - 0.05 * sin(uTime * 0.9 + wp.x * 0.7) + (r1 - 0.5) * 0.12))) * 0.65);
        vec3 v = normalize(wp - uCam);
        vec3 rn = normalize(vec3((r1 - 0.5) * 0.35, 1.0, (r2 - 0.5) * 0.35));
        vec3 r = reflect(v, rn);
        float fres = pow(1.0 - max(dot(-v, n), 0.0), 3.0);
        vec3 sky = mix(uHor, uZen, smoothstep(0.0, 0.6, r.y));
        float cv = caveAt(wp);
        c = mix(c, sky, fres * 0.65 * (1.0 - cv));
        albedo = mix(c, vec3(0.96, 0.98, 0.98), foam);
        emit += uSunColor * smoothstep(0.978, 0.986, dot(r, uSunDir)) * 0.9 * (1.0 - cv);
        emit += vec3(0.05, 0.22, 0.28) * cv * (0.35 + 0.3 * smoothstep(0.6, 0.63, r1));
        alpha = mix(mix(0.42, 0.93, smoothstep(0.05, 1.1, deep)), 1.0, max(foam, fres * 0.6));
        edge = -0.2;`,
    });
    const ribbon = (L: number[][], depth: number, w: number, sp: number) => {
      const pos: number[] = [], flow: number[] = [], idx: number[] = [];
      const pts: number[][] = [];
      for (let i = 0; i < L.length - 1; i++) { const k = Math.ceil(hypot(L[i + 1][0] - L[i][0], L[i + 1][2] - L[i][2]) / 5); for (let j = 0; j < k; j++) pts.push(L[i].map((v, c) => lerp(v, L[i + 1][c], j / k))); }
      pts.push(L[L.length - 1]);
      pts.forEach((p, i) => {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
        let dx = b[0] - a[0], dz = -(b[2] - a[2]); const l = hypot(dx, dz); dx /= l; dz /= l;
        const s = L[0][1] > L[L.length - 1][1] ? 1 : -1;
        for (const o of [-1, -0.33, 0.33, 1]) { pos.push(p[0] - dz * o * w, p[1] + depth, -p[2] + dx * o * w); flow.push(dx * s, dz * s, sp); }
        if (i) for (let c = 0; c < 3; c++) { const q = (i - 1) * 4 + c; idx.push(q, q + 1, q + 4, q + 1, q + 5, q + 4); }
      });
      this.add(pos, flow, idx, mat);
    };
    ribbon(STREAM, STREAM_DEPTH, 11, 0.9);
    ribbon(CANYON, CANYON_DEPTH, 12, 1.6);
    const disc = (e: number, n: number, y: number, r: number) => {
      const pos = [e, y, -n], flow = [0.3, 0.1, 0.06], idx: number[] = [];
      for (let i = 0; i < 28; i++) { const a = (i / 28) * TAU; pos.push(e + Math.cos(a) * r, y, -n + Math.sin(a) * r); flow.push(0.3, 0.1, 0.06); idx.push(0, 1 + ((i + 1) % 28), 1 + i); }
      this.add(pos, flow, idx, mat);
    };
    disc(SHAFT.e, SHAFT.n, CAVE_WATER, 11);
    disc(-9, 482.5, CAVE_WATER, 31);
    for (const p of POOLS) disc(p.e, p.n, 73.8, p.r + 1.2);
    // Waterfall at the head of the canyon.
    const fall = toonMaterial({
      name: 'fall', depth: false, transparent: true, side: THREE.DoubleSide, rim: 0, edge: -0.5,
      frag: /* glsl */ `
        float s = nz(vec2(vUv.x * 0.9, vUv.y * 0.22 + uTime * 0.42)).a, s2 = nz(vec2(vUv.x * 0.5, vUv.y * 0.12 + uTime * 0.30)).b;
        albedo = mix(vec3(0.45, 0.74, 0.82), vec3(0.95, 0.98, 0.99), smoothstep(0.44, 0.52, s * 0.6 + s2 * 0.4));
        float e = abs(vUv.x - 0.5) * 2.0;
        alpha = smoothstep(1.0, 0.82, e + (s - 0.5) * 0.4) * 0.94;`,
    });
    const g = new THREE.PlaneGeometry(1, 1, 6, 16);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i), v = 0.5 - p.getY(i);
      const y = lerp(63, 15.6, v), out = 1.2 + Math.sqrt(v) * 3.2;
      p.setXYZ(i, 23.5 + u * (4.4 + v * 1.4), y, -412.5 + out + u * u * 2);
    }
    g.computeVertexNormals();
    this.group.add(new THREE.Mesh(g, fall));
    void t; void ROOF; void LAKE; void noise2; void smoothstep; void rng;
  }
  private add(pos: number[], flow: number[], idx: number[], mat: THREE.Material) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('aFlow', new THREE.BufferAttribute(new Float32Array(flow), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
    g.setIndex(idx); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.renderOrder = 2;
    this.group.add(m);
  }
}

/** Grass blades and flowers, placed by the graphics card around the camera. */
export class Grass {
  group = new THREE.Group();
  bend = { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, -999, 0, 0)) };
  private rings: { mesh: THREE.Mesh; max: number }[] = [];
  constructor() {
    const R = rng(31);
    const vhead = /* glsl */ `
      attribute vec4 aSpot; attribute vec4 aVar;
      uniform sampler2D uHeight; uniform vec4 uBend[8]; uniform vec3 uTile;
      varying vec3 vTip; varying float vK; flat varying float vKind;
      float hAt(vec2 g) { vec2 f = fract(g); ivec2 i = ivec2(floor(g)); return mix(mix(texelFetch(uHeight, i, 0).r, texelFetch(uHeight, i + ivec2(1, 0), 0).r, f.x), mix(texelFetch(uHeight, i + ivec2(0, 1), 0).r, texelFetch(uHeight, i + ivec2(1, 1), 0).r, f.x), f.y); }
      ${''}`;
    const make = (count: number, tile: number, blades: number, segs: number, w: number, h: number, from: number, kind: number) => {
      const pos: number[] = [], uv: number[] = [], idx: number[] = [];
      if (kind === 0) for (let b = 0; b < blades; b++) {
        const a = (b / blades) * TAU + 0.5, r = b === 0 ? 0 : 0.11 * (w / 0.03) * 0.6;
        const ox = Math.cos(a) * r, oz = Math.sin(a) * r, c = Math.cos(a * 2.3), s = Math.sin(a * 2.3), base = pos.length / 3;
        for (let k = 0; k <= segs; k++) {
          const t = k / segs, ww = w * (1 - t) * (1 - t * 0.35);
          if (k < segs) { pos.push(ox - c * ww, t, oz - s * ww, ox + c * ww, t, oz + s * ww); uv.push(b, t, b, t); } else { pos.push(ox, 1, oz); uv.push(b, 1); }
        }
        for (let k = 0; k < segs; k++) { const q = base + k * 2; if (k < segs - 1) idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); else idx.push(q, q + 1, q + 2); }
      } else { // a tiny flower: stem and four petals seen as a flat star
        for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU; const q = pos.length / 3; pos.push(0, 1, 0, Math.cos(a - 0.45) * 0.05, 1.012, Math.sin(a - 0.45) * 0.05, Math.cos(a + 0.45) * 0.05, 1.012, Math.sin(a + 0.45) * 0.05); uv.push(9, 1, 9, 1, 9, 1); idx.push(q, q + 2, q + 1); }
        const q = pos.length / 3; pos.push(-0.007, 0, 0, 0.007, 0, 0, 0, 1, 0); uv.push(0, 0, 0, 0, 0, 0.8); idx.push(q, q + 1, q + 2);
      }
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
      g.setIndex(idx);
      const spot = new Float32Array(count * 4), vari = new Float32Array(count * 4);
      for (let i = 0; i < count; i++) {
        spot.set([R() * tile, R() * tile, R() * TAU, R()], i * 4);
        vari.set([R(), R(), R(), R()], i * 4);
      }
      g.setAttribute('aSpot', new THREE.InstancedBufferAttribute(spot, 4));
      g.setAttribute('aVar', new THREE.InstancedBufferAttribute(vari, 4));
      g.instanceCount = count;
      const mat = toonMaterial({
        name: 'grass', depth: false, rim: 0, side: THREE.DoubleSide, edge: 0.2,
        uniforms: { uHeight: uni.uHeight, uBend: this.bend, uTile: { value: new THREE.Vector3(tile, h, from) } },
        vhead, fhead: 'varying vec3 vTip; varying float vK; flat varying float vKind;',
        vworld: /* glsl */ `
          vec2 c = floor((uCam.xz - aSpot.xy) / uTile.x + 0.5) * uTile.x + aSpot.xy;
          vec2 g = c - vec2(-170.0, -960.0);
          float dc = distance(c, uCam.xz);
          vK = uv.y; vKind = ${kind}.0;
          float R1 = uTile.x * 0.5;
          float fade = 1.0 - smoothstep(R1 * 0.72, R1 * 0.98, dc);
          if (uTile.z > 0.0) fade *= smoothstep(uTile.z * 0.60, uTile.z * 0.92, dc);
          vec3 fwd = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
          bool behind = dot(vec3(c.x, 0.0, c.y) - vec3(uCam.x, 0.0, uCam.z), vec3(fwd.x, 0.0, fwd.z)) < -3.0;
          if (fade < 0.02 || behind || min(g.x, g.y) < 1.0 || g.x > ${GRID.nx - 2}.0 || g.y > ${GRID.nz - 2}.0) { w = vec3(0.0, -999.0, 0.0); vTip = vec3(0.0); }
          else {
            vec4 m1 = mask1(c), m2 = mask2(c);
            float patchy = nz(c * 0.043).g;
            float dens = m1.g * mix(1.0, 0.6 + patchy * 0.8, 0.8);
            ${kind === 1 ? 'float cl = nz(c * 0.037 + 0.7).r; dens = m1.g * smoothstep(0.56, 0.74, cl) * (1.0 - m2.r * 0.7);' : ''}
            float grow = smoothstep(aVar.x * 0.92, aVar.x * 0.92 + 0.12, dens) * fade;
            float y = hAt(g);
            float e = 0.8;
            vec3 gn = normalize(vec3(hAt(g - vec2(e, 0.0)) - hAt(g + vec2(e, 0.0)), 2.0 * e, hAt(g - vec2(0.0, e)) - hAt(g + vec2(0.0, e))));
            float size = uTile.y * (0.62 + aVar.y * 0.55) * (0.72 + 0.5 * patchy) * mix(1.0, 0.7, m2.r);
            float ca = cos(aSpot.z), sa = sin(aSpot.z);
            vec3 o = vec3(ca * position.x - sa * position.z, 0.0, sa * position.x + ca * position.z);
            float t = position.y, t2 = t * t;
            // Neighbours lean together, and gusts run over the field in waves.
            float la = nz(c * 0.019).g * 6.28 * 1.5;
            vec2 lean = vec2(cos(la), sin(la)) * 0.24;
            float phase = dot(c, uWind.xy) * 0.16 - uTime * 1.9;
            float wave = nz(c * 0.012 - uWind.xy * uTime * 0.045).r;
            float gust = smoothstep(0.42, 0.72, wave) * uWind.z + uWind.w;
            lean += uWind.xy * (0.10 + gust * 0.75 + sin(phase + aVar.z * 2.0) * 0.10 * (0.4 + uWind.z));
            lean += vec2(sin(uTime * 3.1 + aVar.w * 6.3), cos(uTime * 2.7 + aVar.z * 6.3)) * 0.035;
            for (int i = 0; i < 8; i++) {
              vec3 d = vec3(c.x, y, c.y) - uBend[i].xyz; float r = uBend[i].w;
              if (r > 0.0 && abs(d.y) < 1.6) { float l = length(d.xz); if (l < r) { float k = 1.0 - l / r; lean += d.xz / max(l, 0.05) * k * 1.9; size *= 1.0 - k * 0.45; } }
            }
            vec2 tq = abs(c - uTrailPos.xy) * uTrailPos.z;
            if (max(tq.x, tq.y) < 0.48) size *= 1.0 - 0.72 * texture(uTrail, (c - uTrailPos.xy) * uTrailPos.z + 0.5).g;
            size *= grow;
            float ll = length(lean); if (ll > 1.1) lean *= 1.1 / ll;
            vec3 off = vec3(lean.x, 0.0, lean.y) * t2 * size;
            float drop = 1.0 - 0.32 * min(dot(lean, lean), 1.0) * t2;
            w = vec3(c.x, y - 0.03, c.y) + o * (grow > 0.0 ? ${kind === 1 ? '1.0 + 0.5 * aVar.y' : 'min(1.0, grow * 1.5)'} : 0.0) + off + vec3(0.0, t * size * drop, 0.0);
            vN = gn;
            float dry;
            vec3 root = grassRootV(c, m2, dry);
            vec3 tip = mix(root * 1.10 + vec3(0.05, 0.06, 0.0), vec3(0.725, 0.83, 0.355), 0.42 + 0.24 * aVar.z);
            tip = mix(tip, vec3(0.86, 0.80, 0.42), dry * 0.45);
            tip = mix(tip, tip * 0.94 + vec3(0.09, 0.09, 0.04), smoothstep(0.5, 0.8, gust));
            vTip = mix(root * 0.97, tip, smoothstep(0.08, 1.0, t) * mix(1.0, 0.45, smoothstep(R1 * 0.4, R1, dc)));
            ${kind === 1 ? `if (uv.x > 5.0) { float q = fract(aVar.w * 7.0 + cl * 9.0); vTip = q < 0.45 ? vec3(0.98, 0.97, 0.90) : q < 0.8 ? vec3(1.0, 0.80, 0.24) : vec3(0.80, 0.62, 0.92); if (position.y < 1.005) vTip = vec3(1.0, 0.72, 0.2); }` : ''}
          }`,
        frag: /* glsl */ `albedo = vTip; n = normalize(vN); if (!gl_FrontFacing) n = normalize(vN); wp.y -= 0.0; ao = 0.72 + 0.28 * smoothstep(0.0, 0.55, vK);`,
      });
      // The ground colour is needed in the vertex shader too.
      mat.vertexShader = mat.vertexShader.replace('attribute vec4 aSpot;', GROUND_V + '\nattribute vec4 aSpot;');
      const m = new THREE.Mesh(g, mat);
      m.frustumCulled = false; m.renderOrder = 1;
      this.group.add(m);
      this.rings.push({ mesh: m, max: count });
    };
    make(22000, 26, 3, 3, 0.021, 0.46, 0, 0);
    make(21000, 58, 3, 2, 0.034, 0.50, 26 * 0.5, 0);
    make(20000, 132, 3, 1, 0.075, 0.60, 58 * 0.5, 0);
    make(2600, 40, 1, 1, 0.02, 0.44, 0, 1);
  }
  setDensity(k: number) {
    for (const r of this.rings) (r.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.floor(r.max * k);
    this.group.visible = k > 0;
  }
}
import { GROUND } from './toon.ts';
const GROUND_V = GROUND.replace('vec3 grassRoot(', 'vec3 grassRootV(');

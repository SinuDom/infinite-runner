/** Everything loose: dust, sparks, fire, weather, boulders, the avalanche, ice cracks and tracks. */
import * as THREE from 'three';
import { clamp01, lerp, noise2, rng, TAU } from '../core/math.ts';
import { LAKE } from '../world/layout.ts';
import type { Terrain } from '../world/terrain.ts';
import { uni } from './env.ts';
import { cutRock, rockMat } from './rocks.ts';
import { COMMON, SHADE, toonMaterial, type ToonMat } from './toon.ts';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const quad = () => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); return g; };
const mat = (vert: string, frag: string, o: Partial<THREE.ShaderMaterialParameters> = {}, uniforms: any = {}) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { ...uni, ...uniforms } as any, transparent: true, depthWrite: false, side: THREE.DoubleSide, ...o, vertexShader: COMMON + vert, fragmentShader: COMMON + 'uniform mat4 viewMatrix; layout(location = 0) out vec4 o;\n'.replace('uniform mat4 viewMatrix; ', '') + frag });

export const enum K { Puff, Spark, Leaf, Flake, Ring, Star, Feather }
interface Bit { x: number; y: number; z: number; vx: number; vy: number; vz: number; s0: number; s1: number; r: number; vr: number; t: number; life: number; k: K; c: number[]; a: number; g: number; drag: number }

export class Particles {
  static MAX = 700;
  private list: Bit[] = []; mesh: THREE.Mesh; private a: THREE.InstancedBufferAttribute; private b: THREE.InstancedBufferAttribute; private c: THREE.InstancedBufferAttribute; private geo = quad();
  constructor(scene: THREE.Object3D) {
    const n = Particles.MAX, mk = () => { const q = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); q.setUsage(THREE.DynamicDrawUsage); return q; };
    this.a = mk(); this.b = mk(); this.c = mk(); this.geo.setAttribute('iA', this.a); this.geo.setAttribute('iB', this.b); this.geo.setAttribute('iC', this.c); this.geo.instanceCount = 0;
    const m = mat(/* glsl */ `
      in vec4 iA, iB, iC; out vec2 vU; out vec4 vC; out vec2 vK; out vec3 vW;
      void main() {
        vU = position.xy; vC = iC; vK = iB.xy; float c = cos(iB.z), s = sin(iB.z);
        vec2 q = vec2(position.x * c - position.y * s, position.x * s + position.y * c) * iA.w;
        if (iB.x > 1.5 && iB.x < 2.5 || iB.x > 5.5) q.y *= 0.35 + 0.65 * abs(sin(iB.z * 1.7 + iB.y * 9.0));
        vec4 v = viewMatrix * vec4(iA.xyz, 1.0); v.xy += q; vW = iA.xyz; gl_Position = projectionMatrix * v;
        // Puffs between the camera and the own porter thin out.
        if (iB.x < 0.5) { vec3 e = uFocus.xyz - cameraPosition, h = iA.xyz - cameraPosition; float L = length(e), t = dot(h, e / max(L, 0.01)); vC.a *= mix(1.0, 0.22, step(0.0, t) * (1.0 - smoothstep(0.0, 0.8, t - L)) * (1.0 - smoothstep(0.55, 1.3, length(h - e / max(L, 0.01) * t)))); }
      }`, /* glsl */ `
      ${''}in vec2 vU; in vec4 vC; in vec2 vK; in vec3 vW;
      void main() {
        float r = length(vU), k = vK.x, a = vC.a; vec3 col = vC.rgb; float cave = caveAt(vW);
        vec3 light = mix(uTint * 0.9 + uSunColor * 0.32, uSunColor, 0.45); for (int i = 0; i < 6; i++) { float d = distance(uLights[i].xyz, vW); light += uLightCol[i] * smoothstep(uLights[i].w, uLights[i].w * 0.3, d) * 0.6; }
        light = mix(light, light * 0.45, cave);
        if (k < 0.5) { // painted puff: a lit cap over a cool belly
          float e = r + (nz(vU * 0.13 + vK.y).g - 0.5) * 0.75; if (e > 0.86) discard;
          float lit = smoothstep(-0.05, 0.12, vU.y * 0.8 + vU.x * 0.3 + (nz(vU * 0.2 + vK.y).r - 0.5) * 0.6);
          o = vec4(col * light * mix(0.72, 1.06, lit), a * (1.0 - smoothstep(0.62, 0.86, e)));
        } else if (k < 1.5) { float e = max(0.0, 1.0 - r); o = vec4(col * 1.5, a * smoothstep(0.0, 0.5, e)); }
        else if (k < 2.5) { float e = abs(vU.x) * 1.7 + vU.y * vU.y; if (e > 0.85) discard; o = vec4(col * light * (vU.x > 0.0 ? 1.05 : 0.82), a); }
        else if (k < 3.5) { if (r > 1.0) discard; o = vec4(col * light, a * (1.0 - smoothstep(0.4, 1.0, r))); }
        else if (k < 4.5) { float e = abs(r - 0.86); if (e > 0.13) discard; o = vec4(col, a * (1.0 - smoothstep(0.03, 0.13, e))); }
        else if (k < 5.5) { float e = abs(vU.x * vU.y) * 26.0 + r; if (e > 1.0) discard; o = vec4(col * 1.4, a * (1.0 - smoothstep(0.5, 1.0, e))); }
        else { float e = abs(vU.x) * 3.0 + vU.y * vU.y; if (e > 0.9) discard; o = vec4(col * light, a); }
      }`);
    this.mesh = new THREE.Mesh(this.geo, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 20; scene.add(this.mesh);
  }
  add(k: K, p: { x: number; y: number; z: number }, v: [number, number, number], size: [number, number], life: number, col: number, o: Partial<Bit> = {}) {
    if (this.list.length >= Particles.MAX) this.list.shift();
    this.list.push({ x: p.x, y: p.y, z: p.z, vx: v[0], vy: v[1], vz: v[2], s0: size[0], s1: size[1], r: Math.random() * TAU, vr: (Math.random() - 0.5) * 2, t: 0, life, k, c: [((col >> 16) & 255) / 255, ((col >> 8) & 255) / 255, (col & 255) / 255], a: 1, g: 0, drag: 0.6, ...o });
  }
  burst(k: K, p: { x: number; y: number; z: number }, n: number, sp: number, up: number, size: [number, number], life: number, col: number | number[], o: Partial<Bit> = {}, spread = 0.2) {
    for (let i = 0; i < n; i++) { const a = Math.random() * TAU, q = Math.sqrt(Math.random()) * sp; this.add(k, { x: p.x + Math.cos(a) * spread * Math.random(), y: p.y, z: p.z + Math.sin(a) * spread * Math.random() }, [Math.cos(a) * q, up * (0.4 + Math.random() * 0.8), Math.sin(a) * q], [size[0] * (0.7 + Math.random() * 0.6), size[1] * (0.7 + Math.random() * 0.6)], life * (0.7 + Math.random() * 0.6), Array.isArray(col) ? col[(Math.random() * col.length) | 0] : col, o); }
  }
  update(dt: number) {
    const w = uni.uWind.value, L = this.list; let n = 0;
    for (let i = L.length - 1; i >= 0; i--) if ((L[i].t += dt) >= L[i].life) L.splice(i, 1);
    for (const p of L) {
      const f = Math.exp(-p.drag * dt), light = p.k === K.Puff || p.k === K.Leaf || p.k === K.Flake || p.k === K.Feather ? 1 : 0.1; p.vx = (p.vx - w.x * light) * f + w.x * light; p.vz = (p.vz - w.y * light) * f + w.y * light; p.vy = p.vy * f - p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.r += p.vr * dt;
      const q = p.t / p.life, o = n++ * 4; this.a.array[o] = p.x; this.a.array[o + 1] = p.y; this.a.array[o + 2] = p.z; this.a.array[o + 3] = lerp(p.s0, p.s1, 1 - (1 - q) * (1 - q));
      this.b.array[o] = p.k; this.b.array[o + 1] = (p.c[0] * 7 + p.life * 3.7) % 1; this.b.array[o + 2] = p.r; this.c.array[o] = p.c[0]; this.c.array[o + 1] = p.c[1]; this.c.array[o + 2] = p.c[2]; this.c.array[o + 3] = p.a * (1 - q * q) * Math.min(1, q * 12 + 0.2);
    }
    this.geo.instanceCount = n; this.mesh.visible = n > 0; for (const a of [this.a, this.b, this.c]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 4); a.needsUpdate = true; }
  }
}

/** Painted flames: hard-edged tongues in three tones. */
export class Flames {
  list: { p: THREE.Vector3; s: number; on: number }[] = []; mesh: THREE.Mesh; private a: THREE.InstancedBufferAttribute; private geo = quad();
  constructor(scene: THREE.Object3D, n = 40) {
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4); this.geo.setAttribute('iA', this.a); this.geo.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.geo, mat(/* glsl */ `
      in vec4 iA; out vec2 vU; out float vS; out vec3 vW;
      void main() { vU = position.xy; vS = fract(iA.x * 0.37 + iA.z * 0.71); vec3 r = vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]); r = normalize(r); vec3 w = iA.xyz + r * position.x * iA.w * 0.62 + vec3(0.0, (position.y + 0.82) * iA.w * 0.95, 0.0); w += normalize(uCam - iA.xyz) * iA.w * 0.25; vW = w; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`, /* glsl */ `
      in vec2 vU; in float vS; in vec3 vW;
      float tongue(vec2 u, float w, float s) { float y = u.y * 0.5 + 0.5; float n = nz(vec2(u.x * 0.17 + vS * 3.0 + s, y * 0.16 - uTime * 0.42)).g - 0.5, m = nz(vec2(u.x * 0.4 + vS + s, y * 0.3 - uTime * 0.7)).b - 0.5; float x = abs(u.x + n * 1.5 * y + m * 0.4 * y); float body = w * (sin(min(1.0, y * 1.9 + 0.22) * 1.5708)) * pow(1.0 - y, 0.72) * 1.5; return body - x; }
      void main() { float a = tongue(vU, 0.62, 0.0); if (a < 0.0) discard; float b = tongue(vec2(vU.x, vU.y * 1.28 + 0.27), 0.42, 0.11), c = tongue(vec2(vU.x, vU.y * 1.8 + 0.75), 0.27, 0.21); vec3 col = vec3(1.0, 0.45, 0.13); col = mix(col, vec3(1.0, 0.71, 0.22), step(0.0, b)); col = mix(col, vec3(1.0, 0.96, 0.70), step(0.0, c)); o = vec4(col * 1.12, 1.0); }`, { transparent: false, depthWrite: true }));
    this.mesh.frustumCulled = false; scene.add(this.mesh);
  }
  update(cam: THREE.Vector3) { let n = 0; for (const f of this.list) { if (f.on < 0.03 || n >= this.a.count || f.p.distanceToSquared(cam) > 260 * 260) continue; this.a.setXYZW(n++, f.p.x, f.p.y, f.p.z, f.s * f.on); } this.geo.instanceCount = n; this.mesh.visible = n > 0; this.a.needsUpdate = true; }
}

/** Air full of small things, always around the camera: pollen, needles, snow. */
export class Weather {
  mesh: THREE.Mesh; private geo = quad(); u = { uMode: { value: new THREE.Vector4() }, uBox: { value: 30 } }; amount = V();
  constructor(scene: THREE.Object3D, n = 1300) {
    const R = rng(5), a = new Float32Array(n * 4); for (let i = 0; i < n * 4; i++) a[i] = R(); this.geo.setAttribute('iA', new THREE.InstancedBufferAttribute(a, 4)); this.geo.instanceCount = n;
    this.mesh = new THREE.Mesh(this.geo, mat(/* glsl */ `
      uniform vec4 uMode; uniform float uBox; in vec4 iA; out vec2 vU; out vec4 vC; out float vK;
      void main() {
        vU = position.xy; float s = iA.w; vec3 box = vec3(uBox, uBox * 0.66, uBox); float wind = 0.8 + uWind.z * 1.6 + uWind.w * 9.0; vec3 vel; float size; vec4 c; float on;
        float pick = fract(s * 7.31);
        if (uMode.x > 0.0 && uMode.w <= 0.0) { vel = vec3(uWind.x * wind, -1.25 - s * 0.9, uWind.y * wind); size = 0.018 + 0.030 * s * s; c = vec4(0.94, 0.97, 1.0, 0.9); on = step(pick, uMode.x); vK = 0.0; }
        else if (uMode.w > 0.0) { vel = vec3(uWind.x * wind * 2.0, -15.0 - s * 5.0, uWind.y * wind * 2.0); size = 0.011; c = vec4(0.80, 0.86, 1.0, 0.55); on = step(pick, uMode.w); vK = 2.0; }
        else if (uMode.y > 0.0) { vel = vec3(uWind.x * wind * 0.8, -0.55 - s * 0.4, uWind.y * wind * 0.8); size = 0.04; c = s > 0.5 ? vec4(0.62, 0.50, 0.26, 1.0) : vec4(0.52, 0.62, 0.27, 1.0); on = step(pick, uMode.y * 0.09); vK = 1.0; }
        else { vel = vec3(uWind.x * wind * 0.35, 0.10 * sin(s * 40.0), uWind.y * wind * 0.35); size = 0.014 + 0.012 * s; c = vec4(1.0, 0.95, 0.72, 0.75); on = step(pick, uMode.z * 0.22); vK = 0.0; }
        vec3 p = iA.xyz * box + vel * mod(uTime, 4000.0) + vec3(sin(uTime * (0.6 + s) + s * 50.0), 0.0, cos(uTime * (0.5 + s) + s * 30.0)) * 0.35;
        p = mod(p - uCam + box * 0.5, box) - box * 0.5; vec3 w = uCam + p;
        float cave = caveAt(w); on *= 1.0 - cave; float d = length(p); c.a *= smoothstep(uBox * 0.5, uBox * 0.36, max(abs(p.x), abs(p.z))) * smoothstep(0.5, 1.6, d);
        vec3 light = uTint * 0.75 + uSunColor * 0.5; c.rgb *= light; vC = c; vec4 v = viewMatrix * vec4(w, 1.0); float a = uTime * (1.0 + s * 3.0) + s * 60.0; vec2 q = position.xy * size * on; if (vK > 1.5) q = vec2(q.x + q.y * uWind.x * 5.0, q.y * 26.0); else if (vK > 0.5) q = vec2(q.x * cos(a) - q.y * sin(a), q.x * sin(a) + q.y * cos(a)) * vec2(1.0, abs(sin(a * 0.7)));
        v.xy += q * (1.0 + d * 0.035); gl_Position = projectionMatrix * v; if (on < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`, /* glsl */ `in vec2 vU; in vec4 vC; in float vK; void main() { float r = length(vU); if (vK > 1.5) { o = vec4(vC.rgb, vC.a * (1.0 - vU.y * vU.y) * (1.0 - vU.x * vU.x)); return; } if (vK > 0.5) { if (abs(vU.x) * 2.6 + vU.y * vU.y > 1.0) discard; o = vC; return; } if (r > 1.0) discard; o = vec4(vC.rgb, vC.a * (1.0 - smoothstep(0.35, 1.0, r))); }`, {}, this.u));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 21; scene.add(this.mesh);
  }
  set(snow: number, needles: number, pollen: number, rain = 0) { this.u.uMode.value.set(snow, needles, pollen, rain); this.mesh.visible = snow + needles + pollen + rain > 0.02 && uni.uFocus.value.w < 0.9; }
}

/** Boulders and stalactites: a growing shadow first, then the fall. */
export class Rocks {
  items: { t: number; x: number; y: number; z: number; m: THREE.Mesh; d: THREE.Mesh; hit: boolean; sp: number; bolt: boolean }[] = []; private pool: [THREE.Mesh, THREE.Mesh][] = [];
  constructor(scene: THREE.Object3D, private stal: THREE.BufferGeometry) {
    const rm = rockMat, disc = new THREE.CircleGeometry(1, 28); disc.rotateX(-Math.PI / 2);
    const dm = mat('out vec2 vU; void main() { vU = position.xz; vec4 w = modelMatrix * vec4(position, 1.0); w.xyz += normalize(uCam - w.xyz) * 0.08; gl_Position = projectionMatrix * viewMatrix * w; }', 'uniform float uK; in vec2 vU; void main() { float r = length(vU); float body = 1.0 - smoothstep(0.80 * uK, 0.86 * uK + 0.02, r), ring = 1.0 - smoothstep(0.02, 0.05, abs(r - 0.94)); o = vec4(mix(vec3(0.07, 0.07, 0.14), vec3(1.0, 0.62, 0.30), ring), max(body * 0.55, ring * 0.85)); }', { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }, { uK: { value: 0 } });
    for (let i = 0; i < 8; i++) { const m = new THREE.Mesh(cutRock(40 + i, 2, 7, [1, 1, 1], 0.3), rm); m.userData.cast = true; m.visible = false; m.userData.rock = m.geometry; const d = new THREE.Mesh(disc, new THREE.ShaderMaterial().copy(dm)); (d.material as THREE.ShaderMaterial).uniforms = { ...uni, uK: { value: 0 } } as any; d.visible = false; d.renderOrder = 3; scene.add(m, d); this.pool.push([m, d]); }
  }
  start(list: number[][], cave: boolean, bolt = false) { for (const [t, x, y, z] of list) { const p = this.pool.find(([m]) => !this.items.some((i) => i.m === m)); if (!p) break; p[0].geometry = cave ? this.stal : p[0].userData.rock; p[0].userData.cave = cave; this.items.push({ t, x, y, z, m: p[0], d: p[1], hit: false, sp: Math.random() * 6, bolt }); } }
  clear() { for (const q of this.items) q.m.visible = q.d.visible = false; this.items.length = 0; }
  update(time: number, onHit: (x: number, y: number, z: number, cave: boolean, bolt: boolean) => void) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const q = this.items[i], left = q.t - time, cave = q.m.userData.cave;
      q.d.visible = left < 1.55 && left > -0.1; q.d.position.set(q.x, q.y + 0.05, q.z); q.d.scale.setScalar(1.7); (q.d.material as any).uniforms.uK.value = clamp01(1 - left / 1.55);
      const f = Math.max(0, left), h = f < 1.5 ? f * 5 + f * f * 9 : 60; q.m.visible = left < 1.5 && left > -2.2;
      if (left > 0) { q.m.position.set(q.x + (cave ? 0 : f * 1.6), q.y + h + (cave ? 2.2 : 0.7), q.z); q.m.rotation.set(cave ? 0 : time * 3 + q.sp, q.sp, 0); q.m.scale.setScalar(cave ? 1.15 : 0.95); }
      else { if (!q.hit) { q.hit = true; onHit(q.x, q.y, q.z, cave, q.bolt); if (cave) q.m.visible = false; } const b = -left; if (cave) q.m.visible = false; q.m.position.set(q.x - b * 1.3, q.y + 0.5 + Math.abs(Math.sin(b * 4)) * 0.5 * Math.exp(-b * 2) - Math.max(0, b - 1.4) * 1.2, q.z); q.m.rotation.x = q.t * 3 + q.sp + b * 2; }
      if (q.bolt) q.m.visible = false;
      if (left < -2.3) { q.m.visible = q.d.visible = false; this.items.splice(i, 1); }
    }
  }
}

/** Snow clod: a ball with soft dents and broken corners. */
export function lump() {
  const g = new THREE.IcosahedronGeometry(1, 3), p = g.attributes.position, v = V(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const a = noise2(v.x * 1.7 + 5, v.y * 1.7 + v.z * 1.3, 3), b = noise2(v.z * 3.6, v.x * 3.2 + v.y * 2.8 + 9, 5); v.multiplyScalar(0.72 + a * 0.42 + b * 0.24); p.setXYZ(i, v.x, v.y, v.z); }
  const n = new Map<string, THREE.Vector3>(), key = (i: number) => `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`; g.computeVertexNormals(); const q = g.attributes.normal; for (let i = 0; i < p.count; i++) { const k = key(i), s = n.get(k) ?? V(); s.add(v.fromBufferAttribute(q, i)); n.set(k, s); } for (let i = 0; i < p.count; i++) { v.copy(n.get(key(i))).normalize(); q.setXYZ(i, v.x, v.y, v.z); } return g;
}
/** A rolling wall of snow. Its front follows the same line the rules use. */
export class Avalanche {
  mesh: THREE.InstancedMesh; private N = 420; private R: number[][] = [];
  constructor(scene: THREE.Object3D, private t: Terrain, private A: { dx: number; dz: number; ox: number; oz: number; speed: number; warn: number }) {
    const r = rng(77); for (let i = 0; i < this.N; i++) this.R.push([(r() - 0.5) * 100, r() * r() * 26, i % 3 ? 0.55 + r() * 1.1 : 1.3 + r() * 1.7, r() * TAU, r()]);
    const m = toonMaterial({ name: 'avalanche', rim: 0.2, edge: 0.0, frag: 'float q = nz(wp.xz * 0.05 + vSeed + uTime * 0.05).g; n = normalize(n + (vec3(q, nz(wp.xy * 0.06 + uTime * 0.03).r, nz(wp.yz * 0.05).b) - 0.5) * 1.3); albedo = vec3(0.92, 0.95, 1.0); tintMul = vec3(1.25, 1.25, 1.2); haze = 0.8;' });
    this.mesh = new THREE.InstancedMesh(lump(), m, this.N); this.mesh.frustumCulled = false; this.mesh.userData.cast = true; this.mesh.visible = false; scene.add(this.mesh);
  }
  /** age: seconds since the noise broke the slope. */
  update(age: number, on: boolean, P: Particles, dt: number) {
    const A = this.A; this.mesh.visible = on; if (!on) return;
    const d = (age - A.warn) * A.speed - 46, m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), px = -A.dz, pz = A.dx, grow = clamp01(age / 1.5), end = clamp01((A.warn + 9 - age) / 1.4);
    this.R.forEach((r, i) => {
      const w = Math.sin(r[3] + age * 2) * 1.2, lead = noise2(r[0] * 0.12, 3.3, 9) * 5, k = age < A.warn ? Math.min(d, -36 + r[4] * 6 + age * 1.5) - r[1] * 0.5 : d - r[1] + lead + w, x = A.ox + A.dx * k + px * r[0], z = A.oz + A.dz * k + pz * r[0], n = -z;
      const inside = clamp01((n - 538) / 8) * clamp01((632 - n) / 10) * clamp01((x + 62) / 8) * clamp01((72 - x) / 8), s = r[2] * grow * end * inside * (1 - r[1] / 42) * (1 + 0.15 * Math.sin(age * 5 + r[3]));
      const y = this.t.height(x, z); e.set(age * 1.6 + r[3], r[3], 0); q.setFromEuler(e); this.mesh.setMatrixAt(i, m.compose(V(x, y + s * 0.55, z), q, V(s, s * 0.9, s)));
      if (s > 1 && Math.random() < dt * 1.5 && P) P.add(K.Puff, { x: x + A.dx * 2, y: y + s, z: z + A.dz * 2 }, [A.dx * 9, 2.5 + Math.random() * 2, A.dz * 9], [1.2, 4.6], 1.7, 0xf2f6ff, { a: 0.7 });
    }); this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Warning lines in the lake ice, and the dark hole when it gives way. */
export class IceCracks {
  mesh: THREE.Mesh; private u = { uK: { value: 0 }, uHole: { value: 0 } }; k = 0; hole = 0;
  constructor(scene: THREE.Object3D) {
    const g = new THREE.CircleGeometry(5.5, 40); g.rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(g, mat('out vec2 vU; out vec3 vW; void main() { vU = position.xz; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }', /* glsl */ `
      uniform float uK, uHole; in vec2 vU; in vec3 vW;
      void main() { float r = length(vU), a = atan(vU.y, vU.x); vec2 j = (nz(vU * 0.045).rg - 0.5) * 2.2 + (nz(vU * 0.21).gb - 0.5) * 0.9; float line = 1.0, rr = r + j.x * 1.1;
        for (int i = 0; i < 9; i++) { float b = float(i) * 0.698 + 0.3 * sin(float(i) * 4.1), d = abs(sin((a - b) * 0.5 + j.x * 0.16 + (nz(vec2(r * 0.16, b)).r - 0.5) * 0.5)) * r * 2.0; line = min(line, d / (0.7 + 0.06 * r)); }
        line = min(line, abs(rr - 1.7) * 1.2); line = min(line, abs(rr - 3.1) * 1.2 + step(uK, 0.6)); float w = (0.022 + 0.022 * uK) * (0.6 + 0.9 * nz(vU * 0.13).b), reach = uK * 5.6;
        float c = (1.0 - smoothstep(w, w * 1.7, line)) * (1.0 - smoothstep(reach - 0.5, reach, r)); float h = (1.0 - smoothstep(2.55, 2.62, rr + 0.3 * sin(a * 7.0))) * uHole;
        vec3 col = mix(vec3(0.95, 0.99, 1.0) * (uTint + 0.55), vec3(0.03, 0.09, 0.17), h); if (max(c, h) < 0.03) discard; o = vec4(col, max(c * 0.95 * (1.0 - h), h * 0.96)); }`, { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }, this.u));
    this.mesh.visible = false; this.mesh.renderOrder = 2; scene.add(this.mesh);
  }
  update(t: number, broken: boolean, x: number, z: number, dt: number) {
    if (broken) this.hole = 1; else if (t > 0.3) { this.k = Math.max(this.k, t / 6); if (this.hole < 0.05) this.mesh.position.set(x, LAKE.h + 0.035, z); }
    if (!broken) { this.hole = Math.max(0, this.hole - dt * 0.12); if (t <= 0.3) this.k = Math.max(0, this.k - dt * 0.25); }
    this.u.uK.value = Math.max(this.k, this.hole); this.u.uHole.value = clamp01(this.hole * 3); this.mesh.visible = this.k > 0.01 || this.hole > 0.01;
  }
  open(x: number, z: number) { this.mesh.position.set(x, LAKE.h + 0.035, z); this.hole = 1; }
}

/** Footprints and wheel ruts, drawn into a map that ground and grass read. */
export class Trail {
  private rt = new THREE.WebGLRenderTarget(512, 512, { depthBuffer: false }); private scene = new THREE.Scene(); private cam = new THREE.OrthographicCamera(-32, 32, 32, -32, 0.1, 10); private geo = quad(); private a: THREE.InstancedBufferAttribute; private n = 0; private head = 0; private N = 1500; private dirty = true; private c = V(1e9);
  constructor() {
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(this.N * 4), 4); this.geo.setAttribute('iA', this.a); this.geo.instanceCount = 0;
    const m = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, side: THREE.DoubleSide, uniforms: { uC: { value: new THREE.Vector2() } }, vertexShader: 'uniform vec2 uC; in vec4 iA; out vec2 vU; out float vS; void main() { vU = position.xy; vS = iA.w; gl_Position = vec4((iA.xy + position.xy * iA.z - uC) / 32.0, 0.0, 1.0); }', fragmentShader: 'in vec2 vU; in float vS; layout(location = 0) out vec4 o; void main() { float k = 1.0 - smoothstep(0.55, 1.0, length(vU)); float s = abs(vS); o = vec4(vS > 0.0 ? k * s : 0.0, k * s, 0.0, 1.0); }' });
    const q = new THREE.Mesh(this.geo, m); q.frustumCulled = false; this.scene.add(q); uni.uTrail.value = this.rt.texture; this.rt.texture.minFilter = THREE.LinearFilter;
  }
  /** Negative strength only bends grass. */
  stamp(x: number, z: number, r: number, s: number) { this.a.setXYZW(this.head, x, z, r, s); this.head = (this.head + 1) % this.N; this.n = Math.min(this.N, this.n + 1); this.geo.instanceCount = this.n; this.a.needsUpdate = true; this.dirty = true; }
  update(gl: THREE.WebGLRenderer, x: number, z: number) {
    const cx = Math.round(x / 4) * 4, cz = Math.round(z / 4) * 4; if (cx === this.c.x && cz === this.c.z && !this.dirty) return;
    this.c.set(cx, 0, cz); this.dirty = false; uni.uTrailPos.value.set(cx, cz, 1 / 64, 0); ((this.scene.children[0] as THREE.Mesh).material as any).uniforms.uC.value.set(cx, cz);
    const old = gl.getRenderTarget(); gl.setRenderTarget(this.rt); gl.setClearColor(0, 0); gl.clear(true, false, false); gl.render(this.scene, this.cam); gl.setRenderTarget(old);
  }
}
void SHADE; export type { ToonMat };

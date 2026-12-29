/** Boulders and cliff blocks: big chunky planes, painted dents, moss or snow on top. */
import * as THREE from 'three';
import { rng } from '../core/math.ts';
import type { Props } from '../world/props.ts';
import { Scatter } from './scatter.ts';
import { toonMaterial, type ToonMat } from './toon.ts';

/** A sphere cut by planes. The narrow bevel between planes catches the light like a brush stroke. */
export function cutRock(seed: number, detail: number, cuts: number, squash = [1, 1, 1], depth = 0.3): THREE.BufferGeometry {
  const R = rng(seed), planes: [THREE.Vector3, number][] = [];
  for (let i = 0; i < cuts; i++) {
    const y = 1 - 2 * ((i + 0.5) / cuts), a = i * 2.39996 + R() * 0.7, q = Math.sqrt(1 - y * y);
    planes.push([new THREE.Vector3(Math.cos(a) * q, y + (R() - 0.5) * 0.35, Math.sin(a) * q).normalize(), 1 - depth * (0.45 + R() * 0.75)]);
  }
  // Shared vertices give soft bevels.
  const src = new THREE.IcosahedronGeometry(1, detail), sp = src.attributes.position, map = new Map<string, number>(), P: THREE.Vector3[] = [], idx: number[] = [];
  for (let i = 0; i < sp.count; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(sp, i), k = `${p.x.toFixed(3)},${p.y.toFixed(3)},${p.z.toFixed(3)}`;
    let j = map.get(k); if (j === undefined) { j = P.length; map.set(k, j); P.push(p); } idx.push(j);
  }
  const which: number[] = [];
  for (const p of P) {
    let s = 1, w = -1;
    planes.forEach(([n, d], i) => { const q = n.dot(p); if (q > d && d / q < s) { s = d / q; w = i; } });
    p.multiplyScalar(s); which.push(w);
  }
  const curv = new Float32Array(P.length), cnt = new Float32Array(P.length);
  for (let i = 0; i < idx.length; i += 3) for (let k = 0; k < 3; k++) { const a = idx[i + k], b = idx[i + ((k + 1) % 3)]; const e = which[a] !== which[b] ? 1 : 0; curv[a] += e; curv[b] += e; cnt[a]++; cnt[b]++; }
  const pos = new Float32Array(P.length * 3), col = new Float32Array(P.length * 4);
  P.forEach((p, i) => { pos.set([p.x * squash[0], p.y * squash[1], p.z * squash[2]], i * 3); col.set([curv[i] / cnt[i], R(), 0, 0], i * 4); });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  // Lean every normal toward its plane, so faces stay flat and only the edge turns.
  const n = g.attributes.normal, inv = new THREE.Vector3(1 / squash[0], 1 / squash[1], 1 / squash[2]);
  which.forEach((w, i) => { if (w >= 0) { const q = new THREE.Vector3().fromBufferAttribute(n, i).lerp(planes[w][0].clone().multiply(inv).normalize(), curv[i] / cnt[i] > 0 ? 0.35 : 0.9).normalize(); n.setXYZ(i, q.x, q.y, q.z); } });
  g.setAttribute('aColor', new THREE.BufferAttribute(col, 4));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(P.length * 2), 2));
  return g;
}

export const ROCK_FRAG = /* glsl */ `
  float up = n.y;
  vec4 q = nz(vec2(wp.x + wp.z * 0.6, wp.y + wp.z * 0.35) * 0.13), q2 = nz(wp.xz * 0.21 + wp.y * 0.05);
  float band = nz(vec2((wp.x - wp.z) * 0.02, wp.y * 0.16 + q.g * 0.10)).r;
  vec3 warm = mix(vec3(0.625, 0.59, 0.49), vec3(0.735, 0.695, 0.585), smoothstep(0.45, 0.53, band));
  warm = mix(warm, vec3(0.56, 0.555, 0.52), smoothstep(0.58, 0.64, q.r) * 0.5);
  float cave = caveAt(wp), cold = smoothstep(-538.0, -556.0, wp.z);
  warm = mix(warm, vec3(0.545, 0.56, 0.60), cold * 0.75);
  warm = mix(warm, vec3(0.50, 0.51, 0.50), cave * 0.7);
  albedo = warm;
  // Light, worn edges.
  albedo *= 1.0 + 0.20 * smoothstep(0.12, 0.40, vColor.x + (q2.b - 0.5) * 0.35);
  // Painted dents: small spots that fall into shade.
  float dent = nz(vec2(wp.x * 0.9 + wp.z * 0.7, wp.y * 0.8) * 0.33 + vSeed).b * 0.65 + q2.a * 0.35;
  float dentK = smoothstep(0.775, 0.795, dent) * (1.0 - smoothstep(60.0, 110.0, distance(wp, uCam)));
  edge += dentK * 1.6; albedo *= 1.0 - 0.06 * dentK;
  edge += 0.02; rimS = 0.32;
  // Moss, or snow higher up, with a clear edge.
  float cap = up + (q.b - 0.5) * 0.55 + (q2.r - 0.5) * 0.25;
  float dry; vec3 g = grassRoot(wp.xz, vec4(0.0), dry);
  vec3 moss = mix(g * vec3(0.96, 1.02, 0.9), vec3(0.62, 0.74, 0.28), 0.18 + 0.30 * smoothstep(0.75, 0.95, up));
  float mossK = smoothstep(0.60, 0.65, cap) * (1.0 - cold) * (1.0 - cave * 0.85);
  albedo = mix(albedo, moss, mossK);
  if (cave > 0.05) emit += vec3(0.05, 0.30, 0.34) * smoothstep(0.74, 0.80, q.b * 0.5 + q2.r * 0.5) * cave * (0.7 + 0.3 * sin(uTime * 0.7 + vSeed * 20.0));
  albedo = mix(albedo, vec3(0.90, 0.935, 0.985), smoothstep(0.50, 0.56, cap) * cold);
  edge = mix(edge, 0.20, max(mossK, cold * step(0.5, cap)));
`;
export let rockMat: ToonMat;

export function buildRocks(scene: THREE.Object3D, P: Props) {
  rockMat = toonMaterial({ name: 'rock', color: true, frag: ROCK_FRAG });
  const all = [...P.rocks, ...P.snowRocks.filter((r) => !r.sy)];
  const blocks = [...P.cliffs, ...P.snowRocks.filter((r) => r.sy), ...P.caveRocks];
  // Cliff blocks are drawn larger and sunk deeper than their collision ball, so neighbours merge into one broken face.
  const face = blocks.map((r) => ({ ...r, s: r.s * 1.42, x: r.x - Math.sin(r.yaw) * r.s * 0.34, z: r.z - Math.cos(r.yaw) * r.s * 0.34, y: r.y - r.s * 0.1 }));
  for (let v = 0; v < 4; v++) {
    const sq = [[1.18, 0.78, 1], [1, 0.92, 1.1], [1.3, 0.7, 0.95], [0.95, 0.98, 1]][v], c = 10 + v;
    new Scatter(scene, all.filter((_, i) => i % 4 === v), rockMat, [{ geo: cutRock(v + 1, 6, c, sq), to: 22 }, { geo: cutRock(v + 1, 3, c, sq), to: 70 }, { geo: cutRock(v + 1, 1, c, sq), to: 420 }], 3);
    const bq = [[1, 1.15, 0.9], [1.15, 1, 0.9], [0.95, 1.3, 0.95], [1.1, 1.1, 1]][v];
    new Scatter(scene, face.filter((_, i) => i % 4 === v), rockMat, [{ geo: cutRock(v + 31, 5, 7 + v, bq, 0.40), to: 26 }, { geo: cutRock(v + 31, 2, 7 + v, bq, 0.40), to: 85 }, { geo: cutRock(v + 31, 1, 7 + v, bq, 0.40), to: 520 }], 3);
  }
}

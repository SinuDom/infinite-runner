/** The four porters: bodies, painted faces, cloaks and every pose. */
import * as THREE from 'three';
import { clamp, clamp01, damp, lerp, lerpAngle, smoothstep, TAU, wrapAngle } from '../core/math.ts';
import { PS } from '../sim/types.ts';
import { uni } from './env.ts';
import { figures } from './figures.ts';
import { aim, reach, Rig, type P3 } from './skin.ts';
import { toonMaterial, type ToonMat } from './toon.ts';

const B = { pelvis: 0, belly: 1, chest: 2, neck: 3, head: 4, uaL: 5, faL: 6, haL: 7, uaR: 8, faR: 9, haR: 10, thL: 11, shL: 12, ftL: 13, thR: 14, shR: 15, ftR: 16, fiL: 17, fiR: 18, skF: 19, skB: 20 };
const BIND: P3[] = [
  [0, 0.95, 0], [0, 1.05, 0], [0, 1.21, 0], [0, 1.46, 0.005], [0, 1.535, 0],
  [-0.185, 1.40, 0.01], [-0.215, 1.13, 0.01], [-0.225, 0.89, 0.0], [0.185, 1.40, 0.01], [0.215, 1.13, 0.01], [0.225, 0.89, 0.0],
  [-0.095, 0.90, 0], [-0.10, 0.49, 0], [-0.10, 0.09, 0.0], [0.095, 0.90, 0], [0.10, 0.49, 0], [0.10, 0.09, 0.0],
  [-0.224, 0.802, 0], [0.224, 0.802, 0], [0, 0.93, 0], [0, 0.93, 0],
];
const UA = 0.272, FA = 0.242, TH = 0.41, SH = 0.40;

interface Eyes { w: number; h: number; tilt: number; lash: number; iris: number; deep: number }
export interface Look { scale: number; shoulder: number; main: number; light: number; brow: number; browW: number; eyes: Eyes; cape: number; capeCol: number; capeTrim: number }
/** Bodies and colours of the clothes live in scripts/sculpt.ts. */
const LOOKS: Look[] = [
  { scale: 1.03, shoulder: 1.05, main: 0xdc6226, light: 0xf2a65c, brow: 0x7c3517, browW: 17, eyes: { w: 0.88, h: 0.82, tilt: 0, lash: 9, iris: 0x4d8a58, deep: 0x1f3d2c }, cape: 0.60, capeCol: 0xdc6226, capeTrim: 0xf2a65c },
  { scale: 1.05, shoulder: 0.88, main: 0x1f8f8d, light: 0x9fdcc6, brow: 0x241f2a, browW: 9, eyes: { w: 1.03, h: 0.96, tilt: 7, lash: 13, iris: 0xb8743a, deep: 0x4a2412 }, cape: 0.50, capeCol: 0x8fd3bf, capeTrim: 0x1f8f8d },
  { scale: 0.90, shoulder: 0.88, main: 0x82418a, light: 0xd09fd0, brow: 0xb48f4c, browW: 9, eyes: { w: 1.08, h: 1.13, tilt: 1, lash: 10, iris: 0x8d63c6, deep: 0x3b2263 }, cape: 0, capeCol: 0, capeTrim: 0 },
  { scale: 0.97, shoulder: 1.0, main: 0xd99a1f, light: 0xf6d67c, brow: 0x3d2a1e, browW: 13, eyes: { w: 0.94, h: 0.88, tilt: -5, lash: 9, iris: 0x7a5230, deep: 0x2f1c10 }, cape: 0, capeCol: 0, capeTrim: 0 },
];

/** Painted expressions, eight per porter: neutral, blink, effort, shout, happy, worried, laugh, asleep. */
function faceTexture(L: Look, kind: number): THREE.CanvasTexture {
  const S = 512, Q = 0.75, c = document.createElement('canvas'); c.width = S * 4 * Q; c.height = S * 2 * Q;
  const g = c.getContext('2d'), hex = (h: number) => '#' + h.toString(16).padStart(6, '0'), E = L.eyes, line = '#2b1a1c'; g.scale(Q, Q);
  const eye = (side: number, mode: string) => {
    g.save(); g.translate(256 + side * 95, 222); g.scale(side * E.w, E.h * (mode === 'wide' ? 1.08 : 1)); g.rotate((-E.tilt * Math.PI) / 180); g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = line; g.fillStyle = line;
    // From here on x points outward, away from the nose.
    if (mode === 'shut' || mode === 'happy' || mode === 'squeeze') {
      g.lineWidth = E.lash + 2; g.beginPath(); if (mode === 'happy') { g.moveTo(-38, 16); g.bezierCurveTo(-20, -26, 22, -28, 44, 12); } else if (mode === 'shut') { g.moveTo(-38, 6); g.bezierCurveTo(-16, 30, 20, 30, 44, 4); } else { g.moveTo(-30, -18); g.quadraticCurveTo(10, -8, 32, 4); g.quadraticCurveTo(8, 12, -28, 26); } g.stroke();
      if (mode === 'shut') { g.lineWidth = 4; g.beginPath(); g.moveTo(40, 8); g.lineTo(52, 14); g.stroke(); } g.restore(); return;
    }
    const half = mode === 'effort', top = half ? -14 : -45, low = half ? 30 : 39, shape = () => { g.beginPath(); g.moveTo(-40, 12); g.bezierCurveTo(-34, top * 0.9, -4, top * 1.12, 18, top * 0.98); g.bezierCurveTo(36, top * 0.8, 45, -14, 47, 0); g.bezierCurveTo(42, 26, 22, low, 0, low); g.bezierCurveTo(-20, low, -36, 28, -40, 12); };
    g.save(); shape(); g.clip(); g.fillStyle = '#fffaf0'; g.fillRect(-60, -60, 120, 120);
    const r = mode === 'wide' ? 0.80 : 1, ix = 1, iy = half ? 6 : -1, gr = g.createLinearGradient(0, iy - 40 * r, 0, iy + 40 * r); gr.addColorStop(0, hex(L.eyes.deep)); gr.addColorStop(0.42, hex(L.eyes.iris)); gr.addColorStop(1, '#ffffff'); g.fillStyle = hex(E.deep); g.beginPath(); g.ellipse(ix, iy, 30 * r, 41 * r, 0, 0, TAU); g.fill(); g.fillStyle = gr; g.beginPath(); g.ellipse(ix, iy, 26.5 * r, 37.5 * r, 0, 0, TAU); g.fill(); g.fillStyle = hex(E.iris) + '88'; g.beginPath(); g.ellipse(ix, iy, 26.5 * r, 37.5 * r, 0, 0, TAU); g.fill();
    g.fillStyle = hex(E.deep); g.beginPath(); g.ellipse(ix, iy - 2, 12 * r, 18 * r, 0, 0, TAU); g.fill();
    g.fillStyle = 'rgba(70,60,110,.30)'; g.beginPath(); g.moveTo(-60, -60); g.lineTo(60, -60); g.lineTo(60, top + 26); g.quadraticCurveTo(0, top + 8, -60, top + 34); g.fill();
    // Light always falls from the same side, in both eyes.
    g.fillStyle = '#fff'; g.beginPath(); g.ellipse(ix - side * 10, iy - 15, 9.5, 12.5, 0, 0, TAU); g.fill(); g.beginPath(); g.ellipse(ix + side * 10, iy + 17, 5, 6.5, 0, 0, TAU); g.fill(); g.restore();
    // Upper lid: thin at the nose, heavy outside, with a small wing.
    const q = E.lash; g.beginPath(); g.moveTo(-43, 14); g.bezierCurveTo(-36, top * 0.98, -6, top * 1.24, 18, top * 1.1); g.bezierCurveTo(36, top * 0.98, 46, -20, 58, -10 - q * 0.6); g.bezierCurveTo(54, 0, 50, 4, 46, 6); g.bezierCurveTo(42, -10, 32, top * 0.72, 17, top * 1.06 + q); g.bezierCurveTo(-4, top * 1.12 + q * 0.8, -30, top * 0.72, -43, 14); g.fill();
    g.lineWidth = 3.5; g.beginPath(); g.moveTo(8, low + 1); g.bezierCurveTo(22, low, 36, 26, 44, 8); g.stroke();
    if (!half) { g.strokeStyle = 'rgba(120,60,50,.55)'; g.lineWidth = 4; g.beginPath(); g.moveTo(-22, top - 13); g.quadraticCurveTo(10, top - 23, 40, top + 6); g.stroke(); } g.restore();
  };
  const face = (i: number, mode: string, mouth: string, brow: number, raise: number) => {
    g.save(); g.beginPath(); g.rect((i % 4) * S, (i >> 2) * S, S, S); g.clip(); g.translate((i % 4) * S, (i >> 2) * S);
    // Cheeks, nose and a few freckles.
    for (const s of [-1, 1]) { const x = 256 + s * 122, gr = g.createRadialGradient(x, 296, 4, x, 296, 52); gr.addColorStop(0, `rgba(232,88,66,${kind === 1 ? 0.30 : 0.36})`); gr.addColorStop(1, 'rgba(232,88,66,0)'); g.fillStyle = gr; g.fillRect(0, 0, S, S); if (kind === 2) { g.fillStyle = 'rgba(176,96,56,.55)'; for (const [a, b] of [[-26, -8], [-8, 4], [12, -6], [-16, 14], [4, 18]]) { g.beginPath(); g.ellipse(x + a, 284 + b, 3.6, 3, 0, 0, TAU); g.fill(); } } }
    { const gr = g.createRadialGradient(256, 276, 2, 256, 276, kind === 3 ? 40 : 24); gr.addColorStop(0, `rgba(226,84,60,${kind === 3 ? 0.5 : 0.28})`); gr.addColorStop(1, 'rgba(226,84,60,0)'); g.fillStyle = gr; g.fillRect(0, 0, S, S); }
    for (const s of [-1, 1]) {
      eye(s, mode); const w = L.browW, y0 = 146 - raise * 1.5 + brow * 24, y1 = 128 - raise * 2, y2 = 150 - raise * 1.6 - brow * 13;
      g.fillStyle = hex(L.brow); g.beginPath(); g.moveTo(256 + s * 46, y0 - w * 0.5); g.quadraticCurveTo(256 + s * 98, y1 - w * 0.6, 256 + s * 154, y2); g.quadraticCurveTo(256 + s * 98, y1 + w * 0.7, 256 + s * 48, y0 + w * 0.62); g.quadraticCurveTo(256 + s * 41, y0, 256 + s * 46, y0 - w * 0.5); g.fill();
    }
    if (mode === 'effort' || mode === 'squeeze') { g.strokeStyle = 'rgba(140,64,48,.5)'; g.lineWidth = 5; for (const s of [-1, 1]) { g.beginPath(); g.moveTo(256 + s * 13, 158); g.lineTo(256 + s * 10, 180); g.stroke(); } }
    const y = 376, red = '#8a3a36';
    g.lineCap = 'round'; g.lineJoin = 'round';
    if (mouth === 'open' || mouth === 'laugh') {
      const path = () => { g.beginPath(); if (mouth === 'open') g.ellipse(256, y + 8, 34, 40, 0, 0, TAU); else { g.moveTo(196, y - 20); g.quadraticCurveTo(256, y - 4, 316, y - 20); g.bezierCurveTo(312, y + 40, 282, y + 52, 256, y + 52); g.bezierCurveTo(230, y + 52, 200, y + 40, 196, y - 20); } }; path(); g.fillStyle = '#6b2430'; g.fill(); g.save(); path(); g.clip(); g.fillStyle = '#dd6f6b'; g.beginPath(); g.ellipse(256, y + 48, 32, 26, 0, 0, TAU); g.fill(); g.fillStyle = '#fffaf0'; g.beginPath(); if (mouth === 'laugh') { g.moveTo(190, y - 26); g.lineTo(322, y - 26); g.quadraticCurveTo(300, y + 2, 256, y + 6); g.quadraticCurveTo(212, y + 2, 190, y - 26); } else g.ellipse(256, y - 28, 28, 12, 0, 0, TAU); g.fill(); g.restore(); path(); g.strokeStyle = red; g.lineWidth = 6; g.stroke();
    } else {
      g.strokeStyle = red; g.lineWidth = 8; g.beginPath();
      if (mouth === 'smile') { g.moveTo(222, y - 4); g.quadraticCurveTo(256, y + 18, 292, y - 7); g.stroke(); g.lineWidth = 6; g.beginPath(); g.moveTo(288, y - 14); g.quadraticCurveTo(296, y - 8, 296, y - 2); }
      else if (mouth === 'grit') { g.fillStyle = '#fffaf0'; g.beginPath(); g.moveTo(212, y - 10); g.quadraticCurveTo(256, y - 22, 300, y - 10); g.quadraticCurveTo(306, y + 8, 296, y + 16); g.quadraticCurveTo(256, y + 24, 216, y + 16); g.quadraticCurveTo(206, y + 8, 212, y - 10); g.fill(); g.lineWidth = 6; g.stroke(); g.lineWidth = 3.5; g.beginPath(); g.moveTo(210, y + 2); g.quadraticCurveTo(256, y - 2, 302, y + 2); for (const x of [232, 256, 280]) { g.moveTo(x, y - 16); g.lineTo(x, y + 18); } }
      else if (mouth === 'wave') { g.moveTo(222, y + 8); g.quadraticCurveTo(238, y - 14, 256, y + 2); g.quadraticCurveTo(274, y + 16, 290, y); } else { g.moveTo(236, y + 2); g.quadraticCurveTo(256, y - 4, 276, y + 2); } g.stroke();
    }
    g.restore();
  };
  face(0, 'open', 'smile', 0, 0); face(1, 'shut', 'smile', 0, -3); face(2, 'effort', 'grit', 1.1, -8); face(3, 'wide', 'open', -0.5, 9); face(4, 'happy', 'laugh', -0.2, 8); face(5, 'wide', 'wave', -1.2, 7); face(6, 'squeeze', 'laugh', 0.5, 0); face(7, 'shut', 'flat', -0.4, 0);
  const t = new THREE.CanvasTexture(c); t.flipY = false; t.anisotropy = 4; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.premultiplyAlpha = true;
  return t;
}

export function skinMaterial(face: THREE.Texture | null, extra = '', soft = false): ToonMat {
  return toonMaterial({
    name: 'body', color: true, skin: true, uniforms: { uFace: { value: face }, uMood: { value: 0 }, uFlash: { value: 0 } }, vhead: soft ? 'attribute float aSoft; varying float vSoft;' : '', vlocal: soft ? 'vSoft = aSoft;' : '', fhead: 'uniform sampler2D uFace; uniform float uMood, uFlash;' + (soft ? ' varying float vSoft;' : ' const float vSoft = 1.0;'), rim: 0.42, edge: 0.10,
    frag: /* glsl */ `
      albedo = vColor.rgb; float k = vColor.a, soft = smoothstep(0.05, 0.92, vSoft);
      if (k > 0.1 && k < 0.45) {
        tintMul = vec3(1.34, 1.02, 0.92); rimS = 0.22; edge = 0.05; albedo *= mix(vec3(0.80, 0.58, 0.56), vec3(1.0), soft);
        if (k > 0.3) { vec2 c = vec2(mod(uMood, 4.0), floor(uMood / 4.0)); vec2 u = clamp(vUv, 0.01, 0.99); vec4 f = texture(uFace, (u + c) / vec2(4.0, 2.0)); if (vUv.x < 0.0 || vUv.x > 1.0 || vUv.y < 0.0 || vUv.y > 1.0) f = vec4(0.0); albedo = albedo * (1.0 - f.a) + f.rgb; }
      } else if (k > 0.45 && k < 0.6) { // hair: every clump its own tone, dark roots, one broken band of light
        albedo *= (0.88 + 0.22 * vUv.x) * mix(0.80, 1.06, smoothstep(0.05, 0.55, vUv.y)) * mix(vec3(0.58, 0.52, 0.62), vec3(1.0), soft); float b = n.y + (vUv.x - 0.5) * 0.20; albedo += (albedo * 0.55 + vec3(0.05, 0.045, 0.05)) * smoothstep(0.50, 0.53, b) * (1.0 - smoothstep(0.66, 0.69, b)); rimS = 0.5; edge = 0.12;
      } else {
        albedo *= mix(vec3(0.60, 0.52, 0.64), vec3(1.0), soft);
        if (k > 0.9) { specS = 0.8; rimS = 0.6; }
        else if (k > 0.75) { albedo *= 0.90 + 0.14 * smoothstep(0.42, 0.58, nz(vec2(vUv.y * 9.0, vUv.x * 0.7)).b); }
        else if (k > 0.65) { albedo *= 0.92 + 0.13 * smoothstep(0.45, 0.55, nz(vec2(vUv.x * 1.3, vUv.y * 1.1)).b); rimS = 0.5; }
        else albedo *= 0.965 + 0.055 * smoothstep(0.45, 0.55, nz(vec2(vUv.x * 0.8, vUv.y * 0.35)).b);
      }
      ${extra}
      emit += vec3(1.0, 0.95, 0.85) * uFlash * 0.6;`,
  });
}

/** Cloth sheet pinned around the shoulders. */
class Cloak {
  static W = 15; static H = 10;
  p: Float32Array; q: Float32Array; geo = new THREE.BufferGeometry(); mesh: THREE.Mesh; first = true;
  constructor(public len: number, col: number, mat: ToonMat, public wide: number, public deep: number, public span: number) {
    const { W, H } = Cloak, n = W * H; this.p = new Float32Array(n * 3); this.q = new Float32Array(n * 3);
    const c = new Float32Array(n * 4), uv = new Float32Array(n * 2), idx: number[] = [];
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const h = col, k = j * W + i; c.set([((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255, 0], k * 4); uv.set([i / (W - 1), j / (H - 1)], k * 2); if (i < W - 1 && j < H - 1) idx.push(k, k + W, k + 1, k + 1, k + W, k + W + 1); }
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.p, 3)); this.geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); this.geo.setAttribute('aColor', new THREE.BufferAttribute(c, 4)); this.geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); this.geo.setIndex(idx);
    this.mesh = new THREE.Mesh(this.geo, mat); this.mesh.frustumCulled = false; this.mesh.userData.cast = true;
  }
  private acc = 0;
  /** Always in equal small steps, so a slow computer sees the same cloth. */
  update(chest: THREE.Matrix4, back: THREE.Matrix4, dt: number, wind: THREE.Vector3, floor = -1e9) { this.acc = Math.min(this.acc + dt, 0.067); let n = 0; while (this.acc >= 0.0125) { this.acc -= 0.0167; n++; } if (this.first) n = 1; for (let i = 0; i < n; i++) this.step(chest, back, wind, floor); if (n) { (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true; this.geo.computeVertexNormals(); } }
  private step(chest: THREE.Matrix4, back: THREE.Matrix4, wind: THREE.Vector3, floor: number) {
    const { W, H } = Cloak, p = this.p, q = this.q, v = new THREE.Vector3(), up = new THREE.Vector3(), sm = this.wide;
    const seg = this.len / (H - 1), pins: THREE.Vector3[] = [];
    for (let i = 0; i < W; i++) { const a = lerp(0.02, 0.98, i / (W - 1)) * Math.PI, ca = Math.cos(a); pins.push(v.set(ca * this.span, 0.232 - ca * ca * 0.040, 0.010 + Math.pow(Math.sin(a), 0.7) * 0.092 * sm + (i % 2) * 0.012).applyMatrix4(chest).clone()); }
    const far = Math.abs(p[0] - pins[0].x) + Math.abs(p[1] - pins[0].y) + Math.abs(p[2] - pins[0].z) > 2.5;
    if (this.first || far) { up.set(0, -1, 0.12).transformDirection(chest); for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const k = (j * W + i) * 3; p[k] = q[k] = pins[i].x + up.x * j * seg; p[k + 1] = q[k + 1] = pins[i].y + up.y * j * seg; p[k + 2] = q[k + 2] = pins[i].z + up.z * j * seg; } this.first = false; }
    const h = 1 / 60, inv = back.clone().invert(), d = 0.965; v.set(0, 0, 1).transformDirection(back); const fw = wind.x * v.x + wind.z * v.z; if (fw < 0) wind = wind.clone().addScaledVector(v, -fw * 0.75);
    for (let j = 1; j < H; j++) for (let i = 0; i < W; i++) {
      const k = (j * W + i) * 3, t = uni.uTime.value * 5 + i * 0.9 + j * 0.7, g = 0.6 + 0.4 * Math.sin(t);
      for (let c = 0; c < 3; c++) { const x = p[k + c], a = c === 1 ? -9 + wind.y : (c === 0 ? wind.x : wind.z) * g; p[k + c] = x + (x - q[k + c]) * d + a * h * h; q[k + c] = x; }
    }
    // Rest width grows downward, like a cut cape.
    for (let it = 0; it < 4; it++) {
      // It lies on the ground instead of sinking in, and drags a little there.
      for (let k = W * 3; k < p.length; k += 3) if (p[k + 1] < floor + 0.03) { p[k + 1] = floor + 0.03; q[k] += (p[k] - q[k]) * 0.4; q[k + 1] = p[k + 1]; q[k + 2] += (p[k + 2] - q[k + 2]) * 0.4; }
      for (let i = 0; i < W; i++) { p[i * 3] = pins[i].x; p[i * 3 + 1] = pins[i].y; p[i * 3 + 2] = pins[i].z; }
      const link = (a: number, b: number, L: number, wa: number, wb: number, only = false) => { const x = p[b] - p[a], y = p[b + 1] - p[a + 1], z = p[b + 2] - p[a + 2], l = Math.sqrt(x * x + y * y + z * z) || 1e-5; if (only && l < L) return; const f = (l - L) / l / (wa + wb); p[a] += x * f * wa; p[a + 1] += y * f * wa; p[a + 2] += z * f * wa; p[b] -= x * f * wb; p[b + 1] -= y * f * wb; p[b + 2] -= z * f * wb; };
      for (let j = 1; j < H; j++) for (let i = 0; i < W; i++) { const k = (j * W + i) * 3; link(k - W * 3, k, seg, j === 1 ? 0 : 1, 1); if (i) link(k - 3, k, (this.span * 0.236 + j * 0.0042), 1, 1); }
      // Stay behind the back: an upright oval pillar in the body's own space.
      for (let j = 1; j < H; j++) for (let i = 0; i < W; i++) { const k = (j * W + i) * 3; v.set(p[k], p[k + 1], p[k + 2]).applyMatrix4(inv); const top = Math.min(1, Math.max(0, (0.42 - v.y) / 0.13)), e = Math.sqrt(Math.max(0.12, 1 - (1 - top) * (1 - top))), rx = 0.262 * sm * e, rz = this.deep * e, m = Math.sqrt((v.x / rx) ** 2 + (v.z / rz) ** 2); if (m < 1 && v.y > -0.6 && v.y < 0.44) { const f = 1 / Math.max(m, 0.05); v.x *= f; v.z *= f; } if (v.y > -0.7 && v.z < 0.05) { v.z = 0.05; } if (m < 1 || v.z === 0.05) { up.copy(v).applyMatrix4(back); p[k] = up.x; p[k + 1] = up.y; p[k + 2] = up.z; } }
    }
  }
}

export interface Drive {
  x: number; y: number; z: number; yaw: number; vx: number; vy: number; vz: number; st: PS; t: number; ground: boolean; handle: number; mx: number; my: number;
  strain: number; slip: number; brace: boolean; slope: number; stam: number;
  pole?: { h: number; side: number; load: number; swing: number };   // carrying: height of the pole over the feet, which shoulder
  hands?: [THREE.Vector3, THREE.Vector3]; hold: number;    // tool in the hand, -1 none
  floor: (x: number, z: number) => number; look?: THREE.Vector3;
}
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const E = (x: number, y: number, z: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));

export class Porter {
  rig: Rig; mat: ToonMat; cloak: Cloak; L: Look; braid: { p: THREE.Vector3; q: THREE.Vector3 }[] = []; braidMesh: THREE.InstancedMesh;
  phase = 0; yaw = 0; private air = 0; private land = 0; private lean = V(); private sp = 0; private blink = 2; act = ''; actT = 0; actI = 0; private spin = 0; private roll = 0; private crouch = 0; private pos = V(); private gy = [0, 0]; private curl = [0.4, 0.4]; private flap = [0, 0]; private brk = 0;
  handR = new THREE.Matrix4(); handL = new THREE.Matrix4(); backM = new THREE.Matrix4(); headPos = V(); mood = -1; moodT = 0;
  constructor(public kind: number, scene: THREE.Object3D) {
    const L = (this.L = LOOKS[kind]);
    this.mat = skinMaterial(faceTexture(L, kind), '', true);
    this.rig = new Rig(BIND, figures[kind], this.mat);
    this.rig.group.scale.setScalar(L.scale);
    scene.add(this.rig.group);
    const tr = L.capeTrim, cm = L.cape ? toonMaterial({ name: 'cloak', color: true, side: THREE.DoubleSide, rim: 0.42, frag: `albedo = vColor.rgb * (gl_FrontFacing ? 0.80 : 1.0); float y = vUv.y + 0.004 * sin(vUv.x * 60.0); if (y > 0.90) albedo = vec3(${[16, 8, 0].map((b) => (((tr >> b) & 255) / 255).toFixed(3)).join(', ')}); else if (y > 0.865) albedo *= 0.74; albedo *= 0.95 + 0.07 * smoothstep(0.45, 0.55, nz(vUv * vec2(1.4, 0.3)).b); edge = 0.08;` }) : null;
    if (cm) { this.cloak = new Cloak(L.cape * L.scale, L.capeCol, cm, L.scale * (kind ? 0.98 : 1.14), L.scale * (kind ? 0.150 : 0.182), 0.168 * L.shoulder * L.scale); scene.add(this.cloak.mesh); }
    if (kind === 1) {
      for (let i = 0; i < 10; i++) this.braid.push({ p: V(), q: V() });
      this.braidMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 11, 8), toonMaterial({ name: 'braid', rim: 0.5, vhead: 'varying float vI;', vlocal: 'vI = float(gl_InstanceID);', fhead: 'varying float vI;', frag: 'if (vI > 17.5 && vI < 18.5) { albedo = vec3(0.88, 0.67, 0.24); specS = 0.7; } else { albedo = vec3(0.173, 0.153, 0.20) * (0.92 + 0.30 * mod(vI, 2.0) + 0.18 * smoothstep(0.45, 0.5, fract(vUv.x * 5.0 + vUv.y))); }' }), 20);
      this.braidMesh.frustumCulled = false; this.braidMesh.userData.cast = true; scene.add(this.braidMesh);
    }
  }
  show(v: boolean) { this.rig.group.visible = v; if (this.cloak) { this.cloak.mesh.visible = v; if (!v) this.cloak.first = true; } if (this.braidMesh) this.braidMesh.visible = v; }
  play(name: string, i = 0) { this.act = name; this.actT = 0; this.actI = i; }
  face(m: number, t: number) { this.mood = m; this.moodT = t; }

  update(d: Drive, dt: number, time: number) {
    const L = this.L, rig = this.rig, s = L.scale, st = d.st;
    this.actT += dt; this.moodT -= dt;
    const g = rig.group;
    this.yaw = lerpAngle(this.yaw, d.yaw, damp(st === PS.Grip ? 30 : 18, dt)); if (Math.abs(wrapAngle(this.yaw - d.yaw)) > 2.6) this.yaw = d.yaw;
    g.position.set(d.x, d.y, d.z); g.rotation.set(0, this.yaw, 0);
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    // Local velocity: forward is -z.
    const lx = (d.vx * cy - d.vz * sy) / s, lz = (d.vx * sy + d.vz * cy) / s, sp = Math.hypot(lx, lz);
    this.sp = lerp(this.sp, sp, damp(12, dt));
    const toLocal = (p: THREE.Vector3) => { const x = p.x - d.x, z = p.z - d.z; return V((x * cy - z * sy) / s, (p.y - d.y) / s, (x * sy + z * cy) / s); };
    const fl = (x: number, z: number) => { const wx = d.x + (x * cy + z * sy) * s, wz = d.z + (-x * sy + z * cy) * s; const f = d.floor(wx, wz); return f < -900 ? 0 : clamp((f - d.y) / s, -0.35, 0.45); };

    // ---- defaults
    const P = V(0, 0.95, 0); let pelvis = E(0, 0, 0), belly = V(), chest = V(), head = V();
    const foot = [V(-0.105, 0.09, 0), V(0.105, 0.09, 0)], toe = [0, 0], fyaw = [0.12, -0.12];
    const curl = [0.45, 0.45], hand = [V(-0.27, 0.895, -0.07), V(0.27, 0.895, -0.07)], elbow = [V(-0.35, -0.1, 1), V(0.35, -0.1, 1)], knee = [V(-0.12, 0, -1), V(0.12, 0, -1)];
    const handUp = [0, 0]; let world = false, mood = 0;
    const breath = Math.sin(time * 1.9 + this.kind * 2);
    const gait = (dirX: number, dirZ: number, v: number, stride: number, lift: number, duty: number, wide: number) => {
      this.phase = (this.phase + (v * dt) / stride) % 1;
      for (let i = 0; i < 2; i++) {
        const f = (this.phase + i * 0.5) % 1, half = (stride * duty) / 2, sx = i ? wide : -wide;
        let k: number, h = 0;
        if (f < duty) k = lerp(1, -1, f / duty); else { const q = (f - duty) / (1 - duty), e = q * q * (3 - 2 * q); k = lerp(-1, 1, e); h = Math.sin(q * Math.PI) * lift; toe[i] = lerp(0.75, -0.35, q); }
        if (f < duty) toe[i] = f > duty * 0.75 ? smoothstep(duty * 0.75, duty, f) * 0.6 : f < 0.06 ? -0.25 * (1 - f / 0.06) : 0;
        foot[i].set(sx + dirX * k * half, 0.09 + h, dirZ * k * half);
      }
      return this.phase;
    };
    const plant = (amt = 1) => { let low = 0; for (let i = 0; i < 2; i++) { const f = fl(foot[i].x, foot[i].z) * amt; this.gy[i] = lerp(this.gy[i], f, damp(20, dt)); foot[i].y += this.gy[i]; low = Math.min(low, this.gy[i]); } P.y += low * 0.8; };

    if (st === PS.Walk || st === PS.GetUp || st === PS.Pant) {
      this.air = d.ground ? 0 : this.air + dt;
      if (d.ground && this.land > 0) this.land = Math.max(0, this.land - dt);
      if (!d.ground) this.land = 0.22;
      if (!d.ground && this.air > 0.05) {
        // Jump and fall.
        const up = clamp(d.vy / 5, -1, 1), t = time * 11;
        P.y = 0.97; belly.x = -0.12 + up * -0.1; chest.x = -0.1; head.x = up * 0.2;
        foot[0].set(-0.12, 0.28 + up * 0.12, -0.18 + Math.sin(t) * (up < -0.6 ? 0.12 : 0.02)); foot[1].set(0.12, 0.16 - up * 0.05, 0.24 - Math.sin(t) * (up < -0.6 ? 0.12 : 0.02)); toe[0] = 0.4; toe[1] = 0.7;
        const f = up < -0.5 ? 1 : 0; hand[0].set(-0.48, 1.35 + f * 0.25 + Math.sin(t) * 0.1 * f, -0.12); hand[1].set(0.48, 1.35 + f * 0.25 - Math.sin(t) * 0.1 * f, -0.12); mood = f ? 5 : 0;
      } else if (this.sp > 0.25) {
        const run = smoothstep(3.7, 5.0, this.sp), dx = lx / (sp || 1), dz = lz / (sp || 1);
        const ph = gait(dx, dz, Math.min(this.sp, 7), lerp(1.45, 2.45, run), lerp(0.13, 0.30, run), lerp(0.62, 0.38, run), 0.085);
        const bob = Math.cos(ph * TAU * 2);
        P.y = lerp(0.935, 0.90, run) + bob * lerp(-0.018, 0.045, run); P.x = Math.sin(ph * TAU) * -0.018;
        pelvis = E(-0.03 - run * 0.10, Math.sin(ph * TAU) * -0.14, Math.cos(ph * TAU) * 0.03); belly.set(-0.04 - run * 0.12, 0, 0); chest.set(-0.02 - run * 0.10, Math.sin(ph * TAU) * lerp(0.22, 0.36, run), 0); head.set(0.06 + run * 0.2, Math.sin(ph * TAU) * -0.10, 0);
        for (let i = 0; i < 2; i++) { const q = Math.sin(ph * TAU + (i ? 0 : Math.PI)) * -1, sd = i ? 1 : -1; const a = lerp(0.24, 0.34, run); hand[i].set(sd * lerp(0.25, 0.22, run), lerp(0.90, 1.10, run) + Math.abs(q) * lerp(0.04, 0.10, run), -0.04 + q * a - run * 0.1); }
        plant();
      } else {
        P.y = 0.945 + breath * 0.004; P.x = Math.sin(time * 0.5 + this.kind) * 0.018; chest.x = breath * 0.02; belly.x = -0.01; head.x = -breath * 0.015; head.y = Math.sin(time * 0.37 + this.kind * 1.7) * 0.32 * smoothstep(0.2, 0.9, Math.sin(time * 0.21 + this.kind));
        foot[0].z = 0.03; foot[1].z = -0.05; foot[1].x = 0.13; foot[0].x = -0.12; plant();
      }
      if (this.land > 0 && d.ground) { const k = this.land / 0.22; P.y -= 0.17 * k; belly.x -= 0.25 * k; hand[0].x -= 0.12 * k; hand[1].x += 0.12 * k; }
      if (st === PS.GetUp) { const k = smoothstep(0, 0.65, d.t); P.y = lerp(0.35, P.y, k); pelvis = E(lerp(-1.0, 0, k), 0, 0); chest.x = lerp(-0.5, chest.x, k); hand[0].lerp(V(-0.3, 0.08, -0.35), 1 - k); hand[1].lerp(V(0.3, 0.08, -0.35), 1 - k); mood = 1; }
      if (st === PS.Pant) { const p = Math.sin(time * 7.5); P.set(0, 0.80 + p * 0.012, 0.10); belly.x = -0.55; chest.x = -0.42 + p * 0.07; head.x = 0.45 - p * 0.1; foot[0].set(-0.17, 0.09, 0); foot[1].set(0.17, 0.09, 0); hand[0].set(-0.17, 0.56, -0.13); hand[1].set(0.17, 0.56, -0.13); mood = 3; plant(); }
    } else if (st === PS.Grip) {
      // Lean into the work: strain, sliding feet, shaking arms.
      const pull = d.handle < 2, along = -lz, dir = d.my > 0.1 ? 1 : d.my < -0.1 ? -1 : 0, work = clamp01(d.strain) * (dir ? 1 : 0.35) + clamp01(Math.abs(d.slope) / 25) * 0.4;
      const want = d.brace ? 0.62 : dir > 0 ? -0.22 - work * 0.50 : dir < 0 ? 0.40 : along < -0.25 ? -0.45 : -0.08; this.lean.x = lerp(this.lean.x, want, damp(8, dt)); const ln = this.lean.x;
      this.crouch = lerp(this.crouch, d.brace ? 0.20 : 0.05 + work * 0.13, damp(8, dt));
      const slide = d.slip, v = Math.max(sp, slide * 1.8), dz = Math.sign(lz || -1);
      if (v > 0.12) gait(lx / (sp || 1), slide > 0.2 && sp < 0.4 ? -1 : dz * Math.min(1, Math.abs(lz) / Math.max(0.2, sp) + 0.3), v, 0.95, 0.09, 0.64, 0.13); else { foot[0].set(-0.15, 0.09, ln < 0 ? 0.30 : -0.30); foot[1].set(0.15, 0.09, ln < 0 ? 0.02 : 0.05); }
      if (d.brace) { foot[0].set(-0.20, 0.09, -0.42); foot[1].set(0.20, 0.09, -0.16); toe[0] = -0.2; }
      const shake = (0.006 + work * 0.010) * (work > 0.55 ? 1 : 0.2), sh = Math.sin(time * 47) * shake, sh2 = Math.cos(time * 41) * shake;
      const back = ln < 0 ? 0.40 * -ln : -0.36 * ln; // feet stay behind, the chest is at the bar
      P.set(sh, 0.94 - this.crouch - Math.abs(ln) * 0.10 + Math.cos(this.phase * TAU * 2) * 0.012, 0.06 + back * 0.42); for (const f of foot) f.z += back + 0.02;
      pelvis = E(ln * 0.62, Math.sin(this.phase * TAU) * -0.07, 0); belly.x = ln * 0.30; chest.set(ln * 0.18 + sh2, 0, sh * 2); head.set(-ln * 0.85 + (work > 0.6 ? -0.12 : 0), d.mx * -0.35, sh);
      if (d.hands) { for (const i of [0, 1]) { hand[i].copy(toLocal(d.hands[i])).add(V(0, 0.040, 0.072)); handUp[i] = 1; curl[i] = 1.5; } }
      elbow[0].set(-1, -0.5, 0.4); elbow[1].set(1, -0.5, 0.4); mood = d.brace || work > 0.62 ? 2 : along < -0.6 ? 5 : 0; if (slide > 0.3) mood = 5; plant(); void pull;
    } else if (st === PS.Carry && d.pole) {
      // One shoulder under the pole, one hand on it, small careful steps. Ducking goes down on bent knees.
      const { h, side, load, swing } = d.pole, i1 = side > 0 ? 1 : 0, o1 = 1 - i1, v = Math.max(sp, 0), low = clamp(1.44 - h, 0, 0.95), squat = clamp01(low / 0.45);
      if (v > 0.12) gait(lx / (sp || 1), clamp(lz / Math.max(0.2, sp), -1, 1), v, 0.92, 0.07, 0.66, 0.14); else { foot[0].set(-0.17, 0.09, -0.08 - squat * 0.12); foot[1].set(0.17, 0.09, 0.08 + squat * 0.10); }
      const bob = Math.cos(this.phase * TAU * 2) * 0.012 * clamp01(v), tip = Math.sin(time * 3.1) * swing * 0.05; P.set(-side * 0.02 + tip, 0.93 / s - low * 0.86 / s + bob, 0.02 + squat * 0.10); pelvis = E(-0.06 - squat * 0.22, Math.sin(this.phase * TAU) * -0.05, side * -0.04 * load); belly.x = -0.05 - squat * 0.10; chest.set(-0.04, 0, side * 0.09 * load - tip); head.set(0.10 + squat * 0.22, side * -0.10, -side * 0.20 * load);
      const y = h / s; hand[i1].set(side * 0.20, y + 0.05, -0.30); handUp[i1] = 1; curl[i1] = 1.5; elbow[i1].set(side * 1.0, -0.5, 0.1); if (swing > 0.30 || d.brace) { hand[o1].set(side * 0.13, y + 0.04, -0.50); handUp[o1] = 1; curl[o1] = 1.5; elbow[o1].set(-side, -0.7, 0); } else { const q = Math.sin(this.phase * TAU + (o1 ? 0 : Math.PI)) * -0.2 * clamp01(v); hand[o1].set(-side * 0.30, 0.95 - low * 0.6, -0.05 + q); }
      mood = swing > 0.55 ? 5 : d.brace || d.stam < 25 ? 2 : swing < 0.12 && load > 0.9 && Math.sin(time * 0.5 + this.kind) > 0.5 ? 4 : 0; plant();
    } else if (st === PS.Tumble || st === PS.Lost) {
      // Loose and rolling: the body turns about its middle while the limbs fling about.
      const v = Math.hypot(d.vx, d.vz), settle = d.ground && v < 1.2 ? 1 : 0; this.spin += dt * (st === PS.Lost ? 5 : settle ? 0 : 3 + v * 1.7);
      if (settle) { const tgt = Math.round((this.spin - 1.5) / Math.PI) * Math.PI + 1.5; this.spin = lerp(this.spin, tgt, damp(9, dt)); }
      const t = time * (settle ? 2 : 13), a = settle ? 0.25 : 1; pelvis = E(-this.spin, Math.sin(this.spin * 0.4) * 0.6, Math.sin(this.spin * 0.7) * 0.5 * a); P.set(0, settle ? 0.16 : 0.62, 0); world = true;
      belly.set(-0.35 * a, Math.sin(t * 0.5) * 0.3 * a, 0); chest.set(-0.2 + Math.sin(t * 0.7) * 0.25 * a, 0, Math.cos(t * 0.6) * 0.3 * a); head.set(Math.sin(t * 0.8) * 0.4 * a, Math.cos(t * 0.6) * 0.3 * a, 0);
      for (let i = 0; i < 2; i++) { const sd = i ? 1 : -1; foot[i].set(sd * (0.18 + 0.12 * Math.sin(t + i * 2)), -0.68 + 0.2 * Math.cos(t * 1.1 + i * 2.5) * a, -0.18 + 0.35 * Math.sin(t * 0.9 + i * 3) * a); hand[i].set(sd * (0.42 + 0.12 * Math.sin(t * 1.2 + i)), 0.42 + 0.30 * Math.sin(t * 1.3 + i * 2) * a, -0.15 + 0.3 * Math.cos(t + i * 2.2) * a); toe[i] = 0.6; }
      mood = st === PS.Lost || d.vy < -4 ? 3 : settle ? 1 : 5;
    } else if (st === PS.Hang) {
      const t = time * 2.4; P.set(Math.sin(t) * 0.03, 0.80, 0.05); pelvis = E(0.06, 0, Math.sin(t) * 0.05); chest.x = 0.05; head.x = 0.35; foot[0].set(-0.10 + Math.sin(t) * 0.05, 0.02 + Math.sin(t * 2.2) * 0.07, 0.05 + Math.sin(t * 2.2) * 0.12); foot[1].set(0.10 + Math.sin(t) * 0.05, 0.02 - Math.sin(t * 2.2) * 0.07, 0.05 - Math.sin(t * 2.2) * 0.12); toe[0] = toe[1] = 0.7;
      hand[0].set(-0.24, 1.80, -0.36); hand[1].set(0.24, 1.80, -0.36); mood = d.stam < 40 ? 2 : 5; elbow[0].set(-1, -0.4, 0); elbow[1].set(1, -0.4, 0);
    } else if (st === PS.PullUp) {
      const k = clamp01(d.t / 1.5), e = 1.80 - 1.75 * clamp01(k * 1.4); P.y = lerp(0.80, 0.86, k); belly.x = -0.5 * Math.sin(k * Math.PI); chest.x = -0.25 * Math.sin(k * Math.PI); head.x = 0.2; hand[0].set(-0.26, Math.max(0.05, e), -0.36); hand[1].set(0.26, Math.max(0.05, e), -0.36); foot[0].set(-0.12, 0.1 + 0.3 * Math.sin(k * Math.PI), -0.1); foot[1].set(0.12, 0.05 + 0.5 * smoothstep(0.4, 0.8, k) * (1 - k), -0.2); mood = 2;
    } else if (st === PS.Ladder) {
      const r = 0.36, q = d.y / r, f = ((q % 2) + 2) % 2, rung = (off: number) => (Math.round((d.y / s + off) / r - 0) * r) / 1 - d.y / s; void f;
      P.set(Math.sin(q * Math.PI) * 0.03, 0.88, 0.06); pelvis = E(-0.05, 0, Math.sin(q * Math.PI) * 0.06); head.x = 0.3; const lift = (i: number) => Math.sin(q * Math.PI + i * Math.PI);
      for (let i = 0; i < 2; i++) { const sd = i ? 1 : -1; hand[i].set(sd * 0.24, 1.58 + lift(i) * 0.17, -0.36); foot[i].set(sd * 0.14, 0.30 + lift(1 - i) * 0.17, -0.30); toe[i] = -0.1; knee[i].set(sd * 0.6, 0, -1); elbow[i].set(sd, -0.6, 0.2); } void rung; mood = 0;
    } else if (st === PS.Line) {
      const q = time * 3.4, a = Math.sin(q); this.lean.x = lerp(this.lean.x, 0.42, damp(6, dt)); P.set(0, 0.80 + a * 0.02, 0.12 + a * 0.03); pelvis = E(0.30, 0, 0); belly.x = 0.12 + a * 0.05; chest.set(0.05, a * 0.12, 0); head.x = -0.2; foot[0].set(-0.16, 0.09, -0.42); foot[1].set(0.16, 0.09, -0.12); toe[0] = -0.15; const pull = (i: number) => 0.5 + 0.5 * Math.sin(q + i * Math.PI);
      for (let i = 0; i < 2; i++) { hand[i].set(i ? 0.04 : -0.04, lerp(1.14, 1.34, pull(i)), lerp(-0.22, -0.56, pull(i))); elbow[i].set(i ? 1 : -1, -0.6, 0.6); } mood = 2; plant();
    } else if (st === PS.Sit) {
      const k = smoothstep(0, 0.5, d.t); P.set(0, lerp(0.9, 0.36, k), 0.06); belly.x = -0.16; chest.x = -0.14 + breath * 0.02; head.x = 0.12 + breath * 0.02; foot[0].set(-0.17, 0.09, -0.46); foot[1].set(0.15, 0.09, -0.40); knee[0].set(-0.3, 1, -0.6); knee[1].set(0.3, 1, -0.6); const w = Math.sin(time * 1.4 + this.kind);
      hand[0].set(-0.13, 0.66 + w * 0.02, -0.52); hand[1].set(0.13, 0.67 - w * 0.02, -0.52); mood = Math.sin(time * 0.6 + this.kind * 2) > 0.3 ? 4 : 0;
    } else if (st === PS.Ride) {
      // Kneeling on the deck with both arms around the bell.
      const k = smoothstep(0, 0.35, d.t), sw = Math.sin(time * 3.1) * 0.03 * Math.min(1, sp), duck = d.brace ? 1 : 0; this.crouch = lerp(this.crouch, duck, damp(9, dt)); const c = this.crouch; P.set(sw, lerp(0.85, 0.44 - c * 0.08, k), 0.10); pelvis = E(-0.12, 0, sw); belly.x = -0.18 - c * 0.35; chest.set(-0.10 - c * 0.25 + breath * 0.02, sw * 2, 0); head.set(0.14 + c * 0.2, Math.sin(time * 0.7 + this.kind) * 0.35 * (1 - c), 0);
      foot[0].set(-0.20, 0.10, 0.44); foot[1].set(0.18, 0.10, 0.40); toe[0] = toe[1] = 0.9; knee[0].set(-0.35, -0.4, -1); knee[1].set(0.35, -0.4, -1); hand[0].set(-0.40, 0.92 + sw, -0.36); hand[1].set(0.40, 0.96 - sw, -0.36); elbow[0].set(-1, -0.3, 0.2); elbow[1].set(1, -0.3, 0.2); mood = duck ? 2 : Math.abs(d.vx) + Math.abs(d.vz) > 3.5 ? 5 : Math.sin(time * 0.5 + this.kind) > 0.4 ? 4 : 0;
    } else if (st === PS.Dragged) {
      const t = time * 14; pelvis = E(-1.42, 0, Math.sin(t * 0.5) * 0.12); P.set(0, 0.17, 0); world = true; belly.x = 0.2; chest.x = 0.15; head.x = 0.55; for (let i = 0; i < 2; i++) { const sd = i ? 1 : -1; hand[i].set(sd * 0.3, 0.72 + Math.sin(t + i * 3) * 0.12, -0.1 + Math.cos(t + i * 3) * 0.12); foot[i].set(sd * 0.14, -0.74, 0.1 * Math.sin(t * 1.2 + i * 3)); toe[i] = 0.8; } mood = 5;
    } else if (st === PS.BellRope) {
      const k = this.act === 'ring' ? Math.sin(clamp01(this.actT / 0.7) * Math.PI) : 0; P.set(0, 0.92 - k * 0.34, 0.02); belly.x = -k * 0.2; head.x = 0.35 - k * 0.3; for (let i = 0; i < 2; i++) { hand[i].set(i ? 0.03 : -0.03, (i ? 1.86 : 1.70) - k * 0.78, -0.40); elbow[i].set(i ? 1 : -1, -0.3, 0); foot[i].z = i ? -0.05 : 0.08; } mood = k > 0.2 ? 2 : 0; plant();
    }
    if (st !== PS.Tumble && st !== PS.Lost) this.spin = 1.2;

    // ---- gestures and short actions on top
    const T = this.actT, still = st === PS.Walk || st === PS.Sit;
    const swing = (len: number) => { const k = clamp01(T / len); return k < 1 ? Math.sin(k * Math.PI) : 0; };
    let R1 = 0;
    if (this.act === 'shove' && T < 0.45) { const k = T < 0.12 ? -T / 0.12 : swing(0.45) * 1.2; hand[0].set(-0.16, 1.28, -0.22 - Math.max(0, k) * 0.38 + (k < 0 ? 0.18 : 0)); hand[1].set(0.16, 1.28, -0.22 - Math.max(0, k) * 0.38 + (k < 0 ? 0.18 : 0)); belly.x -= 0.25 * k; P.z -= 0.20 * Math.max(0, k); P.y -= 0.05 * Math.max(0, k); foot[1].z -= 0.26 * Math.max(0, k); mood = 2; }
    else if (this.act === 'stagger' && T < 0.62) { const k = 1 - T / 0.62, w = T * 17; for (const i of [0, 1]) { const s1 = i ? 1 : -1, a = w + i * 2.4; hand[i].lerp(V(s1 * (0.50 + Math.cos(a) * 0.10), 1.46 + Math.sin(a) * 0.34, Math.cos(a) * 0.30), Math.min(1, k * 2.4)); } belly.x += 0.36 * k; chest.z += Math.sin(w * 0.6) * 0.26 * k; head.x -= 0.25 * k; if (still) { P.y -= 0.06 * k; foot[0].y += Math.max(0, Math.sin(w * 0.7)) * 0.12; foot[1].y += Math.max(0, -Math.sin(w * 0.7)) * 0.12; } mood = 5; }
    else if (this.act === 'heave' && T < 0.42) { const k = Math.sin(clamp01(T / 0.42) * Math.PI), up = d.handle >= 0 ? 1 : 0.4; P.y -= 0.12 * k * up; P.z -= 0.10 * k * up; belly.x -= 0.30 * k * up; chest.x -= 0.16 * k; head.x += 0.42 * k; mood = 3; }
    else if (this.act === 'wedge' && T < 0.7 && st !== PS.Grip) { const k = swing(0.7); P.y = lerp(P.y, 0.52, k); belly.x -= 0.5 * k; hand[1].lerp(V(0.12, 0.12, -0.52), k); hand[0].lerp(V(-0.16, 0.42, -0.34), k); foot[1].z += 0.32 * k; }
    else if (this.act === 'throw' && T < 0.7) { const k = T / 0.7, a = k < 0.35 ? lerp(0, 1.9, k / 0.35) : lerp(1.9, -1.1, smoothstep(0.35, 0.6, k)); hand[1].set(0.26, 1.42 + Math.cos(a) * 0.42, 0.1 + Math.sin(a) * 0.46 - 0.15); chest.y -= Math.sin(a) * 0.5; }
    else if (this.act === 'take' && T < 0.35 && still) { const k = swing(0.35); hand[1].lerp(V(0.14, 1.12, -0.46), k); }
    else if (this.act === 'cheer' && T < 2.2) { const k = Math.min(1, (2.2 - T) * 3, T * 6), j = Math.abs(Math.sin(T * 8)); hand[0].lerp(V(-0.30, 1.98 + j * 0.05, -0.05), k); hand[1].lerp(V(0.30, 1.98 + j * 0.05, -0.05), k); if (st === PS.Walk) { P.y += j * 0.09 * k; foot[0].y += j * 0.10 * k; foot[1].y += j * 0.10 * k; } mood = 4; }
    else if (this.act === 'shout' && this.actI > 5 && T < [2.0, 8, 14, 1.8][this.actI - 6] && st === PS.Walk && (this.sp < 0.7 || T < 0.2)) {
      const g1 = this.actI - 6, D = [2.0, 8, 14, 1.8][g1], k = Math.min(1, T * 5, (D - T) * 4), b = T * 8.4, u1 = Math.sin(b), v1 = Math.sin(b * 0.5);
      if (g1 === 0) { hand[1].lerp(V(0.36 + Math.sin(T * 11) * 0.13, 1.92, -0.10), k); chest.z -= 0.08 * k; head.z = 0.10 * k; mood = 4; } // Wave
      else if (g1 === 1) { P.y += (Math.abs(u1) * 0.055 - 0.05) * k; P.x += v1 * 0.09 * k; belly.z += v1 * 0.16 * k; chest.z -= v1 * 0.22 * k; chest.y += u1 * 0.20 * k; head.z = v1 * 0.14 * k; const up1 = Math.floor(T / 1.5) % 2; for (const i of [0, 1]) { const s1 = i ? 1 : -1, o1 = i ? u1 : -u1; hand[i].lerp(up1 ? V(s1 * 0.30, 1.80 + o1 * 0.14, -0.16) : V(s1 * 0.40, 1.12 + o1 * 0.10, -0.22 - o1 * 0.12), k); foot[i].y += Math.max(0, i ? v1 : -v1) * 0.15 * k; foot[i].z -= Math.max(0, i ? v1 : -v1) * 0.10 * k; } mood = T % 3 > 1.5 ? 4 : 0; } // Dance
      else if (g1 === 2) { P.y = lerp(P.y, 0.20, k); P.z += 0.04 * k; belly.x += 0.16 * k; for (const i of [0, 1]) { const s1 = i ? 1 : -1; foot[i].lerp(V(s1 * 0.17, foot[i].y + (i ? 0 : 0.02), -0.66 + i * 0.10), k); hand[i].lerp(V(s1 * 0.34, 0.12, 0.26), k); } head.x -= 0.10 * k; mood = T > 9 ? 1 : 0; } // Sit
      else { hand[1].lerp(V(0.13, 1.50, -0.62), k); chest.y += 0.24 * k; head.y -= 0.1 * k; mood = 0; } // Point
    }
    else if (this.act === 'shout' && this.actI < 6 && T < 1.15) {
      const k = Math.min(1, T * 9, (1.15 - T) * 5), w = Math.sin(T * 15), free1 = st !== PS.Grip, L1 = (p: THREE.Vector3, i = 1) => hand[i].lerp(p, k * (free1 || i === 1 ? 1 : 0)); if (i6(this.actI)) R1 = 1;
      if (this.actI === 0) { L1(V(0.30, 1.30 + w * 0.05, -0.42 + w * 0.16)); chest.y += 0.2 * k; mood = 3; } // Pull!
      else if (this.actI === 1) { L1(V(0.20, 1.48, -0.54)); L1(V(-0.20, 1.48, -0.54), 0); mood = 3; belly.x += 0.1 * k; } // Stop!
      else if (this.actI === 2) { L1(V(0.55, 1.36 + w * 0.10, -0.20)); L1(V(-0.55, 1.36 + w * 0.10, -0.20), 0); mood = 3; } // Let go!
      else if (this.actI === 3) { L1(V(0.36 + w * 0.12, 1.96, -0.05)); L1(V(-0.36 + w * 0.12, 1.96, -0.05), 0); mood = 5; } // Help!
      else if (this.actI === 4) { L1(V(0.03, 1.60, -0.235)); P.y -= 0.12 * k; belly.x -= 0.18 * k; mood = 1; } // Shhh!
      else { const j = Math.sin(T * 26); L1(V(0.12, 1.05, -0.2)); L1(V(-0.12, 1.05, -0.2), 0); belly.x += 0.18 * k; chest.x += j * 0.05; head.x += 0.28 * k; mood = 6; } // Ha ha!
    } else if (d.hold === 2 && (st === PS.Walk || st === PS.Sit)) { hand[1].set(0.25, 1.36 + Math.cos(this.phase * TAU * 2) * 0.01, -0.36); elbow[1].set(0.8, -1, 0.3); }
    else if (d.hold >= 0 && st === PS.Walk && d.hold !== 2) { hand[1].lerp(V(0.23, 1.0, -0.20), 0.7); }
    void R1;
    if (this.moodT > 0 && this.mood >= 0) mood = this.mood;
    this.blink -= dt; if (this.blink < 0) this.blink = 1.6 + Math.random() * 3.6; if (this.blink < 0.11 && (mood === 0 || mood === 5)) mood = 1;
    (this.mat.uniforms as any).uMood.value = mood;

    // ---- assemble
    const q0 = pelvis, tmp = V(), up = (q: THREE.Quaternion, x: number, y: number, z: number, o: THREE.Vector3) => tmp.set(x, y, z).applyQuaternion(q).add(o).clone();
    if (world) P.y = Math.max(0.14, P.y);
    const q1 = q0.clone().multiply(E(belly.x, belly.y, belly.z)), p1 = up(q0, 0, 0.10, 0, P), q2 = q1.clone().multiply(E(chest.x, chest.y, chest.z)), p2 = up(q1, 0, 0.16, 0, p1), qn = q2.clone().multiply(E(head.x * 0.4, head.y * 0.4, head.z * 0.4)), pn = up(q2, 0, 0.25, 0.005, p2);
    if (d.look && !world && st !== PS.Sit) { const l = toLocal(d.look).sub(pn), a = clamp(Math.atan2(-l.x, -l.z), -0.9, 0.9), e = clamp(Math.atan2(l.y - 0.1, Math.hypot(l.x, l.z)), -0.4, 0.5); if (l.z < 0.6) { head.y += a * 0.6; head.x += e * 0.6; } }
    const qh = q2.clone().multiply(E(head.x, head.y, head.z)), ph = up(qn, 0, 0.052, -0.008, pn);
    rig.set(0, P, q0); rig.set(1, p1, q1); rig.set(2, p2, q2); rig.set(3, pn, qn); rig.set(4, ph, qh);
    const front = V(0, 0, -1), pitch = [0, 0];
    for (let i = 0; i < 2; i++) {
      const sd = i ? 1 : -1, hip = up(q0, sd * 0.095, -0.05, 0, P), T3 = B.thL + i * 3, f = world ? foot[i].clone().applyQuaternion(q0).add(P) : foot[i], mid = V(), end = V(), pole = world ? knee[i].clone().applyQuaternion(q0) : knee[i].clone().applyQuaternion(q0).lerp(knee[i], 0.6);
      reach(hip, f, TH, SH, pole, mid, end);
      rig.set(T3, hip, aim(mid.clone().sub(hip), pole)); rig.set(T3 + 1, mid, aim(end.clone().sub(mid), pole)); const shin = end.clone().sub(mid);
      rig.set(T3 + 2, end, world ? aim(shin, pole).multiply(E(-toe[i], 0, 0)) : E(-toe[i], fyaw[i], 0));
      const sho = up(q2, sd * 0.185 * L.shoulder, 0.185 + handUp[i] * 0.0, 0.01, p2); if (hand[i].y > 1.55 && !world) sho.y += 0.035;
      const A = B.uaL + i * 3, h = world ? hand[i].clone().applyQuaternion(q0).add(P) : hand[i], pole2 = elbow[i].clone().applyQuaternion(q2), m2 = V(), e2 = V();
      reach(sho, h, UA, FA, pole2, m2, e2); const fd = e2.clone().sub(m2); rig.set(A, sho, aim(m2.clone().sub(sho), front.clone().applyQuaternion(q2).addScaledVector(pole2, -0.4))); const qf = aim(fd, front.clone().applyQuaternion(q2).addScaledVector(pole2, -0.5)); rig.set(A + 1, m2, qf); const qk = handUp[i] ? aim(V(0, -0.22, -0.8).applyQuaternion(q2), V(-sd, 0, 0).applyQuaternion(q2)) : qf; rig.set(A + 2, e2, qk); this.curl[i] = lerp(this.curl[i], curl[i], damp(16, dt)); rig.set(B.fiL + i, up(qk, 0, -0.088, 0, e2), qk.clone().multiply(E(0, 0, -sd * this.curl[i])));
      const q9 = mid.clone().sub(hip).applyQuaternion(q0.clone().invert()); pitch[i] = Math.atan2(-q9.z, -q9.y);
    }
    // Coat flaps ride on the thighs, and swing a little behind.
    { const f = clamp(Math.max(pitch[0], pitch[1], -0.05) + 0.07, -0.2, 1.75), b = clamp(Math.min(pitch[0], pitch[1], 0.05) - 0.07 - clamp(this.sp * 0.035, 0, 0.22), -1.6, 0.2), k = damp(24, dt); this.flap[0] = lerp(this.flap[0], f, k); this.flap[1] = lerp(this.flap[1], b, damp(14, dt)); if (this.flap[1] > b) this.flap[1] = Math.min(this.flap[1], b + 0.10); const o = up(q0, 0, -0.02, 0, P); rig.set(B.skF, o, q0.clone().multiply(E(this.flap[0], 0, 0))); rig.set(B.skB, o, q0.clone().multiply(E(this.flap[1], 0, 0))); }
    g.updateMatrixWorld(true);
    // Points other things hang on to.
    this.handR.copy(rig.bones[B.haR].matrixWorld); this.handL.copy(rig.bones[B.haL].matrixWorld); this.backM.copy(rig.bones[B.chest].matrixWorld); this.headPos.setFromMatrixPosition(rig.bones[B.head].matrixWorld);
    const w = uni.uWind.value, gust = 2.0 + w.z * 5 + w.w * 26, wind = V(w.x * gust - (d.vx - this.pos.x) * 0, d.vy < -3 ? 14 : 0, w.y * gust); if (uni.uFocus.value.w > 0.5) wind.multiplyScalar(0.1);
    wind.x -= d.vx * 1.6; wind.z -= d.vz * 1.6;
    this.cloak?.update(rig.bones[B.chest].matrixWorld, rig.bones[B.belly].matrixWorld, dt, wind, st === PS.Sit || st === PS.Pant || st === PS.GetUp || st === PS.Tumble || st === PS.Dragged ? d.floor(d.x, d.z) : -1e9);
    if (this.braidMesh) {
      const root = V(0, 0.085, 0.205).applyMatrix4(rig.bones[B.head].matrixWorld), m = new THREE.Matrix4(), seg = 0.050 * s, inv = rig.bones[B.chest].matrixWorld.clone().invert(), h = Math.min(dt, 1 / 30);
      this.braid.forEach((n, i) => { if (n.p.distanceToSquared(root) > 4) { n.p.copy(root); n.p.y -= i * seg; n.q.copy(n.p); } const o = n.p.clone(); n.p.addScaledVector(n.p.clone().sub(n.q), 0.94); n.p.y -= 14 * h * h; n.p.x += wind.x * h * h * 0.3; n.p.z += wind.z * h * h * 0.3; n.q.copy(o); });
      for (let it = 0; it < 8; it++) this.braid.forEach((n, i) => { if (!i) { n.p.copy(root); return; } const c = n.p.clone().applyMatrix4(inv); if (it < 7 && c.z < 0.205 && Math.abs(c.x) < 0.22 && c.y < 0.25) { c.z = 0.205; n.p.copy(c.applyMatrix4(rig.bones[B.chest].matrixWorld)); } const a = this.braid[i - 1].p, v = n.p.clone().sub(a), l = v.length() || 1e-4; n.p.copy(a).addScaledVector(v, seg / l); });
      const side = V(1, 0, 0).transformDirection(rig.bones[B.chest].matrixWorld); this.braid.forEach((n, i) => { const L9 = this.braid.length - 1, r = (i > 8 ? 0.020 : lerp(0.044, 0.027, i / 8)) * s, nx = this.braid[Math.min(L9, i + 1)].p.clone().sub(this.braid[Math.max(0, i - 1)].p).normalize(); for (let k = 0; k < 2; k++) { const sd = k ? 1 : -1, tilt = nx.clone().addScaledVector(side, i > 8 ? 0 : sd * -0.75), o = n.p.clone().addScaledVector(side, i === 9 ? 0 : sd * r * 0.42).addScaledVector(nx, k * seg * 0.5 + (i === 9 && k ? 0.03 * s : 0)); if (i === 9 && !k) this.braidMesh.setMatrixAt(18, m.compose(o, aim(nx, V(0, 0, 1)), V(0.027 * s, 0.016 * s, 0.027 * s))); else this.braidMesh.setMatrixAt(i * 2 + k, m.compose(o, aim(tilt, V(0, 0, 1)), V(r * 0.80, r * (i === 9 ? 2.6 : 1.55), r * 0.86))); } }); this.braidMesh.instanceMatrix.needsUpdate = true;
    }
  }
}
const i6 = (i: number) => i >= 0;

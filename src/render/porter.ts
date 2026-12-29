/** The four porters: bodies, painted faces, cloaks and every pose. */
import * as THREE from 'three';
import { clamp, clamp01, damp, lerp, lerpAngle, smoothstep, TAU, wrapAngle } from '../core/math.ts';
import { PS } from '../sim/types.ts';
import { uni } from './env.ts';
import { aim, reach, Rig, SkinBuilder, type P3, type Ring } from './skin.ts';
import { toonMaterial, type ToonMat } from './toon.ts';

const B = { pelvis: 0, belly: 1, chest: 2, neck: 3, head: 4, uaL: 5, faL: 6, haL: 7, uaR: 8, faR: 9, haR: 10, thL: 11, shL: 12, ftL: 13, thR: 14, shR: 15, ftR: 16 };
const BIND: P3[] = [
  [0, 0.95, 0], [0, 1.05, 0], [0, 1.21, 0], [0, 1.46, 0.005], [0, 1.535, 0],
  [-0.185, 1.40, 0.01], [-0.215, 1.13, 0.01], [-0.225, 0.89, 0.0], [0.185, 1.40, 0.01], [0.215, 1.13, 0.01], [0.225, 0.89, 0.0],
  [-0.095, 0.90, 0], [-0.10, 0.49, 0], [-0.10, 0.09, 0.0], [0.095, 0.90, 0], [0.10, 0.49, 0], [0.10, 0.09, 0.0],
];
const HEAD = 1.17;
const UA = 0.272, FA = 0.242, TH = 0.41, SH = 0.40;

export interface Look { scale: number; bulk: number; belly: number; shoulder: number; skin: number; hair: number; main: number; light: number; tunic: number; trouser: number; brow: number; iris: number }
const LOOKS: Look[] = [
  { scale: 1.02, bulk: 1.24, belly: 1.1, shoulder: 1.14, skin: 0xe9b48c, hair: 0x8f4526, main: 0xd9642e, light: 0xf0a266, tunic: 0xe9dcc0, trouser: 0x5a4638, brow: 0x7a3a20, iris: 0x4b7a4c },
  { scale: 1.06, bulk: 0.90, belly: 0.88, shoulder: 0.96, skin: 0xb97d57, hair: 0x2b2632, main: 0x2f9f9a, light: 0x8fd6c4, tunic: 0xf0e7d2, trouser: 0x4b5366, brow: 0x241f2a, iris: 0x5a3a26 },
  { scale: 0.90, bulk: 0.92, belly: 0.92, shoulder: 0.92, skin: 0xf2c9a8, hair: 0xd9c08a, main: 0x8a4a86, light: 0xc793bf, tunic: 0xe6dcd6, trouser: 0x55506a, brow: 0xa58a56, iris: 0x7c56a8 },
  { scale: 0.96, bulk: 1.20, belly: 1.36, shoulder: 1.02, skin: 0xdca174, hair: 0x4a3324, main: 0xdba92f, light: 0xf2d27a, tunic: 0xe8d9b8, trouser: 0x6a5138, brow: 0x3d2a1e, iris: 0x4a3526 },
];

/** Painted expressions, eight per porter: neutral, blink, effort, shout, happy, worried, laugh, asleep. */
function faceTexture(L: Look, beard: boolean): THREE.CanvasTexture {
  const S = 256, c = document.createElement('canvas'); c.width = S * 4; c.height = S * 2;
  const g = c.getContext('2d'), hex = (h: number) => '#' + h.toString(16).padStart(6, '0');
  const eye = (x: number, y: number, side: number, mode: string) => {
    const w = 27, h = mode === 'wide' ? 35 : 30;
    g.lineCap = 'round'; g.strokeStyle = '#2a1d1b';
    if (mode === 'shut' || mode === 'happy' || mode === 'squeeze') {
      g.lineWidth = 7; g.beginPath();
      if (mode === 'happy') { g.moveTo(x - w * 0.8, y + 7); g.quadraticCurveTo(x, y - 18, x + w * 0.8, y + 7); } else if (mode === 'shut') { g.moveTo(x - w * 0.8, y + 2); g.quadraticCurveTo(x, y + 16, x + w * 0.8, y + 2); } else { g.moveTo(x - side * w * 0.8, y - 12); g.lineTo(x + side * w * 0.55, y + 1); g.lineTo(x - side * w * 0.8, y + 13); }
      g.stroke(); return;
    }
    g.save(); g.beginPath(); g.ellipse(x, y, w, h, 0, 0, TAU); if (mode === 'effort') { g.clip(); g.beginPath(); g.rect(x - 40, y - 9, 80, 60); } g.clip();
    g.fillStyle = '#fdf9ee'; g.fillRect(x - 40, y - 50, 80, 100); g.fillStyle = 'rgba(120,130,170,0.35)'; g.fillRect(x - 40, y - 50, 80, 32);
    const ix = x + side * 3, iy = y + 2, r = mode === 'wide' ? 15 : 19;
    g.fillStyle = hex(L.iris); g.beginPath(); g.ellipse(ix, iy, r * 0.88, r * 1.18, 0, 0, TAU); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.28)'; g.beginPath(); g.ellipse(ix, iy + 9, r * 0.6, r * 0.6, 0, 0, TAU); g.fill();
    g.fillStyle = '#1c1416'; g.beginPath(); g.ellipse(ix, iy, r * 0.42, r * 0.62, 0, 0, TAU); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.ellipse(ix - 7, iy - 9, 6, 7.5, 0, 0, TAU); g.fill(); g.beginPath(); g.ellipse(ix + 7, iy + 9, 3, 3.6, 0, 0, TAU); g.fill();
    g.restore();
    // Upper lash line, thick at the outside.
    g.fillStyle = '#2a1d1b'; g.beginPath(); const ty = mode === 'effort' ? y - 9 : y; const hh = mode === 'effort' ? 7 : h;
    g.moveTo(x - side * (w + 1), ty - hh * 0.25); g.quadraticCurveTo(x - side * 4, ty - hh * 1.22, x + side * (w + 6), ty - hh * 0.32); g.quadraticCurveTo(x + side * 2, ty - hh * 0.86, x - side * (w + 1), ty - hh * 0.25); g.fill();
  };
  const face = (i: number, mode: string, mouth: string, brow: number, raise: number) => {
    g.save(); g.translate((i % 4) * S, (i >> 2) * S);
    // Cheeks and nose shade.
    for (const s of [-1, 1]) { const gr = g.createRadialGradient(128 + s * 62, 148, 2, 128 + s * 62, 148, 26); gr.addColorStop(0, 'rgba(226,96,72,0.42)'); gr.addColorStop(1, 'rgba(226,96,72,0)'); g.fillStyle = gr; g.fillRect(0, 0, S, S); }
    for (const s of [-1, 1]) {
      eye(128 + s * 45, 112, s, mode);
      g.strokeStyle = hex(L.brow); g.lineWidth = beard ? 13 : 9; g.lineCap = 'round'; g.beginPath(); g.moveTo(128 + s * 22, 66 - raise + brow * 13); g.quadraticCurveTo(128 + s * 46, 54 - raise, 128 + s * 74, 68 - raise - brow * 7); g.stroke();
    }
    g.strokeStyle = 'rgba(150,72,54,0.75)'; g.lineWidth = 5; g.beginPath(); g.moveTo(121, 150); g.quadraticCurveTo(128, 156, 135, 150); g.stroke();
    const y = 184;
    if (mouth === 'open' || mouth === 'laugh') { g.fillStyle = '#6d2a2a'; g.beginPath(); if (mouth === 'open') g.ellipse(128, y, 19, 21, 0, 0, TAU); else { g.moveTo(98, y - 10); g.quadraticCurveTo(128, y - 4, 158, y - 10); g.quadraticCurveTo(150, y + 24, 128, y + 24); g.quadraticCurveTo(106, y + 24, 98, y - 10); } g.fill(); g.fillStyle = '#d9706a'; g.beginPath(); g.ellipse(128, y + 13, 12, 7, 0, 0, TAU); g.fill(); g.fillStyle = '#fff7ea'; if (mouth === 'laugh') g.fillRect(108, y - 7, 40, 7); }
    else { g.strokeStyle = '#7a3a33'; g.lineWidth = 6; g.beginPath(); if (mouth === 'smile') { g.moveTo(108, y - 3); g.quadraticCurveTo(128, y + 11, 148, y - 3); } else if (mouth === 'grit') { g.fillStyle = '#fff7ea'; g.fillRect(106, y - 7, 44, 14); g.rect(106, y - 7, 44, 14); g.moveTo(106, y); g.lineTo(150, y); for (const x of [117, 128, 139]) { g.moveTo(x, y - 7); g.lineTo(x, y + 7); } } else if (mouth === 'wave') { g.moveTo(108, y + 4); g.quadraticCurveTo(118, y - 8, 128, y + 2); g.quadraticCurveTo(138, y + 10, 148, y); } else { g.moveTo(114, y); g.lineTo(142, y); } g.stroke(); }
    g.restore();
  };
  face(0, 'open', 'smile', 0, 0); face(1, 'shut', 'smile', 0, -2); face(2, 'effort', 'grit', 1, -10); face(3, 'wide', 'open', -0.6, 8); face(4, 'happy', 'laugh', -0.2, 6); face(5, 'wide', 'wave', -1.1, 6); face(6, 'squeeze', 'laugh', 0.4, 2); face(7, 'shut', 'flat', -0.4, 0);
  const t = new THREE.CanvasTexture(c); t.flipY = false; t.anisotropy = 4; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.premultiplyAlpha = true;
  return t;
}

function body(i: number, L: Look) {
  const b = new SkinBuilder(), w = L.bulk, bl = L.belly;
  const DARK = 0x4a362b, LEATHER = 0x7d543a, STRAP = 0x6a4630, CUFF = 0xcdb68e;
  // Trunk: skirted tunic, belt, chest.
  const R = (y: number, rx: number, rz: number, b0: number, b1: number, t: number, col: number, z = 0, k = 0): Ring => ({ c: [0, y, z], rx, rz, b: [b0, b1, t], col, k });
  const F = (r: Ring, fold: number, legs = 0): Ring => ({ ...r, fold, legs });
  b.hose([
    F(R(0.635, 0.222 * w, 0.190 * w, 0, 0, 0, L.main), 0.055, 0.55), F(R(0.65, 0.232 * w, 0.200 * w, 0, 0, 0, L.main), 0.055, 0.52), F(R(0.695, 0.222 * w, 0.190 * w, 0, 0, 0, L.tunic), 0.05, 0.45), F(R(0.82, 0.192 * w, 0.160 * w, 0, 0, 0, L.tunic), 0.035, 0.2), R(0.95, 0.156 * w * (0.45 + bl * 0.55), 0.128 * w * (0.4 + bl * 0.6), 0, 1, 0.4, L.tunic, -0.012 * (bl - 0.8)),
    F(R(1.05, 0.160 * w * (0.4 + bl * 0.6), 0.130 * w * (0.25 + bl * 0.75), 1, 2, 0.35, L.tunic, -0.03 * (bl - 0.9)), 0.02), R(1.18, 0.174 * w, 0.132 * w * (0.6 + bl * 0.4), 2, 1, 0.35, L.tunic, -0.01), R(1.30, 0.190 * w * L.shoulder, 0.126 * w, 2, 2, 0, L.tunic), R(1.375, 0.184 * w * L.shoulder, 0.108 * w, 2, 2, 0, L.tunic, 0.004), R(1.425, 0.135 * w * L.shoulder, 0.088 * w, 2, 2, 0, L.tunic, 0.006), R(1.455, 0.075 * w, 0.070 * w, 2, 3, 0.3, L.tunic, 0.006), R(1.47, 0.060 * w, 0.060, 3, 2, 0.3, L.skin, 0.006, 0.2), R(1.54, 0.055 * w, 0.056, 3, 4, 0.5, L.skin, 0.004, 0.2),
  ], 22);
  // Coloured panels hang from the belt in front and behind.
  for (const f of [-1, 1]) {
    const zb = (y: number) => f * lerp(0.140 * (0.4 + bl * 0.6), 0.208, clamp01((0.95 - y) / 0.32)) * w - 0.012 * (bl - 0.8), hw = f < 0 ? 0.075 : 0.10, end = f < 0 ? 0.55 : 0.60;
    b.hose([0.97, 0.86, 0.74, 0.66, end + 0.045, end + 0.04, end].map((y, k) => ({ c: [0, y, zb(y) + f * 0.010] as P3, rx: hw * w * (1 + k * 0.05), rz: 0.011, b: [0, 0, 0] as P3, legs: 0.25 * clamp01((0.9 - y) / 0.3), col: k > 4 ? L.light : L.main })), 10);
  }
  // Coloured front panel, belt with buckle, diagonal strap and pouches.
  const by = 0.965, brx = 0.166 * w * (0.45 + bl * 0.55), brz = 0.143 * w * (0.35 + bl * 0.65);
  b.hose([R(by - 0.03, brx, brz, 0, 1, 0.3, STRAP, -0.014 * (bl - 0.8)), R(by - 0.026, brx * 1.045, brz * 1.05, 0, 1, 0.3, STRAP, -0.014 * (bl - 0.8)), R(by + 0.026, brx * 1.045, brz * 1.05, 0, 1, 0.3, STRAP, -0.014 * (bl - 0.8)), R(by + 0.03, brx, brz, 0, 1, 0.3, STRAP, -0.014 * (bl - 0.8))], 16, false, false);
  b.box([0, by, -brz * 1.07 - 0.014 * (bl - 0.8)], [0.032, 0.028, 0.008], 0, 0xd9a63a, 1);
  b.box([-brx * 0.96, by - 0.07, -0.03], [0.034, 0.055, 0.05], 0, LEATHER); b.box([brx * 0.86, by - 0.065, 0.07], [0.04, 0.05, 0.036], 0, DARK);
  const strap: Ring[] = []; for (let k = 0; k <= 10; k++) { const t = k / 10, a = lerp(-0.12, Math.PI + 0.12, t), y = lerp(1.40, 1.02, t), rx = lerp(0.168 * L.shoulder, 0.170 * (0.4 + bl * 0.6), t) * w * 1.03, rz = lerp(0.115, 0.134 * (0.25 + bl * 0.75), t) * w * 1.08; strap.push({ c: [Math.cos(a) * rx * 0.98, y, -Math.sin(a) * rz - 0.03 * (bl - 0.9) * t], rx: 0.012, rz: 0.026, b: [2, 1, t * 0.7], col: STRAP }); }
  b.hose(strap, 6);
  // Collar scarf in the porter's own colour.
  b.hose(Array.from({ length: 13 }, (_, k) => { const a = (k / 12) * TAU; return { c: [Math.cos(a) * 0.092 * w, 1.455 + Math.sin(a) * 0.012, Math.sin(a) * 0.086 * w] as P3, rx: 0.036, rz: 0.034, b: [2, 3, 0.4] as P3, col: L.main }; }), 7, false, false);
  // Legs with wrapped shins and boots.
  for (const s of [-1, 1]) {
    const T = s < 0 ? B.thL : B.thR, S = T + 1, F = T + 2, x = s * 0.095, x2 = s * 0.10, lw = lerp(1, w, 0.7);
    b.hose([{ c: [x, 0.93, 0], rx: 0.098 * lw, rz: 0.102 * lw, b: [T, 0, 0.4], col: L.trouser }, { c: [x, 0.80, 0], rx: 0.094 * lw, rz: 0.098 * lw, b: [T, T, 0], col: L.trouser }, { c: [x, 0.62, 0], rx: 0.079 * lw, rz: 0.082 * lw, b: [T, T, 0], col: L.trouser }, { c: [x2, 0.52, 0], rx: 0.069 * lw, rz: 0.073 * lw, b: [T, S, 0.35], col: L.trouser }, { c: [x2, 0.46, 0], rx: 0.069 * lw, rz: 0.073 * lw, b: [S, T, 0.35], col: L.trouser }, { c: [x2, 0.375, 0.004], rx: 0.075 * lw, rz: 0.080 * lw, b: [S, S, 0], col: CUFF }, { c: [x2, 0.352, 0.004], rx: 0.080 * lw, rz: 0.085 * lw, b: [S, S, 0], col: CUFF }, { c: [x2, 0.325, 0.004], rx: 0.071 * lw, rz: 0.077 * lw, b: [S, S, 0], col: DARK }, { c: [x2, 0.22, 0.004], rx: 0.061 * lw, rz: 0.066 * lw, b: [S, S, 0], col: DARK }, { c: [x2, 0.12, 0.002], rx: 0.055 * lw, rz: 0.062 * lw, b: [S, F, 0.5], col: DARK }, { c: [x2, 0.07, -0.005], rx: 0.055 * lw, rz: 0.066 * lw, b: [F, F, 0], col: DARK }], 10);
    b.blob([x2, 0.045, -0.055], [0.058 * lw, 0.055, 0.145], F, DARK, 0, 10, (d, p) => { if (p.y < 0) p.y *= 0.8; if (d.z < 0) p.y *= 1 - 0.25 * -d.z; }); b.blob([x2, 0.012, -0.055], [0.064 * lw, 0.018, 0.152], F, 0x2f2420, 0, 10);
  }
  // Arms: sleeve, cuff, forearm, hand with a thumb.
  for (const s of [-1, 1]) {
    const U = s < 0 ? B.uaL : B.uaR, F = U + 1, H = U + 2, aw = lerp(1, w, 0.75), rolled = i === 0;
    const X = (y: number) => s * lerp(0.185, 0.225, clamp01((1.40 - y) / 0.51)) * (y > 1.3 ? L.shoulder : lerp(L.shoulder, 1, 0.0));
    const fc = rolled ? L.skin : L.tunic, fk = rolled ? 0.2 : 0;
    b.blob([X(1.40) * 0.97, 1.372, 0.01], [0.066 * aw, 0.064 * aw, 0.068 * aw], U, L.tunic, 0, 10);
    b.hose([{ c: [X(1.40) * 0.96, 1.39, 0.01], rx: 0.052 * aw, rz: 0.058 * aw, b: [U, 2, 0.4], col: L.tunic }, { c: [X(1.32), 1.32, 0.01], rx: 0.060 * aw, rz: 0.063 * aw, b: [U, U, 0], col: L.tunic }, { c: [X(1.20), 1.20, 0.01], rx: rolled ? 0.066 * aw : 0.051 * aw, rz: rolled ? 0.066 * aw : 0.053 * aw, b: [U, U, 0], col: L.tunic }, { c: [X(1.16), 1.165, 0.01], rx: (rolled ? 0.070 : 0.047) * aw, rz: (rolled ? 0.070 : 0.050) * aw, b: [U, F, 0.25], col: fc, k: fk }, { c: [X(1.10), 1.10, 0.01], rx: 0.045 * aw, rz: 0.048 * aw, b: [F, U, 0.25], col: fc, k: fk }, { c: [X(1.02), 1.02, 0.008], rx: 0.044 * aw, rz: 0.046 * aw, b: [F, F, 0], col: i === 1 ? L.main : LEATHER }, { c: [X(1.0), 1.0, 0.008], rx: 0.049 * aw, rz: 0.050 * aw, b: [F, F, 0], col: i === 1 ? L.main : LEATHER }, { c: [X(0.92), 0.92, 0.004], rx: 0.042 * aw, rz: 0.044 * aw, b: [F, F, 0], col: L.skin, k: 0.2 }, { c: [X(0.89), 0.885, 0.0], rx: 0.030 * aw, rz: 0.033 * aw, b: [F, H, 0.6], col: L.skin, k: 0.2 }], 9);
    const hx = X(0.86); b.blob([hx, 0.835, -0.004], [0.028 * aw, 0.056, 0.045], H, L.skin, 0.2, 9); b.lock([[hx - s * 0.006, 0.865, -0.034], [hx - s * 0.012, 0.835, -0.06], [hx - s * 0.014, 0.80, -0.062]], 0.019, 0.9, H, L.skin, 0.2, 0.5, 6); b.lock([[hx, 0.80, 0.0], [hx - s * 0.008, 0.775, -0.006], [hx - s * 0.02, 0.752, -0.008]], 0.036, 0.62, H, L.skin, 0.2, 0.55, 7);
  }
  // Head.
  const hy = 1.655, hs = [1.02, 1.0, 1.02, 1.04][i], C: P3 = [0, hy, -0.008];
  b.blob(C, [0.130 * hs, 0.152 * hs, 0.142 * hs], B.head, L.skin, 0.2, 22, (d, p) => {
    if (d.y < 0) { const k = Math.pow(-d.y, 1.25); p.x *= 1 - 0.34 * k; p.z = p.z * (1 - 0.26 * k) - 0.018 * k; p.y *= 1.04; }
    if (d.z < 0) p.z *= 0.95; // a flatter face takes the painted features well
  }, (p) => [0.5 + p.x / 0.262, 0.5 - (p.y - 0.004) / 0.262, p.z < -0.01 ? 0.4 : 0.2]);
  b.blob([0, hy - 0.026, -0.147 * hs], [0.0135, 0.015, 0.016], B.head, L.skin, 0.2, 7);
  for (const s of [-1, 1]) b.blob([s * 0.130 * hs, hy - 0.012, 0.004], [0.018, 0.034, 0.024], B.head, L.skin, 0.2, 7);
  const h = L.hair, H = B.head, K = 0.5;
  const cap = (r: number, front: number, low: number) => b.blob([0, hy + 0.012, 0.010], [0.136 * r, 0.154 * r, 0.146 * r], H, h, K, 16, (d, p) => { const lim = d.z < 0 ? lerp(low, front, clamp01(-d.z * 1.3)) : low; if (d.y < lim) { const q = clamp01((lim - d.y) * 4); p.multiplyScalar(1 - 0.16 * q); } });
  if (i === 0) {
    cap(1.05, 0.52, -0.25);
    for (let k = 0; k < 6; k++) { const a = -0.8 + k * 0.32; b.lock([[Math.sin(a) * 0.05, hy + 0.15, -0.05], [Math.sin(a) * 0.10, hy + 0.165, -0.11], [Math.sin(a) * 0.135, hy + 0.115, -0.145]], 0.036, 0.7, H, h, K); }
    // The big beard: overlapping pointed clumps.
    for (let r = 0; r < 2; r++) for (let k = 0; k < 7; k++) { const a = -1.25 + (k + r * 0.5) * 0.40, x = Math.sin(a), z = -Math.cos(a); b.lock([[x * 0.118, hy - 0.045 - r * 0.03, z * 0.118 - 0.002], [x * 0.135, hy - 0.125 - r * 0.02, z * 0.150], [x * 0.085, hy - 0.205 - (1 - Math.abs(x)) * 0.075 + r * 0.03, z * 0.145]], 0.046, 0.72, H, r ? 0x9e5130 : h, K); }
    for (const s of [-1, 1]) b.lock([[s * 0.006, hy - 0.052, -0.153], [s * 0.05, hy - 0.066, -0.157], [s * 0.095, hy - 0.098, -0.128]], 0.021, 0.8, H, 0x9e5130, K);
  } else if (i === 1) {
    cap(1.05, 0.38, -0.55);
    b.hose(Array.from({ length: 17 }, (_, k) => { const a = (k / 16) * TAU; return { c: [Math.cos(a) * 0.139, hy + 0.066 + Math.sin(a) * -0.012, Math.sin(a) * 0.149 + 0.008] as P3, rx: 0.010, rz: 0.021, b: [H, H, 0] as P3, col: k > 9 && k < 15 ? L.main : L.main }; }), 6, false, false);
    b.box([0, hy + 0.078, -0.146], [0.018, 0.018, 0.008], H, 0xf2d27a, 1);
    for (const [x0, x1, l] of [[-0.05, -0.125, 0.06], [-0.01, -0.075, 0.035], [0.03, 0.09, 0.045], [0.07, 0.135, 0.07]]) b.lock([[x0 * 0.6, hy + 0.155, -0.06], [x0 * 1.1, hy + 0.13, -0.135], [x1, hy + 0.045 - l * 0.4, -0.137]], 0.036, 0.6, H, h, K);
    for (const s of [-1, 1]) b.lock([[s * 0.13, hy + 0.05, -0.05], [s * 0.147, hy - 0.05, -0.045], [s * 0.128, hy - 0.15, -0.05]], 0.026, 0.8, H, h, K);
    b.blob([0, hy - 0.03, 0.142], [0.055, 0.055, 0.045], H, h, K, 9);
  } else if (i === 2) {
    cap(1.04, 0.35, -0.7);
    for (const [x0, x1, l] of [[-0.02, -0.12, 0.075], [0.0, -0.06, 0.03], [0.03, 0.055, 0.02], [0.05, 0.125, 0.08]]) b.lock([[x0, hy + 0.14, -0.08], [x0 + (x1 - x0) * 0.5, hy + 0.105, -0.148], [x1, hy + 0.035 - l, -0.138]], 0.042, 0.6, H, h, K);
    // The oversized hood: a wide shell with a tip that falls back.
    b.blob([0, hy + 0.022, 0.035], [0.200, 0.222, 0.205], H, L.main, 0, 20, (d, p) => { if (d.z < -0.05) { const q = clamp01((-d.z - 0.05) * 2.2), rr = Math.hypot(d.x, d.y); p.z = lerp(p.z, -0.115 - (d.y > 0 ? 0.05 * d.y : 0), q); const k = lerp(1, 0.80, q * clamp01(1.2 - rr)); p.x *= k; p.y *= k; if (rr < 0.80) { p.x *= 1 + (0.80 - rr) * 0.9; p.y *= 1 + (0.80 - rr) * 0.9; p.z = 0.05; } } if (d.y > 0.4 && d.z > 0) { p.z += 0.10 * (d.y - 0.4); p.y += 0.02; } });
    b.hose(Array.from({ length: 21 }, (_, k) => { const a = (k / 20) * TAU; return { c: [Math.cos(a) * 0.158, hy + 0.022 + Math.sin(a) * 0.176, -0.112 - Math.max(0, Math.sin(a)) * 0.05] as P3, rx: 0.021, rz: 0.021, b: [H, H, 0] as P3, col: L.light }; }), 7, false, false);
    b.lock([[0, hy + 0.17, 0.13], [0, hy + 0.20, 0.24], [0, hy + 0.10, 0.33], [0, hy - 0.02, 0.34]], 0.085, 0.9, H, L.main, 0, 0.1, 9);
    b.hose([{ c: [0, hy - 0.20, 0.0], rx: 0.150, rz: 0.135, b: [2, H, 0.3], col: L.main }, { c: [0, hy - 0.13, 0.02], rx: 0.150, rz: 0.140, b: [H, 2, 0.3], col: L.main }], 14, false, false);
  } else {
    cap(1.03, 0.45, -0.3);
    for (const s of [-1, 1]) b.lock([[s * 0.12, hy + 0.03, -0.07], [s * 0.145, hy - 0.035, -0.062], [s * 0.125, hy - 0.09, -0.075]], 0.028, 0.8, H, h, K);
    b.lock([[-0.03, hy + 0.12, -0.10], [0.02, hy + 0.09, -0.145], [0.055, hy + 0.045, -0.143]], 0.036, 0.6, H, h, K);
    for (const s of [-1, 1]) b.lock([[s * 0.004, hy - 0.052, -0.146], [s * 0.032, hy - 0.056, -0.151], [s * 0.062, hy - 0.044, -0.14]], 0.013, 0.8, H, h, K);
    // Wide straw hat with a coloured band.
    const S = 0xe2be6e, T = 0xcfa551, hat = (y: number, r: number, col: number): Ring => ({ c: [0, y, 0.012], rx: r, rz: r, b: [H, H, 0], col });
    b.hose([hat(hy + 0.055, 0.12, T), hat(hy + 0.030, 0.33, T), hat(hy + 0.040, 0.335, S), hat(hy + 0.062, 0.25, T), hat(hy + 0.082, 0.17, S), hat(hy + 0.092, 0.148, L.trouser === 0 ? S : 0xb5452f), hat(hy + 0.128, 0.139, S), hat(hy + 0.175, 0.118, T), hat(hy + 0.205, 0.075, S), hat(hy + 0.213, 0.02, S)], 24, false, true);
  }
  // Heads a little larger than life: about six to a body.
  for (let v = 0; v < b.pos.length / 3; v++) if (b.si[v * 4] === H && b.sw[v * 4] > 0.95) { b.pos[v * 3] *= HEAD; b.pos[v * 3 + 1] = 1.535 + (b.pos[v * 3 + 1] - 1.52) * HEAD; b.pos[v * 3 + 2] *= HEAD; }
  return b.geo();
}

export function skinMaterial(face: THREE.Texture | null, extra = ''): ToonMat {
  return toonMaterial({
    name: 'body', color: true, skin: true, uniforms: { uFace: { value: face }, uMood: { value: 0 }, uFlash: { value: 0 } }, fhead: 'uniform sampler2D uFace; uniform float uMood, uFlash;', rim: 0.42, edge: 0.10,
    frag: /* glsl */ `
      albedo = vColor.rgb; float k = vColor.a;
      if (k > 0.1 && k < 0.45) {
        tintMul = vec3(1.34, 1.02, 0.92); rimS = 0.22; edge = 0.04;
        if (k > 0.3) { vec2 c = vec2(mod(uMood, 4.0), floor(uMood / 4.0)); vec2 u = clamp(vUv, 0.01, 0.99); vec4 f = texture(uFace, (u + c) / vec2(4.0, 2.0)); if (vUv.x < 0.0 || vUv.x > 1.0 || vUv.y < 0.0 || vUv.y > 1.0) f = vec4(0.0); albedo = albedo * (1.0 - f.a) + f.rgb; }
      } else if (k > 0.45 && k < 0.6) { // hair: two painted tones
        albedo *= 0.90 + 0.22 * smoothstep(0.48, 0.52, fract(vUv.x * 3.0 + vUv.y * 0.13)); rimS = 0.45;
      } else if (k > 0.9) { specS = 0.8; rimS = 0.6; }
      else albedo *= 0.97 + 0.05 * smoothstep(0.45, 0.55, nz(vec2(vUv.x * 0.8, vUv.y * 0.09)).b);
      ${extra}
      emit += vec3(1.0, 0.95, 0.85) * uFlash * 0.6;`,
  });
}

/** Cloth sheet pinned around the shoulders. */
class Cloak {
  static W = 13; static H = 9;
  p: Float32Array; q: Float32Array; geo = new THREE.BufferGeometry(); mesh: THREE.Mesh; first = true;
  constructor(public len: number, col: number, trim: number, mat: ToonMat, public wide: number, public deep: number) {
    const { W, H } = Cloak, n = W * H; this.p = new Float32Array(n * 3); this.q = new Float32Array(n * 3);
    const c = new Float32Array(n * 4), uv = new Float32Array(n * 2), idx: number[] = [];
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const h = j === H - 1 ? trim : col, k = j * W + i; c.set([((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255, 0], k * 4); uv.set([i / (W - 1), j / (H - 1)], k * 2); if (i < W - 1 && j < H - 1) idx.push(k, k + W, k + 1, k + 1, k + W, k + W + 1); }
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.p, 3)); this.geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); this.geo.setAttribute('aColor', new THREE.BufferAttribute(c, 4)); this.geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); this.geo.setIndex(idx);
    this.mesh = new THREE.Mesh(this.geo, mat); this.mesh.frustumCulled = false; this.mesh.userData.cast = true;
  }
  private acc = 0;
  /** Always in equal small steps, so a slow computer sees the same cloth. */
  update(chest: THREE.Matrix4, back: THREE.Matrix4, dt: number, wind: THREE.Vector3, floor = -1e9) { this.acc = Math.min(this.acc + dt, 0.067); let n = 0; while (this.acc >= 0.0125) { this.acc -= 0.0167; n++; } if (this.first) n = 1; for (let i = 0; i < n; i++) this.step(chest, back, wind, floor); if (n) { (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true; this.geo.computeVertexNormals(); } }
  private step(chest: THREE.Matrix4, back: THREE.Matrix4, wind: THREE.Vector3, floor: number) {
    const { W, H } = Cloak, p = this.p, q = this.q, v = new THREE.Vector3(), up = new THREE.Vector3(), sm = this.wide;
    const seg = this.len / (H - 1), pins: THREE.Vector3[] = [];
    for (let i = 0; i < W; i++) { const a = lerp(-0.42, Math.PI + 0.42, i / (W - 1)); pins.push(v.set(Math.cos(a) * 0.118 * sm, 0.243 - Math.max(0, -Math.sin(a)) * 0.06, Math.sin(a) * 0.098 * sm + 0.012).applyMatrix4(chest).clone()); }
    const far = Math.abs(p[0] - pins[0].x) + Math.abs(p[1] - pins[0].y) + Math.abs(p[2] - pins[0].z) > 2.5;
    if (this.first || far) { for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const k = (j * W + i) * 3; p[k] = q[k] = pins[i].x; p[k + 1] = q[k + 1] = pins[i].y - j * seg; p[k + 2] = q[k + 2] = pins[i].z; } this.first = false; }
    const h = 1 / 60, inv = back.clone().invert(), d = 0.965;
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
      for (let j = 1; j < H; j++) for (let i = 0; i < W; i++) { const k = (j * W + i) * 3; link(k - W * 3, k, seg, j === 1 ? 0 : 1, 1); if (i) link(k - 3, k, Math.min(0.036 + j * 0.022, 0.066 + j * 0.0045) * sm, 1, 1); }
      // Stay behind the back: an upright oval pillar in the body's own space.
      for (let j = 1; j < H; j++) for (let i = 0; i < W; i++) { const k = (j * W + i) * 3; v.set(p[k], p[k + 1], p[k + 2]).applyMatrix4(inv); const top = Math.min(1, Math.max(0, (0.42 - v.y) / 0.13)), e = Math.sqrt(Math.max(0.12, 1 - (1 - top) * (1 - top))), rx = 0.262 * sm * e, rz = this.deep * e, m = Math.sqrt((v.x / rx) ** 2 + (v.z / rz) ** 2); if (m < 1 && v.y > -0.6 && v.y < 0.44) { const f = 1 / Math.max(m, 0.05); v.x *= f; v.z = v.z > -0.04 ? v.z * f : v.z * f; up.copy(v).applyMatrix4(back); p[k] = up.x; p[k + 1] = up.y; p[k + 2] = up.z; } }
    }
  }
}

export interface Drive {
  x: number; y: number; z: number; yaw: number; vx: number; vy: number; vz: number; st: PS; t: number; ground: boolean; handle: number; mx: number; my: number;
  strain: number; slip: number; brace: boolean; slope: number; stam: number;
  hands?: [THREE.Vector3, THREE.Vector3]; hold: number;    // tool in the hand, -1 none
  floor: (x: number, z: number) => number; look?: THREE.Vector3;
}
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const E = (x: number, y: number, z: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));

export class Porter {
  rig: Rig; mat: ToonMat; cloak: Cloak; L: Look; braid: { p: THREE.Vector3; q: THREE.Vector3 }[] = []; braidMesh: THREE.InstancedMesh;
  phase = 0; yaw = 0; private air = 0; private land = 0; private lean = V(); private sp = 0; private blink = 2; act = ''; actT = 0; actI = 0; private spin = 0; private roll = 0; private crouch = 0; private pos = V(); private gy = [0, 0];
  handR = new THREE.Matrix4(); handL = new THREE.Matrix4(); backM = new THREE.Matrix4(); headPos = V(); mood = -1; moodT = 0;
  constructor(public kind: number, scene: THREE.Object3D) {
    const L = (this.L = LOOKS[kind]);
    this.mat = skinMaterial(faceTexture(L, kind === 0));
    this.rig = new Rig(BIND, body(kind, L), this.mat);
    this.rig.group.scale.setScalar(L.scale);
    scene.add(this.rig.group);
    const cm = toonMaterial({ name: 'cloak', color: true, side: THREE.DoubleSide, rim: 0.42, frag: 'albedo = vColor.rgb * (gl_FrontFacing ? 0.78 : 1.0); albedo *= 1.0 - 0.13 * smoothstep(0.80, 0.84, vUv.y) * (1.0 - smoothstep(0.86, 0.90, vUv.y)); edge = 0.08;' });
    this.cloak = new Cloak([0.66, 0.74, 0.56, 0.62][kind] * L.scale, L.main, L.light, cm, L.scale * lerp(1, L.bulk, 0.8) * L.shoulder, L.scale * L.bulk * (0.115 + 0.055 * L.belly) + 0.012);
    scene.add(this.cloak.mesh);
    if (kind === 1) {
      for (let i = 0; i < 7; i++) this.braid.push({ p: V(), q: V() });
      this.braidMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 9, 7), toonMaterial({ name: 'braid', rim: 0.45, frag: 'albedo = vSeed < 0.0 ? vec3(1.0) : mix(vec3(0.17, 0.15, 0.20), vec3(0.24, 0.21, 0.28), step(0.5, fract(vUv.x * 4.0 + vUv.y * 2.0)));' }), 7);
      this.braidMesh.frustumCulled = false; this.braidMesh.userData.cast = true; scene.add(this.braidMesh);
    }
  }
  show(v: boolean) { this.rig.group.visible = v; this.cloak.mesh.visible = v; if (this.braidMesh) this.braidMesh.visible = v; if (!v) this.cloak.first = true; }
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
    const hand = [V(-0.25, 0.86, -0.02), V(0.25, 0.86, -0.02)], elbow = [V(-0.35, -0.1, 1), V(0.35, -0.1, 1)], knee = [V(-0.12, 0, -1), V(0.12, 0, -1)];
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
      if (d.hands) { hand[0].copy(toLocal(d.hands[0])); hand[1].copy(toLocal(d.hands[1])); handUp[0] = handUp[1] = 1; }
      elbow[0].set(-1, -0.5, 0.4); elbow[1].set(1, -0.5, 0.4); mood = d.brace || work > 0.62 ? 2 : along < -0.6 ? 5 : 0; if (slide > 0.3) mood = 5; plant(); void pull;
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
    if (this.act === 'shove' && T < 0.45) { const k = T < 0.12 ? -T / 0.12 : swing(0.45) * 1.2; hand[0].set(-0.16, 1.28, -0.22 - Math.max(0, k) * 0.38 + (k < 0 ? 0.18 : 0)); hand[1].set(0.16, 1.28, -0.22 - Math.max(0, k) * 0.38 + (k < 0 ? 0.18 : 0)); belly.x -= 0.25 * k; mood = 2; }
    else if (this.act === 'wedge' && T < 0.7 && st !== PS.Grip) { const k = swing(0.7); P.y = lerp(P.y, 0.52, k); belly.x -= 0.5 * k; hand[1].lerp(V(0.12, 0.12, -0.52), k); hand[0].lerp(V(-0.16, 0.42, -0.34), k); foot[1].z += 0.32 * k; }
    else if (this.act === 'throw' && T < 0.7) { const k = T / 0.7, a = k < 0.35 ? lerp(0, 1.9, k / 0.35) : lerp(1.9, -1.1, smoothstep(0.35, 0.6, k)); hand[1].set(0.26, 1.42 + Math.cos(a) * 0.42, 0.1 + Math.sin(a) * 0.46 - 0.15); chest.y -= Math.sin(a) * 0.5; }
    else if (this.act === 'take' && T < 0.35 && still) { const k = swing(0.35); hand[1].lerp(V(0.14, 1.12, -0.46), k); }
    else if (this.act === 'cheer' && T < 2.2) { const k = Math.min(1, (2.2 - T) * 3, T * 6), j = Math.abs(Math.sin(T * 8)); hand[0].lerp(V(-0.30, 1.98 + j * 0.05, -0.05), k); hand[1].lerp(V(0.30, 1.98 + j * 0.05, -0.05), k); if (st === PS.Walk) { P.y += j * 0.09 * k; foot[0].y += j * 0.10 * k; foot[1].y += j * 0.10 * k; } mood = 4; }
    else if (this.act === 'shout' && T < 1.15) {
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
    const front = V(0, 0, -1);
    for (let i = 0; i < 2; i++) {
      const sd = i ? 1 : -1, hip = up(q0, sd * 0.095, -0.05, 0, P), T3 = B.thL + i * 3, f = world ? foot[i].clone().applyQuaternion(q0).add(P) : foot[i], mid = V(), end = V(), pole = world ? knee[i].clone().applyQuaternion(q0) : knee[i].clone().applyQuaternion(q0).lerp(knee[i], 0.6);
      reach(hip, f, TH, SH, pole, mid, end);
      rig.set(T3, hip, aim(mid.clone().sub(hip), pole)); rig.set(T3 + 1, mid, aim(end.clone().sub(mid), pole)); const shin = end.clone().sub(mid);
      rig.set(T3 + 2, end, world ? aim(shin, pole).multiply(E(-toe[i], 0, 0)) : E(-toe[i], fyaw[i], 0));
      const sho = up(q2, sd * 0.185 * L.shoulder, 0.185 + handUp[i] * 0.0, 0.01, p2); if (hand[i].y > 1.55 && !world) sho.y += 0.035;
      const A = B.uaL + i * 3, h = world ? hand[i].clone().applyQuaternion(q0).add(P) : hand[i], pole2 = elbow[i].clone().applyQuaternion(q2), m2 = V(), e2 = V();
      reach(sho, h, UA, FA, pole2, m2, e2); const fd = e2.clone().sub(m2); rig.set(A, sho, aim(m2.clone().sub(sho), front.clone().applyQuaternion(q2).addScaledVector(pole2, -0.4))); const qf = aim(fd, front.clone().applyQuaternion(q2).addScaledVector(pole2, -0.5)); rig.set(A + 1, m2, qf); rig.set(A + 2, e2, handUp[i] ? aim(V(0, -0.35, -0.6).applyQuaternion(q2), V(0, 1, 0)) : qf);
    }
    g.updateMatrixWorld(true);
    // Points other things hang on to.
    this.handR.copy(rig.bones[B.haR].matrixWorld); this.handL.copy(rig.bones[B.haL].matrixWorld); this.backM.copy(rig.bones[B.chest].matrixWorld); this.headPos.setFromMatrixPosition(rig.bones[B.head].matrixWorld);
    const w = uni.uWind.value, gust = 2.0 + w.z * 5 + w.w * 26, wind = V(w.x * gust - (d.vx - this.pos.x) * 0, d.vy < -3 ? 14 : 0, w.y * gust); if (uni.uFocus.value.w > 0.5) wind.multiplyScalar(0.1);
    wind.x -= d.vx * 1.6; wind.z -= d.vz * 1.6;
    this.cloak.update(rig.bones[B.chest].matrixWorld, rig.bones[B.belly].matrixWorld, dt, wind, st === PS.Sit || st === PS.Pant || st === PS.GetUp || st === PS.Tumble || st === PS.Dragged ? d.floor(d.x, d.z) : -1e9);
    if (this.braidMesh) {
      const root = V(0, 0.10, 0.215).applyMatrix4(rig.bones[B.head].matrixWorld), m = new THREE.Matrix4(), seg = 0.072 * s, inv = rig.bones[B.chest].matrixWorld.clone().invert(), h = Math.min(dt, 1 / 30);
      this.braid.forEach((n, i) => { if (n.p.distanceToSquared(root) > 4) { n.p.copy(root); n.p.y -= i * seg; n.q.copy(n.p); } const o = n.p.clone(); n.p.addScaledVector(n.p.clone().sub(n.q), 0.94); n.p.y -= 14 * h * h; n.p.x += wind.x * h * h * 0.3; n.p.z += wind.z * h * h * 0.3; n.q.copy(o); });
      for (let it = 0; it < 6; it++) this.braid.forEach((n, i) => { if (!i) { n.p.copy(root); return; } const a = this.braid[i - 1].p, v = n.p.clone().sub(a), l = v.length() || 1e-4; n.p.copy(a).addScaledVector(v, seg / l); const c = n.p.clone().applyMatrix4(inv); if (c.z < 0.20 && Math.abs(c.x) < 0.2 && c.y < 0.25) { c.z = 0.20; n.p.copy(c.applyMatrix4(rig.bones[B.chest].matrixWorld)); } });
      this.braid.forEach((n, i) => { const r = lerp(0.050, 0.024, i / 6) * s * (i === 5 ? 0.6 : 1), nx = this.braid[Math.min(6, i + 1)].p.clone().sub(this.braid[Math.max(0, i - 1)].p); this.braidMesh.setMatrixAt(i, m.compose(n.p, aim(nx, V(0, 0, 1)), V(r, r * 1.35, r))); }); this.braidMesh.instanceMatrix.needsUpdate = true;
    }
  }
}
const i6 = (i: number) => i >= 0;

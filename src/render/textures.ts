/** Every texture is painted here at start-up. Nothing is downloaded. */
import * as THREE from 'three';
import { rng, TAU } from '../core/math.ts';

/** Tiling cloud noise: four independent channels with different grain. */
export function noiseTexture(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const setups = [[4, 5], [6, 4], [9, 4], [16, 3]];
  setups.forEach(([base, oct], ch) => {
    const R = rng(77 + ch * 13), acc = new Float32Array(size * size);
    let amp = 1, cells = base;
    for (let o = 0; o < oct; o++) {
      const g = new Float32Array(cells * cells).map(() => R());
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const fx = (x / size) * cells, fy = (y / size) * cells;
        const xi = fx | 0, yi = fy | 0;
        let u = fx - xi, v = fy - yi; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
        const x1 = (xi + 1) % cells, y1 = (yi + 1) % cells;
        acc[y * size + x] += amp * ((g[yi * cells + xi] * (1 - u) + g[yi * cells + x1] * u) * (1 - v) + (g[y1 * cells + xi] * (1 - u) + g[y1 * cells + x1] * u) * v);
      }
      amp *= 0.52; cells = Math.min(size, cells * 2);
    }
    // Stretch around the middle, so thresholds at 0.5 cut the area in half.
    const sorted = Float32Array.from(acc).sort();
    const lo = sorted[(sorted.length * 0.01) | 0], hi = sorted[(sorted.length * 0.99) | 0];
    for (let i = 0; i < acc.length; i++) data[i * 4 + ch] = Math.max(0, Math.min(255, ((acc[i] - lo) / (hi - lo)) * 255));
  });
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

function canvas(w: number, h = w) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })] as const;
}
/** Alpha in alpha, painted shade in red. Colour bleeds under the edges so mipmaps stay clean. */
function cutout(c: HTMLCanvasElement, g: CanvasRenderingContext2D) {
  const im = g.getImageData(0, 0, c.width, c.height), d = im.data;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] === 0) { d[i] = 128; d[i + 1] = d[i + 2] = 128; }
  const data = new Uint8Array(d.buffer.slice(0));
  const t = new THREE.DataTexture(data, c.width, c.height, THREE.RGBAFormat);
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
const leafShape = (g: CanvasRenderingContext2D, x: number, y: number, a: number, l: number, w: number) => {
  g.save(); g.translate(x, y); g.rotate(a);
  g.beginPath(); g.moveTo(0, -l * 0.5); g.quadraticCurveTo(w, -l * 0.05, 0, l * 0.5); g.quadraticCurveTo(-w, -l * 0.05, 0, -l * 0.5); g.fill();
  g.restore();
};
export function leafTexture(): THREE.DataTexture {
  const [c, g] = canvas(256);
  const R = rng(5);
  for (let i = 0; i < 74; i++) {
    const a = R() * TAU, r = Math.pow(R(), 0.62) * 92;
    const v = 96 + ((R() * 3) | 0) * 38;
    g.fillStyle = `rgb(${v},${v},${v})`;
    leafShape(g, 128 + Math.cos(a) * r, 128 + Math.sin(a) * r, a + Math.PI / 2 + (R() - 0.5) * 1.6, 44 + R() * 20, 17 + R() * 7);
  }
  return cutout(c, g);
}
export function pineTexture(): THREE.DataTexture {
  // A drooping branch: broad at the trunk (top), ragged needles toward the tip (bottom).
  const [c, g] = canvas(256);
  const R = rng(9);
  for (let i = 0; i < 430; i++) {
    const t = Math.pow(R(), 0.8), side = R() * 2 - 1;
    const half = 112 * (1 - t * 0.72);
    const x = 128 + side * half * 0.9, y = 14 + t * 206;
    const v = 92 + ((R() * 3) | 0) * 40;
    g.fillStyle = `rgb(${v},${v},${v})`;
    leafShape(g, x, y, Math.PI - side * 0.75 + (R() - 0.5) * 0.4, 34 + R() * 14, 6.4);
  }
  return cutout(c, g);
}
export function fernTexture(): THREE.DataTexture {
  const [c, g] = canvas(128, 256);
  g.fillStyle = 'rgb(120,120,120)'; g.fillRect(61, 6, 6, 244);
  for (let i = 0; i < 24; i++) {
    const t = i / 24, y = 246 - t * 232, w = Math.sin(Math.min(1, t * 1.6 + 0.16) * Math.PI * 0.5) * (1 - t) * 74 + 6;
    const v = i % 2 ? 150 : 115;
    g.fillStyle = `rgb(${v},${v},${v})`;
    leafShape(g, 64 + w * 0.46, y - 9, 1.15, w, 12); leafShape(g, 64 - w * 0.46, y - 9, -1.15, w, 12);
  }
  return cutout(c, g);
}

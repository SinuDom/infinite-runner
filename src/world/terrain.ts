/** The baked mountain: heights, masks and cave roof, with fast lookups for rules and drawing. */
import { clamp, lerp } from '../core/math.ts';
import { FAR, GRID, H_MIN, H_RANGE, ROOF } from './layout.ts';

export class Terrain {
  h: Float32Array;
  m1: Uint8Array;   // lateral distance to path, grass, snow, occlusion
  m2: Uint8Array;   // forest floor, dressed stone or cave, wet or ice, bare earth
  far: Float32Array;
  ceil: Float32Array;
  outer: Float32Array;

  constructor(raw: Uint8Array) {
    const N = GRID.nx * GRID.nz, F = FAR.n * FAR.n, R = ROOF.nx * ROOF.nz;
    let o = 0;
    const heights = (count: number, w: number, scale = 1) => {
      const out = new Float32Array(count);
      let prev = 0;
      for (let i = 0; i < count; i++) {
        const q = raw[o + i] | (raw[o + count + i] << 8);
        prev = i % w === 0 ? q : (prev + q) & 65535;
        out[i] = ((prev / 65535) * H_RANGE + H_MIN) * scale;
      }
      o += count * 2;
      return out;
    };
    const mask = () => {
      const out = new Uint8Array(N * 4);
      for (let c = 0; c < 4; c++) for (let i = 0; i < N; i++) out[i * 4 + c] = raw[o + c * N + i];
      o += N * 4;
      return out;
    };
    this.h = heights(N, GRID.nx);
    this.m1 = mask();
    this.m2 = mask();
    this.far = heights(F, FAR.n, 2);
    this.ceil = heights(R, ROOF.nx);
    this.outer = heights(R, ROOF.nx);
  }

  height(x: number, z: number): number {
    const fx = x - GRID.x0, fz = z - GRID.z0;
    if (fx < 0 || fz < 0 || fx >= GRID.nx - 1 || fz >= GRID.nz - 1) return this.farHeight(x, z);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j;
    const k = j * GRID.nx + i, h = this.h;
    return lerp(lerp(h[k], h[k + 1], u), lerp(h[k + GRID.nx], h[k + GRID.nx + 1], u), v);
  }
  farHeight(x: number, z: number): number {
    const fx = clamp((x - FAR.x0) / FAR.cell, 0, FAR.n - 1.001), fz = clamp((z - FAR.z0) / FAR.cell, 0, FAR.n - 1.001);
    const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, k = j * FAR.n + i, h = this.far;
    return lerp(lerp(h[k], h[k + 1], u), lerp(h[k + FAR.n], h[k + FAR.n + 1], u), v);
  }
  normal(x: number, z: number, e = 0.7) {
    const dx = this.height(x - e, z) - this.height(x + e, z), dz = this.height(x, z - e) - this.height(x, z + e);
    const l = Math.hypot(dx, 2 * e, dz);
    return { x: dx / l, y: (2 * e) / l, z: dz / l };
  }
  /** Mask lookup, 0..1. Texture 1 or 2, channel 0..3. */
  mask(tex: 1 | 2, ch: number, x: number, z: number): number {
    const i = Math.round(x - GRID.x0), j = Math.round(z - GRID.z0);
    if (i < 0 || j < 0 || i >= GRID.nx || j >= GRID.nz) return 0;
    return (tex === 1 ? this.m1 : this.m2)[(j * GRID.nx + i) * 4 + ch] / 255;
  }
  /** Height of the cave ceiling, or 0 where the sky is open. */
  ceiling(x: number, z: number): number {
    const i = Math.round((x - ROOF.x0) / ROOF.cell), j = Math.round((z - ROOF.z0) / ROOF.cell);
    if (i < 0 || j < 0 || i >= ROOF.nx || j >= ROOF.nz) return 0;
    const c = this.ceil[j * ROOF.nx + i];
    return c < 20 ? 0 : c;
  }
}

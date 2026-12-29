/** Loads the sculpted porters (public/porters.bin, made by scripts/sculpt.ts). */
import * as THREE from 'three';

export const figures: THREE.BufferGeometry[] = [];
export async function loadFigures(url: string): Promise<void> {
  const res = await fetch(url); if (!res.ok) throw new Error('The porters could not be loaded.'); let raw = new Uint8Array(await res.arrayBuffer());
  // Some servers unpack the file on the way, some do not.
  if (raw[0] === 0x1f && raw[1] === 0x8b) raw = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const h = new DataView(raw.buffer, raw.byteOffset); let at = 16; figures.length = 0; for (let i = 0; i < 4; i++) { const l = h.getUint32(i * 4, true); figures.push(unpack(raw.subarray(at, at + l))); at += l; }
}
function unpack(b: Uint8Array) {
  const d = new DataView(b.buffer, b.byteOffset), n = d.getUint32(0, true), m = d.getUint32(4, true), g = new THREE.BufferGeometry(); let at = 8;
  const i16 = (o: Float32Array, k: number, s: number, div: number) => { let p = 0; for (let i = 0; i < n; i++) { p = (p + b[at + i] + (b[at + n + i] << 8)) & 65535; o[i * s + k] = ((p << 16) >> 16) / div; } at += n * 2; };
  const u8 = (o: { [i: number]: number }, k: number, s: number, f: (v: number) => number) => { let p = 0; for (let i = 0; i < n; i++) { p = (p + b[at + i]) & 255; o[i * s + k] = f(p); } at += n; };
  const P = new Float32Array(n * 3), N = new Int8Array(n * 4), T = new Float32Array(n * 2), C = new Uint8Array(n * 4), O = new Uint8Array(n), I = new Uint8Array(n * 4), W = new Uint8Array(n * 4), X = new Uint16Array(m), id = (v: number) => v;
  for (let k = 0; k < 3; k++) i16(P, k, 3, 12000); for (let k = 0; k < 3; k++) u8(N, k, 4, (v) => (v << 24) >> 24); for (let k = 0; k < 2; k++) i16(T, k, 2, 8000); for (let k = 0; k < 4; k++) u8(C, k, 4, id); u8(O, 0, 1, id); for (let k = 0; k < 4; k++) u8(I, k, 4, id); for (let k = 1; k < 4; k++) u8(W, k, 4, id); for (let i = 0; i < n; i++) W[i * 4] = 255 - W[i * 4 + 1] - W[i * 4 + 2] - W[i * 4 + 3];
  let p = 0; for (let i = 0; i < m; i++) { p = (p + b[at + i] + (b[at + m + i] << 8)) & 65535; X[i] = p; }
  // The material code is stored in hundredths; the shader reads it as part of the colour.
  g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(T, 2)); const Cf = new Uint8Array(C); for (let i = 0; i < n; i++) Cf[i * 4 + 3] = Math.round(C[i * 4 + 3] * 2.55); g.setAttribute('aColor', new THREE.BufferAttribute(Cf, 4, true)); g.setAttribute('aSoft', new THREE.BufferAttribute(O, 1, true));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(I, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(W, 4, true)); g.setIndex(new THREE.BufferAttribute(X, 1)); return g;
}

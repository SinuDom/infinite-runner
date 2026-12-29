/** Raw sound, calculated once from plain mathematics. Nothing here is a recording. */
import { clamp01, lerp, rng } from '../core/math.ts';

export const RATE = 32000;
const buf = (ctx: BaseAudioContext, secs: number, ch = 1) => ctx.createBuffer(ch, Math.floor(secs * RATE), RATE);

export function noise(ctx: BaseAudioContext, secs: number, kind: 'white' | 'pink' | 'brown', seed = 1) {
  const b = buf(ctx, secs), d = b.getChannelData(0), R = rng(seed); let a = 0, c = 0, e = 0, l = 0;
  for (let i = 0; i < d.length; i++) { const w = R() * 2 - 1; if (kind === 'white') d[i] = w; else if (kind === 'pink') { a = 0.997 * a + w * 0.0296; c = 0.985 * c + w * 0.0325; e = 0.95 * e + w * 0.0481; d[i] = (a + c + e + w * 0.05) * 3; } else { l = (l + 0.02 * w) / 1.02; d[i] = l * 3.4; } }
  // Seamless loop.
  const n = Math.floor(0.12 * RATE); for (let i = 0; i < n; i++) { const k = i / n; d[i] = d[i] * k + d[d.length - n + i] * (1 - k); } return b;
}

/**
 * The bell. Partials follow a real church bell: hum, prime, minor third, fifth, nominal and the bright
 * ones above. Hits get brighter with strength. `crack` adds beating, buzz and a short tail.
 */
export function bell(ctx: BaseAudioContext, strength: number, secs: number, crack = 0, f0 = 196) {
  const b = buf(ctx, secs), d = b.getChannelData(0), R = rng(7 + Math.round(strength * 10));
  const P: [number, number, number][] = [[0.5, 0.55, 1], [1, 0.8, 0.62], [1.197, 0.75, 0.50], [1.503, 0.35, 0.36], [2.0, 0.95, 0.40], [2.52, 0.42, 0.24], [2.67, 0.36, 0.22], [3.01, 0.46, 0.18], [4.17, 0.40, 0.12], [5.43, 0.32, 0.085], [6.79, 0.24, 0.06], [8.21, 0.17, 0.045], [9.7, 0.11, 0.035]];
  const bright = strength / 5, life = lerp(secs * 0.32, secs * 0.42, bright) * (1 - crack * 0.62);
  P.forEach(([r, a, t], i) => {
    const high = Math.max(0, i - 3) / 9, g = a * Math.pow(lerp(0.12, 1, bright), high * 3.2) * (i === 0 ? lerp(0.5, 1, bright) : 1);
    for (const s of [-1, 1]) {
      const f = f0 * r * (1 + s * (0.0009 + crack * 0.011 * (0.4 + R()))), w = (2 * Math.PI * f) / RATE, tau = Math.max(0.05, life * t), dec = Math.exp(-1 / (tau * RATE)); if (f > RATE * 0.45) continue;
      let x = Math.sin(R() * 6.28), y = Math.sqrt(1 - x * x), e = g * 0.5; const c = Math.cos(w), q = Math.sin(w), att = Math.floor(lerp(0.006, 0.0012, bright) * RATE);
      for (let n = 0; n < d.length; n++) { const nx = x * c - y * q; y = x * q + y * c; x = nx; const v = x * e; d[n] += n < att ? v * (n / att) : v; e *= dec; if (e < 1e-5) break; }
    }
  });
  // Metal against metal, or wood against metal for soft knocks.
  let lp = 0; const k = lerp(0.12, 0.6, bright); for (let n = 0; n < RATE * 0.05; n++) { lp += (R() * 2 - 1 - lp) * k; d[n] += lp * Math.exp(-n / (RATE * 0.006)) * (0.5 + bright); }
  if (crack > 0.3) { let z = 0; for (let n = 0; n < d.length; n++) { z = z * 0.6 + (R() * 2 - 1) * 0.4; d[n] = Math.tanh(d[n] * (1 + crack * 1.6)) * 0.75 + z * Math.max(0, Math.abs(d[n]) - 0.25) * 0.8 * crack; } }
  return norm(d, 0.9, b);
}
function norm(d: Float32Array, top: number, b: AudioBuffer) { let m = 1e-6; for (let i = 0; i < d.length; i++) m = Math.max(m, Math.abs(d[i])); const k = top / m, tail = Math.min(d.length, 1500); for (let i = 0; i < d.length; i++) d[i] *= k * Math.min(1, (d.length - i) / tail); return b; }

/** Plucked string: a short burst of noise running in circles through a soft filter. */
export function pluck(ctx: BaseAudioContext, f: number, secs = 2.6, warm = 0.5) {
  const b = buf(ctx, secs), d = b.getChannelData(0), N = RATE / f, L = Math.floor(N), fr = N - L, R = rng(Math.round(f)), s = new Float32Array(L + 1); let lp = 0; for (let i = 0; i <= L; i++) { lp += (R() * 2 - 1 - lp) * lerp(0.75, 0.28, warm); s[i] = lp; }
  const pick = Math.max(1, Math.floor(L * 0.17)), t = s.slice(); for (let i = 0; i <= L; i++) s[i] = t[i] - t[(i + pick) % (L + 1)] * 0.8; let p = 0, last = 0; const damp = Math.pow(0.001, 1 / (f * secs * 0.9));
  for (let i = 0; i < d.length; i++) { const a = s[p], q = s[(p + 1) % (L + 1)], v = a * (1 - fr) + q * fr; d[i] = v; const o = (v * 0.62 + last * 0.38) * damp; last = v; s[p] = o; p = (p + 1) % (L + 1); }
  // Wooden body.
  let y1 = 0, y2 = 0; const w = (2 * Math.PI * 210) / RATE, r = 0.985; for (let i = 0; i < d.length; i++) { const y = d[i] * 0.03 + 2 * r * Math.cos(w) * y1 - r * r * y2; y2 = y1; y1 = y; d[i] += y * 0.5; } return norm(d, 0.8, b);
}
/** Wooden flute with breath and a slow vibrato that starts late. */
export function flute(ctx: BaseAudioContext, f: number, secs: number, seed = 1) {
  const b = buf(ctx, secs + 0.35), d = b.getChannelData(0), R = rng(seed + Math.round(f)); let ph = 0, n1 = 0, n2 = 0; const w = (2 * Math.PI * f) / RATE, rr = 0.993;
  for (let i = 0; i < d.length; i++) { const t = i / RATE, env = Math.min(1, t / 0.09) * (t > secs ? Math.max(0, 1 - (t - secs) / 0.33) : 1) * (0.82 + 0.18 * Math.min(1, t / 0.6)), vib = clamp01((t - 0.35) / 0.5) * Math.sin(t * 31) * 0.0045, scoop = -0.018 * Math.exp(-t / 0.05); ph += w * (1 + vib + scoop); const x = R() * 2 - 1, y = x * 0.10 + 2 * rr * Math.cos(w) * n1 - rr * rr * n2; n2 = n1; n1 = y; d[i] = env * (Math.sin(ph) * 0.8 + Math.sin(ph * 2) * 0.13 + Math.sin(ph * 3) * 0.07 + y * 0.11 + x * 0.018 * (1 + 2 * Math.exp(-t / 0.04))); } return norm(d, 0.7, b);
}
export function drum(ctx: BaseAudioContext, kind: 'low' | 'rim' | 'shake') {
  const b = buf(ctx, kind === 'low' ? 0.9 : 0.2), d = b.getChannelData(0), R = rng(5); let ph = 0, lp = 0;
  for (let i = 0; i < d.length; i++) { const t = i / RATE, x = R() * 2 - 1; if (kind === 'low') { ph += (2 * Math.PI * (68 + 62 * Math.exp(-t / 0.035))) / RATE; lp += (x - lp) * 0.12; d[i] = Math.sin(ph) * Math.exp(-t / 0.24) + lp * Math.exp(-t / 0.02) * 0.9; } else if (kind === 'rim') { ph += (2 * Math.PI * 640) / RATE; d[i] = (Math.sin(ph) + Math.sin(ph * 1.62) * 0.6 + x * 0.3) * Math.exp(-t / 0.018); } else { lp += (x - lp) * 0.5; d[i] = (x - lp) * Math.min(1, t / 0.012) * Math.exp(-t / 0.045); } } return norm(d, 0.8, b);
}
/** Echo of a wide valley (long, with separate returns) or of a cave (dense and dark). */
export function space(ctx: BaseAudioContext, kind: 'valley' | 'cave') {
  const v = kind === 'valley', secs = v ? 4.2 : 2.8, b = ctx.createBuffer(2, Math.floor(secs * ctx.sampleRate), ctx.sampleRate), sr = ctx.sampleRate;
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c), R = rng(c + (v ? 3 : 9)); let lp = 0;
    for (let i = 0; i < d.length; i++) { const t = i / sr, k = v ? 0.26 * Math.exp(-t * 1.2) + 0.05 : 0.22 * Math.exp(-t * 0.8) + 0.06; lp += (R() * 2 - 1 - lp) * k; d[i] = lp * (v ? 0.16 * Math.exp(-t * 1.5) * Math.min(1, t / 0.15) : 0.5 * Math.exp(-t * 2.1)); }
    if (v) for (const [t, g] of [[0.34, 0.5], [0.61, 0.34], [0.98, 0.26], [1.45, 0.17], [2.1, 0.10], [2.9, 0.055]]) { const s = Math.floor((t + c * 0.031 + R() * 0.02) * sr), n = Math.floor(sr * (0.02 + t * 0.03)); let q = 0; for (let i = 0; i < n && s + i < d.length; i++) { q += (R() * 2 - 1 - q) * 0.4; d[s + i] += q * g * Math.sin((i / n) * Math.PI) * 0.9; } }
  }
  return b;
}

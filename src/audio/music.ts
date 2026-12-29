/**
 * Sparse music from three hand-made instruments: plucked strings, a wooden flute and light drums.
 * A few notes, then silence. It grows while everybody pushes in one rhythm and falls away on a let-go.
 */
import { clamp01, rng } from '../core/math.ts';
import { drum, flute, pluck } from './synth.ts';

export interface Mood { zone: number; together: number; title: boolean; camp: boolean; silent: boolean; night: boolean; fin: boolean; results: boolean; danger: boolean }
const hz = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
/** Own little theme in D, with a raised fourth for the open air. Pairs of note and length in eighths. */
const THEME: [number, number][][] = [[[74, 3], [76, 1], [78, 2], [81, 2]], [[80, 1], [78, 1], [76, 2], [73, 4]], [[71, 3], [73, 1], [74, 2], [78, 2]], [[76, 3], [74, 1], [69, 4]]];
const SECOND: [number, number][][] = [[[81, 2], [83, 1], [81, 1], [78, 4]], [[80, 2], [76, 2], [73, 4]], [[74, 1], [76, 1], [78, 2], [83, 2], [81, 2]], [[78, 2], [76, 2], [74, 4]]];
const CHORDS = [[50, 57, 62, 66], [45, 57, 61, 64], [47, 54, 62, 66], [43, 55, 59, 62]];
/** Broken figures for each part of the mountain. */
const FIG: number[][] = [[0, 2, 3, 2, 1, 2], [0, 3, 1, 2], [0, 1, 3, -1, 2, -1], [0, -1, -1, 2, -1, 3], [], [0, 2, 1, 3, 2, 3]];

export class Music {
  private P = new Map<number, AudioBuffer>(); private F = new Map<string, AudioBuffer>(); private D: AudioBuffer[] = []; private room: ConvolverNode; private bus: GainNode; private todo: (() => void)[] = []; private next = 0; private bar = 0; private rest = 2; private R = rng(41); private inten = 0; private hushT = 0; private g: GainNode; private queue: { t: number; f: () => void }[] = []; private stopped = 0; private phrase = 0; private playing = 0; private lastPick = -1; private live = new Set<AudioBufferSourceNode>();
  constructor(private c: AudioContext, out: AudioNode) {
    this.bus = c.createGain(); this.g = c.createGain(); this.bus.connect(this.g).connect(out); this.room = c.createConvolver(); const b = c.createBuffer(2, c.sampleRate * 2.6, c.sampleRate); for (let k = 0; k < 2; k++) { const d = b.getChannelData(k), R = rng(k + 21); let l = 0; for (let i = 0; i < d.length; i++) { const t = i / c.sampleRate; l += (R() * 2 - 1 - l) * (0.45 * Math.exp(-t * 1.3) + 0.06); d[i] = l * Math.exp(-t * 2.2) * 0.28 * Math.min(1, t / 0.02); } } this.room.buffer = b; const w = c.createGain(); w.gain.value = 0.55; this.bus.connect(w).connect(this.room).connect(this.g);
    for (const n of [38, 43, 45, 47, 50, 54, 55, 57, 59, 61, 62, 64, 66, 69, 71, 73, 74, 76, 78, 81]) this.todo.push(() => this.P.set(n, pluck(c, hz(n), n < 50 ? 3.4 : 2.6, n < 55 ? 0.7 : 0.4))); for (const th of [THEME, SECOND]) for (const ph of th) for (const [n, l] of ph) { const k = n + '/' + l; if (!this.F.has(k)) { this.F.set(k, null); this.todo.push(() => this.F.set(k, flute(c, hz(n), l * 0.36 * 0.94))); } } for (const k of ['low', 'rim', 'shake'] as const) this.todo.push(() => this.D.push(drum(c, k)));
  }
  /** Works through a little at a time, so nothing stutters. False when everything is there. */
  prepare() { const f = this.todo.shift(); f?.(); return this.todo.length > 0; }
  private note(b: AudioBuffer, t: number, g: number, pan = 0, rate = 1) { if (!b) return; const c = this.c, s = c.createBufferSource(), q = c.createGain(), p = c.createStereoPanner(); s.buffer = b; s.playbackRate.value = rate; q.gain.value = g; p.pan.value = pan; s.connect(q).connect(p).connect(this.bus); s.start(Math.max(t, c.currentTime)); this.live.add(s); s.onended = () => { this.live.delete(s); p.disconnect(); }; }
  private str(n: number, t: number, g: number, pan = -0.2) { let k = n, r = 1; while (!this.P.has(k) && k < n + 7) k++; if (!this.P.has(k)) return; r = Math.pow(2, (n - k) / 12); this.note(this.P.get(k), t + this.R() * 0.012, g * (0.9 + this.R() * 0.2), pan, r); }
  /** Somebody let go: the music loses its footing. */
  drop() { if (this.inten > 0.25) { this.inten = 0; this.hushT = 2.5; const t = this.c.currentTime; this.g.gain.cancelScheduledValues(t); this.g.gain.setTargetAtTime(0.12, t, 0.10); this.g.gain.setTargetAtTime(1, t + 1.6, 0.5); this.rest = 1; } }
  stop() { const t = this.c.currentTime; this.stopped = t; this.g.gain.cancelScheduledValues(t); this.g.gain.setTargetAtTime(0, t, 0.03); for (const s of this.live) try { s.stop(t + 0.3); } catch { /* not started */ } setTimeout(() => this.g.gain.setValueAtTime(1, this.c.currentTime), 700); this.next = Infinity; }

  update(dt: number, m: Mood) {
    if (this.todo.length || this.c.state !== 'running') return; const t = this.c.currentTime; this.hushT -= dt; const goal = m.title || m.camp || m.results ? 0.45 : m.together > 1 ? clamp01(0.25 + m.together / 26) : 0.12; this.inten += (goal - this.inten) * Math.min(1, dt * (goal > this.inten ? 0.35 : 0.5)); if (m.silent && !m.results) { if (!m.fin && this.next !== Infinity) this.next = t + 2.5; return; } if (this.next === Infinity) { if (m.fin || !(m.title || m.results || m.zone < 4)) return; this.next = t + 1.5; this.bar = 0; } if (this.next === 0) this.next = t + 0.6; this.dangerT = m.danger && !m.title && !m.results ? 4 : this.dangerT - dt; if (this.dangerT > 3.9 && !this.tense) { this.tense = true; this.next = Math.min(this.next, t + 0.08); } if (this.dangerT <= 0) this.tense = false; if (this.next > t + 0.35) return;
    if (this.tense) { const T = Math.max(this.next, t + 0.05), E = 0.30; this.next = T + E * 8; this.bar++; this.rest = 0; for (let i = 0; i < 8; i++) { this.note(this.D[0], T + i * E, i % 4 === 0 ? 0.42 : i % 2 === 0 ? 0.26 : 0.12); if (i % 2) this.note(this.D[2], T + i * E, 0.09, 0.3); this.str(i === 6 ? 51 : 50, T + i * E, i % 4 === 0 ? 0.24 : 0.13, -0.2); } this.str(this.bar % 2 ? 57 : 56, T, 0.22, 0.2); if (this.bar % 2) this.note(this.F.get('74/4') ?? this.F.get('78/4'), T + E * 4, 0.07, 0.3); return; }
    const E = m.night ? 0.40 : m.zone === 3 ? 0.42 : 0.36, T = Math.max(this.next, t + 0.05), ch = CHORDS[this.bar % 4], I = this.inten, z = m.zone, full = m.title || m.camp || m.results; this.next = T + E * 8;
    if (this.bar % 4 === 0) { this.phrase++; if (I < 0.3 && this.playing > 0) { this.playing = 0; this.rest = 1 + Math.floor(this.R() * 2); } else this.playing++; } this.bar++; if (this.rest > 0 && I < 0.5) { this.rest--; if (this.R() < 0.4) this.str(ch[1] + 12, T + E * 3, 0.12, 0.3); return; }
    const fig = FIG[z]?.length ? FIG[z] : FIG[0], dens = full ? 0.75 : 0.35 + I * 0.75; for (let i = 0; i < 8; i++) { const k = fig[i % fig.length]; if (k < 0 || (i > 0 && this.R() > dens)) continue; this.str(ch[k] + (z === 3 ? 0 : 12 * +(ch[k] < 52 && k > 0)), T + i * E, 0.20 + I * 0.09, -0.35 + k * 0.2); } this.str(ch[0], T, 0.24 + I * 0.12, -0.1);
    if (I > 0.33 || this.phrase % 2 === 0) { const th = (this.phrase >> 1) % 2 ? SECOND : THEME; let q = 0; for (const [n, l] of th[(this.bar - 1) % 4]) { this.note(this.F.get(n + '/' + l), T + q * E, I > 0.33 ? 0.11 + I * 0.07 : 0.075, 0.25, 0.36 / E > 1.05 ? 1 : 1); q += l; } }
    if (I > 0.55 && !m.title) { for (const [i, k, g] of [[0, 0, 0.4], [3, 1, 0.13], [4, 0, 0.26], [6, 1, 0.13], [7, 2, 0.10]] as [number, number, number][]) this.note(this.D[k], T + i * E, g * I, k ? 0.3 : 0); if (I > 0.75) for (let i = 1; i < 8; i += 2) this.note(this.D[2], T + i * E, 0.09, -0.3); } void this.queue; void this.lastPick; void this.stopped;
  }
  private dangerT = 0; private tense = false;
  /** A short cheer under the results. */
  fanfare() { const t = this.c.currentTime + 0.15; this.next = t + 4.5; for (const [i, n] of [62, 66, 69, 74, 78, 81].entries()) this.str(n, t + i * 0.09, 0.32, i * 0.12 - 0.3); for (const n of [50, 57, 66, 74]) this.str(n, t + 0.95, 0.34, (n - 60) * 0.02); this.note(this.D[0], t, 0.5); this.note(this.D[0], t + 0.95, 0.6); let q = 0.95; for (const [n, l] of SECOND[0]) { this.note(this.F.get(n + '/' + l), t + q, 0.16, 0.2); q += l * 0.3; } }
  /** The whole band, once, when the bell has rung. */
  finale(t0: number, minor: boolean) {
    this.next = Infinity; const E = 0.34; let t = t0; setTimeout(() => {
      for (let r = 0; r < 2; r++) for (let b = 0; b < 4; b++) { const ch = CHORDS[b], th = r ? SECOND : THEME, k = 0.6 + r * 0.4; for (let i = 0; i < 8; i++) { this.str(ch[[0, 2, 3, 2, 1, 2, 3, 2][i]] + 12, t + i * E, 0.22 * k, -0.4 + (i % 4) * 0.2); if (r && i % 2 === 0) this.str(ch[(i / 2) % 4], t + i * E, 0.22, 0.3); } this.str(ch[0], t, 0.4, 0); this.str(ch[0] - 12 < 38 ? ch[0] : ch[0] - 12, t + E * 4, 0.3, 0); let q = 0; for (const [n, l] of th[b]) { this.note(this.F.get(n + '/' + l), t + q * E, 0.22 * k, 0.2); if (r) this.str(n - 12, t + q * E, 0.2, -0.2); q += l; } for (const [i, d, g] of [[0, 0, 0.6], [2, 2, 0.12], [3, 1, 0.16], [4, 0, 0.42], [6, 1, 0.18], [7, 2, 0.14]] as [number, number, number][]) if (r || i % 4 === 0) this.note(this.D[d], t + i * E, g * k, d ? 0.35 : 0); t += E * 8; }
      for (const n of [38, 50, 57, 62, minor ? 65 : 66, 74]) this.str(n, t + (n - 38) * 0.012, 0.4, (n - 56) * 0.015); this.note(this.D[0], t, 0.6);
    }, 60);
  }
}

/** Messages between players. Movement is packed small, everything else is JSON on the reliable line. */
import type { Frame } from '../game/view.ts';
import type { Cmd, GameEvent, Input, PlayerDyn, PlayerInfo, Shared, Wolf } from '../sim/types.ts';

export type Msg =
  | { k: 'hello'; v: string; name: string; porter: number; token: string }
  | { k: 'welcome'; id: number; S: Shared; token: string; time: number }
  | { k: 'no'; why: 'version' | 'full' | 'closed' }
  | { k: 'S'; d: Partial<Shared> }
  | { k: 'ev'; e: GameEvent[] }
  | { k: 'cmd'; c: Cmd }
  | { k: 'porter'; porter: number; name?: string }
  | { k: 'wait'; on: boolean }
  | { k: 'bye' }
  | { k: 'ping'; t: number } | { k: 'pong'; t: number };

const buf = new ArrayBuffer(1024), dv = new DataView(buf);
let o = 0;
const u8 = (v: number) => { dv.setUint8(o, v & 255); o += 1; }, i8 = (v: number) => { dv.setInt8(o, Math.max(-127, Math.min(127, Math.round(v)))); o += 1; }, u16 = (v: number) => { dv.setUint16(o, Math.max(0, Math.min(65535, Math.round(v)))); o += 2; }, i16 = (v: number) => { dv.setInt16(o, Math.max(-32767, Math.min(32767, Math.round(v)))); o += 2; }, f32 = (v: number) => { dv.setFloat32(o, v); o += 4; };
const ang = (a: number) => i16((((a % 6.2831853) + 9.42477796) % 6.2831853 - 3.14159265) * 10000);

/** World update for one guest. Players who left and absent wolves cost nothing. */
export function packFrame(f: Frame, info: PlayerInfo[], seq: number, ack: number, clock: number): ArrayBuffer {
  o = 0; u8(1); u16(seq & 65535); u16(ack & 65535); f32(f.time); f32(clock); u8(f.noise * 2.5); u8(f.righting * 200);
  const c = f.cart; f32(c.x); f32(c.y); f32(c.z); i16(c.qx * 32000); i16(c.qy * 32000); i16(c.qz * 32000); i16(c.qw * 32000); i16(c.vx * 500); i16(c.vy * 500); i16(c.vz * 500); i16(c.speed * 500); i8(c.steer * 100); u8(c.strain * 200);
  const on = f.players.filter((p) => info[p.id].on); u8(on.length);
  for (const p of on) { u8(p.id | (p.ground ? 16 : 0) | (p.st << 4) & 0); u8(p.st); i8(p.handle); f32(p.x); f32(p.y); f32(p.z); ang(p.yaw); i16(p.vx * 500); i16(p.vy * 500); i16(p.vz * 500); u16(p.t * 100); u8(p.stam * 2); i8(p.mx * 100); i8(p.my * 100); u8(p.b); }
  const r = f.rig; f32(r.s); i16(r.lat * 5000); i16(r.yaw * 10000); i16(r.a * 10000); i16(r.b * 10000); u8(r.h * 200); i16(r.v * 1000); f32(r.cs);
  u8(f.wolves.length); for (const w of f.wolves) { i16((w.x - c.x) * 100); i16((w.y - c.y) * 100); i16((w.z - c.z) * 100); ang(w.yaw); u8(w.st); i16(w.t * 100); i8(w.target); u8(w.scares); u8(w.sp * 20); }
  return buf.slice(0, o);
}
export interface Update { seq: number; ack: number; clock: number; frame: Frame }
export function unpackFrame(b: ArrayBuffer): Update | null {
  const d = new DataView(b); let i = 0; if (b.byteLength < 40 || d.getUint8(0) !== 1) return null; i = 1;
  const U8 = () => d.getUint8(i++), I8 = () => d.getInt8(i++), U16 = () => { i += 2; return d.getUint16(i - 2); }, I16 = () => { i += 2; return d.getInt16(i - 2); }, F = () => { i += 4; return d.getFloat32(i - 4); };
  try {
    const seq = U16(), ack = U16(), time = F(), clock = F(), noise = U8() / 2.5, righting = U8() / 200;
    const cart = { x: F(), y: F(), z: F(), qx: I16() / 32000, qy: I16() / 32000, qz: I16() / 32000, qw: I16() / 32000, vx: I16() / 500, vy: I16() / 500, vz: I16() / 500, speed: I16() / 500, steer: I8() / 100, strain: U8() / 200 };
    const players: PlayerDyn[] = [], n = U8(); for (let k = 0; k < n; k++) { const a = U8(), st = U8(), handle = I8(); players[a & 15] = { id: a & 15, ground: (a & 16) !== 0, st, handle, x: F(), y: F(), z: F(), yaw: I16() / 10000, vx: I16() / 500, vy: I16() / 500, vz: I16() / 500, t: U16() / 100, stam: U8() / 2, mx: I8() / 100, my: I8() / 100, b: U8() }; }
    const rig = { s: F(), lat: I16() / 5000, yaw: I16() / 10000, a: I16() / 10000, b: I16() / 10000, h: U8() / 200, v: I16() / 1000, cs: F() };
    const wolves: Wolf[] = [], m = U8(); for (let k = 0; k < m; k++) wolves.push({ x: cart.x + I16() / 100, y: cart.y + I16() / 100, z: cart.z + I16() / 100, yaw: I16() / 10000, st: U8(), t: I16() / 100, target: I8(), scares: U8(), sp: U8() / 20 });
    return { seq, ack, clock, frame: { time, noise, righting, cart, players, rig, wolves } };
  } catch { return null; }
}
export function packInput(seq: number, i: Input, p: { x: number; y: number; z: number } | null): ArrayBuffer { o = 0; u8(2); u16(seq & 65535); i8(i.mx * 100); i8(i.my * 100); ang(i.yaw); u8(i.b); u8(p ? 1 : 0); if (p) { f32(p.x); f32(p.y); f32(p.z); } return buf.slice(0, o); }
export function unpackInput(b: ArrayBuffer): { seq: number; i: Input; p: { x: number; y: number; z: number } | null } | null {
  const d = new DataView(b); if (b.byteLength < 9 || d.getUint8(0) !== 2) return null; const has = d.getUint8(8) === 1; if (has && b.byteLength < 21) return null;
  const i = { mx: d.getInt8(3) / 100, my: d.getInt8(4) / 100, yaw: d.getInt16(5) / 10000, b: d.getUint8(7) }, p = has ? { x: d.getFloat32(9), y: d.getFloat32(13), z: d.getFloat32(17) } : null;
  if (p && !(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z))) return null; return { seq: d.getUint16(1), i, p };
}
/** Sequence numbers wrap around at 16 bits. */
export const newer = (a: number, b: number) => ((a - b) & 65535) < 32768 && a !== b;

/** Slow state as text per key, rounded so that ticking clocks do not count as a change. */
export function stateKeys(S: Shared): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of Object.keys(S) as (keyof Shared)[]) {
    let v: any = S[k]; if (k === 'time') v = Math.floor(S.time); else if (k === 'best') v = Math.floor(S.best); else if (k === 'stats') v = S.stats.map((q) => ({ ...q, push: Math.floor(q.push / 5) * 5 })); else if (k === 'storm') v = Math.round(S.storm * 2) / 2; else if (k === 'thief' && S.thief) { const { ...b } = S.thief; if (b.st === 0) { b.tx = Math.round(b.tx * 2) / 2; b.tz = Math.round(b.tz * 2) / 2; b.ty = Math.round(b.ty * 2) / 2; } v = b; } else if (k === 'returning') v = S.returning > 0 ? 1 : 0; else if (k === 'tools') v = S.tools.map((t) => ({ ...t, t: Math.floor(t.t / 5) * 5 }));
    out[k] = JSON.stringify(v, (_, q) => (typeof q === 'number' && !Number.isInteger(q) ? Math.round(q * 100) / 100 : q));
  }
  return out;
}

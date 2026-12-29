/** What is on screen: a world blended between two moments, for the host and for guests alike. */
import { lerp, lerpAngle } from '../core/math.ts';
import { PS, type CartDyn, type PlayerDyn, type RigDyn, type Shared, type Wolf, type World } from '../sim/types.ts';

export interface Frame { time: number; noise: number; righting: number; cart: CartDyn; players: PlayerDyn[]; rig: RigDyn; wolves: Wolf[] }
const cartOf = (c: CartDyn): CartDyn => ({ x: c.x, y: c.y, z: c.z, qx: c.qx, qy: c.qy, qz: c.qz, qw: c.qw, vx: c.vx, vy: c.vy, vz: c.vz, speed: (c as any).long ?? c.speed, steer: c.steer, strain: c.strain });
const playerOf = (p: PlayerDyn): PlayerDyn => ({ id: p.id, x: p.x, y: p.y, z: p.z, yaw: p.yaw, vx: p.vx, vy: p.vy, vz: p.vz, st: p.st, t: p.t, handle: p.handle, stam: p.stam, ground: p.ground, mx: p.mx, my: p.my, b: p.b });
export const capture = (w: World): Frame => ({ time: w.time, noise: w.noise, righting: w.righting, cart: cartOf(w.cart), players: w.players.map(playerOf), rig: { ...w.rig }, wolves: w.wolves.map((q) => ({ ...q })) });

export class View implements World {
  time = 0; noise = 0; righting = 0; cart: CartDyn = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, speed: 0, steer: 0, strain: 0 }; players: PlayerDyn[]; rig: RigDyn = { s: 0, lat: 0, yaw: 0, a: 0, b: 0, h: 0, v: 0, cs: 0 }; wolves: Wolf[] = [];
  constructor(public S: Shared) { this.players = [0, 1, 2, 3].map((id) => ({ id, x: 0, y: 0, z: 0, yaw: 0, vx: 0, vy: 0, vz: 0, st: PS.Walk, t: 0, handle: -1, stam: 100, ground: true, mx: 0, my: 0, b: 0 })); }
  blend(a: Frame, b: Frame, k: number) {
    this.time = lerp(a.time, b.time, k); this.noise = lerp(a.noise, b.noise, k); this.righting = lerp(a.righting, b.righting, k);
    const c = this.cart, p = a.cart, q = b.cart, jump = Math.abs(p.x - q.x) + Math.abs(p.y - q.y) + Math.abs(p.z - q.z) > 4, m = jump ? (k < 0.5 ? 0 : 1) : k;
    for (const f of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'speed', 'steer', 'strain'] as const) c[f] = lerp(p[f], q[f], m);
    const s = p.qx * q.qx + p.qy * q.qy + p.qz * q.qz + p.qw * q.qw < 0 ? -1 : 1; const x = lerp(p.qx, q.qx * s, m), y = lerp(p.qy, q.qy * s, m), z = lerp(p.qz, q.qz * s, m), w = lerp(p.qw, q.qw * s, m), l = Math.hypot(x, y, z, w) || 1; c.qx = x / l; c.qy = y / l; c.qz = z / l; c.qw = w / l;
    b.players.forEach((n, i) => { const o = a.players[i] ?? n, v = this.players[i], far = Math.abs(o.x - n.x) + Math.abs(o.y - n.y) + Math.abs(o.z - n.z) > 5, r = far ? (k < 0.5 ? 0 : 1) : k, d = k < 0.5 ? o : n; v.x = lerp(o.x, n.x, r); v.y = lerp(o.y, n.y, r); v.z = lerp(o.z, n.z, r); v.yaw = lerpAngle(o.yaw, n.yaw, r); v.vx = lerp(o.vx, n.vx, r); v.vy = lerp(o.vy, n.vy, r); v.vz = lerp(o.vz, n.vz, r); v.st = d.st; v.t = o.st === n.st && n.t >= o.t ? lerp(o.t, n.t, k) : d.t; v.handle = d.handle; v.stam = lerp(o.stam, n.stam, k); v.ground = d.ground; v.mx = d.mx; v.my = d.my; v.b = d.b; });
    { const r = this.rig, p = a.rig, q = b.rig, m = Math.abs(p.s - q.s) > 5 ? (k < 0.5 ? 0 : 1) : k; for (const f of ['s', 'lat', 'yaw', 'a', 'b', 'h', 'v', 'cs'] as const) r[f] = lerp(p[f], q[f], m); }
    this.wolves.length = b.wolves.length; b.wolves.forEach((n, i) => { const o = a.wolves[i] ?? n, d = k < 0.5 ? o : n; const v = (this.wolves[i] ??= { ...n }); Object.assign(v, d); v.x = lerp(o.x, n.x, k); v.y = lerp(o.y, n.y, k); v.z = lerp(o.z, n.z, k); v.yaw = lerpAngle(o.yaw, n.yaw, k); v.sp = lerp(o.sp, n.sp, k); });
  }
}


/** Third-person camera: close while walking, wide while gripping, never inside rock. */
import * as THREE from 'three';
import { clamp, damp, lerp, lerpAngle, smoothstep, wrapAngle } from '../core/math.ts';
import { cartPoint } from '../sim/actions.ts';
import { rigAt } from '../sim/carry.ts';
import { G_STATIC, type Phys } from '../sim/phys.ts';
import { PS, type World } from '../sim/types.ts';
import { TOWER } from '../world/layout.ts';
import { ROUTE_LENGTH, sampleAt } from '../world/route.ts';
import type { Terrain } from '../world/terrain.ts';
import { settings } from './settings.ts';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const cartYaw = (c: { qx: number; qy: number; qz: number; qw: number }) => Math.atan2(2 * (c.qx * c.qz + c.qw * c.qy), 1 - 2 * (c.qx * c.qx + c.qy * c.qy));

export class FollowCamera {
  yaw = 0; pitch = -0.16; pos = V(0, 3, 8); focus = V(); private pivot = V(); private dist = 5; private clear = 5; private idle = 0; private trauma = 0; private lean = 0; private over = 0; private fresh = true; fov = 63; private side = 0; private dip = 0;
  constructor(public cam: THREE.PerspectiveCamera, private phys: Phys, private t: Terrain) {}
  shake(k: number) { this.trauma = Math.min(1, this.trauma + k); }
  /** A steady tremble, never more than k. */
  rumble(k: number) { this.trauma = Math.max(this.trauma, k); }
  /** Falls back for a moment and catches up again. */
  push(k: number) { this.kick = Math.min(1.4, this.kick + k); }
  /** A dip of the knees. */
  bob(v: number) { this.dipV -= v; }
  private kick = 0; private dipV = 0; private dipY = 0; private seat = 0; private chase = 0;
  snap(yaw?: number) { this.fresh = true; if (yaw !== undefined) this.yaw = yaw; }

  update(w: World, me: number, at: THREE.Vector3, lookX: number, lookY: number, dt: number, time: number, together: number) {
    const p = w.players[me], c = w.cart, carry = p.st === PS.Carry, grip = p.st === PS.Grip || carry, S = w.S, rig = carry ? rigAt(w.rig) : null, wide = grip || p.st === PS.Line || p.st === PS.BellRope, cy = rig ? rig.yaw : cartYaw(c);
    this.yaw -= lookX; this.pitch = clamp(this.pitch - lookY, -1.15, 0.62); this.idle = Math.abs(lookX) + Math.abs(lookY) > 0.0004 ? 0 : this.idle + dt;
    const front = grip && !carry && p.handle < 2; this.seat = lerp(this.seat, front && settings.follow ? (p.handle === 1 ? 0.62 : -0.62) : 0, damp(2.5, dt));
    // With both hands busy the view turns along with the cart.
    if (grip && settings.follow && this.idle > 1.1 && Math.abs(wrapAngle(cy - this.yaw)) < 1.9 && (front || Math.abs(carry ? w.rig.v : c.speed) > 0.15)) { this.yaw = lerpAngle(this.yaw, cy + this.seat, damp(1.1 * smoothstep(1.1, 2.4, this.idle), dt)); this.pitch = lerp(this.pitch, front ? -0.33 : -0.20, damp(0.45, dt)); }
    // After a runaway cart, and while hanging, the view helps until the player looks elsewhere.
    this.chase = S.runaway && !grip && Math.hypot(c.x - at.x, c.z - at.z) > 3 ? 1.2 : this.chase - dt; if (this.idle < 0.02) this.chase = Math.min(this.chase, 0); if (this.chase > 0 && settings.follow) { this.yaw = lerpAngle(this.yaw, Math.atan2(at.x - c.x, at.z - c.z), damp(1.6, dt)); this.pitch = lerp(this.pitch, clamp(Math.atan2(c.y - at.y, Math.hypot(c.x - at.x, c.z - at.z)) - 0.12, -0.9, 0.2), damp(1.2, dt)); }
    if (p.st === PS.Hang && this.idle > 0.3) { this.yaw = lerpAngle(this.yaw, p.yaw, damp(5, dt)); this.pitch = lerp(this.pitch, -0.28, damp(4, dt)); }
    const target = V(at.x, at.y + 1.55, at.z); let dist = 5;
    if (rig) { target.lerp(V(rig.x, rig.y + 1.35, rig.z), 0.72); target.y += 0.45; dist = 7.2; } else if (grip) { const m = cartPoint(c, 0, 1.7, 0); target.lerp(V(m.x, m.y, m.z), front ? 0.45 : 0.62); target.y += 0.35; dist = 8; } else if (p.st === PS.Line) { const m = S.lift.frame === 3 ? V(TOWER.e, TOWER.h + 3 + S.lift.y * 0.8, -TOWER.n) : V(c.x, c.y + 1.4, c.z); target.lerp(m, 0.42); dist = 8.5; } else if (p.st === PS.BellRope) { target.lerp(V(TOWER.e, TOWER.h + 4.2, -TOWER.n), 0.6); dist = 9; } else if (p.st === PS.Sit) dist = 5.4; else if (p.st === PS.Hang) { dist = 6; target.y += 0.9; } else if (p.st === PS.Ride) { target.y -= 0.2; dist = 6.4; }
    // Somebody who falls away is watched from the edge, not followed into the rock.
    if (p.st === PS.Lost && !this.fresh) target.copy(this.pivot);
    const off = Math.abs(target.x - this.pivot.x) + Math.abs(target.z - this.pivot.z) > 14; if (this.fresh || off) { this.pivot.copy(target); this.dist = this.clear = dist; }
    const f = damp(grip ? 9 : 16, dt); this.pivot.x = lerp(this.pivot.x, target.x, f); this.pivot.z = lerp(this.pivot.z, target.z, f); this.pivot.y = lerp(this.pivot.y, target.y, damp(p.ground ? 9 : 14, dt)); this.dist = lerp(this.dist, dist, damp(3, dt));
    const pit = this.pitch - 0.02, cp = Math.cos(pit), dir = V(Math.sin(this.yaw) * cp, -Math.sin(pit) + 0.0, Math.cos(this.yaw) * cp);
    // The bell gets out of the way: look over it instead of through it.
    let block = 0; if (!wide || carry) { const a = this.pivot, m = cartPoint(c, 0, 1.7, 0), rel = V(m.x, m.y, m.z).sub(a), l = clamp(rel.dot(dir), 0, this.dist), near = rel.addScaledVector(dir, -l), h = Math.hypot(near.x, near.z); if (l > 0.6 && Math.abs(near.y) < 1.5) block = smoothstep(1.7, 0.7, h) * (carry ? 1.5 : 1); }
    this.over = lerp(this.over, block, damp(4, dt)); dir.y += this.over * 0.42; dir.normalize();
    const right = V(Math.cos(this.yaw), 0, -Math.sin(this.yaw)), want = this.pivot.clone().addScaledVector(right, wide ? 0 : 0.28).add(V(0, 0.18, 0)), D = this.dist * (1 + Math.max(0, pit) * -0.35);
    // Feel for rock with a small bundle of rays.
    let free = D; const up = V().crossVectors(dir, right).normalize(); for (const [a, b] of [[0, 0], [0.24, 0.16], [-0.24, 0.16], [0.24, -0.16], [-0.24, -0.16]]) { const o = want.clone().addScaledVector(right, a * 0.6).addScaledVector(up, b * 0.6), e = want.clone().addScaledVector(dir, D).addScaledVector(right, a).addScaledVector(up, b), v = e.sub(o), L = v.length(); v.divideScalar(L); const h = this.phys.cast(o.x, o.y, o.z, v.x, v.y, v.z, L, G_STATIC); if (h && !h.tag.startsWith('soft')) free = Math.min(free, Math.max(0.5, h.t * (D / L) - 0.22)); }
    this.clear = free < this.clear ? lerp(this.clear, free, damp(26, dt)) : lerp(this.clear, free, damp(2.4, dt)); if (this.fresh) this.clear = free; this.fresh = false;
    const pos = want.addScaledVector(dir, Math.min(this.clear, free + 0.35)); const g = this.t.height(pos.x, pos.z); if (pos.y < g + 0.35 && this.pivot.y > g - 0.5) pos.y = g + 0.35; const roof = this.t.ceiling(pos.x, pos.z); if (roof && this.pivot.y < roof && pos.y > roof - 0.7) pos.y = roof - 0.7;
    this.pos.copy(pos); this.cam.position.copy(pos); this.focus.copy(at); this.focus.y += 0.9;
    // Effort, bumps and lean.
    this.trauma = Math.max(0, this.trauma - dt * 1.7); const s = this.trauma * this.trauma * settings.shake, n = (k: number) => Math.sin(time * (31 + k * 7) + k * 11) * 0.6 + Math.sin(time * (53 - k * 5) + k * 5) * 0.4; this.lean = lerp(this.lean, (grip ? -c.steer * 0.012 : 0) * settings.shake, damp(3, dt)); this.dip = lerp(this.dip, grip && together > 3 ? 1 : 0, damp(1.2, dt));
    this.cam.rotation.set(pit - this.over * 0.36 + n(1) * s * 0.035, this.yaw + n(2) * s * 0.03, n(3) * s * 0.045 + this.lean + Math.sin(time * 2.4) * 0.004 * this.dip * settings.shake, 'YXZ'); this.cam.position.x += n(4) * s * 0.12; this.cam.position.y += n(5) * s * 0.12; { const h = Math.min(dt, 0.033); this.dipV += (-160 * this.dipY - 18 * this.dipV) * h; this.dipY += this.dipV * h; this.cam.position.y += clamp(this.dipY, -0.3, 0.2) * settings.shake; }
    const fov = this.fov + (this.dip * 1.5) + (p.st === PS.Walk && p.b & 1 && Math.hypot(p.vx, p.vz) > 4.6 ? 6 : 0) + (S.runaway ? 7 : 0) + (this.kick = Math.max(0, this.kick - dt * 1.6)) * 5 * settings.shake, nf = lerp(this.cam.fov, fov, damp(3, dt)); if (Math.abs(nf - this.cam.fov) > 0.01) { this.cam.fov = nf; this.cam.updateProjectionMatrix(); }
  }
  /** Slow look around the foundry behind the title. */
  title(time: number, dt: number) { const a = 0.52 + Math.sin(time * 0.055) * 0.34, r = 9.2 + Math.sin(time * 0.04) * 1.0, k = V(Math.sin(a) * r, 2.35 + Math.sin(time * 0.07) * 0.3, Math.cos(a) * r), look = V(-0.6, 2.35, -3); this.cam.position.copy(k); this.cam.lookAt(look); if (this.cam.fov !== 52) { this.cam.fov = 52; this.cam.updateProjectionMatrix(); } this.pos.copy(k); this.focus.set(0, 1, 0); this.yaw = a; this.fresh = true; void dt; }
  /** The flight home: from the temple back along the whole route, ending above the yard. */
  finale(t: number, bellY: number) {
    const cam = this.cam, T = V(TOWER.e, TOWER.h, -TOWER.n);
    if (t < 5.2) { const a = -0.26 + t * 0.075, r = 9.2 + t * t * 0.42 + t * 0.3, p = T.clone().add(V(Math.sin(a) * r, 3.6 + t * 0.5, Math.cos(a) * r)); cam.position.copy(p); cam.lookAt(T.x, TOWER.h + 1 + bellY * 0.72, T.z); this.last.copy(cam.position); this.lookAt.set(T.x, TOWER.h + 1 + bellY * 0.72, T.z); return; }
    const k = clamp((t - 5.2) / 17.2, 0, 1), e = k * k * (3 - 2 * k), s = lerp(ROUTE_LENGTH - 20, 6, e), h = lerp(17, 26, Math.sin(k * Math.PI)) * smoothstep(1, 0.9, k) + 5, q = V(), l = V();
    let sum = 0; for (let i = -4; i <= 4; i++) { const w = 5 - Math.abs(i), a = sampleAt(clamp(s + i * 14, 0, ROUTE_LENGTH)), b = sampleAt(clamp(s - 55 + i * 14, 0, ROUTE_LENGTH)); q.x += a.x * w; q.y += a.y * w; q.z += a.z * w; l.x += b.x * w; l.y += b.y * w; l.z += b.z * w; sum += w; } q.divideScalar(sum); l.divideScalar(sum); q.y += h; l.y += 1; if (s < 60) l.lerp(V(0, 1.5, 0), 1 - s / 60);
    const g = Math.max(this.t.height(q.x, q.z), this.t.height(q.x + 5, q.z), this.t.height(q.x - 5, q.z), this.t.height(q.x, q.z + 7)) + 7; q.y = Math.max(q.y, g); if (k > 0.96) q.z = Math.max(q.z, lerp(q.z, 11, (k - 0.96) / 0.04)); const m = smoothstep(5.2, 7.4, t); q.lerp(this.last, 1 - m); l.lerp(this.lookAt, 1 - m); this.sm.lerp(q, t < 5.3 ? 1 : 0.09); if (t < 5.3) this.sl.copy(l); else this.sl.lerp(l, 0.09); cam.position.copy(this.sm); cam.lookAt(this.sl); this.focus.copy(cam.position).add(V(0, -h, 0));
  }
  private last = V(); private lookAt = V(); private sm = V(); private sl = V();
}

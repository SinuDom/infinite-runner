/** Walking, running, jumping and falling. The same code runs for a guest's own porter and on the host. */
import { clamp, damp, hypot, lerpAngle } from '../core/math.ts';
import { G_CART, G_PLAYER, G_STATIC, groups, Phys, RAPIER } from './phys.ts';
import { B, type Input } from './types.ts';

export const WALK = 3.5, RUN = 5.5, JUMP_V = Math.sqrt(2 * 16 * 1.1), GRAVITY = 16;
const HALF = 0.55, RAD = 0.3, OFF = 0.03;
export const FOOT = HALF + RAD + OFF;
/** Steepest ground that still holds somebody who stands still: 50 degrees, as steep as anybody can walk up. */
const STAND = Math.tan(50 * Math.PI / 180);

export interface Mob { x: number; y: number; z: number; yaw: number; vx: number; vy: number; vz: number; ground: boolean; peak: number; air: number; jumped: boolean; sx: number; sy: number; sz: number }
export const newMob = (x = 0, y = 0, z = 0): Mob => ({ x, y, z, yaw: 0, vx: 0, vy: 0, vz: 0, ground: true, peak: y, air: 0, jumped: false, sx: x, sy: y, sz: z });

export class Mover {
  ctl: RAPIER.KinematicCharacterController;
  col: RAPIER.Collider;
  constructor(public phys: Phys) {
    const w = phys.world;
    this.ctl = w.createCharacterController(OFF);
    this.ctl.enableAutostep(0.42, 0.15, false);
    this.ctl.enableSnapToGround(0.35);
    this.ctl.setMaxSlopeClimbAngle(50 * Math.PI / 180);
    this.ctl.setMinSlopeSlideAngle(52 * Math.PI / 180);
    // The capsule is only a probe: it never pushes the cart by itself.
    this.col = w.createCollider(RAPIER.ColliderDesc.capsule(HALF, RAD).setTranslation(0, -200, 0).setCollisionGroups(groups(G_PLAYER, 0)));
  }
  free() { this.phys.world.removeCollider(this.col, false); this.ctl.free(); }

  move(m: Mob, dx: number, dy: number, dz: number, snap: boolean, cart = true) {
    this.col.setTranslation({ x: m.x, y: m.y + FOOT, z: m.z });
    if (snap) this.ctl.enableSnapToGround(0.35); else this.ctl.disableSnapToGround();
    this.ctl.computeColliderMovement(this.col, { x: dx, y: dy, z: dz }, undefined, groups(0xffff, cart ? G_STATIC | G_CART : G_STATIC));
    const r = this.ctl.computedMovement();
    m.x += r.x; m.y += r.y; m.z += r.z;
    return this.ctl.computedGrounded();
  }

  /** One tick of free movement. Returns the height fallen when landing, otherwise 0. */
  step(m: Mob, i: Input, dt: number, canRun: boolean, speedMul = 1, windX = 0, windZ = 0): number {
    const len = Math.min(1, hypot(i.mx, i.my));
    const sin = Math.sin(i.yaw), cos = Math.cos(i.yaw);
    const run = canRun && (i.b & B.Run) !== 0;
    const sp = (run ? RUN : WALK) * len * speedMul;
    let wx = 0, wz = 0;
    if (len > 0.05) {
      const l = hypot(i.mx, i.my);
      const mx = i.mx / l, my = i.my / l;
      wx = (cos * mx - sin * my) * sp; wz = (-sin * mx - cos * my) * sp;
      m.yaw = lerpAngle(m.yaw, Math.atan2(-wx, -wz), damp(m.ground ? 14 : 5, dt));
    }
    const k = damp(m.ground ? 13 : 2.6, dt);
    m.vx += (wx + windX - m.vx) * k; m.vz += (wz + windZ - m.vz) * k;
    if (m.ground && (i.b & B.Jump) && m.air < 0.05 && m.vy <= 0.01) { m.vy = JUMP_V; m.ground = false; m.jumped = true; m.peak = m.y; }
    m.vy -= GRAVITY * dt;
    if (m.ground && m.vy < 0) m.vy = -2.5;
    m.vy = Math.max(m.vy, -32);
    const y0 = m.y;
    const was = m.ground;
    // Nobody is walking or being pushed: the feet stay where they are, also on a hill.
    const rest = was && m.vy <= 0 && len <= 0.05 && hypot(windX, windZ) < 0.05 && hypot(m.vx, m.vz) < 0.2, x0 = m.x, z0 = m.z;
    if (rest) m.vx = m.vz = 0;
    const hit = this.move(m, m.vx * dt, m.vy * dt, m.vz * dt, was && m.vy <= 0);
    // Gravity turned into a small step downhill. Take it back, unless the slope is too steep to stand on.
    if (rest && hit) { const slid = hypot(m.x - x0, m.z - z0), down = y0 - m.y; if (slid < 0.05 && down > -0.002 && down <= slid * STAND + 0.0005) { m.x = x0; m.y = y0; m.z = z0; } }
    let fell = 0;
    if (hit && m.vy <= 0) {
      if (!was) fell = Math.max(0, m.peak - m.y);
      m.ground = true; m.vy = 0; m.air = 0; m.jumped = false; m.peak = m.y;
      m.sx = m.x; m.sy = m.y; m.sz = m.z;
    } else {
      m.air += dt;
      if (m.air > 0.08 || m.vy > 0) m.ground = false;
      m.peak = Math.max(m.peak, m.y);
      if (m.vy > 0 && (m.y - y0) < m.vy * dt * 0.2) m.vy = 0;
    }
    return fell;
  }
}
void clamp;

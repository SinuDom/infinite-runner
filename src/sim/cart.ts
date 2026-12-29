/** Cart and bell as one rigid body on four sprung wheels. */
import { clamp, DEG, hypot, lerp, wrapAngle } from '../core/math.ts';
import { G_CART, G_STATIC, G_PLAYER, groups, Phys, quatYPR, RAPIER, rotate } from './phys.ts';

export const MASS = 400;
const GRAV = 9.81;
const WHEELS = [[-0.86, -1.08], [0.86, -1.08], [-0.86, 1.08], [0.86, 1.08]];
const REST = 0.9, K = 26000, D = 1500, SAG = (MASS * GRAV) / 4 / K;

/** Local handle positions: where the player stands. Front handles first. */
export const HANDLES = [
  { x: -0.55, z: -2.12, bar: -2.56 }, { x: 0.55, z: -2.12, bar: -2.56 },
  { x: -0.55, z: 2.55, bar: 2.08 }, { x: 0.55, z: 2.55, bar: 2.08 },
];
export const RING = { x: 0, y: 0.75, z: -1.75 };
export const HOOKS = [{ x: -1.16, y: 0.95, z: -0.65 }, { x: 1.16, y: 0.95, z: 0.75 }, { x: 0.62, y: 1.25, z: -1.72 }, { x: -1.16, y: 0.95, z: 0.8 }];

/** Speed of a full team by slope, in degrees uphill. */
export function targetSpeed(deg: number) {
  const T = [[-90, 2.6], [0, 2.6], [10, 1.8], [15, 1.3], [22, 0.8], [30, 0.45], [90, 0.2]];
  for (let i = 1; i < T.length; i++) if (deg <= T[i][0]) return lerp(T[i - 1][1], T[i][1], (deg - T[i - 1][0]) / (T[i][0] - T[i - 1][0]));
  return 0.2;
}

export interface Drive {
  push: number;      // newtons, positive forward
  full: number;      // newtons of the whole team
  hold: number;      // newtons that only resist movement
  steer: number;     // -1 left .. 1 right
  lock: boolean;     // wedge or parked
  drift: { x: number; z: number } | null;  // wind
  ice: boolean; rims: boolean;
  turn: number;      // extra factor on turning speed
  ext?: number;      // the mountain itself pushing along the road, newtons
  pace: number;      // factor on the walking speed: heaving, loose wheel
}

export class Cart {
  body: RAPIER.RigidBody;
  hull: RAPIER.Collider[] = [];
  x = 0; y = 0; z = 0;
  q = { x: 0, y: 0, z: 0, w: 1 };
  vx = 0; vy = 0; vz = 0;
  fwd = { x: 0, y: 0, z: -1 }; up = { x: 0, y: 1, z: 0 }; right = { x: 1, y: 0, z: 0 };
  yaw = 0; slope = 0; speed = 0; long = 0; wheels = 0; steer = 0; strain = 0;
  tags: string[] = [];
  impact = 0;               // set for one tick when a hit is finished
  impactX = 0; impactZ = 0;
  private ax = 0; private ay = 0; private az = 0; private peak = 0; private cool = 0;
  rope: { x: number; y: number; z: number; len: number } | null = null;
  ropeTight = 0;
  frozen = false;

  constructor(public phys: Phys, kinematic = false) {
    const w = phys.world;
    const desc = (kinematic ? RAPIER.RigidBodyDesc.kinematicPositionBased() : RAPIER.RigidBodyDesc.dynamic()).setCanSleep(false);
    if (!kinematic) desc.setAdditionalMassProperties(MASS, { x: 0, y: 0.7, z: 0 }, { x: 460, y: 430, z: 270 }, { x: 0, y: 0, z: 0, w: 1 }).setLinearDamping(0.02).setAngularDamping(0.35).setCcdEnabled(true);
    this.body = w.createRigidBody(desc);
    const g = groups(G_CART, G_STATIC | G_PLAYER | 8);
    const add = (d: RAPIER.ColliderDesc, y: number, z = 0) =>
      this.hull.push(w.createCollider(d.setTranslation(0, y, z).setDensity(0).setFriction(0.55).setRestitution(0.12).setCollisionGroups(g), this.body));
    add(RAPIER.ColliderDesc.cuboid(0.96, 0.24, 1.55), 0.78);
    add(RAPIER.ColliderDesc.cylinder(0.75, 0.66), 1.75);
    add(RAPIER.ColliderDesc.cuboid(0.85, 0.1, 0.12), 2.5);
  }

  place(x: number, y: number, z: number, yaw: number) {
    this.body.setTranslation({ x, y: y + 0.03, z }, true);
    this.body.setRotation(quatYPR(yaw), true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.ax = this.ay = this.az = this.peak = 0;
    this.cool = 0.4;
    this.read();
  }
  /** Scripted movement for lifts and righting. */
  pose(x: number, y: number, z: number, q: { x: number; y: number; z: number; w: number }) {
    this.body.setTranslation({ x, y, z }, true);
    this.body.setRotation(q, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.ax = this.ay = this.az = this.peak = 0;
    this.cool = 0.3;
    this.read();
  }
  read() {
    const p = this.body.translation(), r = this.body.rotation(), v = this.body.linvel();
    this.x = p.x; this.y = p.y; this.z = p.z;
    this.q = { x: r.x, y: r.y, z: r.z, w: r.w };
    this.vx = v.x; this.vy = v.y; this.vz = v.z;
    this.fwd = rotate(this.q, 0, 0, -1); this.up = rotate(this.q, 0, 1, 0); this.right = rotate(this.q, 1, 0, 0);
    this.yaw = Math.atan2(-this.fwd.x, -this.fwd.z);
    this.speed = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
    this.long = v.x * this.fwd.x + v.y * this.fwd.y + v.z * this.fwd.z;
    this.slope = Math.asin(clamp(this.fwd.y, -1, 1)) / DEG;
  }
  at(x: number, y: number, z: number) {
    const o = rotate(this.q, x, y, z);
    return { x: this.x + o.x, y: this.y + o.y, z: this.z + o.z };
  }
  local(x: number, y: number, z: number) {
    const q = { x: -this.q.x, y: -this.q.y, z: -this.q.z, w: this.q.w };
    return rotate(q, x - this.x, y - this.y, z - this.z);
  }

  /** Forces for one tick. Call before the physics step. */
  drive(dt: number, d: Drive) {
    this.read();
    const b = this.body, w = b.angvel();
    let contact = 0;
    this.tags.length = 0;
    let nx = 0, ny = 0, nz = 0;
    for (const [lx, lz] of WHEELS) {
      const o = this.at(lx, REST, lz);
      const h = this.up.y > 0.3 ? this.phys.cast(o.x, o.y, o.z, -this.up.x, -this.up.y, -this.up.z, REST + 0.1, G_STATIC) : null;
      if (!h) continue;
      const comp = REST - h.t + SAG;
      if (comp <= 0) continue;
      contact++;
      if (h.tag) this.tags.push(h.tag);
      const r = { x: h.x - this.x - this.up.x * 0.7, y: h.y - this.y - this.up.y * 0.7, z: h.z - this.z - this.up.z * 0.7 };
      const pv = { x: this.vx + w.y * r.z - w.z * r.y, y: this.vy + w.z * r.x - w.x * r.z, z: this.vz + w.x * r.y - w.y * r.x };
      const vn = pv.x * h.nx + pv.y * h.ny + pv.z * h.nz;
      let F = K * comp - D * vn;
      if (comp > 0.2) F += (comp - 0.2) * 90000;
      F = clamp(F, 0, 16000);
      nx += h.nx; ny += h.ny; nz += h.nz;
      b.applyImpulseAtPoint({ x: h.nx * F * dt, y: h.ny * F * dt, z: h.nz * F * dt }, { x: h.x, y: h.y, z: h.z }, true);
      const extra = Math.max(0, F - 4200) * dt / MASS;
      this.ax += h.nx * extra; this.ay += h.ny * extra; this.az += h.nz * extra;
    }
    this.wheels = contact;
    this.strain = 0;
    if (contact >= 2) {
      const l = Math.sqrt(nx * nx + ny * ny + nz * nz); nx /= l; ny /= l; nz /= l;
      // Directions along the ground.
      const fd = this.fwd.x * nx + this.fwd.y * ny + this.fwd.z * nz;
      let fx = this.fwd.x - nx * fd, fy = this.fwd.y - ny * fd, fz = this.fwd.z - nz * fd;
      const fl = Math.sqrt(fx * fx + fy * fy + fz * fz); fx /= fl; fy /= fl; fz /= fl;
      const rx = fy * nz - fz * ny, ry = fz * nx - fx * nz, rz = fx * ny - fy * nx;
      const share = contact / 4;
      const v = this.vx * fx + this.vy * fy + this.vz * fz, vl = this.vx * rx + this.vy * ry + this.vz * rz;
      const gl = -GRAV * fy, gs = -GRAV * ry;
      const slope = Math.asin(clamp(fy, -1, 1)) / DEG;
      const roll = d.ice ? 40 : 150;
      const grip = d.ice ? (d.rims ? 0.8 : 0.45) : 1;
      // Long direction: the team pushes toward a target speed, everything else only resists.
      const dir = Math.sign(d.push), cap = Math.abs(d.push) * grip * (d.pace > 1 ? 1.3 : 1);
      const part = d.full > 0 ? clamp(Math.abs(d.push) / d.full, 0, 1) : 0;
      const want = dir * targetSpeed(dir * slope) * (0.35 + 0.65 * part) * d.pace;
      let X = MASS * gl + (d.ext ?? 0);
      let F = 0;
      if (dir !== 0) {
        F = clamp(MASS * (want - v) * 2.4 - X + dir * roll, -cap, cap);
        // Going faster than wanted, the pushing side turns into gentle braking.
        X += F;
      }
      this.strain = d.full > 0 ? Math.abs(F) / d.full : 0;
      const C = d.lock ? 1e7 : roll + d.hold * grip;
      let v1 = v + (X / MASS) * dt;
      const slow = (C / MASS) * dt;
      v1 = Math.abs(v1) <= slow ? 0 : v1 - Math.sign(v1) * slow;
      const Jl = MASS * (v1 - v - gl * dt) * share;
      // Sideways the wheels hold, except on ice or in a gust.
      const mu = d.ice ? (d.rims ? 0.22 : 0.07) : 0.95;
      const drift = d.drift ? d.drift.x * rx + d.drift.z * rz : 0;
      const free = vl + gs * dt - drift, hold = mu * GRAV * ny * dt * (d.lock ? 2 : 1);
      const vl1 = (Math.abs(free) <= hold ? 0 : free - Math.sign(free) * hold) + drift;
      const Js = MASS * (vl1 - vl - gs * dt) * share;
      const c = this.at(0, 0.62, 0);
      b.applyImpulseAtPoint({ x: fx * Jl + rx * Js, y: fy * Jl + ry * Js, z: fz * Jl + rz * Js }, c, true);
      // Turning.
      const moving = clamp(Math.abs(v) / 0.9, 0, 1);
      const sgn = d.push < 0 && v < 0.15 ? -1 : 1;
      let yr = d.lock ? 0 : -d.steer * sgn * 45 * DEG * (0.5 + 0.5 * moving) * (d.ice ? (d.rims ? 0.75 : 0.42) : 1) * d.turn;
      const cur = w.x * this.up.x + w.y * this.up.y + w.z * this.up.z;
      const lim = (d.ice ? 1.6 : 7) * dt;
      yr = clamp(yr - cur, -lim, lim) * 430 * share;
      b.applyTorqueImpulse({ x: this.up.x * yr, y: this.up.y * yr, z: this.up.z * yr }, true);
      this.steer = lerp(this.steer, d.steer, 0.12);
    }
    // Rope: the front ring cannot leave the circle around the anchor.
    this.ropeTight = 0;
    if (this.rope) {
      const r = this.at(RING.x, RING.y, RING.z), dx = r.x - this.rope.x, dy = r.y - this.rope.y, dz = r.z - this.rope.z;
      const L = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (L > this.rope.len - 0.4) this.ropeTight = 1;
      if (L > this.rope.len) {
        const ux = dx / L, uy = dy / L, uz = dz / L, v = b.linvel();
        const out = v.x * ux + v.y * uy + v.z * uz;
        const J = MASS * (Math.max(0, out) + Math.min(1.2, (L - this.rope.len) * 3) * 0.5 + 0.12);
        b.applyImpulse({ x: -ux * J, y: -uy * J, z: -uz * J }, true);
      }
    }
    const v = b.linvel();
    this.px = v.x; this.py = v.y - GRAV * dt; this.pz = v.z;
  }
  private px = 0; private py = 0; private pz = 0;

  /** Read the result of the physics step and look for hits. */
  after(dt: number) {
    this.read();
    this.impact = 0;
    this.cool = Math.max(0, this.cool - dt);
    if (this.frozen) return;
    this.ax += this.vx - this.px; this.ay += this.vy - this.py; this.az += this.vz - this.pz;
    const m = Math.sqrt(this.ax ** 2 + this.ay ** 2 + this.az ** 2);
    if (m > this.peak) this.peak = m;
    else if (this.peak > 0.8 && m < this.peak * 0.85) {
      if (this.cool <= 0) { this.impact = this.peak; this.cool = 0.12; }
      this.peak = 0; this.ax = this.ay = this.az = 0;
    }
    const k = Math.exp(-dt / 0.07);
    this.ax *= k; this.ay *= k; this.az *= k;
    if (this.peak < 0.8) this.peak = Math.max(0, this.peak - dt * 4);
  }
}
void hypot; void wrapAngle;

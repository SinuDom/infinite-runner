/** Rapier world with the static mountain. Used by the host for everything and by guests for their own steps. */
import RAPIER from '@dimforge/rapier3d-compat';
import { GRID } from '../world/layout.ts';
import type { Terrain } from '../world/terrain.ts';
import type { Props } from '../world/props.ts';

export const G_STATIC = 1, G_CART = 2, G_PLAYER = 4;
export const groups = (member: number, filter: number) => ((member << 16) | filter) >>> 0;

let ready: Promise<void> | null = null;
export const initPhysics = () => (ready ??= RAPIER.init());

export interface Hit { t: number; x: number; y: number; z: number; nx: number; ny: number; nz: number; tag: string }

export class Phys {
  world: RAPIER.World;
  tags = new Map<number, string>();
  terrainHandle = -1;
  gate: RAPIER.Collider[] = [];
  private ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });

  constructor(public terrain: Terrain, public props: Props) {
    const w = (this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 }));
    w.timestep = 1 / 60;
    const { nx, nz } = GRID;
    const col = new Float32Array(nx * nz);
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) col[i * nz + j] = terrain.h[j * nx + i];
    const g = groups(G_STATIC, G_CART | G_PLAYER);
    const hf = w.createCollider(
      RAPIER.ColliderDesc.heightfield(nz - 1, nx - 1, col, { x: nx - 1, y: 1, z: nz - 1 })
        .setTranslation(GRID.x0 + (nx - 1) / 2, 0, GRID.z0 + (nz - 1) / 2).setFriction(0.8).setCollisionGroups(g),
    );
    this.terrainHandle = hf.handle;
    for (const c of props.colliders) {
      const d = c.shape === 'box' ? RAPIER.ColliderDesc.cuboid(c.hx, c.hy, c.hz)
        : c.shape === 'cyl' ? RAPIER.ColliderDesc.cylinder(c.hh, c.r) : RAPIER.ColliderDesc.ball(c.r);
      d.setTranslation(c.x, c.y, c.z).setRotation(quatYPR(c.yaw, c.pitch ?? 0, c.roll ?? 0)).setFriction(0.6).setCollisionGroups(g);
      const col2 = w.createCollider(d);
      if (c.tag) this.tags.set(col2.handle, c.tag);
    }
    for (const sx of [-1.25, 1.25]) {
      this.gate.push(w.createCollider(RAPIER.ColliderDesc.cuboid(1.25, 0.8, 0.1).setTranslation(sx, 0.9, -30).setCollisionGroups(g)));
    }
    w.step();
  }

  setGate(open: boolean) {
    if (open && this.gate.length) { this.gate.forEach((c) => this.world.removeCollider(c, false)); this.gate = []; }
  }

  private extra = new Map<string, RAPIER.Collider>();
  /** A wall that comes and goes. cartOnly: porters walk through. */
  wall(id: string, b: { x: number; y: number; z: number; yaw: number; hx: number; hy: number; hz: number } | null, cartOnly = false) {
    const old = this.extra.get(id); if (old) { this.world.removeCollider(old, false); this.extra.delete(id); this.tags.delete(old.handle); } if (!b) return;
    const c = this.world.createCollider(RAPIER.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z).setRotation(quatYPR(b.yaw)).setFriction(0.4).setCollisionGroups(cartOnly ? groups(8, G_CART) : groups(G_STATIC, G_CART | G_PLAYER))); this.extra.set(id, c); this.tags.set(c.handle, 'soft');
  }

  cast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, mask = G_STATIC, not?: RAPIER.Collider): Hit | null {
    const r = this.ray;
    r.origin.x = ox; r.origin.y = oy; r.origin.z = oz; r.dir.x = dx; r.dir.y = dy; r.dir.z = dz;
    const h = this.world.castRayAndGetNormal(r, max, true, undefined, groups(0xffff, mask), not);
    if (!h) return null;
    const t = (h as any).timeOfImpact ?? (h as any).toi;
    return { t, x: ox + dx * t, y: oy + dy * t, z: oz + dz * t, nx: h.normal.x, ny: h.normal.y, nz: h.normal.z, tag: this.tags.get(h.collider.handle) ?? '' };
  }
  /** Ground height below a point, looking at terrain, decks and props. */
  floor(x: number, y: number, z: number, down = 60): number {
    const h = this.cast(x, y, z, 0, -1, 0, down);
    // A ray exactly on a cell border can slip through the height field, so ask the terrain as well.
    const g = this.terrain.height(x, z);
    const t = g <= y + 0.02 && g >= y - down ? g : -999;
    return Math.max(h ? h.y : -999, t);
  }
}

/** Yaw, then pitch, then roll. */
export function quatYPR(yaw: number, pitch = 0, roll = 0) {
  const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2), cx = Math.cos(pitch / 2), sx = Math.sin(pitch / 2), cz = Math.cos(roll / 2), sz = Math.sin(roll / 2);
  return {
    x: cy * sx * cz + sy * cx * sz, y: sy * cx * cz - cy * sx * sz,
    z: cy * cx * sz - sy * sx * cz, w: cy * cx * cz + sy * sx * sz,
  };
}
export function rotate(q: { x: number; y: number; z: number; w: number }, x: number, y: number, z: number) {
  const tx = 2 * (q.y * z - q.z * y), ty = 2 * (q.z * x - q.x * z), tz = 2 * (q.x * y - q.y * x);
  return { x: x + q.w * tx + (q.y * tz - q.z * ty), y: y + q.w * ty + (q.z * tx - q.x * tz), z: z + q.w * tz + (q.x * ty - q.y * tx) };
}
export { RAPIER };

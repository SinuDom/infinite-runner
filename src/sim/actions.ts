/** What a player can do right now. Shared, so the prompt on screen always matches what the host will do. */
import { dist2d, hypot, type V3 } from '../core/math.ts';
import type { Props } from '../world/props.ts';
import { LIFTS, TOWER } from '../world/layout.ts';
import { HAND, PLACES, spot } from '../world/places.ts';
import { HANDLES, HOOKS, RING } from './cart.ts';
import { CORNERS, HOIST, placeAt, rigAt, rigPoint } from './carry.ts';
import { fingerUp } from './giant.ts';
import { nearestRoute, ROUTE } from '../world/route.ts';
import { rotate } from './phys.ts';
import { PS, Tool, TOOL_NAMES, type CartDyn, type PlayerDyn, type World } from './types.ts';

export interface Action { id: string; key: 'E' | 'F' | 'LMB' | 'SPACE'; verb: string; x: number; y: number; z: number; i?: number; hold?: boolean }

export const cartPoint = (c: CartDyn, x: number, y: number, z: number): V3 => {
  const o = rotate({ x: c.qx, y: c.qy, z: c.qz, w: c.qw }, x, y, z);
  return { x: c.x + o.x, y: c.y + o.y, z: c.z + o.z };
};
export const cartLocal = (c: CartDyn, p: V3): V3 => rotate({ x: -c.qx, y: -c.qy, z: -c.qz, w: c.qw }, p.x - c.x, p.y - c.y, p.z - c.z);

export const ladderOf = (i: number) => ({ x: LIFTS[i].e + 4.1, z: -(LIFTS[i].n + 2.6), y0: LIFTS[i].bottom, y1: LIFTS[i].top, tx: LIFTS[i].e + 4.1, tz: -(LIFTS[i].n + 5.2) });
export const lineOf = (frame: number, slot: number) => {
  if (frame === 3) return { x: TOWER.e - 6.2 - slot * 1.0, y: TOWER.h, z: -TOWER.n + 1.5 + (slot % 2) * 1.1, yaw: -Math.PI / 2 };
  const L = LIFTS[frame - 1];
  return { x: L.e - 3.7 - (slot % 2) * 1.1, y: L.bottom, z: -(L.n - 0.6 - slot * 0.95), yaw: 0 };
};
export const bellRopeSpot = (i: number) => ({ x: TOWER.e - 1.2 + (i % 2) * 2.4, y: TOWER.h, z: -TOWER.n - 1.1 + (i >> 1) * 2.2 });

const near = (p: V3, q: V3, r: number, dy = 2.2) => dist2d(p, q) < r && Math.abs(p.y - q.y) < dy;

export const heldTool = (w: World, id: number) => w.S.tools.findIndex((t) => t.st === 'held' && t.p === id);
export const teamSize = (w: World) => Math.max(1, w.S.players.filter((p) => p.on).length);
export const ropeLength = (w: World) => (w.S.up & 4 ? 22 : 14);

/** Best grip nearby, or null. */
export function findHandle(w: World, me: PlayerDyn): Action | null {
  if (w.S.phase === 'lobby' || w.S.tipped || w.S.lift.line || w.S.end.step > 0 || w.S.returning > 0) return null;
  if (w.S.carry.step) {
    if (w.S.carry.step !== 1 || w.S.carry.fall || w.time - w.S.carry.t < HOIST) return null; let a: Action = null, near = 1.9;
    for (let i = 0; i < 4; i++) { if (w.players.some((p) => p.id !== me.id && p.st === PS.Carry && p.handle === i && w.S.players[p.id]?.on)) continue; const q = rigPoint(w.rig, CORNERS[i].x, CORNERS[i].z), d = dist2d(me, q); if (d < near && Math.abs(q.y - me.y) < 1.8) { near = d; a = { id: 'corner', key: 'E', verb: 'Take a corner', x: q.x, y: q.y + 1.1, z: q.z, i }; } }
    return a;
  }
  let best: Action = null, bd = 1.75;
  for (let i = 0; i < 4; i++) {
    if (w.players.some((p) => p.id !== me.id && p.st === PS.Grip && p.handle === i && w.S.players[p.id]?.on)) continue;
    const h = HANDLES[i], q = cartPoint(w.cart, h.x, 0.1, h.z);
    const d = dist2d(me, q);
    if (d < bd && Math.abs(q.y - me.y) < 1.4) {
      bd = d;
      const b = cartPoint(w.cart, h.x, 1.05, h.bar);
      best = { id: 'grip', key: 'E', verb: 'Grip', ...b, i };
    }
  }
  return best;
}

export function findAction(w: World, me: PlayerDyn, P: Props): Action | null {
  const S = w.S, c = w.cart;
  const held = heldTool(w, me.id);
  const F = (id: string, verb: string, q: V3, i = 0, hold = false): Action => ({ id, key: 'F', verb, x: q.x, y: q.y, z: q.z, i, hold });
  const list: { a: Action; d: number }[] = [];
  const add = (a: Action, r: number, bias = 0, dy = 2.4) => {
    const d = dist2d(me, a);
    if (d < r && Math.abs(me.y + 0.9 - a.y) < dy) list.push({ a, d: d + bias });
  };
  const free = me.st === PS.Walk && S.phase !== 'lobby';
  if (me.st === PS.Grip) {
    if (held === Tool.Wedge && !S.wedge) return { id: 'wedge', key: 'LMB', verb: 'Kick wedge under', ...cartPoint(c, 0, 0.4, 1.2) };
    if (S.wedge && me.handle >= 2) return F('unwedge', 'Pull wedge out', cartPoint(c, 0.86, 0.3, 1.6));
    return null;
  }
  if (me.st === PS.Carry) { const p = PLACES[S.carry.i]; return p && w.rig.s >= p.s1 - 0.6 && w.rig.cs >= p.s1 - 5 ? F('load', 'Load the bell', { x: rigAt(w.rig).x, y: rigAt(w.rig).y + 2.2, z: rigAt(w.rig).z }, 0, true) : null; }
  if (me.st === PS.BellRope) return { id: 'ring', key: 'F', verb: 'Pull together', x: me.x, y: me.y + 2, z: me.z };
  if (me.st === PS.Ride) return F('hopoff', 'Hop off', { x: me.x, y: me.y + 1.6, z: me.z });
  if (me.st === PS.Sit) return F('stand', 'Stand up', { x: me.x, y: me.y + 1.2, z: me.z });
  if (!free) return null;

  // The bell on its poles, and the stone hand.
  if (S.phase === 'run' && !S.tipped) {
    if (S.carry.step === 1) { const p = PLACES[S.carry.i], q = rigAt(w.rig); if (w.rig.s >= p.s1 - 0.6 && w.rig.cs >= p.s1 - 5 && w.rig.h < 0.3) add(F('load', 'Load the bell', { x: q.x, y: q.y + 1.2, z: q.z }, 0, true), 3.4, -8); }
    else if (!S.carry.step && !S.lift.line && S.returning <= 0) { const s = ROUTE[nearestRoute(c.x, c.y, c.z)].s, i = placeAt(S, s); if (i >= 0 && PLACES[i].s0 - s < 5.5 && c.speed < 0.5) add(F('unload', 'Lift the bell off', cartPoint(c, 0, 1.4, 0), i, true), 3.3, -8, 3); }
    if (!S.giant.done && !S.giant.open) HAND.lat.forEach((l, i) => { if (fingerUp(S, i, w.time)) return; const q = spot(HAND.s, l); add(F('tickle', 'Tickle the finger', { x: q.x, y: q.y + 1.5, z: q.z }, i, true), 2.1, -3, 3); });
  }
  if (S.carry.step) return list.length ? list.sort((a, b) => a.d - b.d)[0].a : null;

  // Teammates hanging from an edge.
  for (const o of w.players) if (o.id !== me.id && o.st === PS.Hang && S.players[o.id]?.on) {
    if (held === Tool.Rope && dist2d(me, o) < ropeLength(w)) add({ id: 'rescue', key: 'LMB', verb: 'Throw rope', x: o.x, y: Math.max(o.y, me.y) + 1, z: o.z, i: o.id }, ropeLength(w), -30, 14);
    add(F('help', 'Pull up', { x: o.x, y: o.y + 1.6, z: o.z }, o.id), 2.6, -20, 3);
  }
  if (S.tipped) { const m = cartPoint(c, 0, 0.8, 0); add(F('right', 'Lift together', m, 0, true), 2.9, -10); }

  // Ending.
  if (S.phase === 'ending' || S.end.step > 0) {
    const e = S.end;
    if (e.step === 1) {
      if (held === Tool.Pulley) add(F('mount', 'Mount pulley', { x: TOWER.e, y: TOWER.h + 1.4, z: -TOWER.n + 2.9 }, 3), 4.5, -5);
    } else if (e.step === 2) { const l = lineOf(3, 0); add(F('line', 'Pull line', { x: l.x, y: l.y + 1.3, z: l.z }, 3, true), 3.4, -5); }
    else if (e.step === 3) add(F('bellrope', 'Take the rope', { x: TOWER.e, y: TOWER.h + 1.5, z: -TOWER.n }), 3.4, -5);
  }

  // Lifts.
  for (let i = 0; i < 2; i++) {
    const L = LIFTS[i], lift = S.lift;
    if (lift.frame === 0 && held === Tool.Pulley) add(F('mount', 'Mount pulley', { x: L.e + 2.6, y: L.bottom + 1.4, z: -L.n + 1.9 }, i + 1), 2.4, -4);
    if (lift.frame === i + 1) {
      if (!lift.line) {
        if (hypot(c.x - L.e, c.z + L.n) < 1.9 && Math.abs(c.y - L.bottom) < 1 && Math.hypot(c.vx, c.vz) < 0.8) add(F('clip', 'Clip line to cart', cartPoint(c, 0, 1.4, 0), i + 1), 3.4, -4, 3);
        add(F('unmount', 'Take pulley', { x: L.e + 2.6, y: L.bottom + 1.4, z: -L.n + 1.9 }, i + 1), 1.8, 1);
      } else if (lift.ph === 'up' || lift.ph === 'hold') {
        const l = lineOf(i + 1, 0);
        if (lift.ph === 'up') add(F('line', 'Pull line', { x: l.x, y: l.y + 1.3, z: l.z }, i + 1, true), 3, -4);
        if (lift.ph === 'hold') add(F('pullin', 'Pull cart in', { x: L.e, y: L.top + 1.2, z: -(L.n + 1.6) }, i + 1, true), 5.2, -4);
      }
    }
    const ld = ladderOf(i);
    if (me.y < ld.y0 + 2) add(F('ladder', 'Climb', { x: ld.x, y: ld.y0 + 1.2, z: ld.z + 0.5 }, i), 1.9, 0.4);
    else if (Math.abs(me.y - ld.y1) < 1.5) add(F('ladderdown', 'Climb down', { x: ld.tx, y: ld.y1 + 0.8, z: ld.tz }, i), 1.5, 0.8);
  }

  // A loose wheel, and the seat beside the bell.
  if (S.wheel && !S.tipped) add(F('fixwheel', 'Fix the wheel', cartPoint(c, S.wheel.i % 2 ? 1.05 : -1.05, 0.5, S.wheel.i < 2 ? -1.08 : 1.08), 0, true), 1.9, -6);
  if (S.phase === 'run' && !S.tipped && !S.lift.line && c.speed < 3.4 && !w.players.some((p) => p.st === PS.Ride && S.players[p.id]?.on)) for (const x of [-1.05, 1.05]) add(F('ride', S.clapper ? 'Climb on, hold the clapper' : 'Climb onto the cart', cartPoint(c, x, 1.1, -0.1)), 1.5, S.clapper ? -3 : 0.75);

  // Wedge.
  if (held === Tool.Wedge && !S.wedge && !S.tipped) {
    // On flat ground other things on the cart come first.
    const tilt = Math.abs(cartPoint(c, 0, 0, -1).y - c.y);
    for (const [x, z] of [[-1, -1.08], [1, -1.08], [-1, 1.08], [1, 1.08]]) add(F('wedge', 'Place wedge', cartPoint(c, x, 0.35, z)), 1.7, tilt > 0.06 ? -1 : 1);
  }
  if (S.wedge) for (const [x, z] of [[-1, 1.3], [1, 1.3]]) add(F('unwedge', 'Take wedge', cartPoint(c, x, 0.3, z)), 1.6, 0.3);

  // Rope.
  const rope = S.tools[Tool.Rope];
  if (held === Tool.Rope) {
    if (!S.rope.cart) add(F('clipcart', 'Clip rope', cartPoint(c, RING.x, RING.y, RING.z)), 1.9, -1);
    for (const a of P.anchors) if (S.rope.anchor < 0) add(F('tie', 'Tie rope', { x: a.x, y: a.y + 0.9, z: a.z }, a.id), 1.8, -1);
  } else if (rope.st === 'used') {
    if (S.rope.anchor >= 0) { const a = P.anchors[S.rope.anchor]; add(F('untie', 'Untie rope', { x: a.x, y: a.y + 0.9, z: a.z }), 1.8); }
    add(F('untie', 'Unclip rope', cartPoint(c, RING.x, RING.y, RING.z)), 1.5, 0.4);
  }

  // Tools on their hooks or on the ground.
  S.tools.forEach((t, i) => {
    if (i === held) return;
    if (t.st === 'hook') { const h = HOOKS[i]; add(F('take', held >= 0 ? `Swap for ${TOOL_NAMES[i].toLowerCase()}` : `Take ${TOOL_NAMES[i].toLowerCase()}`, cartPoint(c, h.x, h.y, h.z), i), 1.45, held >= 0 ? 0.9 : 0.1); }
    else if (t.st === 'ground') add(F('take', `Pick up ${TOOL_NAMES[i].toLowerCase()}`, { x: t.x, y: t.y + 0.5, z: t.z }, i), 1.6);
  });

  // Camps.
  P.camps.forEach((k, i) => {
    if (!(S.campMask & (1 << i))) return;
    add(F('bench', 'Open workbench', { x: k.bx, y: k.by + 1, z: k.bz }, i), 2, 0);
    add(F('sit', 'Sit by the fire', { x: k.fx, y: k.fy + 0.8, z: k.fz }, i), 3.2, 1.2);
  });
  if (!list.length) return null;
  list.sort((a, b) => a.d - b.d);
  return list[0].a;
}
void near;

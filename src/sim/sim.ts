/** The host's game: all rules, sixty times a second. It knows nothing about drawing or the network. */
import { clamp, clamp01, dist2d, dist3d, hypot, lerp, lerpAngle, rng, wrapAngle } from '../core/math.ts';
import { CAMPS, LAKE, LIFTS, TOWER } from '../world/layout.ts';
import { waterLevel, type Props } from '../world/props.ts';
import { nearestRoute, ROUTE, routeS, sampleAt } from '../world/route.ts';
import { HAND, spot } from '../world/places.ts';
import type { Terrain } from '../world/terrain.ts';
import { bellRopeSpot, cartLocal, cartPoint, findAction, findHandle, heldTool, ladderOf, lineOf, ropeLength, teamSize } from './actions.ts';
import { Cart, HANDLES, HOOKS, RING } from './cart.ts';
import { Mover, newMob, type Mob } from './mover.ts';
import { Phys, quatYPR } from './phys.ts';
import { Carrying, CORNERS, newCarry, PLACES_OF, rigAt } from './carry.ts';
import { GiantMind, newGiant } from './giant.ts';
import { GALE, galeAt, LEVELS, SEAT, Trouble } from './trouble.ts';
import {
  B, GESTURES, newStats, PS, SHOUTS, TICK, Tool, Up, UPGRADES, WS,
  type Cmd, type GameEvent, type Input, type PlayerDyn, type Shared, type ToolState, type Wolf, type World,
} from './types.ts';

export interface SaveData { v: 1; camp: number; time: number; up: number; scraps: number; wallet: number; bell: number; best: number; falls: number; level?: number; forge?: number; mood?: number; hand?: boolean; carried?: number }

/** Newtons per player by team size. */
export const FORCE = [0, 1800, 900, 650, 520];
const S_ = {
  gate: routeS(0, 0, 30), snow: routeS(-40, 91, 555), trav2: routeS(45, 106, 600), lake0: routeS(57, 106, 614), steps: routeS(0, 114, 725),
  shelf: routeS(60, 52, 395), lift2: routeS(88, 62, 418), court: routeS(0, 152, 860), flight2a: routeS(0, 126, 772), flight2b: routeS(0, 140, 810),
  bridge1: routeS(10, 3, 95), cave: routeS(65, 80, 455), hall: routeS(35, 74, 470), exit: routeS(-45, 90, 540),
};
export const SPOTS = S_;
/** Downhill direction of the avalanche slope, x and z. */
export const AVAL = { dx: 0.468, dz: 0.884, ox: 2, oz: -578, speed: 17, warn: 4 };

interface P extends PlayerDyn {
  mob: Mob; input: Input; rest: number; runlock: boolean;
  act: { id: string; t: number; i: number } | null;
  shoutCd: number; shoveCd: number; sup: number; pushV: { x: number; z: number; t: number };
  edge: { x: number; y: number; z: number; yaw: number; quick?: boolean } | null;
  tumbleT: number; hit: number; screamed: boolean; ringT: number; pz: number; mover: Mover; dragBy: number; away: number; topY: number; astray: number;
  claim: { x: number; y: number; z: number; age: number } | null; deaf: number; pingT: number;
}

/** The two windy places. Every 12 seconds: 7 to 9 warning, 9 to 12 wind. */
export function gustAt(time: number, x: number, y: number, z: number) {
  const g = time % 12;
  if (g < 9) return { x: 0, z: 0 };
  const k = clamp01((g - 9) * 3) * clamp01((12 - g) * 3);
  const n = -z;
  if (n > 390 && n < 404 && x > 44 && x < 78 && y > 47) return { x: 0.25 * k, z: 0.97 * k };
  if (n > 773 && n < 809 && y > 125) return { x: 0.85 * k, z: 0 };
  return { x: 0, z: 0 };
}
/** Everything that blows at one porter. Guests use the same numbers for their own walking. */
export function windOn(S: Shared, time: number, p: { x: number; y: number; z: number }, b: number, ri: number) {
  const w = gustAt(time, p.x, p.y, p.z), g = galeAt(S, time);
  if (g > 0) { const r = ROUTE[ri], k = g * (b & B.Brace ? 0.15 : 1.5); w.x -= r.tx * k; w.z -= r.tz * k; }
  return w;
}

export class Sim implements World {
  S: Shared;
  time = 0;
  noise = 0;
  righting = 0;
  cart: Cart & any;
  players: P[] = [];
  wolves: Wolf[] = [];
  phys: Phys;
  events: GameEvent[] = [];
  onSave: (d: SaveData) => void = () => {};
  practice = false;
  private R = rng((Math.random() * 1e9) | 0);
  private F1 = 0;                       // current newtons per player
  private hint = -1; private ri = 0;    // nearest route index
  trouble: Trouble; giant: GiantMind; carry: Carrying;
  boulders: { t: number; x: number; y: number; z: number; done: boolean }[] = [];
  private react = -99; private wolfEnd = 0; private snowPush = 0;
  private warned = false;
  parked = true;
  private stuckT = 0; private lx = 0; private lz = 0;
  private lostT = 0; private tipT = 0; private rightT = -1; private rightFrom: any = null;
  private campT = 0; private healed = -1; private lastSafeY = 0; private gust = -1;
  private noGrip = 0; private taught = new Set<string>(); private rollWarn = 0;
  private ringTimes: number[] = [-9, -9, -9, -9];
  private breakT = 0; private syncT = 0; private wake = 0;
  private bellGone = 0;

  constructor(public terrain: Terrain, public props: Props, practice = false) {
    this.phys = new Phys(terrain, props);
    this.cart = new Cart(this.phys);
    this.practice = practice; this.trouble = new Trouble(this); this.giant = new GiantMind(this); this.carry = new Carrying(this);
    this.S = {
      phase: 'lobby', players: [0, 1, 2, 3].map((id) => ({ id, name: '', porter: id, on: false, ready: false })), time: 0, best: 0, gate: 0, bell: 100,
      tools: [0, 1, 2, 3].map(() => ({ st: 'hook', p: -1, x: 0, y: 0, z: 0, t: 0 }) as ToolState), rope: { cart: false, anchor: -1 }, wedge: false, tipped: false, runaway: false,
      lift: { frame: 0, line: false, y: 0, ph: 'idle', t: 0 }, ws: 0, wsMask: [0, 0], camp: -1, campMask: 0, inCamp: -1, scraps: 0, wallet: 0, open: 0, up: 0,
      aval: null, ice: { t: 0, broken: false }, end: { step: 0, t: 0, gripped: 0, swing: 0 }, stats: [0, 1, 2, 3].map(newStats), falls: 0, returning: 0, stuck: false, teach: [], code: '',
      level: 1, storm: -999, forge: 1, lost: false, beat: { t: 0, combo: 0 }, wheel: null, thief: null, rolls: [], gale: 0, clapper: 0, giant: newGiant(), carry: newCarry(),
    };
    for (let i = 0; i < 4; i++) this.players.push(this.makePlayer(i));
    this.cart.place(0, 0, 0, 0);
    this.syncCart();
  }

  private makePlayer(id: number): P {
    const a = [2.6, -2.6, 2.6, -2.6][id], z = [-1.6, -1.6, 2.2, 2.2][id];
    const y = this.terrain.height(a, z);
    const mob = newMob(a, y, z);
    mob.yaw = Math.atan2(a, z);
    return {
      id, x: a, y, z, yaw: mob.yaw, vx: 0, vy: 0, vz: 0, st: PS.Walk, t: 0, handle: -1, stam: 100, ground: true, mx: 0, my: 0, b: 0,
      mob, input: { mx: 0, my: 0, yaw: 0, b: 0 }, rest: 0, runlock: false, act: null, shoutCd: 0, shoveCd: 0, sup: 0, pushV: { x: 0, z: 0, t: 0 }, edge: null,
      tumbleT: 0, hit: 0, screamed: false, ringT: -9, pz: 0, mover: new Mover(this.phys), dragBy: -1, away: 0, topY: 0, astray: 0, claim: null, deaf: 0, pingT: -9,
    };
  }

  emit(k: string, e: Partial<GameEvent> = {}) { this.events.push({ k, ...e }); }
  /** p: only this player gets to read it. */
  teach(id: string, line: string, p = -1) {
    const k = p < 0 ? id : id + p; if (this.taught.has(k)) return;
    this.taught.add(k);
    this.emit('teach', { s: line, a: id, ...(p < 0 ? {} : { p }) });
  }

  // ---------------------------------------------------------------- roster
  join(name: string, porter: number, id = -1): number {
    if (id < 0) id = this.S.players.findIndex((p) => !p.on);
    if (id < 0) return -1;
    if (this.S.players.some((p) => p.on && p.porter === porter)) porter = [0, 1, 2, 3].find((k) => !this.S.players.some((p) => p.on && p.porter === k));
    Object.assign(this.S.players[id], { name, porter, on: true, ready: false });
    if (this.S.phase !== 'lobby') this.toCart(this.players[id]);
    else {
      const p = this.makePlayer(id);
      p.mover.free(); p.mover = this.players[id].mover;
      this.players[id] = p;
    }
    this.emit('join', { p: id });
    return id;
  }
  leave(id: number) {
    const p = this.players[id];
    if (!this.S.players[id].on) return;
    this.release(p, false); this.letGo(p);
    this.dropTool(p, true);
    this.S.players[id].on = false; this.S.players[id].ready = false;
    p.st = PS.Walk; p.t = 0;
    p.input = { mx: 0, my: 0, yaw: 0, b: 0 };
    this.emit('left', { p: id });
  }
  start(save?: SaveData) {
    this.S.phase = 'run'; if (save) this.S.level = save.level ?? 1; this.S.forge = save?.forge ?? LEVELS[this.S.level].forge; this.trouble.reset(save ? this.props.camps[save.camp].s : 0);
    this.F1 = FORCE[teamSize(this)];
    if (save) {
      const S = this.S;
      Object.assign(S, { time: save.time, up: save.up, scraps: save.scraps, wallet: save.wallet, bell: save.bell, best: save.best, falls: save.falls, camp: save.camp });
      for (let i = 0; i <= save.camp; i++) S.campMask |= 1 << i;
      S.gate = 1; this.phys.setGate(true);
      const c = this.props.camps[save.camp], s = sampleAt(c.s);
      for (const w of this.props.waystones) if (w.s < c.s) { S.wsMask[w.id >> 5] |= 1 << (w.id & 31); S.ws = Math.max(S.ws, w.id); }
      this.cart.place(s.x, s.y, s.z, Math.atan2(-s.tx, -s.tz));
      this.parked = true; this.healed = save.camp; S.inCamp = save.camp;
      this.players.forEach((p) => this.toCart(p));
      S.giant = { ...newGiant(), mood: save.mood ?? 0, done: save.hand ?? c.s > 398 }; S.carry = { ...newCarry(), done: save.carried ?? PLACES_OF(c.s) };
      for (const k of ['push', 'noise', 'wedge', 'steer']) this.taught.add(k);
    }
    this.syncCart();
    this.emit('start');
  }
  saveData(): SaveData {
    const S = this.S;
    return { v: 1, camp: S.camp, time: S.time, up: S.up, scraps: S.scraps, wallet: S.wallet, bell: S.bell, best: S.best, falls: S.falls, level: S.level, forge: S.forge, mood: S.giant.mood, hand: S.giant.done, carried: S.carry.done };
  }
  dispose() { this.phys.world.free(); }
  get on() { return this.players.filter((p) => this.S.players[p.id].on); }
  /** Route metre of the cart itself. */
  get routeS() { return ROUTE[this.ri].s; }
  /** Route metre of the bell: on the cart, or on its poles. */
  get cartS() { return this.S.carry.step === 1 ? this.rig.s : ROUTE[this.ri].s; }
  get rig() { return this.carry.rig; }
  rand() { return this.R(); }
  resetHint() { this.hint = -1; this.stuckT = 0; }
  hookTool(i: number) { this.hook(i); }
  get routeIndex() { return this.ri; }

  // ---------------------------------------------------------------- orders
  command(id: number, c: Cmd) {
    const p = this.players[id], S = this.S;
    if (!p || !S.players[id].on) return;
    switch (c.t) {
      case 'ready': S.players[id].ready = c.v === true; break;
      case 'grip': {
        if (p.st === PS.Grip) { this.release(p, true); break; }
        if (p.st === PS.Carry) { this.carry.lost(p.id); this.letGo(p); this.emit('letgo', { p: id }); break; }
        if (p.st !== PS.Walk) break;
        const a = findHandle(this, p);
        if (!a) break;
        if (S.runaway || this.cart.speed > 4) { this.emit('deny', { p: id, s: 'Too fast to grab!' }); break; }
        if (a.id === 'corner') { const h = heldTool(this, id); if (h >= 0) { if (h === Tool.Rope) S.rope = { cart: false, anchor: -1 }; this.hook(h); } p.st = PS.Carry; p.t = 0; p.handle = a.i; p.act = null; this.emit('grip', { p: id, i: a.i }); this.teach('carry', 'Walk in step. Hold the right mouse button to steady the bell.'); break; }
        p.st = PS.Grip; p.t = 0; p.handle = a.i; p.act = null; this.parked = false;
        if (!S.gate && S.phase === 'run') this.gateGrip(p);
        this.emit('grip', { p: id, i: a.i });
        this.teach('steer', a.i < 2 ? 'Front handles steer best. Turn with A and D.' : 'Everybody push the same way.');
        break;
      }
      case 'interact': this.interact(p); break;
      case 'use': this.use(p); break;
      case 'jump': if (p.st === PS.Hang && p.t > 0.25) { p.st = PS.PullUp; p.t = 0; } break;
      case 'heave': this.trouble.heave(id); break;
      case 'level': if (S.phase === 'lobby' && id === 0 && LEVELS[c.v]) S.level = c.v; break;
      case 'stow': {
        const h = heldTool(this, id);
        if (h >= 0) { if (h === Tool.Rope) S.rope = { cart: false, anchor: -1 }; this.hook(h); this.emit('stow', { p: id, i: h }); }
        break;
      }
      case 'shove': this.shove(p); break;
      case 'shout': {
        if (p.shoutCd > 0 || !Number.isInteger(c.i) || !(c.i >= 0 && c.i < SHOUTS.length)) break;
        p.shoutCd = 1;
        if (c.i < GESTURES) S.stats[id].shouts++;
        this.emit('shout', { p: id, i: c.i, x: p.x, y: p.y + 1.6, z: p.z });
        if (c.i !== 4 && c.i < GESTURES) {
          this.addNoise(10, p.x, p.y, p.z);
          const w = this.wolves.filter((q) => q.st < WS.Drag && dist2d(q, p) < 9).sort((a, b) => dist2d(a, p) - dist2d(b, p))[0];
          if (w) this.scare(w);
          this.trouble.scare(id, 7, false);
        } else if (c.i === 4 && this.time - this.hushT > 5) { this.hushT = this.time; const n = Math.min(this.noise, 14); this.noise -= n; if (n > 4) this.emit('hush', { p: id, v: n }); }
        break;
      }
      case 'ping': if (this.time - p.pingT < 0.4 || ![c.x, c.y, c.z].every((v) => Number.isFinite(v) && Math.abs(v) < 5000)) break; p.pingT = this.time; this.emit('ping', { p: id, x: c.x, y: c.y, z: c.z }); break;
      case 'buy': {
        if (!Number.isInteger(c.i)) break;
        const u = UPGRADES[c.i];
        const nearBench = this.props.camps.some((k, i) => (S.campMask >> i) & 1 && hypot(p.x - k.bx, p.z - k.bz) < 4.5);
        if (!u || S.up & (1 << c.i) || S.wallet < u.price || !nearBench) break;
        S.wallet -= u.price; S.up |= 1 << c.i;
        this.emit('buy', { p: id, i: c.i });
        this.onSave(this.saveData());
        break;
      }
      case 'return': if (S.phase === 'run') { this.returnCart('asked'); } break;
    }
  }

  private gateGrip(p: P) {
    // The gate opens once as many handles as players have been held.
    this.wake |= 1 << p.id;
    const need = this.on.length;
    if (this.on.filter((q) => this.wake & (1 << q.id)).length >= need) {
      this.S.gate = 1; this.phys.setGate(true);
      this.emit('gate', { x: 0, y: 1, z: -30 });
    }
  }

  private hushT = -9;
  /** Hands off the handle, the bell frame or the seat, whatever it is. */
  letGo(p: P) { if (p.st === PS.Grip) this.release(p, false); else if (p.st === PS.Ride) this.hopOff(p); else if (p.st === PS.Carry) { p.st = PS.Walk; p.t = 0; p.act = null; const s = CORNERS[p.handle].x < 0 ? -1 : 1, x = p.x + Math.cos(p.yaw) * s * 0.35, z = p.z - Math.sin(p.yaw) * s * 0.35; p.handle = -1; this.setMob(p, x, p.y, z); } }
  private release(p: P, choice: boolean) {
    if (p.st !== PS.Grip) return;
    const h = HANDLES[p.handle];
    const side = h.x < 0 ? -1 : 1;
    p.st = PS.Walk; p.t = 0; p.handle = -1; p.act = null;
    this.setMob(p, p.x, p.y, p.z);
    p.mob.vx = this.cart.vx * 0.6 + this.cart.right.x * side * 0.6; p.mob.vz = this.cart.vz * 0.6 + this.cart.right.z * side * 0.6;
    if (choice) {
      if (Math.abs(this.cart.slope) > 6 && !this.S.wedge) this.S.stats[p.id].letgo++;
      this.emit('letgo', { p: p.id });
    }
  }
  private setMob(p: P, x: number, y: number, z: number) {
    const f = this.phys.floor(x, y + 1.2, z, 8);
    if (f > -900 && f > y - 1.2) y = Math.max(y, f);
    p.mob.x = x; p.mob.y = y + 0.02; p.mob.z = z; p.mob.vx = p.mob.vy = p.mob.vz = 0; p.mob.peak = y; p.mob.ground = true; p.mob.air = 0; p.mob.jumped = false; p.mob.yaw = p.yaw;
    p.x = x; p.y = y; p.z = z;
  }
  tumble(p: P, vx: number, vy: number, vz: number, secs = 1.6, scream = true) {
    if (p.st === PS.Lost || p.st === PS.BellRope) return;
    if (p.st === PS.Grip) { p.handle = -1; } if (p.st === PS.Carry) { this.carry.lost(p.id); p.handle = -1; }
    p.act = null;
    if (p.st !== PS.Tumble) { p.t = 0; this.setMob(p, p.x, p.y, p.z); }
    p.st = PS.Tumble; p.tumbleT = Math.min(3, secs); p.edge = null;
    p.mob.vx = vx; p.mob.vy = vy; p.mob.vz = vz; p.mob.ground = false; p.mob.peak = p.mob.y;
    this.S.stats[p.id].falls++; this.S.falls++;
    const h = heldTool(this, p.id);
    if (h >= 0) { this.drop(h, p.x, p.y, p.z); this.addNoise(3, p.x, p.y, p.z); this.emit('drop', { x: p.x, y: p.y, z: p.z }); }
    if (scream) { this.addNoise(5, p.x, p.y, p.z); this.emit('yelp', { p: p.id, x: p.x, y: p.y, z: p.z }); }
  }

  // ---------------------------------------------------------------- tools
  private hook(i: number) { Object.assign(this.S.tools[i], { st: 'hook', p: -1, t: 0 }); }
  private drop(i: number, x: number, y: number, z: number) {
    if (i === Tool.Rope) this.S.rope = { cart: false, anchor: -1 };
    const f = this.phys.floor(x, y + 1, z, 60);
    Object.assign(this.S.tools[i], { st: 'ground', p: -1, x, y: f > -900 ? f : y, z, t: 0 });
  }
  private dropTool(p: P, hook: boolean) {
    const h = heldTool(this, p.id);
    if (h < 0) return;
    if (h === Tool.Rope) this.S.rope = { cart: false, anchor: -1 };
    if (hook) this.hook(h); else this.drop(h, p.x, p.y, p.z);
  }
  private give(p: P, i: number) {
    const h = heldTool(this, p.id);
    if (h >= 0) { if (h === Tool.Rope) this.S.rope = { cart: false, anchor: -1 }; this.hook(h); }
    Object.assign(this.S.tools[i], { st: 'held', p: p.id, t: 0 });
    this.emit('take', { p: p.id, i, x: p.x, y: p.y + 1, z: p.z });
  }

  private interact(p: P) {
    const S = this.S;
    if (p.st === PS.Sit) { p.st = PS.Walk; p.t = 0; return; }
    if (p.st === PS.Ride) { this.hopOff(p); return; }
    const a = findAction(this, p, this.props);
    if (!a || a.key === 'LMB') return;
    switch (a.id) {
      case 'take': this.give(p, a.i); if (a.i === Tool.Wedge) this.teach('wedge', 'Press F beside a wheel to place the wedge.'); break;
      case 'wedge': p.act = { id: 'wedge', t: 0, i: 0 }; this.emit('kneel', { p: p.id }); break;
      case 'unwedge':
        S.wedge = false;
        if (heldTool(this, p.id) >= 0) this.hook(Tool.Wedge); else this.give(p, Tool.Wedge);
        this.emit('unwedge', { x: this.cart.x, y: this.cart.y, z: this.cart.z });
        break;
      case 'clipcart': S.rope = { ...S.rope, cart: true }; this.emit('clip', { x: a.x, y: a.y, z: a.z }); this.ropeDone(); break;
      case 'tie': S.rope = { ...S.rope, anchor: a.i }; this.emit('clip', { x: a.x, y: a.y, z: a.z }); if (!S.rope.cart) this.teach('tie', 'Now clip the other end to the front of the cart.'); this.ropeDone(); break;
      case 'untie': S.rope = { cart: false, anchor: -1 }; if (heldTool(this, p.id) < 0) this.give(p, Tool.Rope); else this.hook(Tool.Rope); this.emit('clip', { x: a.x, y: a.y, z: a.z }); break;
      case 'mount':
        S.lift = { frame: a.i, line: false, y: 0, ph: 'idle', t: 0 };
        Object.assign(S.tools[Tool.Pulley], { st: 'used', p: -1 });
        this.emit('mount', { x: a.x, y: a.y, z: a.z });
        if (a.i === 3) { S.end = { ...S.end, step: 2, t: 0 }; S.lift = { frame: 3, line: true, y: 0, ph: 'up', t: 0 }; }
        else this.teach('clip', 'Roll the cart under the frame, then clip the line to it.');
        break;
      case 'unmount': S.lift = { frame: 0, line: false, y: 0, ph: 'idle', t: 0 }; this.give(p, Tool.Pulley); break;
      case 'clip':
        S.lift = { frame: a.i, line: true, y: 0, ph: 'up', t: 0 };
        for (const q of this.on) this.release(q, false);
        if (S.wedge) { S.wedge = false; this.hook(Tool.Wedge); }
        if (S.rope.cart) { S.rope = { cart: false, anchor: -1 }; if (S.tools[Tool.Rope].st === 'used') this.hook(Tool.Rope); }
        this.emit('clip', { x: a.x, y: a.y, z: a.z });
        this.teach('line', 'Hold F at the pull line. Everybody who pulls makes it faster.');
        break;
      case 'line': {
        const used = this.on.filter((q) => q.st === PS.Line).map((q) => q.handle);
        p.st = PS.Line; p.t = 0; p.handle = [0, 1, 2, 3].find((k) => !used.includes(k)); p.edge = null;
        break;
      }
      case 'tickle': p.act = { id: 'tickle', t: 0, i: a.i }; this.emit('kneel', { p: p.id }); break;
      case 'unload': case 'load': if (p.st === PS.Carry) this.letGo(p); p.act = { id: a.id, t: 0, i: 0 }; break;
      case 'fixwheel': p.act = { id: 'fixwheel', t: 0, i: 0 }; this.emit('kneel', { p: p.id }); break;
      case 'ride': p.st = PS.Ride; p.t = 0; p.act = null; p.edge = null; this.emit('aboard', { p: p.id, x: p.x, y: p.y, z: p.z }); this.teach('ride', 'Riding keeps the bell quiet and safe. The others push harder.'); break;
      case 'pullin': p.act = { id: 'pullin', t: 0, i: a.i }; break;
      case 'right': p.act = { id: 'right', t: 0, i: 0 }; break;
      case 'ladder': case 'ladderdown': {
        const l = ladderOf(a.i);
        p.st = PS.Ladder; p.t = 0; p.handle = a.i;
        p.x = l.x; p.z = l.z + 0.42; p.y = a.id === 'ladder' ? l.y0 + 0.2 : l.y1 - 1.2; p.yaw = 0;
        break;
      }
      case 'help': this.rescue(p, this.players[a.i]); break;
      case 'sit': { p.st = PS.Sit; p.t = 0; p.handle = a.i; const k = this.props.camps[a.i]; p.yaw = Math.atan2(p.x - k.fx, p.z - k.fz); this.emit('sit', { p: p.id }); break; }
      case 'bellrope': {
        const used = this.on.filter((q) => q.st === PS.BellRope).map((q) => q.handle);
        p.handle = [0, 1, 2, 3].find((k) => !used.includes(k)); p.st = PS.BellRope; p.t = 0;
        break;
      }
      case 'ring': this.ringTimes[p.id] = this.time; this.emit('ringpull', { p: p.id }); break;
    }
  }
  private hopOff(p: P) {
    for (const [x, z] of [[-1.9, -0.6], [1.9, -0.6], [0, 3.4], [0, -3.2]]) { const q = this.cart.at(x, 0, z), f = this.phys.floor(q.x, this.cart.y + 1.8, q.z, 4); if (f > -900 && Math.abs(f - this.cart.y) < 1.5) { p.st = PS.Walk; p.t = 0; this.setMob(p, q.x, f, q.z); return; } }
  }
  private ropeDone() {
    const r = this.S.rope;
    if (r.cart && r.anchor >= 0) { Object.assign(this.S.tools[Tool.Rope], { st: 'used', p: -1 }); this.emit('tied'); }
  }
  private use(p: P) {
    const h = heldTool(this, p.id);
    if (h === Tool.Wedge && !this.S.wedge && !p.act && !this.S.tipped) {
      const l = cartLocal(this.cartDyn(), p);
      if (p.st === PS.Grip || (p.st === PS.Walk && Math.abs(l.x) < 2.4 && Math.abs(l.z) < 2.8)) p.act = { id: 'wedge', t: 0, i: 0 };
    } else if (h === Tool.Rope && p.st === PS.Walk) {
      const mate = this.on.filter((q) => q.id !== p.id && q.st === PS.Hang && dist3d(q, p) < ropeLength(this)).sort((a, b) => dist3d(a, p) - dist3d(b, p))[0];
      if (mate) { this.emit('throw', { p: p.id, x: mate.x, y: mate.y, z: mate.z }); this.rescue(p, mate); }
    }
  }
  private rescue(p: P, o: P) {
    if (!o || o.st !== PS.Hang || !o.edge) return;
    this.setMob(o, o.edge.x, o.edge.y, o.edge.z);
    o.st = PS.GetUp; o.t = 0; o.edge = null; o.stam = Math.max(o.stam, 30);
    this.S.stats[p.id].rescues++;
    this.emit('rescue', { p: p.id, i: o.id, x: o.x, y: o.y, z: o.z });
  }
  private shove(p: P) {
    if (p.shoveCd > 0 || (p.st !== PS.Walk && p.st !== PS.Grip)) return;
    p.shoveCd = 2; this.S.stats[p.id].shoves++; this.trouble.scare(p.id, 3.2, true);
    this.emit('shove', { p: p.id, x: p.x, y: p.y + 1, z: p.z });
    const f = { x: -Math.sin(p.yaw), z: -Math.cos(p.yaw) };
    for (const o of this.on) {
      if (o.id === p.id || Math.abs(o.y - p.y) > 1.5) continue;
      const dx = o.x - p.x, dz = o.z - p.z, d = hypot(dx, dz);
      if (d > 2.0 || (d > 0.5 && (dx * f.x + dz * f.z) / d < 0.35)) continue;
      if (o.st === PS.Grip) this.release(o, false); if (o.st === PS.Carry) { this.carry.lost(o.id); this.letGo(o); }
      if (o.st === PS.Sit) o.st = PS.Walk;
      if (o.st !== PS.Walk) continue;
      o.pushV = { x: f.x * 6.6, z: f.z * 6.6, t: 0.3 }; o.deaf = 0.9;
      o.act = null;
      this.emit('shoved', { p: o.id, x: o.x, y: o.y + 1, z: o.z, a: [f.x * 6.6, f.z * 6.6], i: p.id });
    }
    for (const w of this.wolves) if (w.st < WS.Flee && dist2d(w, p) < 2.6) this.scare(w);
  }

  // ---------------------------------------------------------------- noise
  addNoise(n: number, x = this.cart.x, y = this.cart.y, z = this.cart.z) {
    if (this.S.phase !== 'run' || this.S.end.step > 0) return; if (this.giant.inEar()) n *= this.dull > this.time ? 0.35 : EAR_GAIN[this.S.level];
    this.noise = Math.min(100, this.noise + n);
    this.emit('noise', { v: n, x, y, z });
    this.teach('noise', 'The bell is loud. The mountain listens.');
  }
  /** Falling rocks drown out everything: what they do to the bell must not call for more of them. */
  dull = -9; private fallHits = 0;
  private zone() { return ROUTE[this.ri].zone; }

  private react100() {
    const c = this.cart, z = this.zone();
    this.noise = 30; this.warned = false;
    this.react = this.time;
    if (this.S.inCamp >= 0) { this.emit('react', { i: 0, x: c.x, y: c.y, z: c.z }); return; }
    if (z === 0) this.emit('react', { i: 0, x: c.x, y: c.y, z: c.z });
    else if (z === 1) this.spawnWolves();
    else if (z === 2 || z === 3) this.dropRocks(z);
    else if (z === 4) {
      if (this.cartS < S_.lake0 + 2 && this.cartS > S_.snow - 6) this.startAvalanche();
      else this.emit('react', { i: 4, x: c.x, y: c.y, z: c.z });
    } else this.emit('react', { i: 5, x: c.x, y: c.y, z: c.z });
  }
  spawnWolves() {
    if (this.wolves.length) return;
    const n = this.on.length + 1 + this.trouble.L.pack, c = this.cart;
    const spots = this.props.pines.filter((q) => { const d = dist2d(q, c); return d > 14 && d < 30 && Math.abs(q.y - c.y) < 8; });
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + this.R(), q = spots.length ? spots[(this.R() * spots.length) | 0] : { x: c.x + Math.cos(a) * 18, z: c.z + Math.sin(a) * 18 };
      const x = q.x + 1.4, z = q.z + 1.2;
      this.wolves.push({ x, y: this.terrain.height(x, z), z, yaw: 0, st: WS.Creep, t: -i * 0.8, target: -1, scares: 0, sp: 0 });
    }
    this.wolfEnd = this.time + 25;
    this.emit('react', { i: 1, x: c.x, y: c.y, z: c.z });
    this.teach('wolves', 'Hold the lantern, shove, or shout close by to scare a wolf.');
  }
  dropRocks(z: number, count = 6) {
    this.dull = Math.max(this.dull, this.time + 1.6 + count * 0.86 + 3); if (!this.boulders.length) this.fallHits = 0;
    const targets = [this.cart, ...this.on];
    const list = [];
    for (let i = 0; i < count; i++) {
      const q = targets[(this.R() * targets.length) | 0];
      const s = clamp(this.cartS + (this.R() - 0.4) * 9, 0, 1e9), m = sampleAt(s);
      const pick = i % 2 === 0;
      const x = pick ? q.x + (this.R() - 0.5) * 4.5 : m.x + (this.R() - 0.5) * 4, zz = pick ? q.z + (this.R() - 0.5) * 4.5 : m.z + (this.R() - 0.5) * 4;
      const f = this.phys.floor(x, this.cart.y + 7, zz, 40);
      const b = { t: this.time + 1.6 + i * 0.86, x, y: f > -900 ? f : this.cart.y, z: zz, done: false };
      this.boulders.push(b); list.push([+b.t.toFixed(2), +b.x.toFixed(2), +b.y.toFixed(2), +b.z.toFixed(2)]);
    }
    this.emit('react', { i: z, x: this.cart.x, y: this.cart.y, z: this.cart.z });
    this.emit('rocks', { i: z, a: list });
    this.teach('rocks', 'Watch the shadows on the ground. Step aside!');
  }
  startAvalanche() {
    this.S.aval = { t0: this.time };
    this.emit('react', { i: 4, x: this.cart.x, y: this.cart.y, z: this.cart.z });
    this.teach('aval', 'Avalanche! Hide behind the rocks with blue marks.');
  }
  private scare(w: Wolf) {
    if (w.st === WS.Flee) return;
    if (w.st === WS.Drag && w.target >= 0) this.freeDragged(this.players[w.target]);
    w.scares++; w.st = WS.Flee; w.t = 0;
    this.emit('wolfscare', { x: w.x, y: w.y, z: w.z });
  }
  private freeDragged(p: P) {
    if (p.st !== PS.Dragged) return;
    this.setMob(p, p.x, p.y, p.z);
    p.st = PS.GetUp; p.t = 0; p.dragBy = -1;
  }

  // ---------------------------------------------------------------- waystones and recovery
  returnCart(why: string) {
    if (this.S.returning > 0) return;
    this.S.returning = why === 'asked' ? 0.6 : 0.9;
    this.emit('fade', { s: why });
  }
  private doReturn() {
    const S = this.S, w = this.props.waystones[S.ws], c = this.cart;
    this.carry.cancel(); this.giant.reset(S.giant.done);
    for (const p of this.on) if (p.st === PS.Grip) this.release(p, false);
    S.wedge = false; S.tipped = false; S.runaway = false; S.returning = 0; S.stuck = false; S.ice = { t: 0, broken: false };
    S.rope = { cart: false, anchor: -1 };
    if (S.lift.frame < 3) S.lift = { frame: 0, line: false, y: 0, ph: 'idle', t: 0 };
    S.tools.forEach((t, i) => { if (t.st !== 'held') this.hook(i); });
    this.rightT = -1; this.lostT = 0; this.tipT = 0; this.snowPush = 0; c.frozen = false;
    c.place(w.cx, w.cy, w.cz, w.cyaw);
    this.hint = -1; this.parked = true; this.stuckT = 0;
    this.lastSafeY = w.cy;
    this.emit('returned', { x: w.x, y: w.y, z: w.z });
    S.wheel = null; S.rolls = []; S.gale = 0; if (S.storm > this.sAt(w.cx, w.cy, w.cz) - 40) S.storm = this.sAt(w.cx, w.cy, w.cz) - 40;
    for (const p of this.on) if (dist3d(p, c) > 14 || Math.abs(p.y - c.y) > 4 || p.st === PS.Lost || p.st === PS.Hang) this.toCart(p);
  }
  private sAt(x: number, y: number, z: number) { return ROUTE[nearestRoute(x, y, z)].s; }
  toCart(p: P) {
    const c = this.cart;
    let best = null;
    for (const [lx, lz] of [[0, 3.6], [-1.9, 2.6], [1.9, 2.6], [-2.2, 0], [2.2, 0], [0, -3.4]]) {
      const i = (p.id + 1) * 0.35;
      const q = c.at(lx + (lx === 0 ? (p.id - 1.5) * 0.7 : 0), 0, lz + i * 0.4), f = this.phys.floor(q.x, c.y + 1.8, q.z, 5);
      if (f > -900 && Math.abs(f - c.y) < 1.6) { best = { x: q.x, y: f, z: q.z }; break; }
    }
    if (!best) best = { x: c.x, y: c.y + 1.1, z: c.z };
    p.st = PS.Walk; p.t = 0; p.handle = -1; p.edge = null; p.act = null; p.screamed = false; p.dragBy = -1; p.stam = 100; p.away = 0;
    p.yaw = c.yaw; p.pushV.t = 0;
    this.setMob(p, best.x, best.y, best.z);
    this.emit('spawn', { p: p.id, x: p.x, y: p.y, z: p.z });
  }

  damage(n: number) {
    const S = this.S;
    if (S.end.step > 0 || S.phase !== 'run') return;
    if (S.up & (1 << Up.Springs)) n *= 0.6;
    n *= LEVELS[S.level].hurt;
    S.bell = Math.max(0, S.bell - n);
    if (S.bell <= 0 && this.breakT <= 0) { this.breakT = 3.2; this.emit('break', { x: this.cart.x, y: this.cart.y, z: this.cart.z }); }
  }
  private reforge() {
    const S = this.S;
    // No bronze left to mend it with: the mountain wins this time.
    if (S.forge === 0) { S.lost = true; S.phase = 'results'; for (const p of this.on) if (p.st === PS.Grip) this.release(p, false); this.emit('lost', { x: this.cart.x, y: this.cart.y, z: this.cart.z }); this.emit('results'); return; }
    if (S.forge > 0) S.forge--;
    S.bell = 60;
    const k = Math.max(0, S.camp);
    if (S.camp < 0) { S.ws = 0; } else {
      const cs = this.props.camps[k].s;
      S.ws = this.props.waystones.reduce((m, w) => (w.s <= cs + 14 && w.id > m ? w.id : m), 0);
    }
    this.doReturn();
    if (S.camp >= 0) { const c = this.props.camps[k], s = sampleAt(c.s); this.cart.place(s.x, s.y, s.z, Math.atan2(-s.tx, -s.tz)); this.healed = k; }
    this.noise = 0; this.wolves = []; this.boulders = []; S.aval = null;
    this.on.forEach((p) => this.toCart(p)); this.trouble.reset(this.cart.long === 0 ? this.sAt(this.cart.x, this.cart.y, this.cart.z) : S.best);
    this.emit('reforged', { i: S.forge });
  }

  cartDyn() {
    const c = this.cart;
    return { x: c.x, y: c.y, z: c.z, qx: c.q.x, qy: c.q.y, qz: c.q.z, qw: c.q.w, vx: c.vx, vy: c.vy, vz: c.vz, speed: c.long, steer: c.steer, strain: c.strain };
  }
  private syncCart() {
    const c = this.cart;
    c.qx = c.q.x; c.qy = c.q.y; c.qz = c.q.z; c.qw = c.q.w;
  }

  // ================================================================ tick
  step(dt = TICK) {
    const S = this.S, c = this.cart;
    this.time += dt;
    if (S.phase === 'run') S.time += dt;
    const team = teamSize(this), goal = FORCE[Math.min(4, team)];
    // A changed team size blends to its new strength over three seconds.
    if (this.F1 === 0) this.F1 = goal;
    this.F1 += clamp(goal - this.F1, -Math.abs(1280 / 3) * dt, Math.abs(1280 / 3) * dt);

    this.ri = nearestRoute(c.x, c.y, c.z, this.hint, 90);
    this.hint = this.ri;
    const sp = ROUTE[this.ri];

    for (const p of this.on) this.stepPlayer(p, dt);
    this.stepActs(dt);
    this.trouble.step(dt); this.giant.step(dt); this.carry.step(dt);
    this.stepLift(dt);
    this.stepCart(dt, sp);
    this.phys.world.step();
    c.after(dt);
    this.syncCart();
    this.gripPlayers(dt); this.carry.place();
    if (S.phase === 'run' || S.phase === 'ending') {
      this.afterCart(dt, sp);
      this.stepNoise(dt, sp);
      this.stepWolves(dt);
      this.stepRocks();
      this.stepAvalanche(dt);
      this.stepProgress(dt, sp);
      this.stepEnding(dt);
    }
    this.stepTools(dt);
  }

  // ---------------------------------------------------------------- players
  private stepPlayer(p: P, dt: number) {
    const S = this.S, i = p.input, c = this.cart, T = this.terrain;
    p.t += dt; p.shoutCd -= dt; p.shoveCd -= dt;
    p.mx = i.mx; p.my = i.my; p.b = i.b;
    p.topY = Math.max(p.y, p.topY - dt * 1.5);
    let use = 0;
    const len = Math.min(1, hypot(i.mx, i.my));
    const gustV = windOn(S, this.time, p, i.b, this.ri);
    switch (p.st) {
      case PS.Walk: {
        const run = (i.b & B.Run) !== 0 && len > 0.1 && !p.runlock && p.stam > 0;
        if (run) use = 10;
        if (p.runlock && p.stam > 25) p.runlock = false;
        const slow = p.act ? 0.12 : 1;
        const m = p.mob;
        const px = m.x, pz = m.z, py = m.y, wasG = m.ground;
        const ice = this.onIce(p.x, p.z) ? 0.8 : 1;
        // Being pushed overrides walking for a moment.
        let wx = gustV.x * 1.7, wz = gustV.z * 1.7;
        if (p.pushV.t > 0) { p.pushV.t -= dt; m.vx = p.pushV.x; m.vz = p.pushV.z; wx = m.vx; wz = m.vz; }
        const fell = p.mover.step(m, i, dt, run, slow * ice, wx, wz);
        // A guest walks on their own screen first. The host follows as long as the spot is believable.
        const cl = p.claim; p.deaf -= dt;
        if (cl && p.pushV.t <= 0 && p.deaf <= 0) {
          cl.age += dt;
          const dx = cl.x - m.x, dy = cl.y - m.y, dz = cl.z - m.z, d = Math.hypot(dx, dy, dz);
          if (cl.age < 0.4 && d > 0.02 && d < 1.6) { const k = d < 0.5 ? 0.25 : 0.12, g = m.ground; p.mover.move(m, dx * k, m.ground ? 0 : dy * k, dz * k, g); }
        }
        // The free rope end keeps its holder on the leash.
        if (S.rope.cart && S.tools[Tool.Rope].st === 'held' && S.tools[Tool.Rope].p === p.id) {
          const r = c.at(RING.x, RING.y, RING.z), dx = m.x - r.x, dz = m.z - r.z, d = hypot(dx, dz), L = ropeLength(this);
          if (d > L) { p.mover.move(m, (-dx / d) * (d - L), 0, (-dz / d) * (d - L), true); }
        }
        // Jumping at a wall no higher than two metres: pull up onto it.
        if ((i.b & B.Jump || (m.jumped && m.air < 0.7)) && len > 0.3 && !p.act && p.pushV.t <= 0 && p.stam > 5) {
          const e = this.ledge(m.x, m.y, m.z, i);
          if (e) { p.st = PS.PullUp; p.edge = e; p.t = 1.5 * clamp01((1 - (e.y - m.y) / 1.75) / 1.4); p.x = m.x; p.y = m.y; p.z = m.z; p.yaw = e.yaw; this.emit('heave', { p: p.id, x: m.x, y: m.y + 1.4, z: m.z }); break; }
        }
        // Walking off a real drop: catch the edge.
        if (wasG && !m.ground && !m.jumped) {
          const v = hypot(m.vx, m.vz) || 1, ax = px + (m.vx / v) * 0.9, az = pz + (m.vz / v) * 0.9;
          const f = this.phys.floor(ax, py + 0.6, az, 60);
          if (py - f > 5 && p.stam > 10) {
            p.st = PS.Hang; p.t = 0;
            const yaw = Math.atan2(m.vx / v, m.vz / v);
            p.edge = { x: px, y: py, z: pz, yaw };
            p.x = px + (m.vx / v) * 0.42; p.z = pz + (m.vz / v) * 0.42; p.y = py - 1.75; p.yaw = yaw;
            this.emit('hang', { p: p.id, x: p.x, y: p.y, z: p.z });
            this.teach('hang', 'Press Space to climb up. A friend is faster.', p.id);
            break;
          }
        }
        p.x = m.x; p.y = m.y; p.z = m.z; p.yaw = m.yaw; p.vx = m.vx; p.vy = m.vy; p.vz = m.vz; p.ground = m.ground;
        if (fell > 0.6) this.emit('land', { p: p.id, v: fell, x: p.x, y: p.y, z: p.z });
        if (fell > 5) { S.stats[p.id].fall = Math.max(S.stats[p.id].fall, fell); this.tumble(p, m.vx, 2, m.vz, 2, true); }
        this.checkLost(p);
        this.knock(p);
        break;
      }
      case PS.Grip: {
        const steep = Math.abs(c.slope) > 8;
        const pushing = Math.abs(i.my) > 0.1 || Math.abs(i.mx) > 0.1;
        if (i.b & B.Brace) use = 4; else if (steep && pushing && !S.wedge) use = this.trouble.L.tire;
        if (pushing && i.my > 0.1) S.stats[p.id].push += dt * Math.max(0, c.long) * (1 + Math.max(0, c.slope) / 6);
        if (c.speed > 4.4 || S.tipped) { const v = c.speed * 0.6; this.tumble(p, c.vx * 0.5 + this.R() - 0.5, v * 0.35, c.vz * 0.5 + this.R() - 0.5, 1.4); }
        break;
      }
      case PS.Carry: use = this.rig.h > 0.5 && !S.carry.fall ? (i.b & B.Brace ? 4 : 3.1) : 0; p.pushV.t = 0; break;
      case PS.Tumble: {
        const m = p.mob;
        const g0 = m.ground;
        m.vy -= 16 * dt; m.vy = Math.max(m.vy, -32);
        const ground = p.mover.move(m, m.vx * dt, m.vy * dt, m.vz * dt, false);
        if (ground && m.vy <= 0) {
          if (!g0) {
            const fell = m.peak - m.y;
            S.stats[p.id].fall = Math.max(S.stats[p.id].fall, fell);
            if (m.vy < -5) { m.vy = -m.vy * 0.28; this.emit('thump', { p: p.id, x: m.x, y: m.y, z: m.z, v: 1 }); } else m.vy = 0;
          }
          m.ground = m.vy === 0; m.peak = m.y;
          const n = T.normal(m.x, m.z), slide = 1 - n.y;
          const f = Math.exp(-dt * (slide > 0.2 ? 0.8 : 3.4));
          m.vx = m.vx * f + n.x * 7 * dt; m.vz = m.vz * f + n.z * 7 * dt;
          p.tumbleT -= dt;
        } else { m.ground = false; m.peak = Math.max(m.peak, m.y); if (p.t > 0.1) p.tumbleT -= dt * 0.15; }
        p.x = m.x; p.y = m.y; p.z = m.z; p.vx = m.vx; p.vy = m.vy; p.vz = m.vz; p.ground = m.ground;
        if (p.t > 0.4 && (p.tumbleT <= 0 || p.t > 5) && (m.ground || p.t > 5)) { p.st = PS.GetUp; p.t = 0; m.vx = m.vz = 0; }
        this.checkLost(p);
        break;
      }
      case PS.GetUp: if (p.t > 0.7) { p.st = PS.Walk; p.t = 0; p.astray = p.topY - p.y > 8 ? 4 : 0; this.setMob(p, p.x, p.y, p.z); } break;
      case PS.Hang: {
        use = 8;
        if (p.stam <= 0) { const e = p.edge; p.st = PS.Tumble; p.t = 0; p.tumbleT = 1.5; p.mob.x = p.x; p.mob.y = p.y; p.mob.z = p.z; p.mob.peak = p.y; p.mob.vx = -Math.sin(e.yaw + Math.PI) * 1.2; p.mob.vz = -Math.cos(e.yaw + Math.PI) * 1.2; p.mob.vy = 0; p.mob.ground = false; p.edge = null; this.emit('yelp', { p: p.id, x: p.x, y: p.y, z: p.z }); this.addNoise(5, p.x, p.y, p.z); }
        else if (i.b & B.Jump && p.t > 0.35) { p.st = PS.PullUp; p.t = 0; }
        break;
      }
      case PS.PullUp: {
        const e = p.edge;
        if (!e) { p.st = PS.Walk; break; }
        if (e.quick) p.t += dt * 0.6;
        const k = clamp01(p.t / 1.5), yy = lerp(e.y - 1.75, e.y, clamp01(k * 1.4));
        p.y = e.quick ? lerp(p.y, yy, 0.35) : yy; const h = clamp01(k * 1.6 - 0.6);
        p.x = lerp(p.x, e.x, h * 0.2); p.z = lerp(p.z, e.z, h * 0.2);
        if (k >= 1) { this.setMob(p, e.x, e.y, e.z); p.st = PS.Walk; p.t = 0; p.edge = null; }
        break;
      }
      case PS.Ladder: {
        const l = ladderOf(p.handle);
        const v = i.my > 0.1 ? 2.6 : i.my < -0.1 ? -2.6 : 0;
        p.y += v * dt; p.vy = v; p.x = l.x; p.z = l.z + 0.42; p.yaw = 0;
        if (p.y > l.y1 - 0.4) { p.st = PS.Walk; p.t = 0; this.setMob(p, l.tx, l.y1 + 0.1, l.tz); }
        else if (p.y < l.y0 - 0.05 || (i.b & B.Jump && p.t > 0.4 && p.y < l.y0 + 3)) { p.st = PS.Walk; p.t = 0; this.setMob(p, l.x, l.y0 + 0.1, l.z + 1.1); }
        break;
      }
      case PS.Line: {
        const l = lineOf(S.lift.frame, p.handle);
        p.x = lerp(p.x, l.x, 0.2); p.z = lerp(p.z, l.z, 0.2); p.yaw = lerpAngle(p.yaw, l.yaw, 0.2);
        const f = this.phys.floor(p.x, l.y + 1.5, p.z, 5); if (f > -900) p.y = lerp(p.y, f, 0.4);
        const stop = !(i.b & B.Interact) || !S.lift.line || S.lift.ph !== 'up';
        if (stop && p.t > 0.12) { p.st = PS.Walk; p.t = 0; p.handle = -1; this.setMob(p, p.x, p.y, p.z); }
        break;
      }
      case PS.Ride: {
        S.stats[p.id].ride += dt; if (i.b & B.Jump && p.t > 0.5) this.hopOff(p); else if (S.tipped || S.lift.line || S.end.step > 0) this.hopOff(p);
        break;
      }
      case PS.Sit: if ((len > 0.3 || i.b & B.Jump) && p.t > 0.5) { p.st = PS.Walk; p.t = 0; } p.stam = 100; break;
      case PS.Dragged: if (p.t > 2) this.freeDragged(p); break;
      case PS.Pant: if (p.t > 2) { p.st = PS.Walk; p.t = 0; p.stam = Math.max(p.stam, 20); } break;
      case PS.Lost: {
        p.vy = Math.max(p.vy - 14 * dt, -26);
        p.y += p.vy * dt; p.x += p.vx * dt; p.z += p.vz * dt;
        if (p.t > 4.6) this.toCart(p);
        break;
      }
      case PS.BellRope: {
        const q = bellRopeSpot(p.handle);
        p.x = lerp(p.x, q.x, 0.15); p.z = lerp(p.z, q.z, 0.15); p.y = q.y; p.yaw = lerpAngle(p.yaw, Math.atan2(p.x - TOWER.e, p.z + TOWER.n), 0.2);
        break;
      }
    }
    // Stamina.
    if (use > 0) { p.stam = Math.max(0, p.stam - use * dt); p.rest = 0; } else { p.rest += dt; if (p.rest > 1) p.stam = Math.min(100, p.stam + 20 * this.warmth(p) * dt); }
    if (p.stam <= 0) {
      if (p.st === PS.Carry) { this.carry.lost(p.id); this.letGo(p); p.st = PS.Pant; p.t = 0; this.emit('pant', { p: p.id }); this.teach('tired2', 'Out of breath. Set the bell down with E now and then.', p.id); }
      if (p.st === PS.Grip) { this.release(p, false); S.stats[p.id].letgo++; p.st = PS.Pant; p.t = 0; this.emit('pant', { p: p.id }); this.teach('tired', 'Out of breath. Rest on flat ground or behind the wedge.', p.id); }
      else if (p.st === PS.Walk) p.runlock = true;
    }
    // Hands on the handle or the line follow in gripPlayers().
    if (p.st !== PS.Grip) { p.pz = 0; }
  }

  /** Breath comes back slowly in the snow, unless a lantern or a fire is near. */
  warmth(p: P) {
    const S = this.S, L = this.trouble.L, z = this.zone(); if (z < 4 || S.inCamp >= 0 || S.end.step > 0 || S.phase !== 'run') return L.rest; const t = S.tools[Tool.Lantern], q = t.st === 'held' ? this.players[t.p] : t.st === 'ground' ? t : t.st === 'hook' ? this.cart : null;
    if (L.frost < 1) this.teach('frost', 'It is freezing. Breath comes back faster close to the lantern.'); return L.rest * (q && dist2d(p, q) < (t.st === 'held' ? 6 : 2.6) ? 1 : L.frost);
  }

  /** The top of a wall right in front, if a porter can climb it: up to 2 m high, flat, with room to stand. */
  ledge(x: number, y: number, z: number, i: Input): P['edge'] {
    const sin = Math.sin(i.yaw), cos = Math.cos(i.yaw), l = hypot(i.mx, i.my) || 1, dx = (cos * i.mx - sin * i.my) / l, dz = (-sin * i.mx - cos * i.my) / l;
    let wall = null; for (const h of [0.35, 0.9]) { const c = this.phys.cast(x, y + h, z, dx, 0, dz, 0.8); if (c && Math.abs(c.ny) < 0.45 && -(c.nx * dx + c.nz * dz) > 0.5) { wall = c; break; } }
    if (!wall) return null;
    const ex = wall.x + dx * 0.42, ez = wall.z + dz * 0.42, top = this.phys.cast(ex, y + 2.45, ez, 0, -1, 0, 2.2), f = top ? top.y : -999;
    if (f - y < 0.5 || f - y > 2.05 || top.ny < 0.75 || top.tag.startsWith('soft')) return null;
    if (this.phys.cast(x, y + 1, z, 0, 1, 0, f - y + 0.9) || this.phys.cast(x, f + 0.5, z, dx, 0, dz, wall.t + 0.75) || this.phys.cast(ex, f + 0.1, ez, 0, 1, 0, 1.7)) return null;
    return { x: ex, y: f, z: ez, yaw: Math.atan2(-dx, -dz), quick: true };
  }
  private checkLost(p: P) {
    const w = waterLevel(p.x, p.z);
    const deep = w > -900 && p.y < w - 1.25;
    const falling = p.mob.vy < -13 && p.mob.peak - p.y > 20;
    // Far away from everyone: come back by itself.
    p.away = dist2d(p, this.cart) > 160 ? p.away + TICK : 0;
    // Down at the foot of a cliff the cart is still standing on: no need to walk all the way round.
    if (p.astray > 0 && p.st === PS.Walk) { p.astray -= TICK; if (this.cart.y - p.y < 6 || this.S.lift.line) p.astray = 0; else if (p.astray <= 0) { this.toCart(p); return; } }
    if (deep || falling || p.y < -30 || p.away > 6) {
      if (deep) this.emit('splash', { x: p.x, y: w, z: p.z, v: 1 });
      this.S.stats[p.id].fall = Math.max(this.S.stats[p.id].fall, p.mob.peak - p.y);
      if (p.st === PS.Walk) { this.S.stats[p.id].falls++; this.S.falls++; }
      const h = heldTool(this, p.id);
      if (h >= 0) this.dropTool(p, true);
      p.vx = p.mob.vx * 0.4; p.vz = p.mob.vz * 0.4; p.vy = deep ? -1 : p.mob.vy;
      p.st = PS.Lost; p.t = deep ? 2.4 : 0;
      this.addNoise(5, p.x, p.y, p.z);
      this.emit('scream', { p: p.id, x: p.x, y: p.y, z: p.z });
    }
  }
  /** A fast cart sweeps players off their feet. */
  private knock(p: P) {
    const c = this.cart;
    if (c.speed < 2.9 || p.hit > this.time) return;
    const l = c.local(p.x, p.y + 0.6, p.z);
    if (Math.abs(l.x) < 1.35 && Math.abs(l.z) < 2.15 && l.y > -0.8 && l.y < 2.6) {
      p.hit = this.time + 1.5;
      const s = Math.sign(l.x) || 1;
      this.tumble(p, c.vx * 0.9 + c.right.x * s * 3, 3.2, c.vz * 0.9 + c.right.z * s * 3, 1.8);
      this.emit('bonk', { p: p.id, x: p.x, y: p.y + 1, z: p.z });
    }
  }

  /** Timed two-handed work: wedge, righting the cart, pulling it in at the top. */
  private stepActs(dt: number) {
    const S = this.S;
    let lifting = 0;
    for (const p of this.on) {
      const a = p.act;
      if (!a) continue;
      a.t += dt;
      if (a.id === 'wedge') {
        if (heldTool(this, p.id) !== Tool.Wedge || (p.st !== PS.Walk && p.st !== PS.Grip)) { p.act = null; continue; }
        if (a.t >= 0.6) {
          p.act = null;
          const l = cartLocal(this.cartDyn(), p);
          if (p.st !== PS.Grip && (Math.abs(l.x) > 3.2 || Math.abs(l.z) > 3.8)) continue;
          S.wedge = true; Object.assign(S.tools[Tool.Wedge], { st: 'used', p: -1 });
          S.stats[p.id].wedges++;
          this.emit('wedge', { p: p.id, x: this.cart.x, y: this.cart.y, z: this.cart.z });
        }
      } else if (a.id === 'right') {
        if (!(p.input.b & B.Interact) || !S.tipped || p.st !== PS.Walk || dist2d(p, this.cart) > 3.6) { p.act = null; continue; }
        lifting++;
      } else if (a.id === 'tickle') {
        const q = spot(HAND.s, HAND.lat[a.i]); if (!(p.input.b & B.Interact) || p.st !== PS.Walk || S.giant.open || S.giant.done || dist2d(p, q) > 2.6) { p.act = null; continue; }
        if (a.t >= 1.5) { p.act = null; this.giant.tickle(p.id, a.i); }
      } else if (a.id === 'unload' || a.id === 'load') {
        const q = a.id === 'load' ? rigAt(this.rig) : this.cart; if (!(p.input.b & B.Interact) || p.st !== PS.Walk || dist2d(p, q) > 4.6 || S.carry.step !== (a.id === 'load' ? 1 : 0)) { p.act = null; continue; }
      } else if (a.id === 'fixwheel') {
        if (!(p.input.b & B.Interact) || !S.wheel || p.st !== PS.Walk || dist2d(p, this.cart) > 3.4) { p.act = null; continue; }
      } else if (a.id === 'pullin') {
        if (!(p.input.b & B.Interact) || S.lift.ph !== 'hold' || p.st !== PS.Walk) { p.act = null; continue; }
        this.righting = Math.max(this.righting, a.t);
        if (a.t >= 1) { p.act = null; S.lift = { ...S.lift, ph: 'in', t: 0 }; this.emit('pullin'); }
      }
    }
    if (S.tipped && this.rightT < 0) {
      const need = Math.min(2, this.on.length);
      this.righting = lifting >= need ? this.righting + dt / 2 : Math.max(0, this.righting - dt);
      if (this.righting >= 1) {
        this.righting = 0; this.rightT = 0;
        const c = this.cart;
        const f = this.phys.floor(c.x, c.y + 2.5, c.z, 8);
        this.rightFrom = { x: c.x, y: c.y, z: c.z, q: { ...c.q }, y1: f > -900 ? f + 0.05 : c.y, yaw: Math.atan2(-c.fwd.x, -c.fwd.z) };
        this.emit('heave', { x: c.x, y: c.y, z: c.z });
      }
    } else if (!S.tipped && S.lift.ph !== 'hold') { if (!this.on.some((p) => p.act?.id === 'unload' || p.act?.id === 'load')) if (!S.wheel || !this.on.some((p) => p.act?.id === 'fixwheel')) this.righting = 0; }
    else if (S.lift.ph === 'hold' && !this.on.some((p) => p.act?.id === 'pullin')) this.righting = 0;
  }

  // ---------------------------------------------------------------- cart
  onIce(x: number, z: number) { return hypot(x - LAKE.e, z + LAKE.n) < LAKE.r - 1.2; }
  gustAt(x: number, y: number, z: number) { return gustAt(this.time, x, y, z); }

  private stepCart(dt: number, sp: (typeof ROUTE)[0]) {
    const S = this.S, c = this.cart;
    if (this.rightT >= 0) {
      this.rightT += dt / 0.9;
      const f = this.rightFrom, k = clamp01(this.rightT), e = k * k * (3 - 2 * k);
      const q = quatYPR(f.yaw), a = f.q;
      const d = a.x * q.x + a.y * q.y + a.z * q.z + a.w * q.w, s = d < 0 ? -1 : 1;
      const m = { x: lerp(a.x * s, q.x, e), y: lerp(a.y * s, q.y, e), z: lerp(a.z * s, q.z, e), w: lerp(a.w * s, q.w, e) };
      const l = Math.hypot(m.x, m.y, m.z, m.w);
      c.frozen = true;
      c.pose(f.x, lerp(f.y, f.y1, e) + Math.sin(k * Math.PI) * 0.35, f.z, { x: m.x / l, y: m.y / l, z: m.z / l, w: m.w / l });
      if (k >= 1) { this.rightT = -1; S.tipped = false; this.tipT = 0; c.frozen = false; this.parked = true; this.emit('righted', { x: c.x, y: c.y, z: c.z }); }
      return;
    }
    if (S.lift.line && S.lift.frame < 3) return; // the lift moves it
    if (S.end.step > 0) { c.frozen = true; c.pose(TOWER.e, TOWER.h + 0.02, -TOWER.n, quatYPR(this.endYaw)); return; }
    if (S.carry.step > 0) { c.frozen = true; return; } // the mule brings it
    c.frozen = false;

    let push = 0, hold = 0, steer = 0, grips = 0, brace = false;
    const F = this.F1;
    for (const p of this.on) {
      if (p.st !== PS.Grip) continue;
      grips++;
      const busy = p.act || this.trouble.slipping(p.id) ? 0 : 1;
      const front = p.handle < 2;
      if (p.input.b & B.Brace) { hold += F * 1.5; brace = true; } else if (Math.abs(p.input.my) > 0.1 && busy) push += F * clamp(p.input.my, -1, 1) * (p.input.my < 0 ? 0.75 : 1);
      else hold += F;
      steer += clamp(p.input.mx, -1, 1) * (front ? 1 : 0.62) * (this.on.length === 1 ? 1.4 : 1);
      // Turning counts as leaning on the handle.
      if (Math.abs(p.input.my) <= 0.1 && Math.abs(p.input.mx) > 0.3 && busy && !(p.input.b & B.Brace)) { push += F * 0.35; }
    }
    // The free end of a clipped rope pulls like a handle.
    const rt = S.tools[Tool.Rope];
    c.rope = null;
    if (S.rope.cart && rt.st === 'held') {
      const p = this.players[rt.p], r = c.at(RING.x, RING.y, RING.z), dx = p.x - r.x, dz = p.z - r.z, d = hypot(dx, dz);
      if (d > ropeLength(this) - 0.6 && hypot(p.input.mx, p.input.my) > 0.3) {
        push += F * clamp((dx * c.fwd.x + dz * c.fwd.z) / d, -1, 1);
        steer += clamp((dx * c.right.x + dz * c.right.z) / d, -1, 1) * 0.6;
      }
    } else if (S.rope.cart && S.rope.anchor >= 0) {
      const a = this.props.anchors[S.rope.anchor];
      c.rope = { x: a.x, y: a.y + 0.85, z: a.z, len: ropeLength(this) };
    }
    if (brace && S.up & (1 << Up.Brake)) hold = Math.max(hold, 1e5);
    if (grips === 0 && !this.parked) this.noGrip += dt; else this.noGrip = 0;
    // Half a second of creaking and sliding before gravity wins.
    let mercy = 0;
    if (!S.wedge && Math.abs(c.slope) > 3 && c.speed < 0.5) {
      const fall = 400 * 9.81 * Math.abs(Math.sin(c.slope * Math.PI / 180)) - 150;
      if (Math.abs(push) + hold < fall) {
        this.rollWarn += dt;
        if (this.rollWarn < 0.5) mercy = 1e5;
        if (this.rollWarn - dt <= 0) this.emit('creak', { x: c.x, y: c.y, z: c.z });
      } else this.rollWarn = Math.max(0, this.rollWarn - dt * 2);
    } else if (c.speed < 0.2) this.rollWarn = 0;
    if (S.runaway) this.rollWarn = 1;

    const wind = this.gustAt(c.x, c.y, c.z);
    const roped = c.rope !== null;
    const drift = (wind.x || wind.z) && !brace && !roped && !S.wedge && !this.parked ? { x: wind.x * 0.62, z: wind.z * 0.62 } : null;
    const ice = this.onIce(c.x, c.z) && Math.abs(c.y - LAKE.h) < 0.8;
    if (this.snowPush > 0) {
      this.snowPush -= dt;
      const b = c.body, v = b.linvel();
      b.setLinvel({ x: AVAL.dx * 11.5, y: Math.max(v.y, -6), z: AVAL.dz * 11.5 }, true);
    }
    const gale = galeAt(S, this.time); if (gale > 0 && !S.wedge && grips > 0) push -= gale * (brace ? 300 : 900) * clamp01(1 - hold / 4000);
    c.drive(dt, {
      push, full: F * teamSize(this), hold: hold + mercy, steer: clamp(steer + (Math.abs(c.long) > 0.3 ? this.trouble.pull() : 0), -1, 1), pace: this.trouble.pace(), lock: S.wedge || ((this.parked || this.carry.docked()) && grips === 0), ext: this.giant.pull(),
      drift, ice, rims: (S.up & (1 << Up.Rims)) !== 0, turn: 1,
    });
    void sp;
  }

  /** Players on handles take their place from the cart. */
  private gripPlayers(dt: number) {
    const c = this.cart;
    for (const p of this.on) {
      if (p.st === PS.Ride) { const q = c.at(SEAT.x, SEAT.y, SEAT.z), k = p.t < 0.3 ? 0.2 : 1; p.x = lerp(p.x, q.x, k); p.y = lerp(p.y, q.y, k); p.z = lerp(p.z, q.z, k); p.yaw = lerpAngle(p.yaw, c.yaw + Math.PI, p.t < 0.3 ? 0.2 : 1); p.vx = c.vx; p.vy = c.vy; p.vz = c.vz; p.ground = true; continue; }
      if (p.st !== PS.Grip) continue;
      const h = HANDLES[p.handle], q = c.at(h.x, 0, h.z);
      const f = this.phys.floor(q.x, q.y + 1.1, q.z, 3);
      const y = f > -900 ? f : q.y;
      const k = p.t < 0.25 ? 0.25 : 1;
      p.x = lerp(p.x, q.x, k); p.z = lerp(p.z, q.z, k); p.y = lerp(p.y, y, p.t < 0.25 ? 0.25 : 0.5);
      p.yaw = lerpAngle(p.yaw, c.yaw, p.t < 0.25 ? 0.25 : 1);
      p.vx = c.vx; p.vy = c.vy; p.vz = c.vz; p.ground = true;
      // Feet over nothing: the porter slips off and hangs.
      if (q.y - (f > -900 ? f : q.y - 9) > 2.2) {
        if (p.pz++ > 6) {
          const e = c.at(h.x * 0.4, 0, h.z * 0.5);
          p.handle = -1; p.st = PS.Hang; p.t = 0;
          p.edge = { x: e.x, y: this.phys.floor(e.x, e.y + 1.5, e.z, 6), z: e.z, yaw: c.yaw };
          if (p.edge.y < -900) p.edge.y = c.y;
          this.emit('hang', { p: p.id, x: p.x, y: p.y, z: p.z });
        }
      } else p.pz = 0;
    }
    void dt;
  }

  private afterCart(dt: number, sp: (typeof ROUTE)[0]) {
    const S = this.S, c = this.cart;
    if (c.impact > 0 && !c.frozen) this.impact(c.impact);
    // Loose planks and rough stone.
    if (Math.abs(c.long) > 0.4 && c.wheels > 1) {
      if (c.tags.includes('deck:meadow')) this.noise = Math.min(100, this.noise + 3 * dt);
      const rough = sp.zone === 3 || (sp.zone === 2 && sp.s < S_.shelf + 60 && this.terrain.mask(1, 1, c.x, c.z) < 0.2 && Math.abs(c.slope) > 12);
      if (rough) this.noise = Math.min(100, this.noise + (4 + 2) * dt * clamp01(Math.abs(c.long) / 1.6) * 0.8);
    }
    // Rope bridge: running feet make it swing.
    if (c.tags.includes('deck:rope')) {
      const run = this.on.filter((p) => p.st === PS.Walk && p.b & B.Run && Math.abs(p.y - 46.6) < 1.5 && p.x > 9 && p.x < 35).length;
      if (run && !S.wedge) c.body.applyImpulse({ x: 0, y: 0, z: Math.sin(this.time * 2.4) * 900 * run * dt }, true);
    }
    // Runaway.
    const grips = this.on.some((p) => p.st === PS.Grip);
    const was = S.runaway;
    S.runaway = !grips && c.speed > (was ? 3.8 : 4) && !S.lift.line;
    if (S.runaway && !was) { this.emit('runaway', { x: c.x, y: c.y, z: c.z }); this.teach('runaway', 'It is loose! Wait until it slows down.'); }
    // Tipped over.
    if (this.rightT < 0 && !S.lift.line && S.end.step === 0 && !S.carry.step) {
      this.tipT = c.up.y < 0.5 && c.speed < 1.2 ? this.tipT + dt : 0;
      if (this.tipT > 0.7 && !S.tipped) {
        S.tipped = true; S.wedge = false; if (S.tools[Tool.Wedge].st === 'used') this.hook(Tool.Wedge);
        this.emit('tipped', { x: c.x, y: c.y, z: c.z });
        this.teach('tip', this.on.length > 1 ? 'Two of you, hold F at the glowing edge.' : 'Hold F at the glowing edge.');
      }
      if (S.tipped && c.up.y > 0.85) S.tipped = false;
    }
    // Unreachable, in water or below the mountain: back to the waystone after three seconds.
    const wl = waterLevel(c.x, c.z);
    const wet = wl > -900 && c.y + 0.35 < wl;
    const lat = hypot(c.x - sp.x, c.z - sp.z), dy = c.y - sp.y;
    const spur = this.onCatchLedge(c.x, c.y, c.z);
    const reach = Math.max(sp.w / 2 + 14, 16);
    const far = !spur && (dy < -3.2 || lat > reach || (sp.bridge && dy < -1.5));
    if (!far && !wet) this.lastSafeY = c.y;
    if ((wet || far) && !S.lift.line && !S.carry.step && this.rightT < 0 && S.end.step === 0) {
      if (this.lostT === 0 && wet) this.emit('splash', { x: c.x, y: wl, z: c.z, v: 3 });
      this.lostT += dt;
      if (this.lostT > 3 || c.y < -30) { this.lostT = 0; this.returnCart(wet ? 'water' : 'far'); }
    } else this.lostT = 0;
    if (S.returning > 0) { S.returning -= dt; if (S.returning <= 0) this.doReturn(); }
    if (this.breakT > 0) { this.breakT -= dt; if (this.breakT <= 0) this.reforge(); }
    // Ice.
    if (this.onIce(c.x, c.z) && Math.abs(c.y - LAKE.h) < 1 && !S.ice.broken) {
      const t = c.speed < 0.25 ? S.ice.t + dt : Math.max(0, S.ice.t - dt * 2.5);
      if (Math.floor(t * 2) !== Math.floor(S.ice.t * 2) || (t === 0) !== (S.ice.t === 0)) S.ice = { t, broken: false }; else S.ice.t = t;
      if (t > 1.5) this.teach('ice', 'The ice is cracking. Keep moving!');
      if (t >= this.trouble.L.ice) { S.ice = { t: 6, broken: true }; this.emit('icebreak', { x: c.x, y: c.y, z: c.z }); this.damage(10); this.returnCart('ice'); this.toLakeStart(); }
    } else if (!S.ice.broken && S.ice.t > 0) S.ice = { t: 0, broken: false };
    // Stuck.
    const moved = hypot(c.x - this.lx, c.z - this.lz);
    if (moved > 0.7) { this.lx = c.x; this.lz = c.z; this.stuckT = 0; S.stuck = false; }
    else if (this.on.some((p) => p.st === PS.Grip && Math.abs(p.input.my) > 0.3) && !S.wedge) { this.stuckT += dt; if (this.stuckT > 20) S.stuck = true; }
  }
  private toLakeStart() { const w = this.props.waystones.filter((q) => q.s <= S_.lake0 + 6).pop(); if (w) this.S.ws = w.id; }
  onCatchLedge(x: number, y: number, z: number) { const n = -z; return n > 368 && n < 382 && x > -44 && x < 7 && y > 33 && y < 43; }

  /** spare: it clangs, but the bell takes no more harm. */
  impact(v: number, spare = false) {
    const S = this.S, c = this.cart;
    let n = Math.min(40, v * 8); const rider = this.on.find((p) => p.st === PS.Ride); if (rider) n *= 0.35;
    if (S.up & (1 << Up.Wool)) n *= 0.7;
    this.addNoise(n, c.x, c.y + 1.7, c.z); if (v > 2.5) this.giant.stir(v * 0.5);
    this.emit('impact', { x: c.x, y: c.y + 1.7, z: c.z, v });
    if (v > 3) {
      if (!spare) this.damage(Math.min(25, (v - 3) * 4) * (rider ? 0.7 : 1)); if (rider && v > 4.4) this.tumble(rider, c.vx * 0.5 + c.right.x * 3, 4, c.vz * 0.5 + c.right.z * 3, 1.6);
      if (S.wedge) { S.wedge = false; this.drop(Tool.Wedge, c.x + c.right.x * 1.3, c.y, c.z + c.right.z * 1.3); this.emit('wedgeloose', { x: c.x, y: c.y, z: c.z }); }
    }
    if (ROUTE[this.ri].zone === 0 && c.tags) {
      const w = this.props.walls[12];
      if (w && this.props.walls.some((q) => q.v === 0 && dist2d(q, c) < 3.4)) this.emit('birds', { x: c.x, y: c.y, z: c.z });
    }
  }

  // ---------------------------------------------------------------- lifts
  private swing = 0;
  private stepLift(dt: number) {
    const S = this.S, l = S.lift, c = this.cart;
    if (!l.line) return;
    const pulling = this.on.filter((p) => p.st === PS.Line).length, team = this.on.length;
    if (l.frame === 3) { // the bell itself, in the temple: no danger
      if (l.ph !== 'up') return;
      l.y = clamp(l.y + (pulling ? pulling / team : -0.25) * dt, 0, TOWER.hook);
      if (l.y >= TOWER.hook) { l.ph = 'done'; l.line = false; S.end = { ...S.end, step: 3, t: 0 }; this.emit('hung', { x: c.x, y: TOWER.h + 10, z: c.z }); this.hook(Tool.Pulley); }
      return;
    }
    const L = LIFTS[l.frame - 1], H = L.top - L.bottom;
    const amp = (L.wind ? 0.5 : 0.18) * Math.min(1, l.y / 3);
    this.swing += dt;
    const sx = Math.sin(this.swing * 1.1) * amp, sz = Math.cos(this.swing * 0.8) * amp * 0.25;
    c.frozen = true;
    if (l.ph === 'up') {
      if (pulling) l.y += (pulling / team) * dt;
      else if (l.y > 0) {
        const v = S.up & (1 << Up.Ratchet) ? 0.5 : 3;
        if (l.t !== 1) { l.t = 1; this.emit('linedrop', { x: c.x, y: c.y, z: c.z }); }
        l.y -= v * dt;
        if (l.y <= 0) { l.y = 0; if (v > 1) this.impact(3); }
      }
      if (pulling) l.t = 0;
      if (l.y >= H + 0.12) { l.y = H + 0.12; l.ph = 'hold'; l.t = 0; this.emit('lifttop', { x: c.x, y: c.y, z: c.z }); this.teach('top', `The brake holds for ${this.trouble.L.brake} seconds. Climb up and pull the cart in!`); }
      c.pose(L.e + sx, L.bottom + l.y, -L.n + sz, quatYPR(sx * 0.12, 0, sx * -0.05));
    } else if (l.ph === 'hold') {
      l.t += dt;
      c.pose(L.e + sx * 0.4, L.bottom + l.y, -L.n + sz, quatYPR(sx * 0.05));
      if (l.t > this.trouble.L.brake) { l.ph = 'up'; l.t = 0; this.emit('linedrop', { x: c.x, y: c.y, z: c.z }); }
    } else if (l.ph === 'in') {
      l.t += dt / 2.2;
      const k = clamp01(l.t), e = k * k * (3 - 2 * k);
      c.pose(L.e, L.top + 0.14 * (1 - e) + 0.02, lerp(-L.n, -L.inN, e), quatYPR(0));
      if (k >= 1) {
        S.lift = { frame: 0, line: false, y: 0, ph: 'idle', t: 0 };
        this.hook(Tool.Pulley); c.frozen = false; this.parked = true; this.hint = -1;
        this.emit('liftdone', { x: c.x, y: c.y, z: c.z });
      }
    }
  }

  // ---------------------------------------------------------------- noise reactions
  private stepNoise(dt: number, sp: (typeof ROUTE)[0]) {
    const cool = this.time - this.react > 25, full = this.noise >= 100;
    if (this.noise > 0) this.noise = Math.max(0, this.noise - (this.giant.inEar() ? 2.7 : 4) * dt);
    if (this.noise >= 50 && !this.warned && cool) {
      this.warned = true;
      this.emit('warn', { i: this.S.inCamp >= 0 ? 0 : sp.zone, x: this.cart.x, y: this.cart.y, z: this.cart.z });
    }
    if (this.noise < 40) this.warned = false;
    if (full && cool) this.react100();
  }

  private stepWolves(dt: number) {
    if (!this.wolves.length) return;
    const lan = this.S.tools[Tool.Lantern];
    const holder = lan.st === 'held' ? this.players[lan.p] : null;
    const leave = this.time > this.wolfEnd || this.S.inCamp >= 0 || this.wolves.every((w) => w.scares >= 2);
    for (const w of this.wolves) {
      w.t += dt;
      const home = () => {
        const a = Math.atan2(w.x - this.cart.x, w.z - this.cart.z);
        return { x: w.x + Math.sin(a) * 6, z: w.z + Math.cos(a) * 6 };
      };
      const go = (tx: number, tz: number, sp: number) => {
        const dx = tx - w.x, dz = tz - w.z, d = hypot(dx, dz) || 1;
        w.yaw = lerpAngle(w.yaw, Math.atan2(-dx, -dz), 1 - Math.exp(-9 * dt));
        w.sp = lerp(w.sp, sp, 1 - Math.exp(-8 * dt));
        w.x += -Math.sin(w.yaw) * w.sp * dt; w.z += -Math.cos(w.yaw) * w.sp * dt;
        // Keep out of the cart.
        const l = this.cart.local(w.x, this.cart.y, w.z);
        if (Math.abs(l.x) < 1.6 && Math.abs(l.z) < 2.2) { const s = Math.sign(l.x) || 1; w.x += this.cart.right.x * s * 3 * dt; w.z += this.cart.right.z * s * 3 * dt; }
        w.y = this.terrain.height(w.x, w.z);
      };
      if (leave && w.st !== WS.Drag && w.st !== WS.Gone && w.st !== WS.Flee) { w.st = WS.Flee; w.t = 0; w.scares = 2; }
      switch (w.st) {
        case WS.Creep: {
          if (w.t < 0) break;
          const prey = this.on.filter((p) => (p.st === PS.Grip || p.st === PS.Walk || p.st === PS.Pant || p.st === PS.Carry) && !this.wolves.some((o) => o !== w && o.target === p.id && o.st > WS.Creep && o.st < WS.Flee))
            .sort((a, b) => dist2d(a, w) - (a.st === PS.Grip ? 6 : 0) - dist2d(b, w) + (b.st === PS.Grip ? 6 : 0))[0];
          if (!prey) { w.sp *= 0.9; break; }
          w.target = prey.id;
          const lit = holder && hypot(holder.x - w.x, holder.z - w.z) < 9;
          const preyLit = holder && hypot(holder.x - prey.x, holder.z - prey.z) < 6.2;
          if (lit) { const a = Math.atan2(w.x - holder.x, w.z - holder.z) + 0.7; go(holder.x + Math.sin(a) * 9.5, holder.z + Math.cos(a) * 9.5, 3); break; }
          const d = dist2d(prey, w);
          if (preyLit && d < 9.5) { go(w.x + (w.x - prey.x), w.z + (w.z - prey.z), 1.5); break; }
          if (d > 2.7) go(prey.x, prey.z, d > 9 ? 4.6 : 2.2);
          else { w.st = WS.Crouch; w.t = 0; this.emit('wolfcrouch', { x: w.x, y: w.y, z: w.z, p: prey.id }); }
          break;
        }
        case WS.Crouch: {
          const q = this.players[w.target];
          w.sp = 0; w.yaw = lerpAngle(w.yaw, Math.atan2(w.x - q.x, w.z - q.z), 0.2);
          if (holder && dist2d(holder, w) < 8) { this.scare(w); break; }
          if (w.t > 1) { w.st = WS.Leap; w.t = 0; }
          break;
        }
        case WS.Leap: {
          const q = this.players[w.target];
          go(q.x, q.z, 8);
          if (dist2d(q, w) < 1.15 && (q.st === PS.Grip || q.st === PS.Walk || q.st === PS.Pant || q.st === PS.Carry)) {
            if (q.st === PS.Carry) this.carry.lost(q.id); if (q.st === PS.Grip || q.st === PS.Carry) q.handle = -1;
            q.act = null; q.st = PS.Dragged; q.t = 0; q.dragBy = this.wolves.indexOf(w);
            w.st = WS.Drag; w.t = 0;
            this.S.stats[q.id].bites++;
            this.addNoise(5, q.x, q.y, q.z);
            this.emit('bite', { p: q.id, x: q.x, y: q.y, z: q.z });
          } else if (w.t > 0.9) { w.st = WS.Creep; w.t = -0.6; }
          break;
        }
        case WS.Drag: {
          const q = this.players[w.target];
          if (w.t > 2 || q.st !== PS.Dragged) { w.st = WS.Creep; w.t = -2.5; this.freeDragged(q); break; }
          const h = home();
          go(h.x, h.z, 1.5);
          q.x = w.x + Math.sin(w.yaw) * -1.05; q.z = w.z + Math.cos(w.yaw) * -1.05;
          q.x = w.x - Math.sin(w.yaw + Math.PI) * 1.05; q.z = w.z - Math.cos(w.yaw + Math.PI) * 1.05;
          q.y = this.terrain.height(q.x, q.z); q.yaw = w.yaw + Math.PI;
          break;
        }
        case WS.Flee: {
          const h = home();
          go(h.x, h.z, 7);
          if (w.t > 2.6) { if (w.scares >= 2 || leave) w.st = WS.Gone; else { w.st = WS.Creep; w.t = -1.5; } }
          break;
        }
      }
    }
    if (this.wolves.every((w) => w.st === WS.Gone)) { this.wolves = []; this.emit('wolvesgone'); }
  }

  private stepRocks() {
    for (const b of this.boulders) {
      if (b.done || this.time < b.t) continue;
      b.done = true;
      for (const p of this.on) if (hypot(p.x - b.x, p.z - b.z) < 1.7 && Math.abs(p.y - b.y) < 3 && p.st !== PS.Hang && p.st !== PS.Ladder) {
        const d = hypot(p.x - b.x, p.z - b.z) || 1;
        this.tumble(p, ((p.x - b.x) / d) * 3.5, 4, ((p.z - b.z) / d) * 3.5, 1.7);
      }
      const c = this.cart, l = c.local(b.x, c.y, b.z);
      if (Math.abs(l.x) < 1.6 && Math.abs(l.z) < 2.3 && Math.abs(c.y - b.y) < 3 && !c.frozen) {
        const s = l.x > 0 ? -1 : 1;
        c.body.applyImpulseAtPoint({ x: c.right.x * s * 380, y: -500, z: c.right.z * s * 380 }, c.at(-s * 0.9, 1.2, l.z * 0.5), true);
        this.impact(4.2, ++this.fallHits > 2);
      }
    }
    if (this.boulders.length && this.boulders.every((b) => b.done)) this.boulders = [];
  }

  /** Seconds after the start at which the snow front reaches a point. */
  static front(x: number, z: number) { return AVAL.warn + ((x - AVAL.ox) * AVAL.dx + (z - AVAL.oz) * AVAL.dz + 46) / AVAL.speed; }
  sheltered(x: number, z: number) { return this.props.shelters.some((s) => hypot(x - s.x, z - s.z) < s.r); }
  private avalHit = 0;
  private stepAvalanche(dt: number) {
    const a = this.S.aval;
    if (!a) { this.avalHit = 0; return; }
    const t = this.time - a.t0;
    const inZone = (x: number, z: number, y: number) => { const n = -z; return n > 548 && n < 612 && x > -46 && x < 54 && y > 82; };
    const c = this.cart;
    if (t > Sim.front(c.x, c.z) && !(this.avalHit & 16)) {
      this.avalHit |= 16;
      if (inZone(c.x, c.z, c.y) && !this.sheltered(c.x, c.z)) {
        this.on.forEach((p) => { if (p.st === PS.Grip) this.tumble(p, AVAL.dx * 11, 3, AVAL.dz * 11, 2.6); });
        this.S.wedge = false; if (this.S.tools[Tool.Wedge].st === 'used') this.hook(Tool.Wedge);
        this.S.rope = { cart: false, anchor: -1 }; if (this.S.tools[Tool.Rope].st === 'used') this.hook(Tool.Rope);
        this.parked = false;
        this.snowPush = 2.1; this.damage(15); this.emit('buried', { x: c.x, y: c.y, z: c.z });
      }
    }
    for (const p of this.on) {
      const bit = 1 << p.id;
      if (this.avalHit & bit || t < Sim.front(p.x, p.z)) continue;
      this.avalHit |= bit;
      if (inZone(p.x, p.z, p.y) && !this.sheltered(p.x, p.z) && p.st !== PS.Lost) this.tumble(p, AVAL.dx * 13, 4.5, AVAL.dz * 13, 2.6);
    }
    if (t > AVAL.warn + 9) { this.S.aval = null; }
    void dt;
  }

  // ---------------------------------------------------------------- progress
  private stepProgress(dt: number, sp: (typeof ROUTE)[0]) {
    const S = this.S, c = this.cart;
    const onRoute = hypot(c.x - sp.x, c.z - sp.z) < 8 && Math.abs(c.y - sp.y) < 1.6 && !S.lift.line;
    if (onRoute && sp.s > S.best) S.best = sp.s;
    if (onRoute) for (const w of this.props.waystones) {
      if (S.wsMask[w.id >> 5] & (1 << (w.id & 31))) continue;
      if (Math.abs(sp.s - w.s) < 3.5 && !S.tipped) {
        const m = [...S.wsMask]; m[w.id >> 5] |= 1 << (w.id & 31); S.wsMask = m;
        if (w.id > S.ws || w.id === 0) S.ws = w.id;
        this.emit('waystone', { i: w.id, x: w.x, y: w.y, z: w.z });
      }
    }
    // Camps.
    const k = this.props.camps.findIndex((q, i) => hypot(c.x - CAMPS[i].e, c.z + CAMPS[i].n) < CAMPS[i].r && Math.abs(c.y - CAMPS[i].h) < 2 && q);
    if (k < 0) { S.inCamp = -1; this.campT = 0; if (this.healed >= 0 && hypot(c.x - CAMPS[this.healed].e, c.z + CAMPS[this.healed].n) > 16) this.healed = -1; } else {
      this.campT = c.speed < 0.3 ? this.campT + dt : 0;
      // Reaching a camp counts at once, the rest by the fire needs a stop.
      const first = !(S.campMask & (1 << k));
      if (first || (this.campT > 0.5 && S.inCamp !== k)) {
        if (this.campT > 0.5) S.inCamp = k;
        S.campMask |= 1 << k;
        if (k > S.camp) S.camp = k;
        if (this.campT > 0.5 && this.healed !== k) { this.healed = k; this.giant.stir(-25); S.bell = Math.min(100, S.bell + LEVELS[S.level].heal); }
        this.noise = 0;
        this.emit('camp', { i: k, v: first ? 1 : 0, x: this.props.camps[k].fx, y: this.props.camps[k].fy, z: this.props.camps[k].fz });
        if (first) this.teach('camp', 'Rest by the fire, or spend bronze scraps at the workbench.');
        this.onSave(this.saveData());
      }
    }
    // Plates hold their cages open while something rests on them.
    let open = 0;
    for (const q of this.props.scraps) if (q.kind === 'plate') {
      const down = this.on.some((p) => hypot(p.x - q.px, p.z - q.pz) < 1 && Math.abs(p.y - q.py) < 1) || S.tools.some((t) => t.st === 'ground' && hypot(t.x - q.px, t.z - q.pz) < 1.15);
      if (down) open |= 1 << q.id;
    }
    if (open !== S.open) { this.emit('plate', { v: open }); S.open = open; }
    const lan = S.tools[Tool.Lantern];
    for (const q of this.props.scraps) {
      if (S.scraps & (1 << q.id)) continue;
      if (q.kind === 'plate' && !(open & (1 << q.id))) continue;
      if (q.kind === 'lantern' && !(lan.st === 'held' && hypot(this.players[lan.p].x - q.x, this.players[lan.p].z - q.z) < 6)) continue;
      const p = this.on.find((o) => hypot(o.x - q.x, o.z - q.z) < 1.25 && Math.abs(o.y + 0.7 - q.y) < 1.5 && o.st === PS.Walk);
      if (p) { S.scraps |= 1 << q.id; S.wallet++; this.emit('scrap', { p: p.id, i: q.id, x: q.x, y: q.y, z: q.z }); }
    }
    // Lines that teach at the right moment.
    if (S.phase === 'run') {
      if (S.time > 1.5) this.teach('push', 'Press E at a glowing handle, then push together.');
      if (sp.s > S_.gate + 95 && sp.zone === 0) this.teach('wedgehint', 'The wedge on the cart holds it on any slope.');
      if (sp.zone === 1 && sp.s > 300) this.teach('ramp', 'Steep ramp ahead. Letting go means rolling back.');
      const L = LIFTS[0];
      if (hypot(c.x - L.e, c.z + L.n) < 9 && c.y < 30) this.teach('lift', 'Take the pulley from the cart and mount it on the timber frame.');
      if (sp.zone === 2 && sp.s > routeLedge) this.teach('rope', 'A rope from the cart to a stone post stops a fall.');
      if (sp.zone === 3) this.teach('dark', 'Somebody should carry the lantern.');
      if (sp.zone === 1 && sp.s > 306 && this.trouble.L.pack >= 0 && S.level > 0 && !this.ambush) { this.ambush = true; if (!this.wolves.length && sp.s < 330) this.spawnWolves(); }
      if (sp.zone === 4) this.teach('snow', 'Quiet now. Everybody move slowly.');
    }
  }

  private stepTools(dt: number) {
    const S = this.S, c = this.cart;
    S.tools.forEach((t, i) => {
      if (t.st !== 'ground') return;
      t.t += dt;
      if (t.t > 20 || hypot(t.x - c.x, t.z - c.z) > 25) { this.hook(i); this.emit('toolback', { i }); }
    });
    // A tied rope is taken along when the cart was moved away by magic or lift.
    if (S.rope.cart && S.rope.anchor >= 0) { const a = this.props.anchors[S.rope.anchor]; if (dist3d(a, c) > ropeLength(this) + 6) { S.rope = { cart: false, anchor: -1 }; this.hook(Tool.Rope); } }
    void HOOKS; void cartPoint;
  }

  // ---------------------------------------------------------------- the ending
  private endYaw = 0; private ambush = false;
  private stepEnding(dt: number) {
    const S = this.S, c = this.cart, e = S.end;
    if (e.step === 0) {
      if (S.phase === 'run' && hypot(c.x - TOWER.e, c.z + TOWER.n) < 1.5 && Math.abs(c.y - TOWER.h) < 1.2) {
        for (const p of this.on) this.release(p, false);
        this.endYaw = c.yaw;
        S.phase = 'ending'; S.wedge = false; S.rope = { cart: false, anchor: -1 };
        this.noise = 0; S.aval = null; this.wolves = [];
        S.tools.forEach((t, i) => { if (t.st !== 'held') this.hook(i); });
        S.end = { step: 1, t: 0, gripped: 0, swing: 0 };
        this.emit('locked', { x: c.x, y: c.y, z: c.z });
        this.emit('teach', { s: 'Mount the pulley and lift the bell to its hook.' });
      }
      return;
    }
    e.t += dt;
    if (e.step === 3) {
      const g = this.on.filter((p) => p.st === PS.BellRope).length;
      if (g !== e.gripped) S.end = { ...e, gripped: g };
      if (g >= this.on.length && g > 0) {
        const times = this.on.map((p) => this.ringTimes[p.id]);
        const last = Math.max(...times), first = Math.min(...times);
        if (last > this.time - 0.05 && first > 0 && last - first <= 1) {
          S.end = { ...S.end, step: 4, t: 0 };
          this.emit('finalring', { x: c.x, y: TOWER.h + 10, z: c.z, v: S.bell });
        } else if (last > 0 && this.time - last > 1 && this.time - last < 1 + dt * 1.5) {
          S.end = { ...S.end, swing: S.end.swing + 1 };
          this.emit('miss', { x: c.x, y: TOWER.h + 10, z: c.z });
        }
      }
    } else if (e.step === 4 && e.t > 24) {
      S.end = { ...S.end, step: 5, t: 0 }; S.phase = 'results';
      this.emit('results');
    }
  }
}
void GALE;
const EAR_GAIN = [1.25, 1.7, 2];
const routeLedge = routeS(-38, 41.6, 380.2);
void wrapAngle;

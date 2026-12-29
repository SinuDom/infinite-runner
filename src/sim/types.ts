import type { V3 } from '../core/math.ts';

export const TICK = 1 / 60;
export const enum PS { Walk, Grip, Tumble, GetUp, Hang, PullUp, Ladder, Line, Sit, Dragged, Pant, Lost, BellRope, Ride, Carry }
export const enum Tool { Rope, Wedge, Lantern, Pulley }
export const TOOL_NAMES = ['Rope', 'Wedge', 'Lantern', 'Pulley'];
export const SHOUTS = ['Pull!', 'Stop!', 'Let go!', 'Help!', 'Shhh!', 'Ha ha!', 'Wave', 'Dance', 'Sit', 'Point'];
/** From here on the wheel holds silent gestures: they make no noise and scare nobody. */
export const GESTURES = 6;

export interface UpgradeInfo { name: string; price: number; text: string }
export const UPGRADES: UpgradeInfo[] = [
  { name: 'Wool Wrap', price: 4, text: '30 percent less noise from impacts' },
  { name: 'Iron Rims', price: 3, text: 'Better grip on wet rock, snow and ice' },
  { name: 'Long Rope', price: 3, text: 'The rope reaches 22 metres' },
  { name: 'Ratchet', price: 4, text: 'A loose pulley line sinks slowly' },
  { name: 'Hand Brake', price: 5, text: 'One bracing player holds any slope' },
  { name: 'Leaf Springs', price: 5, text: '40 percent less impact damage' },
];
export const enum Up { Wool, Rims, LongRope, Ratchet, Brake, Springs }

export interface Porter { name: string; color: string; hex: number }
export const PORTERS: Porter[] = [
  { name: 'Bram', color: '#d9642e', hex: 0xd9642e },
  { name: 'Suri', color: '#2f9f9a', hex: 0x2f9f9a },
  { name: 'Pell', color: '#8a4a86', hex: 0x8a4a86 },
  { name: 'Odo', color: '#dba92f', hex: 0xdba92f },
];

/** Held buttons, sent as bits. */
export const enum B { Run = 1, Jump = 2, Brace = 4, Interact = 8, Use = 16 }
export interface Input { mx: number; my: number; yaw: number; b: number }

/** One-off orders: sent reliably, executed once. */
export type Cmd =
  | { t: 'grip' } | { t: 'interact' } | { t: 'use' } | { t: 'shove' } | { t: 'stow' }
  | { t: 'shout'; i: number } | { t: 'ping'; x: number; y: number; z: number }
  | { t: 'buy'; i: number } | { t: 'return' } | { t: 'jump' } | { t: 'heave' } | { t: 'level'; v: number } | { t: 'ready'; v: boolean };

export interface PlayerDyn {
  id: number;
  x: number; y: number; z: number; yaw: number;
  vx: number; vy: number; vz: number;
  st: PS; t: number;       // state and time in it
  handle: number;          // handle, ladder or line slot
  stam: number;
  ground: boolean;
  mx: number; my: number; b: number;
}
export interface PlayerInfo { id: number; name: string; porter: number; on: boolean; ready: boolean }

export interface CartDyn { x: number; y: number; z: number; qx: number; qy: number; qz: number; qw: number; vx: number; vy: number; vz: number; speed: number; steer: number; strain: number }
export interface Wolf { x: number; y: number; z: number; yaw: number; st: number; t: number; target: number; scares: number; sp: number }
export const enum WS { Creep, Crouch, Leap, Drag, Flee, Gone }

export interface ToolState { st: 'hook' | 'held' | 'ground' | 'used' | 'gone'; p: number; x: number; y: number; z: number; t: number }
export interface Stats { letgo: number; fall: number; falls: number; bites: number; shouts: number; push: number; rescues: number; wedges: number; heaves: number; ride: number; rolls: number; catches: number; fixes: number; shoves: number; tickles: number; seen: number; drops: number; carried: number }
export const newStats = (): Stats => ({ letgo: 0, fall: 0, falls: 0, bites: 0, shouts: 0, push: 0, rescues: 0, wedges: 0, heaves: 0, ride: 0, rolls: 0, catches: 0, fixes: 0, shoves: 0, tickles: 0, seen: 0, drops: 0, carried: 0 });

/** A boulder on its way down the path. Its place follows from the time, see rollAt(). */
export interface Roll { id: number; t: number; s: number; v: number; lat: number; off: number; side: number }
/** The thieving bird: flying in 0, on its way to or at a perch 1, leaving 3. */
export interface Thief { tool: number; st: number; t: number; d: number; x: number; y: number; z: number; tx: number; ty: number; tz: number; hops: number }

/** Slow state. Every top-level key is compared and sent on its own when it changes. */
export interface Shared {
  phase: 'lobby' | 'run' | 'ending' | 'results';
  players: PlayerInfo[];
  time: number;
  best: number;             // furthest progress along the route, drives the light
  gate: number;             // 0 closed, 1 open
  bell: number;
  tools: ToolState[];
  rope: { cart: boolean; anchor: number };
  wedge: boolean;
  tipped: boolean;
  runaway: boolean;
  lift: { frame: number; line: boolean; y: number; ph: 'idle' | 'up' | 'hold' | 'in' | 'done'; t: number };
  ws: number; wsMask: number[];
  camp: number; campMask: number; inCamp: number;
  scraps: number; wallet: number; open: number;   // open: cages held open by their plate
  up: number;
  aval: { t0: number } | null;
  ice: { t: number; broken: boolean };
  end: { step: number; t: number; gripped: number; swing: number };
  stats: Stats[];
  falls: number;
  returning: number;        // seconds until the cart returns to its waystone, 0 when idle
  stuck: boolean;
  teach: string[];
  level: number;            // 0 Stroll, 1 Climb, 2 Legend
  storm: number;            // route metre the storm has reached, -999 without one
  forge: number;            // reforges left, -1 without a limit
  lost: boolean;
  beat: { t: number; combo: number };   // moment of the next heave on the simulation clock
  wheel: { i: number; t: number } | null;
  thief: Thief | null;
  rolls: Roll[];
  gale: number;             // start of the warning, 0 without wind
  clapper: number;          // since when the clapper is loose, 0 when fast
  /** The sleeping giant. up: until when each finger stays lifted. open, eye, twitch: moments they began, 0 when not. */
  giant: { mood: number; up: number[]; open: number; done: boolean; eye: number; twitch: number };
  /** The bell on poles. i: which boards, step 0 on the cart, 1 on the poles, 2 going back. done: bits of finished places. fall: moment it broke loose. */
  carry: { i: number; step: number; t: number; done: number; fall: number };
  code: string;
}
/** The frame with the bell: route metre, offset to the right, heading, swing forward and sideways, lifted 0..1, speed, and the metre of the empty cart. */
export interface RigDyn { s: number; lat: number; yaw: number; a: number; b: number; h: number; v: number; cs: number }

export interface GameEvent { k: string; x?: number; y?: number; z?: number; p?: number; v?: number; i?: number; s?: string; a?: any }

/** Everything drawing, sound and interface need to know. Host and guests fill the same shape. */
export interface World {
  S: Shared;
  time: number;             // simulation clock
  noise: number;
  cart: CartDyn;
  players: PlayerDyn[];
  wolves: Wolf[];
  rig: RigDyn;
  righting: number;         // 0..1 progress of a shared hold action
}
export type { V3 };

/**
 * One run of the game as this browser sees it. Alone or as host the rules run here; as a guest the rules
 * run at the host, and this side only predicts its own walking and smooths everything else.
 */
import * as THREE from 'three';
import { fingerWalls } from '../sim/giant.ts';
import { BUILD, CONFIG } from '../config.ts';
import { clamp, damp, dist3d, hypot, lerp } from '../core/math.ts';
import { newer, packFrame, packInput, stateKeys, unpackFrame, unpackInput, type Msg } from '../net/protocol.ts';
import { RtcLink, type Link } from '../net/rtc.ts';
import { room, RoomError } from '../net/signal.ts';
import { RAPIER } from '../sim/phys.ts';
import { findHandle, ropeLength } from '../sim/actions.ts';
import { newMob, type Mob } from '../sim/mover.ts';
import { Sim, windOn, type SaveData } from '../sim/sim.ts';
import { B, PS, TICK, Tool, type Cmd, type GameEvent, type Input, type Shared } from '../sim/types.ts';
import type { Props } from '../world/props.ts';
import { nearestRoute } from '../world/route.ts';
import type { Terrain } from '../world/terrain.ts';
import { capture, View, type Frame } from './view.ts';

export type Mode = 'title' | 'practice' | 'host' | 'guest';
interface Peer { link: Link; id: number; sent: Record<string, string>; seq: number; ack: number; full: number; token: string; born: number; heard: number }
const rid = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => (b % 36).toString(36)).join('') + Date.now().toString(36);
const token = () => { let t = ''; try { t = sessionStorage.getItem('carry-the-bell.token') ?? ''; if (!t) { t = rid(); sessionStorage.setItem('carry-the-bell.token', t); } } catch { t ||= rid(); } return t; };
const now = () => performance.now() / 1000;

export class Session {
  view: View; me = 0; paused = false; waiting = false; closed = ''; code = ''; roomOpen = false; onEvent: (e: GameEvent) => void = () => {}; onReset: () => void = () => {}; onNote: (s: string) => void = () => {}; onSave: (d: SaveData) => void = () => {};
  /** Extra stillness after a heavy hit, in seconds. */
  freeze = 0; stats = { down: 0, up: 0, rtt: 0, corrections: 0 };
  private acc = 0; private a: Frame; private b: Frame; private kin = false;
  constructor(public mode: Mode, public sim: Sim, public props: Props, public terrain: Terrain) {
    this.view = new View(sim.S); sim.practice = mode === 'practice'; this.a = this.b = capture(sim); this.view.blend(this.a, this.b, 1); sim.onSave = (d) => this.onSave(d);
  }
  get S(): Shared { return this.view.S; }
  get own() { return this.view.players[this.me]; }
  /** How far ahead of the picture an order from here takes effect, so guests hit the beat too. */
  get lead() { return this.mode === 'guest' ? this.delay + this.stats.rtt : 0; }
  get isHost() { return this.mode === 'host' || this.mode === 'practice'; }

  // ---------------------------------------------------------------- orders
  private echo: string[] = [];
  command(c: Cmd) {
    if (this.mode === 'guest') {
      this.link?.send({ k: 'cmd', c } satisfies Msg); const p = this.own;
      if (c.t === 'grip') { if (p.st === PS.Grip || p.st === PS.Carry) this.guess = { st: PS.Walk, handle: -1, t: now() }; else if (p.st === PS.Walk) { const h = findHandle(this.view, p); if (h && h.id !== 'corner' && !this.S.runaway && Math.abs(this.view.cart.speed) < 4) this.guess = { st: PS.Grip, handle: h.i, t: now() }; } }
      // Show the own gesture at once, the echo from the host is skipped.
      if (c.t === 'shout' && now() - this.lastShout > 1) { this.lastShout = now(); this.local({ k: 'shout', p: this.me, i: c.i, x: p.x, y: p.y + 1.6, z: p.z }); }
      if (c.t === 'ping') this.local({ k: 'ping', p: this.me, x: c.x, y: c.y, z: c.z });
      if (c.t === 'grip' && this.guess?.st === PS.Grip) this.local({ k: 'grip', p: this.me, i: this.guess.handle, x: p.x, y: p.y, z: p.z });
      if (c.t === 'heave' && p.st === PS.Grip) this.local({ k: 'hup', p: this.me, x: p.x, y: p.y + 1.2, z: p.z });
      if (c.t === 'shove' && p.st === PS.Walk) this.local({ k: 'shove', p: this.me, x: p.x, y: p.y, z: p.z });
    } else this.sim.command(this.me, c);
  }
  private lastShout = -9;
  private local(e: GameEvent) { this.echo.push(e.k); setTimeout(() => { const i = this.echo.indexOf(e.k); if (i >= 0) this.echo.splice(i, 1); }, 1200); this.tellEvent(e); }
  /** One bad event must not swallow the ones behind it. */
  private tellEvent(e: GameEvent) { try { this.onEvent(e); } catch (x) { console.error(x); } }

  // ---------------------------------------------------------------- one picture
  update(dt: number, input: Input) {
    if (this.mode === 'guest') { this.guestUpdate(dt, input); return; }
    if (this.freeze > 0) { this.freeze -= dt; dt = 0; }
    if (!this.paused) {
      const me = this.sim.players[this.me]; if (this.mode !== 'title') me.input = input;
      this.acc = Math.min(this.acc + dt, 0.1);
      while (this.acc >= TICK) {
        this.acc -= TICK; for (const p of this.peers) { const q = this.sim.players[p.id]; const i = this.inputs[p.id]; if (i) { if (now() - p.heard > 0.4) i.mx = i.my = i.b = 0; q.input = i; } }
        this.sim.step(); this.a = this.b; this.b = capture(this.sim);
        const ev = this.sim.events.splice(0); if (ev.length) { if (this.peers.length) this.outbox.push(...ev); for (const e of ev) this.tellEvent(e); }
      }
    }
    this.view.S = this.sim.S; this.view.blend(this.a, this.b, clamp(this.acc / TICK, 0, 1)); this.hostSend(dt);
  }

  // ================================================================ host
  peers: Peer[] = []; private pending = new Set<RtcLink>(); private inputs: Record<number, Input> = {}; private outbox: GameEvent[] = []; private key = ''; private polling = 0; private openUntil = Infinity; private beat = 0; private fastT = 0; private slowT = 0; private seqOut = 0; private kept = new Map<string, number>(); private dead = false;
  async openRoom() { const r = await room.create(BUILD); if (this.dead) { void room.close(r.code, r.key).catch(() => {}); return ''; } this.code = r.code; this.key = r.key; this.sim.S.code = r.code; this.roomOpen = true; this.openUntil = Infinity; this.beat = now(); this.poll(); return r.code; }
  /** Let somebody in again, for two minutes. */
  async reopen() {
    if (this.mode !== 'host' || !this.key) return; this.openUntil = now() + CONFIG.reopenSeconds; const was = this.roomOpen; this.roomOpen = true;
    try { await room.open(this.code, this.key, true); if (!was || !this.polling) this.poll(); } catch { this.roomOpen = false; this.onNote('The room could not be reopened. Check your connection.'); }
  }
  private async shut() { if (!this.roomOpen) return; this.roomOpen = false; clearTimeout(this.polling); this.polling = 0; try { await room.open(this.code, this.key, false); } catch { /* it expires by itself */ } }
  private poll = () => {
    clearTimeout(this.polling); this.polling = setTimeout(async () => {
      if (this.dead || !this.roomOpen) { this.polling = 0; return; }
      if (now() > this.openUntil || this.S.players.every((p) => p.on)) { this.polling = 0; void this.shut(); return; }
      try { const r = await room.poll(this.code, this.key); for (const j of r.joins) void this.welcome(j.id, j.offer); } catch (e) { if (e instanceof RoomError && e.code === 'missing' && this.S.phase === 'lobby') { try { await room.open(this.code, this.key, true); } catch { /* try again next time */ } } }
      this.poll();
    }, CONFIG.pollSeconds * 1000) as any;
  };
  private async welcome(id: string, offer: string) {
    const l = new RtcLink(); this.pending.add(l); const t = setTimeout(() => { if (!l.open) { this.pending.delete(l); l.close(); } }, 20000);
    l.onMsg = (m) => { if (m.k === 'hello') { clearTimeout(t); this.pending.delete(l); this.admit(l, m); } };
    try { const answer = await l.answer(offer); await room.answer(this.code, this.key, id, answer); } catch { this.pending.delete(l); l.close(); }
  }
  /** Also used by the tests with a link that never leaves the page. */
  admit(l: Link, m: Extract<Msg, { k: 'hello' }>) {
    const no = (why: 'version' | 'full' | 'closed') => { l.send({ k: 'no', why } satisfies Msg); setTimeout(() => l.close(), 400); };
    if (m.v !== BUILD) return no('version'); if (this.S.phase === 'results') return no('closed');
    const tok = String(m.token ?? '').slice(0, 40); const twin = this.peers.find((p) => p.token === tok); if (twin) { twin.link.close(); this.drop(twin); }
    const keep = this.kept.get(tok), want = keep !== undefined && !this.S.players[keep].on ? keep : -1; if (this.S.players.every((p) => p.on)) return no('full');
    const name = cleanName(m.name) || 'Porter', porter = clamp(Math.floor(+m.porter) || 0, 0, 3), id = this.sim.join(name, porter, want); if (id < 0) return no('full');
    this.kept.set(tok, id); const p: Peer = { link: l, id, sent: stateKeys(this.sim.S), seq: -1, ack: 0, full: 0, token: tok, born: now(), heard: now() }; this.peers.push(p); this.inputs[id] = { mx: 0, my: 0, yaw: 0, b: 0 };
    l.onMsg = (q) => this.hostMsg(p, q); l.onFast = (b) => this.hostFast(p, b); l.onClose = () => this.drop(p);
    l.send({ k: 'welcome', id, S: this.sim.S, token: tok, time: this.sim.time } satisfies Msg); if (this.paused) l.send({ k: 'wait', on: true });
    if (this.S.players.every((q) => q.on)) void this.shut();
  }
  private drop(p: Peer) {
    const i = this.peers.indexOf(p); if (i < 0) return; this.peers.splice(i, 1); delete this.inputs[p.id]; const name = this.S.players[p.id].name; this.sim.leave(p.id); this.sim.players[p.id].claim = null; if (this.dead) return;
    this.onNote(this.S.phase === 'lobby' ? `${name} left.` : `${name} left. The room is open again for 2 minutes.`); if (this.S.phase !== 'lobby') void this.reopen(); else if (!this.roomOpen) { this.openUntil = Infinity; this.roomOpen = true; void room.open(this.code, this.key, true).then(this.poll, this.poll); }
  }
  private hostMsg(p: Peer, m: Msg) {
    if (m.k === 'cmd' && m.c && typeof m.c.t === 'string') { if (m.c.t === 'ping' && ![m.c.x, m.c.y, m.c.z].every((v) => Number.isFinite(+v))) return; if (this.paused && m.c.t !== 'ready') return; this.sim.command(p.id, m.c); }
    else if (m.k === 'porter' && this.S.phase === 'lobby') this.setPorter(p.id, m.porter);
    else if (m.k === 'ping') p.link.send({ k: 'pong', t: m.t }); else if (m.k === 'bye') { p.link.close(); this.drop(p); }
  }
  private hostFast(p: Peer, b: ArrayBuffer) { const m = unpackInput(b); if (!m || (p.seq >= 0 && !newer(m.seq, p.seq))) return; p.seq = p.ack = m.seq; p.heard = now(); this.inputs[p.id] = { mx: clamp(m.i.mx, -1, 1), my: clamp(m.i.my, -1, 1), yaw: m.i.yaw, b: m.i.b & 31 }; this.sim.players[p.id].claim = m.p ? { ...m.p, age: 0 } : null; }
  setPorter(id: number, porter: number) { if (this.mode === 'guest') { this.link?.send({ k: 'porter', porter }); return; } const P = this.sim.S.players; if (!Number.isInteger(porter) || !(porter >= 0 && porter < 4) || P.some((q) => q.on && q.porter === porter)) return; P[id].porter = porter; }
  private hostSend(dt: number) {
    if (this.mode !== 'host') return; this.fastT += dt; this.slowT += dt;
    if (now() - this.beat > 240 && this.key) { this.beat = now(); void room.open(this.code, this.key, this.roomOpen).catch(() => {}); }
    if (!this.peers.length) { this.outbox.length = 0; return; }
    if (this.outbox.length) { const e = this.outbox.splice(0).map(short), m = { k: 'ev', e, t: now() }; for (const p of this.peers) p.link.send(m); this.slowT = 1; }
    if (this.slowT > 0.09) { this.slowT = 0; const k = stateKeys(this.sim.S); for (const p of this.peers) { const all = now() - p.full > 2, d: any = {}; let n = 0; if (all) p.full = now(); for (const q in k) if (all || k[q] !== p.sent[q]) { d[q] = JSON.parse(k[q]); n++; } p.sent = k; if (n) p.link.send({ k: 'S', d }); } }
    if (this.fastT >= 0.05) { this.fastT = Math.min(this.fastT - 0.05, 0.05); const f = capture(this.sim), c = now(); for (const p of this.peers) p.link.fast(packFrame(f, this.sim.S.players, ++this.seqOut, p.ack, c)); }
  }
  begin(save?: SaveData) { this.sim.start(save); if (this.mode === 'host') void this.shut(); }
  /** The browser hides the host's tab: the world waits for everybody. */
  setPaused(on: boolean) { if (this.mode === 'guest' || on === this.paused) return; this.paused = on; for (const p of this.peers) p.link.send({ k: 'wait', on }); this.acc = 0; }
  /** A fresh mountain with the same people. */
  again(sim: Sim) {
    const old = this.sim, P = old.S.players.map((p) => ({ ...p })); this.sim = sim; sim.practice = this.mode === 'practice'; sim.onSave = (d) => this.onSave(d); for (const p of P) if (p.on) sim.join(p.name, p.porter, p.id); sim.S.code = this.code; sim.events.length = 0; this.outbox.length = 0;
    this.view.S = sim.S; this.a = this.b = capture(sim); this.view.blend(this.a, this.b, 1); for (const p of this.peers) { p.sent = stateKeys(sim.S); p.link.send({ k: 'welcome', id: p.id, S: sim.S, token: p.token, time: 0 }); } this.onReset(); old.dispose();
    if (this.mode === 'host' && !this.S.players.every((p) => p.on)) { this.openUntil = Infinity; this.roomOpen = true; void room.open(this.code, this.key, true).then(this.poll, this.poll); }
  }

  // ================================================================ guest
  link: Link = null; private buf: { c: number; f: Frame }[] = []; private offs: number[] = []; private off = NaN; private lastSeq = -1; private seqIn = 0; private inT = 0; private mob: Mob = newMob(); private hist: { q: number; x: number; y: number; z: number }[] = []; private guess: { st: PS; handle: number; t: number } = null; private queue: { t: number; at: number; e: GameEvent }[] = []; private shift = new THREE.Vector3(); private wasFree = false; private delay = 0.1; private bad = 0; private heard = now(); private pingT = 0; private prevOwn = new THREE.Vector3(); private accG = 0; private runlock = false;

  /** Join by code. Resolves once the host said welcome. */
  static async join(code: string, name: string, porter: number, make: () => Sim, props: Props, terrain: Terrain): Promise<Session> {
    const l = new RtcLink(), id = rid().slice(0, 24); let stop = false; const end = now() + CONFIG.connectSeconds + 6;
    try {
      const offer = await l.offer(); await room.join(code, id, offer, BUILD); let answer = '';
      while (!answer) { await new Promise((r) => setTimeout(r, CONFIG.pollSeconds * 1000)); if (now() > end) throw new RoomError('unreachable'); answer = (await room.wait(code, id)).answer ?? ''; }
      await l.accept(answer);
      await new Promise<void>((ok, no) => { if (l.open) return ok(); l.onOpen = ok; l.onClose = () => no(new RoomError('unreachable')); setTimeout(() => no(new RoomError('unreachable')), CONFIG.connectSeconds * 1000); });
      return await Session.greet(l, name, porter, make, props, terrain, code);
    } catch (e) { if (!stop) l.close(); stop = true; throw e; }
  }
  static greet(l: Link, name: string, porter: number, make: () => Sim, props: Props, terrain: Terrain, code: string) {
    return new Promise<Session>((ok, no) => {
      const early: any[] = []; const t = setTimeout(() => no(new RoomError('unreachable')), 8000);
      l.onMsg = (m) => { if (m.k === 'no') { clearTimeout(t); no(new RoomError(m.why)); } else if (m.k === 'welcome') { clearTimeout(t); const s = new Session('guest', make(), props, terrain); s.code = code; s.attach(l); s.reset(m); early.forEach((q) => s.guestMsg(q)); ok(s); } else early.push(m); };
      l.send({ k: 'hello', v: BUILD, name, porter, token: token() } satisfies Msg);
    });
  }
  private attach(l: Link) { this.link = l; l.onMsg = (m) => this.guestMsg(m); l.onFast = (b) => this.guestFast(b); l.onClose = () => { if (!this.dead && !this.closed) this.closed = 'The connection to the host was lost.'; }; const b = this.sim.cart.body as RAPIER.RigidBody; b.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true); this.kin = true; }
  private reset(m: Extract<Msg, { k: 'welcome' }>) {
    this.me = m.id; this.view.S = m.S; this.sim.S = m.S; this.buf.length = 0; this.queue.length = 0; this.guess = null; this.lastSeq = -1; this.waiting = false; this.a = null; this.sim.phys.setGate(m.S.gate > 0); this.wasFree = false;
  }
  private guestMsg(m: any) {
    this.heard = now();
    if (m.k === 'S') { const o = this.view.S; if (m.d.end && m.d.end.step === o.end.step && Math.abs(m.d.end.t - o.end.t) < 0.4) m.d.end.t = o.end.t; if (m.d.ice && Math.abs(m.d.ice.t - o.ice.t) < 0.2) m.d.ice.t = o.ice.t; if (m.d.time !== undefined && m.d.phase === undefined && Math.abs(m.d.time - o.time) < 1.5) delete m.d.time; Object.assign(o, m.d); if (m.d.gate !== undefined) this.sim.phys.setGate(m.d.gate > 0); }
    else if (m.k === 'ev') { for (const e of m.e as GameEvent[]) { const i = this.echo.indexOf(e.k); if (e.p === this.me && i >= 0) { this.echo.splice(i, 1); continue; } this.queue.push({ t: m.t, at: now(), e }); } }
    else if (m.k === 'wait') this.waiting = m.on === true; else if (m.k === 'bye') { this.closed = 'The host has left. Thank you for carrying.'; this.link.close(); }
    else if (m.k === 'pong') this.stats.rtt = lerp(this.stats.rtt || now() - m.t, now() - m.t, 0.3); else if (m.k === 'welcome') { this.reset(m); this.onReset(); }
  }
  private guestFast(b: ArrayBuffer) {
    const u = unpackFrame(b); if (!u) return; this.heard = now(); if (this.lastSeq >= 0 && !newer(u.seq, this.lastSeq)) return; this.lastSeq = u.seq; const f = u.frame; const old = this.buf.length ? this.buf[this.buf.length - 1].f : null; for (let i = 0; i < 4; i++) f.players[i] ??= old?.players[i] ?? { ...this.view.players[i] };
    // The smallest delay seen lately tells how far both clocks are apart.
    const d = now() - u.clock; this.offs.push(d); if (this.offs.length > 60) this.offs.shift(); const lo = Math.min(...this.offs), hi = [...this.offs].sort((a, c) => a - c)[Math.floor(this.offs.length * 0.92)]; this.off = Number.isNaN(this.off) ? lo : lerp(this.off, lo, 0.1); this.delay = lerp(this.delay, clamp(0.075 + (hi - lo) * 1.1, 0.1, 0.26), 0.04);
    this.buf.push({ c: u.clock, f }); while (this.buf.length > 24) this.buf.shift();
    // Compare the host's opinion with where this porter was at that input.
    const p = f.players[this.me], h = this.hist.find((q) => q.q === u.ack); while (this.hist.length && this.hist[0] && newer(u.ack, this.hist[0].q)) this.hist.shift();
    if (p.st === PS.Walk && this.wasFree && h) { const ex = p.x - h.x, ey = p.y - h.y, ez = p.z - h.z, e = Math.hypot(ex, ey, ez); this.bad = e > 1.5 ? this.bad + 1 : 0; if (e > 5 || this.bad > 5) { this.move(p.x, p.y, p.z); this.stats.corrections++; this.bad = 0; this.hist.length = 0; } else if (e > 0.3) { const k = 0.12; this.mob.x += ex * k; this.mob.z += ez * k; this.mob.y += ey * k; for (const q of this.hist) { q.x += ex * k; q.y += ey * k; q.z += ez * k; } } }
  }
  private move(x: number, y: number, z: number) { this.shift.add(new THREE.Vector3(this.mob.x - x, this.mob.y - y, this.mob.z - z)); if (this.shift.length() > 6) this.shift.set(0, 0, 0); Object.assign(this.mob, { x, y, z }); }
  private guestUpdate(dt: number, input: Input) {
    const t = now(); if (!this.closed && t - this.heard > 9 && !this.waiting) { this.closed = 'The connection to the host was lost.'; this.link.close(); return; } if (!this.buf.length) return;
    if (t - this.pingT > 1) { this.pingT = t; this.link.send({ k: 'ping', t }); }
    const rt = t - this.off - this.delay; let i = this.buf.length - 1; while (i > 0 && this.buf[i].c > rt) i--; const A = this.buf[i], Z = this.buf[Math.min(i + 1, this.buf.length - 1)]; let k = A === Z ? 0 : (rt - A.c) / (Z.c - A.c);
    if (A === Z && i > 0 && !this.waiting) { const Y = this.buf[i - 1], g = A.c - Y.c; k = clamp((rt - Y.c) / g, 0, 1 + 0.12 / g); this.view.blend(Y.f, A.f, k); } else this.view.blend(A.f, Z.f, clamp(k, 0, 1));
    while (this.queue.length && (this.queue[0].t <= rt || t - this.queue[0].at > 0.5)) { const q = this.queue.shift(), e = q.e; if (t - q.at > 1.5 && !LASTING.has(e.k)) continue; this.tellEvent(e); if (e.k === 'shoved' && e.p === this.me && Array.isArray(e.a)) this.knock = { x: +e.a[0] || 0, z: +e.a[1] || 0, t: 0.3 }; if (e.p === this.me && ['shoved', 'tumble', 'bonk', 'spawn', 'yelp'].includes(e.k)) this.guess = null; }
    // Clocks run on between messages.
    const S = this.view.S; if (!this.waiting) { if (S.phase === 'run') S.time += dt; if (S.end.step > 0) S.end.t += dt; }
    // The cart and the stone fingers stand in the way here too.
    fingerWalls(this.sim.phys, S, this.view.time, this.fingers);
    if (this.kin) this.kinematic(this.sim.cart.body);
    const p = this.view.players[this.me], real = this.buf[this.buf.length - 1].f.players[this.me], st = real.st; if (this.guess && (t - this.guess.t > 0.7 || (st === this.guess.st && p.st === this.guess.st && t - this.guess.t > 0.1) || (st !== PS.Walk && st !== PS.Grip && st !== PS.Carry))) this.guess = null;
    const mode = this.guess ? this.guess.st : st, free = mode === PS.Walk && !this.waiting; const before = this.prevOwn.clone();
    if (free) {
      if (!this.wasFree) { const sx = before.x, sy = before.y, sz = before.z; const from = p; const x = this.prevOwn.lengthSq() ? sx : from.x, y = this.prevOwn.lengthSq() ? sy : from.y, z = this.prevOwn.lengthSq() ? sz : from.z; const far = dist3d({ x, y, z }, real) > 2.5; const q = far ? real : { x, y: Math.max(y, real.y), z }; this.mob = newMob(q.x, q.y, q.z); this.mob.yaw = p.yaw; this.mob.ground = real.ground; this.hist.length = 0; this.shift.set(0, 0, 0); this.accG = 0; this.bad = 0; }
      this.accG = Math.min(this.accG + dt, 0.1); if (this.runlock && p.stam > 25) this.runlock = false; if (p.stam <= 1) this.runlock = true;
      while (this.accG >= TICK) { this.accG -= TICK; const ice = hypot(this.mob.x - 51, this.mob.z + 647) < 21.5 && Math.abs(this.mob.y - 106) < 1 ? 0.8 : 1; this.stepOwn(input, ice, !this.runlock && p.stam > 0); this.last2.set(this.last1.x, this.last1.y, this.last1.z); this.last1.set(this.mob.x, this.mob.y, this.mob.z); }
      if (!this.wasFree || this.last1.distanceTo(this.last2) > 1.5) this.last2.copy(this.last1.set(this.mob.x, this.mob.y, this.mob.z)); this.shift.multiplyScalar(1 - damp(9, dt)); const m = this.accG / TICK, o = this.mob;
      p.x = lerp(this.last2.x, this.last1.x, m) + this.shift.x; p.y = lerp(this.last2.y, this.last1.y, m) + this.shift.y; p.z = lerp(this.last2.z, this.last1.z, m) + this.shift.z; p.yaw = o.yaw; p.vx = o.vx; p.vy = o.vy; p.vz = o.vz; p.ground = o.ground; p.st = PS.Walk; if (st !== PS.Walk) p.t = t - (this.guess?.t ?? t); p.handle = -1; p.mx = input.mx; p.my = input.my; p.b = input.b;
    } else { if (this.guess?.st === PS.Grip) { p.st = PS.Grip; p.handle = this.guess.handle; p.t = t - this.guess.t; p.x = this.prevOwn.x; p.y = this.prevOwn.y; p.z = this.prevOwn.z; } if (p.st === PS.Grip) { p.mx = input.mx; p.my = input.my; p.b = input.b; } if (this.wasFree) this.shift.set(before.x - p.x, before.y - p.y, before.z - p.z); this.shift.multiplyScalar(1 - damp(10, dt)); if (p.st !== PS.Grip && this.shift.length() < 6) { p.x += this.shift.x; p.y += this.shift.y; p.z += this.shift.z; } }
    this.prevOwn.set(p.x, p.y, p.z); if (p.st === PS.Grip) { const h = this.gripSpot?.(); if (h) this.prevOwn.copy(h); } this.wasFree = free;
    this.inT += dt; if (this.inT >= 1 / 30 && !this.waiting) { this.inT = Math.min(this.inT - 1 / 30, 1 / 30); const q = ++this.seqIn & 65535; this.link.fast(packInput(q, input, free ? this.mob : null)); if (free) { this.hist.push({ q, x: this.mob.x, y: this.mob.y, z: this.mob.z }); if (this.hist.length > 90) this.hist.shift(); } }
  }
  private fingers: boolean[] = []; private knock = { x: 0, z: 0, t: 0 };
  /** One step of the own porter, with the same pushes and brakes the host applies. */
  private stepOwn(input: Input, ice: number, run: boolean) {
    const m = this.mob, v = this.view, S = v.S, mover = this.sim.players[this.me].mover, w = windOn(S, v.time, m, input.b, Math.max(0, nearestRoute(v.cart.x, v.cart.y, v.cart.z, -1))); let wx = w.x * 1.7, wz = w.z * 1.7;
    if (this.knock.t > 0) { this.knock.t -= TICK; m.vx = wx = this.knock.x; m.vz = wz = this.knock.z; }
    const busy = v.righting > 0.01 && (input.b & B.Interact) !== 0 ? 0.12 : 1, fell = mover.step(m, input, TICK, run, busy * ice, wx, wz); if (fell > 0.6) this.local({ k: 'land', p: this.me, v: fell, x: m.x, y: m.y, z: m.z });
    if (S.rope.cart && S.tools[Tool.Rope].st === 'held' && S.tools[Tool.Rope].p === this.me) { const c = v.cart, dx = m.x - c.x, dz = m.z - c.z, d = hypot(dx, dz), L = ropeLength(v) + 1.6; if (d > L) mover.move(m, (-dx / d) * (d - L), 0, (-dz / d) * (d - L), true); }
  }
  /** The tab is about to sleep: stand still at the host. */
  halt() { if (this.mode === 'guest' && this.link && !this.closed) this.link.fast(packInput(++this.seqIn & 65535, { mx: 0, my: 0, yaw: 0, b: 0 }, this.wasFree ? this.mob : null)); }
  private last1 = new THREE.Vector3(); private last2 = new THREE.Vector3();
  /** Where the drawing puts a gripping player, so that letting go starts from there. */
  gripSpot: () => THREE.Vector3 = null;
  private kinematic(b: RAPIER.RigidBody) { const c = this.view.cart; b.setTranslation({ x: c.x, y: c.y, z: c.z }, false); b.setRotation({ x: c.qx, y: c.qy, z: c.qz, w: c.qw }, false); this.sim.phys.world.step(); }
  leave() {
    this.dead = true; clearTimeout(this.polling); for (const p of this.peers) { p.link.send({ k: 'bye' }); p.link.close(); } for (const l of this.pending) l.close(); if (this.mode === 'host' && this.key) void room.close(this.code, this.key).catch(() => {}); if (this.link) { this.link.send({ k: 'bye' }); this.link.close(); }
  }
  traffic() { let n = 0; for (const p of this.peers) n += p.link.bytes; if (this.link) n += this.link.bytes; return n; }
}
/** Shown even when they arrive late, for example after another tab was open. */
const LASTING = new Set(['unload', 'loaded', 'belldrop', 'handopen', 'handslam', 'handdone', 'quake', 'glare', 'unseen', 'grumpy', 'tickle', 'arrived', 'hush', 'start', 'teach', 'finalring', 'results', 'lost', 'reforged', 'returned', 'camp']);
export const cleanName = (s: unknown) => String(s ?? '').replace(/[^\p{L}\p{N} .'-]/gu, '').trim().slice(0, 12);
/** Events carry only what is needed, with rounded numbers. */
const short = (e: GameEvent) => { const o: any = {}; for (const k in e) { const v = (e as any)[k]; if (v === undefined) continue; o[k] = typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 100) / 100 : v; } return o; };

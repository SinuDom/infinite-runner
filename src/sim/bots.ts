/**
 * Autopilot porters. They use only the inputs and orders a person has, so a full run by bots proves
 * that the mountain can be climbed. Used by the headless tests and by the developer view.
 */
import { clamp, dist2d, hypot, wrapAngle } from '../core/math.ts';
import { LIFTS, TOWER } from '../world/layout.ts';
import { deckPoint, DECKS } from '../world/props.ts';
import { ROUTE, sampleAt } from '../world/route.ts';
import { findAction, heldTool, ladderOf, lineOf } from './actions.ts';
import { boardLat, HAND, PLACES, spot } from '../world/places.ts';
import { CORNERS, HOIST, placeAt, rigPoint } from './carry.ts';
import { EYE, fingerUp } from './giant.ts';
import { HANDLES, HOOKS } from './cart.ts';
import type { Sim } from './sim.ts';
import { BEAT, GALE, rollAt, SEAT, thiefAt } from './trouble.ts';
import { B, PS, Tool } from './types.ts';

interface Mem { cd: number; last: { x: number; z: number }; still: number; dodge: number; side: number }

export class Bots {
  mem: Mem[] = [0, 1, 2, 3].map(() => ({ cd: 0, last: { x: 0, z: 0 }, still: 0, dodge: 0, side: 1 }));
  resting = false;
  wedges = true;
  note = '';
  /** 1 plays like an expert, 0.5 like an average team, 0 ignores everything new. */
  skill = 1; private seed = 7; private beatDone = [0, 0, 0, 0]; private callT = 0; private mind: Record<string, boolean> = {};
  private rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }
  /** Decide once per occasion whether this bot reacts to it. */
  private does(key: string) { return (this.mind[key] ??= this.rnd() < 0.25 + 0.75 * this.skill); }
  constructor(public sim: Sim, public ids: number[]) {}

  private cmd(id: number, t: any, cd = 0.35) {
    const m = this.mem[id];
    if (m.cd > 0) return false;
    m.cd = cd;
    this.sim.command(id, typeof t === 'string' ? { t } as any : t);
    return true;
  }
  /** Walk to a point, around the cart if it is in the way. */
  private go(id: number, x: number, z: number, near = 0.5, b = 0): boolean {
    const p = this.sim.players[id], m = this.mem[id];
    const d = hypot(x - p.x, z - p.z);
    if (d < near) { p.input = { ...p.input, mx: 0, my: 0, b }; return true; }
    let tx = x, tz = z;
    const c = this.sim.cart, a = c.local(p.x, p.y, p.z), g = c.local(x, p.y, z);
    // Corners of a box around the cart.
    const W = 2.0, L = 3.3;
    const inside = (q: any) => Math.abs(q.x) < W - 0.25 && Math.abs(q.z) < L - 0.25;
    if (Math.abs(p.y - c.y) < 2.5 && c.up.y > 0.7) {
      let hit = false;
      for (let k = 0.1; k < 0.95; k += 0.05) { const q = { x: a.x + (g.x - a.x) * k, z: a.z + (g.z - a.z) * k }; if (Math.abs(q.x) < 1.35 && Math.abs(q.z) < 2.0) hit = true; }
      if (hit && !(inside(a) && Math.abs(a.x) < 1)) {
        const cs = [[-W, -L], [W, -L], [W, L], [-W, L]];
        let best = null, bd = 1e9;
        for (const [cx, cz] of cs) {
          let ok = true;
          for (let k = 0; k <= 1; k += 0.05) { const q = { x: a.x + (cx - a.x) * k, z: a.z + (cz - a.z) * k }; if (Math.abs(q.x) < 1.3 && Math.abs(q.z) < 1.95) ok = false; }
          let dd = hypot(cx - a.x, cz - a.z) + hypot(cx - g.x, cz - g.z);
          for (let k = 0; k < 0.97; k += 0.05) { const q = { x: cx + (g.x - cx) * k, z: cz + (g.z - cz) * k }; if (Math.abs(q.x) < 1.3 && Math.abs(q.z) < 1.95) { dd += 9; break; } }
          if (ok && dd < bd && hypot(cx - a.x, cz - a.z) > 0.4) { bd = dd; best = [cx, cz]; }
        }
        if (best) { const q = c.at(best[0], 0, best[1]); tx = q.x; tz = q.z; }
      }
    }
    m.still = hypot(p.x - m.last.x, p.z - m.last.z) < 0.004 ? m.still + 1 : Math.max(0, m.still - 2);
    m.last = { x: p.x, z: p.z };
    if (m.still > 25) { m.dodge = 45; m.side = -m.side; m.still = 0; }
    let yaw = Math.atan2(-(tx - p.x), -(tz - p.z));
    let jump = 0;
    if (m.dodge > 0) { m.dodge--; yaw += m.side * 1.2; if (m.dodge === 20) jump = B.Jump; }
    p.input = { mx: 0, my: d < 1 ? 0.55 : 1, yaw, b: b | jump };
    return false;
  }
  private idle(id: number, b = 0) { this.sim.players[id].input = { ...this.sim.players[id].input, mx: 0, my: 0, b }; }

  private heaving(ids: number[]) {
    const s = this.sim, S = s.S, c = s.cart, g = ids.filter((i) => s.players[i].st === PS.Grip); if (this.skill <= 0 || g.length < ids.filter((i) => s.players[i].st !== PS.Ride).length || !g.length || S.wedge || this.resting || S.gale) return;
    const want = c.slope > 8 || (S.storm > -900 && s.cartS - S.storm < 45 && c.slope > -3); if (!want && !S.beat.combo) return; if (Math.min(...g.map((i) => s.players[i].stam)) < 30) return;
    if (S.beat.t > 0) { for (const i of g) if (this.beatDone[i] !== S.beat.t) { const off = (this.rnd() + this.rnd() - 1) * (1 - this.skill) * 0.9; if (s.time > S.beat.t + off - 0.02) { this.beatDone[i] = S.beat.t; s.command(i, { t: 'heave' }); } } this.callT = s.time; }
    else if (want && s.time - this.callT > 1.6) { this.callT = s.time; for (const i of g) if (this.rnd() < 0.5 + 0.5 * this.skill) s.command(i, { t: 'heave' }); }
  }
  /** Special jobs. Returns true while this bot is busy with one. */
  private job(id: number, k: number, ids: number[]): boolean {
    const s = this.sim, S = s.S, c = s.cart, p = s.players[id], last = k === ids.length - 1; if (this.skill <= 0) return false;
    for (const o of S.rolls) if (!o.off && s.time > o.t && this.does('r' + o.id + id)) { const q = rollAt(o, s.time); if (hypot(q.x - p.x, q.z - p.z) < 2.9) this.cmd(id, 'shove', 0.5); }
    if (S.gale && this.does('g' + S.gale + id)) { const q = s.time - S.gale; if (q > GALE.warn - 0.6 && q < GALE.warn + GALE.blow + 0.1) { if (p.st === PS.Grip || p.st === PS.Walk || p.st === PS.Ride) { this.idle(id, B.Brace); return true; } } }
    if (!last) return false;
    if (p.st === PS.Ride) { this.idle(id); if (!S.clapper || !this.does('c' + S.clapper)) this.cmd(id, 'interact', 0.6); return true; }
    const calm = Math.abs(c.slope) < 9 || S.wedge || ids.length > 2;
    if (S.wheel && calm && this.does('w' + S.wheel.t)) {
      if (p.act?.id === 'fixwheel') { this.idle(id, B.Interact); return true; } if (p.st === PS.Grip) { this.cmd(id, 'grip'); return true; }
      const q = c.at(S.wheel.i % 2 ? 1.75 : -1.75, 0, S.wheel.i < 2 ? -1.08 : 1.08); if (p.st === PS.Walk) { if (this.go(id, q.x, q.z, 0.6)) { this.idle(id, B.Interact); this.cmd(id, 'interact'); } this.note = 'wheel'; return true; }
    }
    if (S.clapper && calm && this.does('c' + S.clapper)) { if (p.st === PS.Grip) { this.cmd(id, 'grip'); return true; } const q = c.at(-1.75, 0, -0.1); if (p.st === PS.Walk) { if (this.go(id, q.x, q.z, 0.6)) { const a = findAction(s, p, s.props); if (a?.id === 'ride') this.cmd(id, 'interact'); else this.go(id, c.x, c.z, 0.2); } this.note = 'clapper'; return true; } }
    if (S.thief && calm && ids.length > 1 && this.does('t' + S.thief.tool + Math.floor(S.time / 60))) { const q = thiefAt(S.thief, s.time); if (S.thief.st === 0 && q.k > 0.8) this.cmd(id, 'shove', 0.5); if (S.thief.st === 1) { if (p.st === PS.Grip) { this.cmd(id, 'grip'); return true; } if (p.st === PS.Walk) { this.go(id, S.thief.tx, S.thief.tz, 0.4); this.note = 'thief'; return true; } } }
    return false;
  }
  step(dt: number) {
    const s = this.sim, S = s.S, c = s.cart;
    for (const m of this.mem) m.cd -= dt;
    this.note = '';
    if (S.phase === 'lobby') return;
    const busy = (id: number) => { const st = s.players[id].st; return st === PS.Tumble || st === PS.GetUp || st === PS.Lost || st === PS.Dragged || st === PS.Pant; };
    const ids = this.ids.filter((i) => S.players[i].on);
    for (const id of ids) {
      const p = s.players[id];
      if (p.st === PS.Hang) { p.input = { ...p.input, b: B.Jump }; }
    }
    // Nothing has moved for a long time: do what people would do and go back to the last waystone.
    if (hypot(c.x - this.wx, c.z - this.wz) > 1.5 || S.lift.line || S.end.step > 0) { this.wx = c.x; this.wz = c.z; this.waitT = 0; } else if ((this.waitT += dt) > 40) { this.waitT = 0; s.command(ids[0], { t: 'return' }); }
    if (S.returning > 0) { ids.forEach((i) => this.idle(i)); return; }
    if (S.end.step > 0) return this.finale(ids);
    if (S.tipped) {
      this.note = 'tipped';
      ids.forEach((i, k) => {
        const p = s.players[i];
        if (busy(i)) return;
        if (p.st === PS.Grip) { this.cmd(i, 'grip'); return; }
        const d = dist2d(p, c);
        if (p.act?.id === 'right') { this.idle(i, B.Interact); return; }
        if (d < 2.5) { this.idle(i, B.Interact); this.cmd(i, 'interact'); } else this.go(i, c.x + (k ? 1.6 : -1.6), c.z + 1.2, 0.3);
      });
      return;
    }
    if (S.giant.eye && this.does('e' + S.giant.eye)) { const q = s.time - S.giant.eye + 0.45; if (q > EYE.warn && q < EYE.warn + EYE.look + 0.5) { this.note = 'eye'; ids.forEach((i) => this.idle(i, s.players[i].st === PS.Carry ? B.Brace : 0)); return; } }
    if (this.carrying(ids, busy)) return; if (this.hand(ids, busy)) return;
    const L = LIFTS.find((l) => hypot(c.x - l.e, c.z + l.n) < 1.25 && c.y < l.top - 1 && c.y > l.bottom - 1.5);
    if (S.lift.line || (L && c.speed < 0.3)) return this.lift(ids, S.lift.line ? S.lift.frame - 1 : LIFTS.indexOf(L), busy);

    // Rest behind the wedge when the arms get tired on a slope.
    const steep = Math.abs(c.slope) > 7;
    const low = Math.min(...ids.map((i) => s.players[i].stam));
    if (!this.resting && steep && low < 34 && this.wedges) { this.resting = true; }
    if (this.resting && ((low > 94 && S.wedge) || (!steep && !S.wedge))) this.resting = false;
    const wb = ids[0];
    const held = heldTool(s, wb);
    const wantWedge = this.wedges && held !== Tool.Wedge && !S.wedge && S.tools[Tool.Wedge].st === 'hook' && (!steep || (this.resting && ids.length > 1)) && c.speed < 3 && !LIFTS.some((l) => hypot(c.x - l.e, c.z + l.n) < 5 && c.y < l.top - 2);

    this.heaving(ids);
    const fixing = this.skill > 0 && !!S.wheel && this.does('w' + S.wheel.t);
    ids.forEach((id, k) => {
      const p = s.players[id];
      if (busy(id)) return;
      if (p.st === PS.Ladder) { p.input = { mx: 0, my: 1, yaw: 0, b: 0 }; return; }
      if (this.job(id, k, ids)) return;
      if (p.st === PS.Hang || p.st === PS.PullUp) return;
      if (p.st !== PS.Walk && p.st !== PS.Grip) { this.idle(id); if (p.st === PS.Sit) this.cmd(id, 'interact'); return; }
      if (k === 0 && wantWedge && c.speed < 0.6) {
        if (p.st === PS.Grip) { this.cmd(id, 'grip'); return; }
        const h = c.at(HOOKS[1].x + 0.75, 0, HOOKS[1].z);
        if (this.go(id, h.x, h.z, 0.55)) { const a = findAction(s, p, s.props); if (a?.id === 'take' && a.i === Tool.Wedge) this.cmd(id, 'interact'); else this.go(id, c.x, c.z, 0.2); }
        this.note = 'fetch wedge';
        return;
      }
      if (p.st === PS.Walk) {
        // Keep the wedge under the cart until everybody is back at a handle.
        const order = ids.length === 1 ? [2] : [2, 0, 3, 1];
        const h = HANDLES[order[k]], q = c.at(h.x, 0, h.z);
        if (S.runaway) { this.idle(id); return; }
        if (this.go(id, q.x, q.z, 0.8)) this.cmd(id, 'grip');
        return;
      }
      // Gripping: steer along the route.
      const waiting = ids.some((i) => s.players[i].st !== PS.Grip && s.players[i].st !== PS.Ride) && !(S.thief && !fixing && ids.length > 2);
      let look = 3.4, b = 0;
      const s0 = ROUTE[(s as any).ri].s;
      const lift = LIFTS.find((l) => hypot(c.x - l.e, c.z + l.n) < 7 && c.y < l.top - 2);
      let t: any = sampleAt(s0 + look);
      let tx = t.x, tz = t.z;
      const dk = DECKS[3];
      const u = clamp(((c.x - dk.ax) * (dk.bx - dk.ax) + (c.z - dk.az) * (dk.bz - dk.az)) / ((dk.bx - dk.ax) ** 2 + (dk.bz - dk.az) ** 2), -1, 2);
      if (c.y > 72 && c.y < 76 && u > -0.35 && u < 1.05 && c.x < 14) {
        // Stay on the whole stones: right of the first gap, left of the second.
        const uu = u + 0.13, lat = uu < 0.44 ? 0.36 : uu < 0.8 ? -0.36 : 0;
        const q = deckPoint(dk, uu, lat);
        tx = q.x; tz = q.z;
      }
      if (lift) { tx = lift.e; tz = -(lift.n + 3); }
      const yaw = Math.atan2(-(tx - c.x), -(tz - c.z));
      const err = wrapAngle(yaw - c.yaw);
      let mx = clamp(-err * 2.2, -1, 1), my = 1; b = 0;
      if (Math.abs(err) > 0.7) my = 0;
      if (waiting && !steep) { my = 0; mx = 0; }
      if (waiting && steep) { mx = 0; my = 0; b = B.Brace; }
      if (lift) { const d = -lift.n - c.z; my = d < -0.35 ? Math.min(1, 0.35 + Math.abs(d) * 0.3) : d > 0.5 ? -0.5 : 0; if (Math.abs(d) < 0.8) mx *= 0.5; }
      if (k === 0) { // back out of a corner when nothing moves
        if (Math.abs(c.long) < 0.06 && my > 0.5 && !S.wedge && !waiting) this.stillT += dt; else this.stillT = Math.max(0, this.stillT - dt * 3);
        if (this.stillT > 2.5) { this.stillT = 0; this.backT = 1.6; }
        this.backT -= dt;
      }
      if (this.backT > 0) { my = -1; mx = -mx; }
      if (S.ice.t > 0 && this.backT <= 0) my = 1;
      if (Math.abs(c.slope) > 6 && c.long > 2.4 && c.slope < 0) my = 0.6; if (s.giant.inEar() && s.noise > 42 && this.does('q' + Math.floor(s.time / 9)) && Math.abs(c.slope) < 6) { my = 0; if (k === 0) this.cmd(id, { t: 'shout', i: 4 }, 1.2); }
      if (this.resting) {
        mx = 0; my = 0;
        if (!S.wedge) { b = B.Brace; if (k === 0) { if (held === Tool.Wedge) this.cmd(id, 'use', 0.8); else if (S.tools[Tool.Wedge].st !== 'held') { b = B.Brace; } } }
        this.note = 'resting';
      } else if (S.wedge) {
        mx = 0; my = ids.length > 1 && k !== 0 ? 1 : 0;
        if (k === 0 && !waiting) { if (this.cmd(id, 'interact', 0.5)) this.pendingTake = true; }
      }
      p.input = { mx, my, yaw: 0, b };
    });
    // After pulling the wedge out from the handle it hangs on its hook: fetch it again on flat ground.
  }
  private wx = 0; private wz = 0; private waitT = 0;
  pendingTake = false;
  private backT = 0; private stillT = 0;

  /** The bell on its poles. */
  private carrying(ids: number[], busy: (id: number) => boolean): boolean {
    const s = this.sim, S = s.S, c = s.cart, r = s.rig;
    if (!S.carry.step) {
      const i = placeAt(S, s.routeS); if (i < 0 || PLACES[i].s0 - s.routeS > 5.2 || S.lift.line) return false; this.note = 'unload'; if (c.speed > 0.4) { ids.forEach((q) => this.idle(q, B.Brace)); return true; }
      ids.forEach((id, k) => { const p = s.players[id]; if (busy(id)) return; if (p.st === PS.Grip) { this.cmd(id, 'grip'); return; } if (p.st === PS.Ride) { this.cmd(id, 'interact'); return; } if (p.act?.id === 'unload') { this.idle(id, B.Interact); return; } if (dist2d(p, c) < 2.9) { this.idle(id, B.Interact); this.cmd(id, 'interact'); } else { const q = c.at(k & 1 ? 1.9 : -1.9, 0, k & 2 ? 1 : -0.4); this.go(id, q.x, q.z, 0.4); } }); return true;
    }
    this.note = 'carry ' + r.s.toFixed(1); const P = PLACES[S.carry.i]; if (S.carry.step !== 1 || S.carry.fall || s.time - S.carry.t < HOIST) { ids.forEach((q) => this.idle(q)); return true; }
    const there = r.s >= P.s1 - 0.6, on = ids.filter((i) => s.players[i].st === PS.Carry), all = on.length === ids.filter((i) => !busy(i)).length, low = Math.min(...ids.map((i) => s.players[i].stam)); if (low < 14) this.breather = true; else if (low > 85) this.breather = false;
    const sw = hypot(r.a, r.b), lim = 0.36 + 0.34 * (1 - this.skill); if (sw > lim && this.calmT <= 0 && !this.alarm) this.alarm = 0.12 + 0.75 * (1 - this.skill) * this.rnd(); if (this.alarm > 0 && (this.alarm -= 1 / 60) <= 0) { this.alarm = 0; this.calmT = 0.7 + 0.4 * this.rnd(); } this.calmT -= 1 / 60;
    ids.forEach((id, k) => {
      const p = s.players[id]; if (busy(id)) return;
      if (there || this.breather) {
        if (p.st === PS.Carry) { this.idle(id, B.Brace); if (sw < 0.2) this.cmd(id, 'grip'); return; } if (!there) { this.idle(id); return; }
        if (p.act?.id === 'load') { this.idle(id, B.Interact); return; } const q = rigPoint(r, k & 1 ? 1.7 : -1.7, k & 2 ? 0.8 : -0.8); if (this.go(id, q.x, q.z, 0.7)) { this.idle(id, B.Interact); if (r.cs >= P.s1 - 5) this.cmd(id, 'interact'); } return;
      }
      if (p.st !== PS.Carry) { const h = [0, 3, 1, 2][k], q = rigPoint(r, CORNERS[h].x * 1.3, CORNERS[h].z); if (this.go(id, q.x, q.z, 0.8)) this.cmd(id, 'grip'); return; }
      if (!all) { this.idle(id, B.Brace); return; }
      const cs = r.s - CORNERS[p.handle].z, duck = P.duck.some((d) => Math.abs(d - cs) < 0.75 && this.does('d' + d + id + S.carry.t + Math.floor(S.carry.fall))), err = r.lat - boardLat(P, r.s + 0.9), mx = clamp(-err * 3.2, -1, 1);
      p.input = { mx: Math.abs(mx) < 0.15 ? 0 : mx, my: 1, yaw: 0, b: duck || this.calmT > 0 ? B.Brace : 0 };
    }); return true;
  }
  private breather = false; private calmT = 0; private alarm = 0;
  /** Tickling the giant's fingers. */
  private hand(ids: number[], busy: (id: number) => boolean): boolean {
    const s = this.sim, S = s.S, c = s.cart, d = HAND.s - s.routeS; if (S.giant.done || S.giant.open || d < -2 || d > 4.6 || S.returning > 0) return false; this.note = 'hand'; const down = [0, 1, 2, 3].filter((i) => !fingerUp(S, i, s.time));
    ids.forEach((id, k) => { const p = s.players[id]; if (busy(id)) return; if (p.st === PS.Grip) { if (c.speed < 0.3) this.cmd(id, 'grip'); this.idle(id, B.Brace); return; } if (p.st === PS.Ride) { this.cmd(id, 'interact'); return; } if (p.act?.id === 'tickle') { this.idle(id, B.Interact); return; } const order = ids.length === 1 ? down : down.filter((i) => i % ids.length === k).concat(down); if (!order.length) { this.idle(id); return; } const q = spot(HAND.s - 1.35, HAND.lat[order[0]]); if (this.go(id, q.x, q.z, 0.45)) { this.idle(id, B.Interact); this.cmd(id, 'interact'); } }); return true;
  }

  private lift(ids: number[], li: number, busy: (id: number) => boolean) {
    const s = this.sim, S = s.S, L = LIFTS[li], c = s.cart;
    this.note = 'lift ' + S.lift.ph;
    ids.forEach((id, k) => {
      const p = s.players[id];
      if (busy(id)) return;
      if (p.st === PS.Grip) { this.cmd(id, 'grip'); return; }
      if (p.st === PS.Ladder) { p.input = { mx: 0, my: 1, yaw: 0, b: 0 }; return; }
      const up = p.y > L.top - 2;
      if (!S.lift.line) {
        if (k > 0) { this.idle(id); return; }
        const a = findAction(s, p, s.props);
        if (S.lift.frame !== li + 1) {
          if (heldTool(s, id) !== Tool.Pulley) {
            if (heldTool(s, id) >= 0) this.cmd(id, 'stow');
            const h = c.at(HOOKS[3].x - 0.8, 0, HOOKS[3].z);
            if (this.go(id, h.x, h.z, 0.5)) { if (a?.id === 'take' && a.i === Tool.Pulley) this.cmd(id, 'interact'); else this.go(id, c.x, c.z, 0.2); }
          } else if (this.go(id, L.e + 3.3, -L.n + 2.6, 0.6)) this.cmd(id, 'interact');
        } else { if (a?.id === 'clip') { this.idle(id); this.cmd(id, 'interact'); } else { const q = c.at(1.9, 0, 0.5); this.go(id, q.x, q.z, 0.3); } }
        return;
      }
      if (S.lift.ph === 'up') {
        if (up) { this.idle(id); return; }
        if (p.st === PS.Line) { this.idle(id, B.Interact); return; }
        const l = lineOf(li + 1, 0);
        if (this.go(id, l.x - 0.6, l.z + 0.6, 1.4, 0)) { this.idle(id, B.Interact); this.cmd(id, 'interact'); }
      } else if (S.lift.ph === 'hold') {
        if (up) {
          const a = findAction(s, p, s.props);
          if (p.act?.id === 'pullin') this.idle(id, B.Interact);
          else if (a?.id === 'pullin') { this.idle(id, B.Interact); this.cmd(id, 'interact'); } else this.go(id, L.e + 2, -(L.n + 6), 0.4);
        } else {
          const d = ladderOf(li);
          if (this.go(id, d.x, d.z + 0.9, 0.6)) this.cmd(id, 'interact');
        }
      } else this.idle(id);
    });
  }

  private finale(ids: number[]) {
    const s = this.sim, S = s.S, c = s.cart;
    this.note = 'finale ' + S.end.step;
    ids.forEach((id, k) => {
      const p = s.players[id];
      const a = findAction(s, p, s.props);
      if (p.st === PS.Tumble || p.st === PS.GetUp || p.st === PS.Pant) return;
      if (S.end.step === 1) {
        if (k > 0) { this.idle(id); return; }
        if (heldTool(s, id) !== Tool.Pulley) {
          if (heldTool(s, id) >= 0) this.cmd(id, 'stow');
          const h = c.at(HOOKS[3].x - 0.8, 0, HOOKS[3].z);
          if (this.go(id, h.x, h.z, 0.5)) { if (a?.id === 'take' && a.i === Tool.Pulley) this.cmd(id, 'interact'); else this.go(id, c.x, c.z, 0.2); }
        } else if (a?.id === 'mount') this.cmd(id, 'interact'); else this.go(id, TOWER.e, -TOWER.n + 3.4, 0.4);
      } else if (S.end.step === 2) {
        if (p.st === PS.Line) { this.idle(id, B.Interact); return; }
        const l = lineOf(3, 0);
        if (this.go(id, l.x + 0.6, l.z + 0.4, 1.8)) { this.idle(id, B.Interact); this.cmd(id, 'interact'); }
      } else if (S.end.step === 3) {
        if (p.st === PS.BellRope) { this.idle(id); if (S.end.gripped >= ids.length) this.cmd(id, 'interact', 2.5); return; }
        if (a?.id === 'bellrope') this.cmd(id, 'interact'); else this.go(id, TOWER.e + 2.2, -TOWER.n + 0.4 + k * 0.2, 0.5);
      } else this.idle(id);
    });
  }
}
void BEAT; void SEAT;

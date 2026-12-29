/** Everything drawn over the mountain while playing. Small, off-white, and only there when needed. */
import * as THREE from 'three';
import { clamp, clamp01, damp, dist3d, lerp, smoothstep } from '../core/math.ts';
import { cartPoint, findAction, findHandle, type Action } from '../sim/actions.ts';
import { PORTERS, PS, SHOUTS, type GameEvent, type World } from '../sim/types.ts';
import type { Props } from '../world/props.ts';
import { bellIcon, SCRAP } from './icons.ts';
import { keyName, keysOf, settings, type ActionId } from './settings.ts';

const ZONES = ['Foundry Meadow', 'Whispering Pines', 'The Broken Cliffs', 'The Hollow', 'The Quiet Snowfield', 'The Thousand Steps'];
const el = (cls: string, parent: HTMLElement, id = '') => { const e = document.createElement('div'); e.className = cls; if (id) e.id = id; parent.append(e); return e; };
const PADS: Record<string, string> = { E: 'X', F: 'Y', LMB: 'RT', SPACE: 'A' };
const ACT: Record<string, ActionId> = { E: 'grip', F: 'interact', LMB: 'use', SPACE: 'jump' };

export class Hud {
  root: HTMLElement; private bells: HTMLElement; private clips: SVGRectElement[] = []; private noise: HTMLCanvasElement; private ring: HTMLCanvasElement; private world: HTMLElement; private scraps: HTMLElement; private zone: HTMLElement; private line: HTMLElement; private note: HTMLElement; private wheel: HTMLElement; private waiting: HTMLElement; private hold: HTMLElement; private prompts: HTMLElement[] = [];
  private bellT = 0; private bellV = 100; private scrapT = 0; private zoneT = 0; private lineT = 0; private noteT = 0; private lines: string[] = []; private seen = new Set<number>(); private stam = 100; private stamA = 0; private noiseA = 0; private bubbles: { e: HTMLElement; p: number; t: number }[] = []; private pings: { e: HTMLElement; v: THREE.Vector3; t: number }[] = []; private marks: HTMLElement[] = []; private pick = -1; private wx = 0; private wy = 0; private cam: THREE.PerspectiveCamera; private taught = new Set<string>();
  action: Action = null; handle: Action = null;
  constructor(parent: HTMLElement, private props: Props) {
    this.root = el('', parent); this.root.style.cssText = 'position:absolute;inset:0'; const r = this.root;
    this.world = el('', r, 'world'); this.bells = el('fade hide', r, 'bells'); this.bells.innerHTML = [0, 1, 2, 3, 4].map(bellIcon).join(''); this.clips = [...this.bells.querySelectorAll('clipPath rect')] as any;
    this.noise = document.createElement('canvas'); this.noise.id = 'noise'; this.noise.width = 260; this.noise.height = 52; r.append(this.noise); this.ring = document.createElement('canvas'); this.ring.width = this.ring.height = 96; this.ring.style.cssText = 'width:2.9em;height:2.9em;margin:-1.45em'; this.world.append(this.ring);
    this.scraps = el('fade hide', r, 'scraps'); this.scraps.innerHTML = SCRAP + '<span></span>'; this.zone = el('serif fade hide', r, 'zone'); this.line = el('fade hide', r, 'line'); this.note = el('fade hide', r, 'note'); this.waiting = el('serif fade hide', r, 'wait'); this.waiting.textContent = 'Waiting for host'; this.hold = el('fade hide', r, 'hold'); this.hold.innerHTML = '<span></span><b><i></i></b>';
    this.wheel = el('hide', r, 'wheel'); SHOUTS.forEach((s, i) => { const d = el('', this.wheel), a = (i / SHOUTS.length) * Math.PI * 2 - Math.PI / 2; d.textContent = s; d.style.left = Math.cos(a) * 7.2 + 'em'; d.style.top = Math.sin(a) * 4.6 + 'em'; });
    for (let i = 0; i < 2; i++) { const p = el('prompt hide', this.world); p.innerHTML = '<span class="key"></span><span></span>'; this.prompts.push(p); } for (let i = 0; i < 4; i++) { const m = el('mark hide', this.world); m.innerHTML = '<i></i><span></span>'; this.marks.push(m); }
  }
  reset() { this.seen.clear(); this.taught.clear(); this.lines.length = 0; this.lineT = this.zoneT = this.noteT = this.scrapT = this.bellT = 0; this.bellV = 100; for (const b of this.bubbles) b.e.remove(); for (const b of this.pings) b.e.remove(); this.bubbles.length = this.pings.length = 0; }
  show(v: boolean) { this.root.classList.toggle('hide', !v); }
  say(s: string) { this.lines.push(s); }
  tell(s: string) { this.note.textContent = s; this.noteT = 5; }
  key(a: ActionId | string, pad: boolean) { const id = ACT[a] ?? a; if (pad) return PADS[a] ?? a; return keyName(keysOf(id as ActionId)[0]); }
  /** Lines name the real keys, also after remapping. */
  private words(s: string, pad: boolean) { return s.replace(/\bPress E\b/g, `Press ${this.key('E', pad)}`).replace(/\b(Press|Hold) F\b/g, (_, w) => `${w} ${this.key('F', pad)}`).replace(/Press Space/g, `Press ${this.key('SPACE', pad)}`).replace(/with A and D/g, pad ? 'with the left stick' : `with ${keyName(keysOf('left')[0])} and ${keyName(keysOf('right')[0])}`); }
  event(e: GameEvent, w: World, me: number, pad: boolean) {
    if (e.k === 'teach') { if (!this.taught.has(e.a ?? e.s)) { this.taught.add(e.a ?? e.s); this.lines.push(this.words(e.s, pad)); } }
    else if (e.k === 'deny' && e.p === me) this.tell(e.s); else if (e.k === 'scrap') this.scrapT = 3; else if (e.k === 'buy') this.scrapT = 3;
    else if (e.k === 'impact' && e.v > 1) this.jolt(); else if (e.k === 'break') { this.jolt(); this.tell('The bell broke. It has been cast again at the last camp.'); } else if (e.k === 'returned') this.tell('Back at the last waystone.');
    else if (e.k === 'shout') this.bubble(e.p, SHOUTS[e.i]); else if (e.k === 'scream') this.bubble(e.p, 'Aaaah!'); else if (e.k === 'join' && e.p !== me && w.S.phase !== 'lobby') this.tell(`${w.S.players[e.p].name || 'A porter'} is here.`);
    else if (e.k === 'ping') { const d = el('ping', this.world); d.innerHTML = '<i></i>'; (d.firstChild as HTMLElement).style.background = PORTERS[w.S.players[e.p].porter].color; this.pings.push({ e: d, v: new THREE.Vector3(e.x, e.y, e.z), t: 5 }); }
  }
  private jolt() { this.bellT = 4; this.bells.classList.remove('hit'); void this.bells.offsetWidth; this.bells.classList.add('hit'); }
  private bubble(p: number, s: string) { this.bubbles = this.bubbles.filter((b) => (b.p === p ? (b.e.remove(), false) : true)); const d = el('bubble', this.world); d.innerHTML = '<span></span>'; d.firstElementChild.textContent = s; this.bubbles.push({ e: d, p, t: 2 }); }
  private v = new THREE.Vector3();
  /** Screen position, or null behind the camera. */
  private at(x: number, y: number, z: number) { const v = this.v.set(x, y, z).project(this.cam); if (v.z > 1) return null; return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (0.5 - v.y * 0.5) * innerHeight }; }
  private put(e: HTMLElement, q: { x: number; y: number } | null, a = 1, s = 1) { const off = !q || a < 0.02; e.classList.toggle('hide', off); if (off) return; e.style.transform = `translate(${q.x.toFixed(1)}px,${q.y.toFixed(1)}px)` + (s !== 1 ? ` scale(${s.toFixed(3)})` : ''); e.style.opacity = a.toFixed(2); }

  /** Shout wheel. Returns the choice when it closes. */
  openWheel(on: boolean, dx: number, dy: number): number {
    if (on) { if (this.wheel.classList.contains('hide')) { this.pick = -1; this.wx = this.wy = 0; } this.wheel.classList.remove('hide'); this.wx = clamp(this.wx + dx, -90, 90); this.wy = clamp(this.wy + dy, -90, 90); if (Math.hypot(this.wx, this.wy) > 24) { const a = Math.atan2(this.wy, this.wx) + Math.PI / 2; this.pick = Math.round(((a + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2 / SHOUTS.length)) % SHOUTS.length; } [...this.wheel.children].forEach((c, i) => c.classList.toggle('on', i === this.pick)); return -1; }
    if (this.wheel.classList.contains('hide')) return -1; this.wheel.classList.add('hide'); return this.pick;
  }

  update(w: World, me: number, cam: THREE.PerspectiveCamera, dt: number, time: number, o: { pad: boolean; paused: boolean; waiting: boolean; mine: THREE.Vector3; zone: number; slope: number; playing: boolean }) {
    this.cam = cam; const S = w.S, p = w.players[me], run = S.phase === 'run', end = S.phase === 'ending' && S.end.step === 4; this.show(o.playing && !(end && S.end.t > 0.4)); this.waiting.classList.toggle('hide', !o.waiting);
    // Bell condition.
    if (Math.abs(S.bell - this.bellV) > 0.4) this.bellT = Math.max(this.bellT, 4); this.bellV = lerp(this.bellV, S.bell, damp(5, dt)); this.bellT -= dt; if (o.slope > 6) this.bellT = Math.max(this.bellT, 1); this.bells.classList.toggle('hide', !(run && (this.bellT > 0 || o.paused))); this.clips.forEach((c, i) => { const k = clamp01((this.bellV - i * 20) / 20), y = 33 - k * 31; c.setAttribute('y', y.toFixed(1)); });
    // Noise: a line that starts to tremble, with a small bell mark where the mountain answers.
    this.noiseA = lerp(this.noiseA, w.noise > 5 && !end ? 1 : 0, damp(5, dt)); this.noise.style.opacity = this.noiseA.toFixed(2); if (this.noiseA > 0.02) { const g = this.noise.getContext('2d'), W = 260, H = 52; g.clearRect(0, 0, W, H); const k = clamp01(w.noise / 100), hot = w.noise >= 50; const col = settings.marks ? (w.noise >= 50 ? '#ffffff' : '#bfe0ff') : hot ? '#ffb27a' : '#f7f1df'; for (const [st, lw] of [['rgba(38,44,52,.55)', 6.5], [col, 3]] as [string, number][]) { g.beginPath(); for (let x = 4; x <= 200; x += 3) { const q = x / 200, env = Math.sin(q * Math.PI), y = H / 2 + env * (2 + k * 19) * Math.sin(x * (0.09 + k * 0.10) - time * (7 + k * 9)) * (0.65 + 0.35 * Math.sin(x * 0.047 + time * 3)); x === 4 ? g.moveTo(x, y) : g.lineTo(x, y); } g.strokeStyle = st; g.lineWidth = lw; g.lineJoin = 'round'; g.stroke(); } if (settings.marks) { g.font = '700 21px Cabin, sans-serif'; g.lineWidth = 4; g.strokeStyle = 'rgba(38,44,52,.7)'; g.fillStyle = col; const s = (hot ? '! ' : '') + Math.round(w.noise); g.strokeText(s, 208, 33); g.fillText(s, 208, 33); } else if (hot) { g.fillStyle = Math.sin(time * 10) > 0 ? '#ff8a4d' : '#ffd0a5'; g.beginPath(); g.arc(214, 26, 5 + k * 3, 0, 7); g.fill(); } }
    // Stamina.
    this.stam = lerp(this.stam, p.stam, damp(14, dt)); const low = p.stam < 99.5 && run; this.stamA = lerp(this.stamA, low ? 1 : 0, damp(low ? 9 : 3, dt)); const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion), q = this.at(o.mine.x + right.x * 0.62, o.mine.y + 1.45, o.mine.z + right.z * 0.62); this.put(this.ring, q, this.stamA); if (this.stamA > 0.02) { const g = this.ring.getContext('2d'), k = this.stam / 100, warn = k < 0.25; g.clearRect(0, 0, 96, 96); g.lineWidth = 15; g.strokeStyle = 'rgba(38,58,40,.62)'; g.beginPath(); g.arc(48, 48, 35, 0, 7); g.stroke(); g.lineWidth = 12; g.strokeStyle = warn ? (Math.sin(time * 14) > 0 ? '#ff5a45' : '#ff9a85') : settings.marks ? '#8fd0ff' : '#74e05c'; g.beginPath(); g.arc(48, 48, 35, -Math.PI / 2 - k * Math.PI * 2, -Math.PI / 2); g.stroke(); }
    // Scraps, zone names, lines.
    this.scrapT -= dt; const camp = S.inCamp >= 0 && run && this.props.camps.some((c) => Math.hypot(c.fx - p.x, c.fz - p.z) < 14); this.scraps.classList.toggle('hide', !(this.scrapT > 0 || camp)); this.scraps.lastElementChild.textContent = String(S.wallet);
    if (run && !this.seen.has(o.zone)) { this.seen.add(o.zone); this.zone.textContent = ZONES[o.zone]; this.zoneT = 4; } this.zoneT -= dt; this.zone.classList.toggle('hide', this.zoneT <= 0);
    this.lineT -= dt; if (this.lineT <= -0.5 && this.lines.length) { const s = this.lines.shift(); this.line.textContent = s; this.lineT = 3.2 + s.length * 0.05; } this.line.classList.toggle('hide', this.lineT <= 0); this.noteT -= dt; this.note.classList.toggle('hide', this.noteT <= 0);
    // Prompts beside things.
    this.action = run || S.phase === 'ending' ? findAction(w, p, this.props) : null; this.handle = p.st === PS.Walk && !S.runaway ? findHandle(w, p) : null; const list: { x: number; y: number; z: number; key: string; verb: string; id: string }[] = []; if (p.st === PS.Hang) list.push({ x: p.x, y: p.y + 2.1, z: p.z, key: 'SPACE', verb: 'Climb up', id: 'hang' }); if (this.handle) list.push({ ...this.handle }); if (this.action && list.length < 2) list.push({ ...this.action });
    this.prompts.forEach((e, i) => { const a = list[i]; if (!a || o.paused) { e.classList.add('hide'); return; } const s = this.at(a.x, a.y + 0.25, a.z), k = this.key(a.key, o.pad); if (e.dataset.k !== k + a.verb) { e.dataset.k = k + a.verb; e.firstElementChild.textContent = k; e.lastElementChild.textContent = a.verb; } if (s && i === 1) { const f = this.at(list[0].x, list[0].y + 0.25, list[0].z); if (f && Math.abs(f.y - s.y) < 40 && Math.abs(f.x - s.x) < 190) s.y = f.y + 44; } if (s) { s.x = clamp(s.x, 50, innerWidth - 230); s.y = clamp(s.y, 60, innerHeight - 70); } this.put(e, s); });
    this.hold.classList.toggle('hide', !(w.righting > 0.01)); if (w.righting > 0.01) { this.hold.firstElementChild.textContent = S.tipped ? 'Lift together' : 'Pull the cart in'; (this.hold.querySelector('i') as HTMLElement).style.width = clamp01(w.righting) * 100 + '%'; }
    // Speech, pings, teammates.
    this.bubbles = this.bubbles.filter((b) => { b.t -= dt; const s = w.players[b.p], d = dist3d(s, p), a = b.p === me ? 1 : smoothstep(40, 5, d); if (b.t <= 0 || !S.players[b.p].on) { b.e.remove(); return false; } this.put(b.e, this.at(s.x, s.y + 2.15, s.z), a * clamp01(b.t * 4), (0.55 + 0.45 * a) * (1 + 0.35 * Math.max(0, b.t - 1.88) * 8)); return true; });
    this.pings = this.pings.filter((b) => { b.t -= dt; if (b.t <= 0) { b.e.remove(); return false; } this.put(b.e, this.edge(b.v.x, b.v.y, b.v.z), clamp01(b.t * 3)); return true; });
    this.marks.forEach((m, i) => { const f = S.players[i], r = w.players[i]; if (i === me || !f.on || !(run || S.phase === 'ending' || S.phase === 'lobby')) { m.classList.add('hide'); return; } const y = r.y + 2.2, s = this.at(r.x, y, r.z), out = !s || s.x < 0 || s.x > innerWidth || s.y < 0 || s.y > innerHeight, far = dist3d(r, p) > 15; if (!out && !far && S.phase !== 'lobby') { m.classList.add('hide'); return; } if (m.dataset.k !== f.name + f.porter) { m.dataset.k = f.name + f.porter; (m.firstElementChild as HTMLElement).style.background = PORTERS[f.porter].color; m.lastElementChild.textContent = f.name; } const e = this.edge(r.x, y, r.z); e.x -= 8; this.put(m, e, 0.95); }); void cartPoint;
  }
  /** Like at(), but things out of sight stick to the edge of the screen. */
  private edge(x: number, y: number, z: number) { const v = this.v.set(x, y, z).applyMatrix4(this.cam.matrixWorldInverse), back = v.z > 0; v.applyMatrix4(this.cam.projectionMatrix); let a = v.x, b = v.y; if (back) { a = -a; b = -Math.abs(b); const l = Math.max(Math.abs(a), Math.abs(b), 1e-3); a /= l; b /= l; } const k = Math.max(Math.abs(a), Math.abs(b)); if (k > 1) { a /= k; b /= k; } return { x: clamp((a * 0.5 + 0.5) * innerWidth, 26, innerWidth - 150), y: clamp((0.5 - b * 0.5) * innerHeight, 40, innerHeight - 40) }; }
}

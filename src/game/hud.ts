/** Everything drawn over the mountain while playing. Small, off-white, and only there when needed. */
import * as THREE from 'three';
import { clamp, clamp01, damp, dist3d, lerp, smoothstep } from '../core/math.ts';
import { cartPoint, findAction, findHandle, type Action } from '../sim/actions.ts';
import { GESTURES, PORTERS, PS, SHOUTS, type GameEvent, type World } from '../sim/types.ts';
import { BEAT, GALE } from '../sim/trouble.ts';
import { LIMIT, placeAt } from '../sim/carry.ts';
import { EYE, eyeAt } from '../sim/giant.ts';
import type { Props } from '../world/props.ts';
import { bellIcon, CLOUD, SCRAP } from './icons.ts';
import { keyName, keysOf, settings, type ActionId } from './settings.ts';

const ZONES = ['Foundry Meadow', 'Whispering Pines', 'The Broken Cliffs', 'The Hollow', 'The Quiet Snowfield', 'The Thousand Steps'];
const el = (cls: string, parent: HTMLElement, id = '') => { const e = document.createElement('div'); e.className = cls; if (id) e.id = id; parent.append(e); return e; };
const PADS: Record<string, string> = { E: 'X', F: 'Y', LMB: 'RT', SPACE: 'A' };
const ACT: Record<string, ActionId> = { E: 'grip', F: 'interact', LMB: 'use', SPACE: 'jump' };

/** Lines that jump the queue. */
const HOT = new Set(['aval', 'rocks', 'wolves', 'runaway', 'ice', 'gale', 'wheel', 'clapper', 'rolls', 'thief', 'storm', 'cold', 'eye', 'glare', 'twitch', 'quake', 'handloud', 'handgo', 'duck', 'swing', 'belldrop', 'corner', 'load']);
export class Hud {
  root: HTMLElement; private bells: HTMLElement; private clips: SVGRectElement[] = []; private noise: HTMLCanvasElement; private ring: HTMLCanvasElement; private world: HTMLElement; private scraps: HTMLElement; private zone: HTMLElement; private line: HTMLElement; private note: HTMLElement; private wheel: HTMLElement; private waiting: HTMLElement; private hold: HTMLElement; private prompts: HTMLElement[] = [];
  private bellT = 0; private bellV = 100; private scrapT = 0; private zoneT = 0; private lineT = 0; private noteT = 0; private lines: { s: string; hot: boolean }[] = [];  private seen = new Set<number>(); private stam = 100; private stamA = 0; private noiseA = 0; private bubbles: { e: HTMLElement; p: number; t: number }[] = []; private pings: { e: HTMLElement; v: THREE.Vector3; t: number; p: number }[] = []; private marks: HTMLElement[] = []; private pick = -1; private wx = 0; private wy = 0; private cam: THREE.PerspectiveCamera; private taught = new Set<string>();
  private beat: HTMLCanvasElement; private beatA = 0; private hit = 0; private miss = 0; private combo = 0; private storm: HTMLElement; private alert: HTMLElement; private alertT = 0; private alertEnd = 0; private alertLen = 1; private toasts: HTMLElement; private slopeK = 0; private bellMark: HTMLElement; private tilt: HTMLCanvasElement; private tiltA = 0; private mood: HTMLCanvasElement; private moodA = 0; private moodT = 0; private moodV = 0; private trail: [number, number][] = [];
  action: Action = null; handle: Action = null;
  constructor(parent: HTMLElement, private props: Props) {
    this.root = el('', parent); this.root.style.cssText = 'position:absolute;inset:0'; const r = this.root;
    this.world = el('', r, 'world'); this.bells = el('fade hide', r, 'bells'); this.bells.innerHTML = [0, 1, 2, 3, 4].map(bellIcon).join(''); this.clips = [...this.bells.querySelectorAll('clipPath rect')] as any;
    this.noise = document.createElement('canvas'); this.noise.id = 'noise'; this.noise.width = 260; this.noise.height = 52; r.append(this.noise); this.ring = document.createElement('canvas'); this.ring.width = this.ring.height = 96; this.ring.style.cssText = 'width:2.9em;height:2.9em;margin:-1.45em'; this.world.append(this.ring);
    this.scraps = el('fade hide', r, 'scraps'); this.scraps.innerHTML = SCRAP + '<span></span>'; this.zone = el('serif fade hide', r, 'zone'); this.line = el('fade hide', r, 'line'); this.note = el('fade hide', r, 'note'); this.waiting = el('serif fade hide', r, 'wait'); this.waiting.textContent = 'Waiting for host'; this.hold = el('fade hide', r, 'hold'); this.hold.innerHTML = '<span></span><b><i></i></b>';
    this.beat = document.createElement('canvas'); this.beat.id = 'beat'; this.beat.width = this.beat.height = 260; this.beat.className = 'fade hide'; r.append(this.beat); this.tilt = document.createElement('canvas'); this.tilt.id = 'tilt'; this.tilt.width = this.tilt.height = 280; this.tilt.className = 'fade hide'; r.append(this.tilt); this.mood = document.createElement('canvas'); this.mood.id = 'mood'; this.mood.width = 140; this.mood.height = 110; this.mood.className = 'fade hide'; r.append(this.mood); this.storm = el('fade hide', r, 'storm'); this.storm.innerHTML = CLOUD + '<span></span>'; this.alert = el('serif fade hide', r, 'alert'); this.alert.innerHTML = '<span></span><b><i></i></b>'; this.toasts = el('', r, 'toasts'); this.bellMark = el('mark bellmark hide', this.world); this.bellMark.innerHTML = bellIcon(8) + '<span></span>';
    this.wheel = el('hide', r, 'wheel'); SHOUTS.forEach((s, i) => { const d = el('', this.wheel), a = (i / SHOUTS.length) * Math.PI * 2 - Math.PI / 2; d.innerHTML = `<b>${(i + 1) % 10}</b>${s}`; if (i >= GESTURES) d.classList.add('quiet'); d.style.left = Math.cos(a) * 7.0 + 'em'; d.style.top = Math.sin(a) * 6.0 + 'em'; });
    for (let i = 0; i < 2; i++) { const p = el('prompt hide', this.world); p.innerHTML = '<span class="key"></span><span></span>'; this.prompts.push(p); } for (let i = 0; i < 4; i++) { const m = el('mark hide', this.world); m.innerHTML = '<i></i><span></span>'; this.marks.push(m); }
  }
  reset() { this.seen.clear(); this.taught.clear(); this.lines.length = 0; this.lineT = this.zoneT = this.noteT = this.scrapT = this.bellT = this.alertT = this.hit = this.miss = this.combo = this.moodT = this.tiltA = 0; this.toasts.innerHTML = ''; this.bellV = 100; for (const b of this.bubbles) b.e.remove(); for (const b of this.pings) b.e.remove(); this.bubbles.length = this.pings.length = 0; }
  show(v: boolean) { this.root.classList.toggle('hide', !v); }
  say(s: string, hot = false) { if (hot) { this.lines = [{ s, hot }, ...this.lines.filter((l) => l.hot)]; if (!this.line.classList.contains('hot') || this.lineT < 1.4) this.lineT = -1; } else this.lines.push({ s, hot }); }
  tell(s: string) { this.note.textContent = s; this.noteT = 5; }
  key(a: ActionId | string, pad: boolean) { const id = ACT[a] ?? a; if (pad) return PADS[a] ?? a; return keyName(keysOf(id as ActionId)[0]); }
  /** Lines name the real keys, also after remapping. */
  private words(s: string, pad: boolean) { return s.replace(/\bPress E\b/g, `Press ${this.key('E', pad)}`).replace(/\b(Press|Hold) F\b/g, (_, w) => `${w} ${this.key('F', pad)}`).replace(/Press Space/g, `Press ${this.key('SPACE', pad)}`).replace(/right mouse button/g, pad ? 'left trigger' : keysOf('brace')[0] === 'Mouse2' ? 'right mouse button' : keyName(keysOf('brace')[0])).replace(/with Q\b/g, `with ${pad ? 'B' : keyName(keysOf('shove')[0])}`).replace(/with A and D/g, pad ? 'with the left stick' : `with ${keyName(keysOf('left')[0])} and ${keyName(keysOf('right')[0])}`); }
  event(e: GameEvent, w: World, me: number, pad: boolean) {
    if (e.k === 'teach') { if ((e.p === undefined || e.p === me) && !this.taught.has(e.a ?? e.s)) { this.taught.add(e.a ?? e.s); this.say(this.words(e.s, pad), HOT.has(e.a)); } }
    else if (e.k === 'deny' && e.p === me) this.tell(e.s); else if (e.k === 'scrap') this.scrapT = 3; else if (e.k === 'buy') this.scrapT = 3;
    else if (e.k === 'impact' && e.v > 1) this.jolt(); else if (e.k === 'break') { this.jolt(); } else if (e.k === 'reforged') this.tell(e.i < 0 ? 'The bell broke. It has been cast again at the last camp.' : e.i === 0 ? 'The bell was cast again. There is no bronze left for another time!' : `The bell was cast again. That works ${e.i === 1 ? 'one more time' : e.i + ' more times'}.`); else if (this.news(e, w, me)) { /* shown */ } else if (e.k === 'returned') this.tell('Back at the last waystone.');
    else if (e.k === 'shout') { if (e.i < GESTURES) this.bubble(e.p, SHOUTS[e.i]); } else if (e.k === 'scream') this.bubble(e.p, 'Aaaah!'); else if (e.k === 'join' && e.p !== me && w.S.phase !== 'lobby') this.tell(`${w.S.players[e.p].name || 'A porter'} is here.`);
    else if (e.k === 'ping') { const d = el('ping', this.world); d.innerHTML = '<i></i><span></span>'; for (const q of this.pings) if (q.p === e.p) q.t = 0; (d.firstChild as HTMLElement).style.background = PORTERS[w.S.players[e.p].porter].color; this.pings.push({ e: d, v: new THREE.Vector3(e.x, e.y, e.z), t: 6, p: e.p }); }
  }
  /** Who did what. Friends want to know whom to thank, and whom to blame. */
  private news(e: GameEvent, w: World, me: number): boolean {
    const S = w.S, on = S.players.filter((p) => p.on).length, who = (i: number) => (i === me ? 'You' : S.players[i]?.name || 'Somebody'), list = (a: number[]) => a.map(who).join(' and '), good = (s: string) => this.toast(s, 1), bad = (s: string) => this.toast(s, -1);
    switch (e.k) {
      case 'surge': this.hit = 1; this.combo = e.v; if (e.v === 5) good('Perfect rhythm!'); return true;
      case 'early': this.miss = 1; if (on > 1) bad(`${who(e.p)} heaved too early`); return true;
      case 'ragged': this.miss = 1; if (on > 1 && e.a?.length && e.a.length < on) bad(`${list(e.a)} missed the beat`); return true;
      case 'letgo': if (on > 1 && this.slopeK > 6 && !S.wedge && e.p !== undefined) bad(`${who(e.p)} let go on the slope`); return true;
      case 'gale': this.warn('Gale! Everybody brace!', GALE.warn); return true;
      case 'wheel': this.warn('A wheel came loose!'); return true;
      case 'rolls': this.warn(e.i > 1 ? 'Boulders ahead!' : 'Boulder ahead!'); return true;
      case 'thief': this.warn('Thief in the air!'); return true;
      case 'clapper': this.warn('The clapper is loose!'); return true;
      case 'bolts': return true; case 'hang': if (e.p !== me) bad(`${who(e.p)} is hanging on the edge!`); return true;
      case 'pant': if (e.p !== me && on > 1) bad(`${who(e.p)} is out of breath`); return true; case 'bite': if (e.p !== me) bad(`A wolf has ${who(e.p)}!`); return true;
      case 'swallowed': this.warn('Inside the storm!'); return true;
      case 'stood': good('Nobody moved. Fresh breath for everyone!'); return true;
      case 'blown': bad(`${who(e.p)} ${e.p === me ? 'were' : 'was'} blown off`); return true;
      case 'wheelfixed': good('The wheel sits again'); return true;
      case 'clapperheld': good(`${who(e.p)} tied down the clapper`); return true;
      case 'caught': good(`${who(e.p)} got it back, and a scrap of bronze`); return true;
      case 'shooed': good(`${who(e.p)} chased the bird away`); return true;
      case 'stolen': this.warn('Thief! After it!'); return true;
      case 'gotaway': bad('The bird got away. It will bring the tool back when it is bored.'); return true;
      case 'deflect': good(`${who(e.p)} shoved a boulder aside`); return true;
      case 'eye': this.warn('Freeze when it looks!', EYE.warn); return true;
      case 'glare': this.warn('It saw you!'); this.moodT = 6; if (e.p >= 0 && on > 1) bad(`${who(e.p)} moved`); return true;
      case 'unseen': good('It saw nothing. Go!'); this.moodT = 4; return true;
      case 'quake': this.warn('The mountain is awake!'); this.moodT = 9; return true;
      case 'grumpy': bad('The mountain is getting grumpy'); this.moodT = 8; return true;
      case 'twitch': this.warn('The ear heard you!'); this.moodT = 6; return true;
      case 'hush': good(`${who(e.p)} hushed everybody`); return true;
      case 'tickle': if (on > 1 && e.p !== me) good(`${who(e.p)} tickled a finger`); return true;
      case 'handopen': this.warn('The hand is open!'); return true;
      case 'handslam': this.warn('The hand came down!'); return true;
      case 'tilt': if (on > 1) bad(`${who(e.p)} left the corner`); return true;
      case 'slip': bad('Off the boards! Stay in the middle.'); return true;
      case 'bonk': if (e.i === 1 && e.p !== undefined) { bad(`${who(e.p)} did not duck`); return true; } return false;
      case 'belldrop': this.jolt(); this.warn('The bell broke loose!'); return true;
      case 'arrived': this.warn('Across! Load the bell.'); return true;
      case 'loaded': if (e.v) good('A clean carry! One scrap, and the bell feels better.'); else good('The bell is back on the cart'); this.scrapT = 3; return true;
      case 'aboard': if (on > 1) good(`${who(e.p)} ${e.p === me ? 'ride' : 'rides'} with the bell`); return true;
    }
    return false;
  }
  private warn(s: string, count = 0) { this.alert.firstElementChild.textContent = s; this.alertT = Math.max(2.6, count); this.alertLen = count || 1; this.alertEnd = count; this.alert.classList.remove('go'); void this.alert.offsetWidth; this.alert.classList.add('go'); }
  private toast(s: string, k: number) { while (this.toasts.childElementCount > 2) this.toasts.firstElementChild.remove(); const d = el(k > 0 ? 'good' : 'bad', this.toasts); d.textContent = s; setTimeout(() => d.classList.add('out'), 2600); setTimeout(() => d.remove(), 3100); }
  /** The heave ring: a second circle closes in, press when they meet. */
  private drawBeat(w: World, t: number, gripping: boolean, dt: number, pad: boolean) {
    const S = w.S, b = S.beat, on = gripping && (b.t > 0 || this.slopeK > 5.5 || this.hit > 0 || (S.storm > -900 && this.gap < 45)); this.beatA = lerp(this.beatA, on ? 1 : 0, damp(8, dt)); this.beat.classList.toggle('hide', this.beatA < 0.05); this.hit = Math.max(0, this.hit - dt * 3); this.miss = Math.max(0, this.miss - dt * 2.4); if (this.beatA < 0.05) return;
    const g = this.beat.getContext('2d'), C = 130, R = 52; g.clearRect(0, 0, 260, 260); g.save(); g.translate(C + (this.miss > 0 ? Math.sin(this.miss * 40) * 7 * this.miss : 0), C); g.globalAlpha = this.beatA; const left = b.t > 0 ? b.t - t : 0, live = b.t > 0 && left < BEAT + 0.1, near = live && Math.abs(left) < 0.2, s = 1 + this.hit * 0.22;
    g.beginPath(); g.arc(0, 0, R * s, 0, 7); g.fillStyle = this.miss > 0 ? 'rgba(170,60,40,.62)' : near ? 'rgba(242,189,87,.85)' : 'rgba(38,44,52,.55)'; g.fill(); g.lineWidth = 6; g.strokeStyle = this.miss > 0 ? '#ff9a85' : '#f7f1df'; g.stroke();
    if (live) { const q = clamp(left / BEAT, -0.3, 1.1), r = R + Math.max(0, q) * 68 + Math.min(0, q) * 40; for (const [c, lw] of [['rgba(38,44,52,.5)', 12], [near ? '#ffd27a' : '#f7f1df', 7]] as [string, number][]) { g.beginPath(); g.arc(0, 0, r, 0, 7); g.strokeStyle = c; g.lineWidth = lw; g.stroke(); } }
    g.fillStyle = near ? '#2b2f36' : '#f7f1df'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 25px Cabin, sans-serif'; g.fillText(this.key('SPACE', pad), 0, live ? -1 : -9); if (!live) { g.font = '600 18px Cabin, sans-serif'; g.fillText('Heave', 0, 15); }
    if (b.t > 0) for (let i = 0; i < 5; i++) { const a = Math.PI / 2 + (2 - i) * 0.42, x = Math.cos(a) * 80, y = Math.sin(a) * 80; g.beginPath(); g.arc(x, y, i < b.combo ? 8 : 5.5, 0, 7); g.fillStyle = i < b.combo ? '#f2bd57' : 'rgba(247,241,223,.45)'; g.fill(); g.lineWidth = 2.5; g.strokeStyle = 'rgba(38,44,52,.6)'; g.stroke(); } g.restore();
  }
  /** The swing: keep the bell inside the ring. The dot shows it from above, forward is up. */
  private drawTilt(w: World, on: boolean, dt: number) {
    this.tiltA = lerp(this.tiltA, on ? 1 : 0, damp(8, dt)); this.tilt.classList.toggle('hide', this.tiltA < 0.05); if (this.tiltA < 0.05) { this.trail.length = 0; return; }
    const g = this.tilt.getContext('2d'), r = w.rig, R = 92, k = Math.hypot(r.a, r.b) / LIMIT, hot = k > 0.7, x = clamp(r.b / LIMIT, -1.1, 1.1) * R, y = clamp(r.a / LIMIT, -1.1, 1.1) * R, me = w.players.filter((p) => w.S.players[p.id]?.on && p.st === PS.Carry); g.clearRect(0, 0, 280, 280); g.save(); g.globalAlpha = this.tiltA; g.translate(140 + (hot ? Math.sin(w.time * 50) * 4 * (k - 0.6) : 0), 140);
    g.beginPath(); g.arc(0, 0, R + 8, 0, 7); g.fillStyle = 'rgba(38,44,52,.55)'; g.fill(); g.lineWidth = 15; g.strokeStyle = hot ? '#ff6a4d' : 'rgba(226,96,66,.62)'; g.beginPath(); g.arc(0, 0, R, 0, 7); g.stroke(); g.lineWidth = 3; g.strokeStyle = 'rgba(247,241,223,.55)'; g.beginPath(); g.arc(0, 0, R * 0.5, 0, 7); g.stroke();
    // Who is steadying: four corners light up.
    for (let i = 0; i < 4; i++) { const p = me.find((q) => q.handle === i), a = i & 1 ? 1 : -1, b = i > 1 ? 1 : -1; g.beginPath(); g.arc(a * 92, b * 92, 13, 0, 7); g.fillStyle = p ? PORTERS[w.S.players[p.id].porter].color : 'rgba(38,44,52,.5)'; g.fill(); g.lineWidth = p && p.b & 4 ? 7 : 3; g.strokeStyle = p ? (p.b & 4 ? '#ffd27a' : '#f7f1df') : 'rgba(247,241,223,.4)'; g.stroke(); }
    this.trail.push([x, y]); if (this.trail.length > 14) this.trail.shift(); this.trail.forEach(([a, b], i) => { g.beginPath(); g.arc(a, b, 4 + i * 0.7, 0, 7); g.fillStyle = `rgba(242,189,87,${(i / 14) * 0.35})`; g.fill(); });
    g.beginPath(); g.arc(x, y, 19, 0, 7); g.fillStyle = hot ? '#ffb27a' : '#f2bd57'; g.fill(); g.lineWidth = 5; g.strokeStyle = '#fff3cf'; g.stroke(); g.restore();
  }
  /** A small stone face: asleep, half awake, cross. */
  private drawMood(w: World, on: boolean, time: number, dt: number) {
    this.moodA = lerp(this.moodA, on ? 1 : 0, damp(5, dt)); this.mood.classList.toggle('hide', this.moodA < 0.05); if (this.moodA < 0.05) return; const g = this.mood.getContext('2d'), m = (this.moodV = lerp(this.moodV, w.S.giant.mood / 100, damp(3, dt))), eye = Math.max(eyeAt(w.S, w.time), m > 0.6 ? 0.8 : m > 0.3 ? 0.38 : 0), puff = Math.sin(time * 0.7) * 1.6, ink = 'rgba(38,44,52,.9)';
    g.clearRect(0, 0, 140, 110); g.save(); g.globalAlpha = this.moodA; g.translate(58 + (m > 0.6 ? Math.sin(time * 30) * 1.2 : 0), 62); g.lineJoin = g.lineCap = 'round'; const face = () => { g.beginPath(); g.moveTo(-44, 36); g.lineTo(-46, 4 - puff); g.lineTo(-32, -26 - puff); g.lineTo(-6, -38 - puff); g.lineTo(26, -33 - puff); g.lineTo(43, -8 - puff); g.lineTo(46, 36); g.closePath(); }; face(); g.lineWidth = 11; g.strokeStyle = 'rgba(38,44,52,.6)'; g.stroke(); g.fillStyle = m > 0.6 ? '#c98a74' : m > 0.3 ? '#b9ab93' : '#a9b2a4'; g.fill(); g.lineWidth = 4; g.strokeStyle = '#f7f1df'; g.stroke();
    g.fillStyle = '#7d9a48'; g.beginPath(); g.moveTo(-32, -26 - puff); g.lineTo(-6, -38 - puff); g.lineTo(26, -33 - puff); g.lineTo(18, -23 - puff); g.lineTo(6, -28 - puff); g.lineTo(-6, -22 - puff); g.lineTo(-16, -27 - puff); g.closePath(); g.fill();
    for (const s of [-1, 1]) { g.save(); g.translate(s * 18, 0); if (eye < 0.12) { g.lineWidth = 5; g.strokeStyle = ink; g.beginPath(); g.moveTo(-9, 0); g.quadraticCurveTo(0, 8, 9, 0); g.stroke(); } else { g.beginPath(); g.ellipse(0, 1, 10, 3 + eye * 8, 0, 0, 7); g.fillStyle = '#ffc94f'; g.fill(); g.lineWidth = 3; g.strokeStyle = ink; g.stroke(); g.beginPath(); g.ellipse(0, 1, 2.6, 2 + eye * 6, 0, 0, 7); g.fillStyle = ink; g.fill(); } if (m > 0.3) { g.lineWidth = 6; g.strokeStyle = ink; g.beginPath(); g.moveTo(-s * 11, -9 + m * 3); g.lineTo(s * 11, -10 - m * 5); g.stroke(); } g.restore(); }
    g.lineWidth = 5; g.strokeStyle = ink; g.beginPath(); if (m > 0.6) { g.moveTo(-11, 24); g.quadraticCurveTo(0, 15, 11, 24); } else if (m > 0.3) { g.moveTo(-9, 21); g.lineTo(9, 21); } else g.ellipse(0, 20, 5, 3 + puff, 0, 0, 7); g.stroke();
    if (m <= 0.3) { g.font = '700 22px Cabin, sans-serif'; g.fillStyle = '#f7f1df'; g.strokeStyle = 'rgba(38,44,52,.6)'; g.lineWidth = 4; for (let i = 0; i < 2; i++) { const q = (time * 0.35 + i * 0.5) % 1; g.globalAlpha = this.moodA * Math.sin(q * Math.PI); g.strokeText('z', 46 + q * 16, -14 - q * 28); g.fillText('z', 46 + q * 16, -14 - q * 28); } } g.restore();
  }
  private gap = 999; private tugT = 0;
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

  update(w: World, me: number, cam: THREE.PerspectiveCamera, dt: number, time: number, o: { pad: boolean; paused: boolean; waiting: boolean; mine: THREE.Vector3; zone: number; slope: number; playing: boolean; lead: number; s: number }) {
    this.cam = cam; const S = w.S, p = w.players[me], run = S.phase === 'run', end = S.phase === 'ending' && S.end.step === 4; this.show(o.playing && !(end && S.end.t > 0.4)); this.waiting.classList.toggle('hide', !o.waiting);
    // Bell condition.
    if (Math.abs(S.bell - this.bellV) > 0.4) this.bellT = Math.max(this.bellT, 4); this.bellV = lerp(this.bellV, S.bell, damp(5, dt)); this.bellT -= dt; if (o.slope > 6) this.bellT = Math.max(this.bellT, 1); this.bells.classList.toggle('hide', !(run && (this.bellT > 0 || o.paused))); this.clips.forEach((c, i) => { const k = clamp01((this.bellV - i * 20) / 20), y = 33 - k * 31; c.setAttribute('y', y.toFixed(1)); });
    // Noise: a line that starts to tremble, with a small bell mark where the mountain answers.
    this.noiseA = lerp(this.noiseA, w.noise > 5 && !end ? 1 : 0, damp(5, dt)); this.noise.style.opacity = this.noiseA.toFixed(2); if (this.noiseA > 0.02) { const g = this.noise.getContext('2d'), W = 260, H = 52; g.clearRect(0, 0, W, H); const k = clamp01(w.noise / 100), hot = w.noise >= 50; const col = settings.marks ? (w.noise >= 50 ? '#ffffff' : '#bfe0ff') : hot ? '#ffb27a' : '#f7f1df'; for (const [st, lw] of [['rgba(38,44,52,.55)', 6.5], [col, 3]] as [string, number][]) { g.beginPath(); for (let x = 4; x <= 200; x += 3) { const q = x / 200, env = Math.sin(q * Math.PI), y = H / 2 + env * (2 + k * 19) * Math.sin(x * (0.09 + k * 0.10) - time * (7 + k * 9)) * (0.65 + 0.35 * Math.sin(x * 0.047 + time * 3)); x === 4 ? g.moveTo(x, y) : g.lineTo(x, y); } g.strokeStyle = st; g.lineWidth = lw; g.lineJoin = 'round'; g.stroke(); } if (settings.marks) { g.font = '700 21px Cabin, sans-serif'; g.lineWidth = 4; g.strokeStyle = 'rgba(38,44,52,.7)'; g.fillStyle = col; const s = (hot ? '! ' : '') + Math.round(w.noise); g.strokeText(s, 208, 33); g.fillText(s, 208, 33); } else if (hot) { g.fillStyle = Math.sin(time * 10) > 0 ? '#ff8a4d' : '#ffd0a5'; g.beginPath(); g.arc(214, 26, 5 + k * 3, 0, 7); g.fill(); } }
    this.slopeK = o.slope; this.gap = S.storm > -900 && run && S.gate ? o.s - S.storm : 999; this.drawBeat(w, w.time + o.lead, p.st === PS.Grip && !o.paused && (run || S.phase === 'lobby') && !S.wedge && !S.tipped, dt, o.pad);
    this.drawTilt(w, p.st === PS.Carry && !o.paused && run, dt); this.moodT -= dt; if (Math.abs(S.giant.mood / 100 - this.moodV) > 0.05) this.moodT = Math.max(this.moodT, 5); this.drawMood(w, run && S.gate > 0 && (this.moodT > 0 || S.giant.mood >= 45 || o.paused || S.giant.eye > 0), time, dt);
    const seen = this.gap < 60 && S.inCamp < 0 && S.end.step === 0; this.storm.classList.toggle('hide', !seen); if (seen) { this.storm.lastElementChild.textContent = this.gap > 0 ? `Storm ${Math.max(1, Math.round(this.gap))} m behind` : 'Push out of the storm!'; this.storm.classList.toggle('hot', this.gap < 18); }
    this.alertT -= dt; this.alert.classList.toggle('hide', this.alertT <= 0); if (this.alertEnd > 0) { this.alertEnd -= dt; } (this.alert.lastElementChild as HTMLElement).style.opacity = this.alertEnd > 0 ? '1' : '0'; (this.alert.querySelector('i') as HTMLElement).style.width = clamp01(this.alertEnd / this.alertLen) * 100 + '%';
    // Stamina.
    this.stam = lerp(this.stam, p.stam, damp(14, dt)); const low = p.stam < 99.5 && run; this.stamA = lerp(this.stamA, low ? 1 : 0, damp(low ? 9 : 3, dt)); const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion), q = this.at(o.mine.x + right.x * 0.62, o.mine.y + 1.45, o.mine.z + right.z * 0.62); this.put(this.ring, q, this.stamA); if (this.stamA > 0.02) { const g = this.ring.getContext('2d'), k = this.stam / 100, warn = k < 0.25; g.clearRect(0, 0, 96, 96); g.lineWidth = 15; g.strokeStyle = 'rgba(38,58,40,.62)'; g.beginPath(); g.arc(48, 48, 35, 0, 7); g.stroke(); g.lineWidth = 12; g.strokeStyle = warn ? (Math.sin(time * 14) > 0 ? '#ff5a45' : '#ff9a85') : settings.marks ? '#8fd0ff' : '#74e05c'; g.beginPath(); g.arc(48, 48, 35, -Math.PI / 2 - k * Math.PI * 2, -Math.PI / 2); g.stroke(); }
    // Scraps, zone names, lines.
    this.scrapT -= dt; const camp = S.inCamp >= 0 && run && this.props.camps.some((c) => Math.hypot(c.fx - p.x, c.fz - p.z) < 14); this.scraps.classList.toggle('hide', !(this.scrapT > 0 || camp)); this.scraps.lastElementChild.textContent = String(S.wallet);
    if (run && !this.seen.has(o.zone)) { this.seen.add(o.zone); this.zone.textContent = ZONES[o.zone]; this.zoneT = 4; } this.zoneT -= dt; this.zone.classList.toggle('hide', this.zoneT <= 0);
    this.lineT -= dt; if (this.lineT <= -0.5 && this.lines.length) { const { s, hot } = this.lines.shift(); this.line.textContent = s; this.line.classList.toggle('hot', hot); this.lineT = 3.2 + s.length * 0.05; } this.line.classList.toggle('hide', this.lineT <= 0); this.noteT -= dt; this.note.classList.toggle('hide', this.noteT <= 0);
    // Prompts beside things.
    this.action = run || S.phase === 'ending' ? findAction(w, p, this.props) : null; this.handle = p.st === PS.Walk && !S.runaway ? findHandle(w, p) : null; const list: { x: number; y: number; z: number; key: string; verb: string; id: string }[] = []; if (p.st === PS.Hang) list.push({ x: p.x, y: p.y + 2.1, z: p.z, key: 'SPACE', verb: 'Climb up', id: 'hang' }); if (this.handle) list.push({ ...this.handle }); if (this.action && list.length < 2) list.push({ ...this.action });
    this.prompts.forEach((e, i) => { const a = list[i]; if (!a || o.paused) { e.classList.add('hide'); return; } const s = this.at(a.x, a.y + 0.25, a.z), k = this.key(a.key, o.pad); if (e.dataset.k !== k + a.verb) { e.dataset.k = k + a.verb; e.firstElementChild.textContent = k; e.lastElementChild.textContent = a.verb; } if (s && i === 1) { const f = this.at(list[0].x, list[0].y + 0.25, list[0].z); if (f && Math.abs(f.y - s.y) < 40 && Math.abs(f.x - s.x) < 190) s.y = f.y + 44; } if (s && p.st === PS.Grip) { const h = this.at(o.mine.x, o.mine.y + 1.7, o.mine.z); if (h && Math.abs(h.y - s.y) < 70 && Math.abs(s.x - h.x + 60) < 130) s.x = h.x + 84; } if (s) { s.x = clamp(s.x, 50, innerWidth - 230); s.y = clamp(s.y, 60, innerHeight - 70); } this.put(e, s); });
    this.hold.classList.toggle('hide', !(w.righting > 0.01)); if (w.righting > 0.01) { this.hold.firstElementChild.textContent = S.tipped ? 'Lift together' : S.carry.step === 1 ? 'Load the bell' : placeAt(S, o.s) >= 0 ? 'Lift off the bell' : S.wheel ? 'Fix the wheel' : 'Pull the cart in'; (this.hold.querySelector('i') as HTMLElement).style.width = clamp01(w.righting) * 100 + '%'; }
    // Speech, pings, teammates.
    this.bubbles = this.bubbles.filter((b) => { b.t -= dt; const s = w.players[b.p], d = dist3d(s, p), a = b.p === me ? 1 : smoothstep(40, 5, d); if (b.t <= 0 || !S.players[b.p].on) { b.e.remove(); return false; } this.put(b.e, this.at(s.x, s.y + 2.15, s.z), a * clamp01(b.t * 4), (0.55 + 0.45 * a) * (1 + 0.35 * Math.max(0, b.t - 1.88) * 8)); return true; });
    this.pings = this.pings.filter((b) => { b.t -= dt; if (b.t <= 0) { b.e.remove(); return false; } b.e.lastElementChild.textContent = `${b.p === me ? '' : S.players[b.p].name + ' \u00b7 '}${Math.round(Math.hypot(b.v.x - p.x, b.v.y - p.y, b.v.z - p.z))} m`; this.put(b.e, this.edge(b.v.x, b.v.y, b.v.z), clamp01(b.t * 3)); return true; });
    this.marks.forEach((m, i) => { const f = S.players[i], r = w.players[i]; if (i === me || !f.on || !(run || S.phase === 'ending' || S.phase === 'lobby')) { m.classList.add('hide'); return; } const y = r.y + 2.2, s = this.at(r.x, y, r.z), out = !s || s.x < 0 || s.x > innerWidth || s.y < 0 || s.y > innerHeight, far = dist3d(r, p) > 15, need = r.st === PS.Hang ? 'hanging!' : r.st === PS.Dragged ? 'Wolf!' : r.st === PS.Pant ? 'out of breath' : r.st === PS.Lost ? 'lost' : ''; m.classList.toggle('need', !!need); if (!out && !far && !need && S.phase !== 'lobby') { m.classList.add('hide'); return; } if (m.dataset.k !== f.name + f.porter + need) { m.dataset.k = f.name + f.porter + need; (m.firstElementChild as HTMLElement).style.background = PORTERS[f.porter].color; m.lastElementChild.textContent = need ? `${f.name}: ${need}` : f.name; } const e = this.edge(r.x, y, r.z); e.x -= 8; this.put(m, e, 0.95, need ? 1.22 + 0.1 * Math.sin(time * 12) : 1); });
    // Where is the bell?
    { const c = w.cart, d = dist3d(c, p), s = this.at(c.x, c.y + 2, c.z), out = !s || s.x < 0 || s.x > innerWidth || s.y < 0 || s.y > innerHeight, on = run && S.gate > 0 && (d > 14 || (out && d > 5) || S.runaway) && p.st !== PS.Grip && p.st !== PS.Carry && p.st !== PS.Ride && p.st !== PS.Line; this.bellMark.classList.toggle('hot', S.runaway); if (on) this.bellMark.lastElementChild.textContent = S.runaway ? 'Runaway!' : `${Math.round(d)} m`; this.put(this.bellMark, on ? this.edge(c.x, c.y + 3.2, c.z) : null); }
    // Pushing without any result: say why.
    { const c = w.cart, idle = S.players.filter((q) => q.on && q.id !== me && !(w.players[q.id].st === PS.Grip && Math.abs(w.players[q.id].my) > 0.2)), tug = p.st === PS.Grip && Math.abs(p.my) > 0.3 && Math.abs(c.speed) < 0.12 && !S.tipped && S.end.step === 0 && !S.lift.line; this.tugT = tug ? this.tugT + dt : 0; if (this.tugT > 1.4) { this.tugT = -7; const back = w.players.filter((q) => S.players[q.id]?.on && q.id !== me && q.st === PS.Grip && Math.sign(q.my) === -Math.sign(p.my) && Math.abs(q.my) > 0.3); this.tell(S.wedge ? 'The wedge is under the wheel. Let go and take it out first.' : S.wheel ? 'The loose wheel blocks. Let go and fix it.' : !S.gate ? 'The gate opens when everybody holds a handle.' : back.length ? `${S.players[back[0].id].name} is pushing the other way!` : idle.length ? `Too heavy alone. ${idle.map((q) => q.name).join(' and ')}, come and push!` : this.slopeK > 6 ? 'Too steep to creep. Heave on the beat!' : 'Something is in the way.'); } }
  }
  /** Like at(), but things out of sight stick to the edge of the screen. */
  private edge(x: number, y: number, z: number) { const v = this.v.set(x, y, z).applyMatrix4(this.cam.matrixWorldInverse), back = v.z > 0; v.applyMatrix4(this.cam.projectionMatrix); let a = v.x, b = v.y; if (back) { a = -a; b = -Math.abs(b); const l = Math.max(Math.abs(a), Math.abs(b), 1e-3); a /= l; b /= l; } const k = Math.max(Math.abs(a), Math.abs(b)); if (k > 1) { a /= k; b /= k; } return { x: clamp((a * 0.5 + 0.5) * innerWidth, 26, innerWidth - 150), y: clamp((0.5 - b * 0.5) * innerHeight, 40, innerHeight - 40) }; }
}

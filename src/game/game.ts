/** The whole game in one place: loading, the frame loop, and moving between screens. */
import * as THREE from 'three';
import { Sound } from '../audio/audio.ts';
import { BUILD } from '../config.ts';
import { clamp, damp, lerp } from '../core/math.ts';
import { RoomError } from '../net/signal.ts';
import { Actors } from '../render/actors.ts';
import { setMood, uni } from '../render/env.ts';
import { QUALITY } from '../render/pipeline.ts';
import { Stage } from '../render/stage.ts';
import { G_CART, G_STATIC, initPhysics } from '../sim/phys.ts';
import { Sim, type SaveData } from '../sim/sim.ts';
import { B, PS, type GameEvent, type Input } from '../sim/types.ts';
import { TOWER } from '../world/layout.ts';
import { loadFigures } from '../render/figures.ts';
import { loadTerrain } from '../world/load.ts';
import { buildProps, type Props } from '../world/props.ts';
import { nearestRoute, ROUTE, ROUTE_LENGTH } from '../world/route.ts';
import type { Terrain } from '../world/terrain.ts';
import { FollowCamera } from './camera.ts';
import { Hud } from './hud.ts';
import { InputDevice } from './input.ts';
import { Screens } from './screens.ts';
import { Session } from './session.ts';
import { loadRun, saveRun, saveSettings, settings } from './settings.ts';

const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const REASONS: Record<string, string> = {
  unreachable: 'Could not reach this host. Let another player host, or try a different network.', missing: 'There is no room with this code. Check the letters, or ask for a new one.', closed: 'This room is closed right now. Ask the host to reopen it from the pause menu.',
  full: 'This room is full.', version: 'You and the host have different versions of the game. Please both refresh the page.', offline: 'The room service cannot be reached. Check your connection and try again.', busy: 'Too many people are knocking. Try again in a moment.', format: 'This code does not look right.',
};

export class Game {
  stage: Stage; actors: Actors; cam: FollowCamera; hud: Hud; ui: Screens; input: InputDevice; sound: Sound; session: Session; sim: Sim; fps = 60;
  private time = 0; private last = 0; private light = 0; private focus = new THREE.Vector3(); private stop = 0; private jumpT = 0; private wheel = false; private together = 0; private homeT = 0; private finT = -1; private fadeV = 0; private fadeGoal = 0; private frames = 0; private acc = 0; private level = 1; private good = 0; private hint = -1; private padT = 0; private busy = false; private stuckSaid = false; private raised = 0; private joining = 0; private lookT = 0; private slopeA = 0;
  constructor(public canvas: HTMLCanvasElement, public terrain: Terrain, public props: Props, uiRoot: HTMLElement) {
    this.stage = new Stage(canvas, terrain, props); this.sim = new Sim(terrain, props); this.actors = new Actors(this.stage, props, terrain, this.sim.phys); this.cam = new FollowCamera(this.stage.camera, this.sim.phys, terrain); this.hud = new Hud(uiRoot, props); this.ui = new Screens(uiRoot); this.input = new InputDevice(canvas); this.sound = new Sound(props);
  }
  static async boot(canvas: HTMLCanvasElement, ui: HTMLElement, progress: (k: number) => void): Promise<Game> {
    const probe = document.createElement('canvas').getContext('webgl2'); if (!probe) throw new Error('WebGL 2 is missing'); const info = probe.getExtension('WEBGL_debug_renderer_info'), gpu = info ? String(probe.getParameter(info.UNMASKED_RENDERER_WEBGL)) : ''; probe.getExtension('WEBGL_lose_context')?.loseContext();
    progress(0.03); const phys = initPhysics(), terrain = await loadTerrain('world.bin?v=' + BUILD, (k) => progress(0.05 + k * 0.5)); await phys; await loadFigures('porters.bin?v=' + BUILD); progress(0.6); await wait(16); const props = buildProps(terrain); progress(0.68); await wait(16);
    await Promise.race([Promise.all([document.fonts.load('20px Marcellus'), document.fonts.load('600 20px Cabin')]), wait(3000)]);
    const g = new Game(canvas, terrain, props, ui); progress(0.86); await wait(16); g.level = /swiftshader|llvmpipe|software|basic render/i.test(gpu) ? 0 : /intel|mali|adreno|vega \d\b|radeon\(tm\) graphics|uhd|iris/i.test(gpu) && !/arc/i.test(gpu) ? 0 : /rtx|radeon rx|apple m|geforce gtx 1[06]|arc/i.test(gpu) ? 2 : 1; await g.prepare(progress); return g;
  }
  private async prepare(progress: (k: number) => void) {
    this.quality(); this.wire(); this.sim.phys.setGate(false); const s = this.stage, resize = () => { const h = innerHeight, cap = this.current() === 2 ? 1440 : 1080, r = Math.min(devicePixelRatio || 1, 2, Math.max(1, cap / h)); s.resize(Math.round(innerWidth * r), Math.round(h * r)); }; addEventListener('resize', resize); this.resize = resize; resize(); s.ready();
    this.toTitle(''); this.cam.title(0, 0); setMood(0); this.actors.update(this.session.view, 0, 1 / 60, 0, s.camera.position); progress(0.9); await wait(16);
    // Build every shader now, so nothing stutters later.
    const hidden: THREE.Object3D[] = []; s.scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } }); try { await Promise.race([s.gl.compileAsync(s.scene, s.camera), wait(12000)]); } catch { /* compiled on first use */ } hidden.forEach((o) => { o.visible = false; }); progress(0.97); this.render(); progress(1); await wait(30); this.last = performance.now(); requestAnimationFrame(this.frame);
    const code = new URLSearchParams(location.search).get('room'); if (code) this.askJoin(code.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5));
  }
  private resize: () => void = () => {};
  current() { return settings.quality >= 0 ? settings.quality : this.level; }
  private applied = -1;
  private quality() { const q = this.current(); if (q !== this.applied) { this.applied = q; this.stage.setQuality(q); this.resize(); } }

  // ---------------------------------------------------------------- wiring
  private wire() {
    const first = () => { this.sound.volumes(settings.music, settings.effects); this.sound.start(); }; addEventListener('pointerdown', first); addEventListener('keydown', first); this.ui.onClick = () => this.sound.click(); this.ui.onHover = () => this.sound.hover();
    this.ui.onSettings = () => { this.sound.volumes(settings.music, settings.effects); document.documentElement.style.setProperty('--u', String(settings.ui)); if (settings.quality >= 0) this.stage.pipe.scale = 1; this.quality(); }; this.ui.onSettings();
    this.ui.capture = (f) => { this.input.capture = (c) => { this.input.capture = null; f(c); }; };
    this.input.onLock = (l) => { if (!l && this.playing && !this.ui.open && this.session.S.phase !== 'results' && document.hasFocus()) this.pause(); };
    this.actors.onStep = (p, x, y, z, s, run) => { void p; this.sound.step(x, y, z, s, run); }; this.actors.storm.onThunder = (d) => this.sound.thunder(d); this.actors.onRock = (x, y, z, c, bolt) => { if (bolt) this.sound.thunder(0, { x, y, z }); else this.sound.rock(x, y, z, c); const p = this.session.own; if (Math.hypot(p.x - x, p.z - z) < 14) this.cam.shake(0.35); };
    document.addEventListener('visibilitychange', () => { const h = document.hidden; if (h) this.session?.halt(); this.session?.setPaused(h || (this.session.mode === 'practice' && this.ui.now !== '')); this.sound.hush(h); this.last = performance.now(); this.input.clear(); }); addEventListener('pagehide', () => this.session?.leave());
    addEventListener('keydown', (e) => { if (this.input.enabled && !e.repeat && /^Digit[0-9]$/.test(e.code) && (e.target as HTMLElement)?.tagName !== 'INPUT') this.digit = (+e.code[5] + 9) % 10; });
    addEventListener('keydown', (e) => { if (e.code !== 'Escape' || this.input.capture) return; const n = this.ui.now; if (n === 'pause') this.resume(); else if (n === 'settings' || n === 'bench') this.ui.close(); else if (n === '' && this.playing && !this.input.locked) this.pause(); });
  }
  private digit = -1;
  get playing() { return this.session?.mode !== 'title'; }
  private bind(s: Session) {
    const old = this.session; this.session = s; if (old && old !== s) { old.leave(); if (old.sim !== s.sim) old.sim.dispose(); }
    if (this.finT >= 0) this.sound.cut(); this.sim = s.sim; this.actors.reset(s.sim.phys); (this.cam as any).phys = s.sim.phys; this.cam.snap(0); this.hud.reset(); this.finT = -1; this.together = 0; this.light = s.S.best; this.stage.pipe.flash.value = 0; this.hint = -1; this.fadeV = 1; this.fadeGoal = 0; this.stuckSaid = false;
    s.onEvent = (e) => this.event(e); s.onNote = (t) => this.hud.tell(t); s.onSave = (d) => saveRun(d, s.mode === 'practice'); s.gripSpot = () => this.actors.place(s.view, s.own); s.onReset = () => { this.actors.reset(s.sim.phys); (this.cam as any).phys = s.sim.phys; this.sim = s.sim; this.hud.reset(); this.cam.snap(0); this.finT = -1; this.light = 0; this.fadeV = 1; if (s.S.phase === 'lobby') this.lobby(); else this.ui.clear(); };
  }
  private fresh = () => new Sim(this.terrain, this.props);

  // ---------------------------------------------------------------- screens
  toTitle(msg: string) {
    this.input.unlock(); this.joining++; const sim = this.fresh(); for (let i = 0; i < 4; i++) sim.join('', i, i); sim.events.length = 0; this.bind(new Session('title', sim, this.props, this.terrain)); this.titleScreen(msg); if (this.last && location.search.includes('room=')) { const q = new URLSearchParams(location.search); q.delete('room'); history.replaceState(null, '', location.pathname + (q.size ? '?' + q : '')); }
  }
  private titleScreen(msg = '') { this.ui.title({ save: loadRun(), msg, host: () => this.askHost(null), cont: () => this.askHost(loadRun()), join: () => this.askJoin(''), practice: () => { const save = loadRun(true); this.ui.who({ mode: 'practice', save, go: (n, p, _c, fresh) => this.practice(n, p, fresh ? null : save) }); } }); }
  practice(name: string, porter: number, save: SaveData | null) { const s = new Session('practice', this.fresh(), this.props, this.terrain); s.sim.join(name, porter, 0); s.sim.S.level = settings.level; s.begin(save ?? undefined); this.bind(s); if (save) this.light = save.best; this.ui.clear(); this.grab(); }
  private hostSave: SaveData | null = null;
  private askHost(save: SaveData | null) { this.hostSave = save; this.ui.who({ mode: 'host', go: (n, p) => void this.host(n, p) }); }
  async host(name: string, porter: number) {
    this.ui.busy(true, 'Opening the room\u2026'); const s = new Session('host', this.fresh(), this.props, this.terrain); s.sim.join(name, porter, 0); s.sim.S.level = this.hostSave?.level ?? settings.level;
    try { await s.openRoom(); } catch (e) { s.leave(); s.sim.dispose(); this.ui.busy(false); this.ui.error(REASONS[(e as RoomError).code] ?? REASONS.offline); return; } this.bind(s); this.lobby();
  }
  private askJoin(code: string) { this.ui.who({ mode: 'join', code, go: (n, p, c) => void this.join(c, n, p) }); }
  async join(code: string, name: string, porter: number) {
    const id = ++this.joining; this.ui.busy(true, 'Knocking at the door\u2026');
    try { const s = await Session.join(code, name, porter, this.fresh, this.props, this.terrain); if (id !== this.joining || this.ui.now !== 'who') { s.leave(); s.sim.dispose(); return; } this.bind(s); if (s.S.phase === 'lobby') this.lobby(); else { this.ui.clear(); this.grab(); } } catch (e) { if (id !== this.joining) return; this.ui.busy(false); this.ui.error(REASONS[(e as RoomError).code] ?? REASONS.unreachable); if (!(e instanceof RoomError)) console.error(e); }
  }
  private lobby() {
    const s = this.session, link = `${location.origin}${location.pathname}?room=${s.code}`;
    this.ui.lobby({ host: s.isHost, level: (v) => { settings.level = v; saveSettings(); s.command({ t: 'level', v }); }, porter: (i) => s.setPorter(s.me, i), ready: () => s.command({ t: 'ready', v: !s.S.players[s.me].ready }), go: () => { s.begin(this.hostSave ?? undefined); this.hostSave = null; this.ui.clear(); this.grab(); }, copy: async () => { try { await navigator.clipboard.writeText(link); return true; } catch { return false; } }, leave: () => this.toTitle('') });
  }
  private grab() { this.canvas.focus(); if (this.input.device === 'keys') this.input.lock(); }
  pause() {
    const s = this.session; if (this.ui.open && this.ui.now !== 'lobby') return; this.input.unlock(); this.input.clear(); if (s.mode === 'practice') s.setPaused(true);
    this.ui.pause({ host: s.mode === 'host', practice: s.mode === 'practice', run: s.S.phase === 'run', room: s.roomOpen, code: s.code, resume: () => this.resume(), home: () => { this.resume(); s.command({ t: 'return' }); }, reopen: (b) => { void s.reopen(); b.textContent = 'Room open for 2 minutes'; }, leave: () => this.toTitle('') });
  }
  private resume() { if (this.ui.now === 'pause') this.ui.close(); this.session.setPaused(document.hidden); if (!this.ui.open) this.grab(); }
  private results() { const s = this.session, prac = s.mode === 'practice', lost = s.S.lost; this.input.unlock(); const old = s.isHost && lost ? loadRun(prac) : null; if (s.isHost && !lost) saveRun(null, prac);
    this.ui.results(s.S, s.me, { host: s.isHost, save: old, retry: () => { const d = { ...old, forge: undefined as number, bell: Math.max(70, old.bell) }; if (prac) { const p = s.S.players[0]; this.practice(p.name, p.porter, d); } else { this.hostSave = d; s.again(this.fresh()); } }, title: () => this.toTitle(''), again: () => { if (s.mode === 'practice') { const p = s.S.players[0]; this.practice(p.name, p.porter, null); } else { this.hostSave = null; const v = s.S.level; s.again(this.fresh()); s.sim.S.level = v; } } }); }

  // ---------------------------------------------------------------- events
  private event(e: GameEvent) {
    const s = this.session, w = s.view, p = s.own; if (s.mode === 'title') return; this.actors.event(e, w); this.sound.event(e, w, s.me); this.hud.event(e, w, s.me, this.input.device === 'pad'); const near = Math.max(0, 1 - Math.hypot(p.x - w.cart.x, p.y - w.cart.y, p.z - w.cart.z) / (26 + (e.k === 'impact' ? e.v * 6 : 0)));
    switch (e.k) {
      case 'start': if (this.ui.now === 'lobby') { this.ui.clear(); this.grab(); } this.light = s.S.best; this.cam.snap(); break;
      case 'impact': if (near > 0) { this.input.rumble(clamp(e.v / 6, 0.15, 1) * near, 80 + e.v * 20); this.cam.bob(e.v * 0.14 * near); this.cam.shake(clamp(e.v * 0.12, 0, 0.8) * near); if (e.v > 2.6 && near > 0.3) this.stop = e.v > 6 ? 0.12 : Math.min(0.075, 0.03 + e.v * 0.008); } break;
      case 'shoved': if (e.p === s.me) { this.cam.shake(0.45); this.input.rumble(0.7, 160); } else if (e.i === s.me) this.cam.shake(0.25); break; case 'yelp': case 'thump': if (e.p === s.me) { this.cam.shake(0.4); this.cam.bob(0.6); this.input.rumble(0.5, 120); } break;
      case 'land': if (e.p === s.me) { this.cam.bob(Math.min(1.6, 0.35 * e.v)); this.input.rumble(Math.min(0.6, 0.12 * e.v), 60); } break; case 'grip': if (e.p === s.me) this.cam.bob(0.25); break; case 'bite': if (e.p === s.me) { this.cam.shake(0.5); this.input.rumble(0.8, 200); } break; case 'righted': this.cam.shake(0.4 * near); this.cam.bob(near); break;
      case 'surge': if (p.st === PS.Grip) { this.cam.push(0.5 + e.v * 0.14); this.cam.bob(0.35); this.input.rumble(0.25 + e.v * 0.08, 90); } break; case 'rollhit': this.cam.shake(0.5 * Math.max(0.3, near)); break; case 'blown': if (e.p === s.me) this.cam.shake(0.5); break;
      case 'quake': this.cam.shake(1); this.cam.bob(1.2); this.input.rumble(1, 700); break; case 'handslam': case 'fingerdown': { const k = Math.max(0, 1 - Math.hypot(p.x - e.x, p.z - e.z) / 30) * (e.k === 'handslam' ? 0.9 : 0.35); this.cam.shake(k); this.input.rumble(k * 0.7, 160); break; }
      case 'twitch': this.cam.shake(0.45); this.input.rumble(0.5, 220); break; case 'glare': this.cam.shake(0.35); this.input.rumble(0.6, 260); break; case 'belldrop': this.cam.shake(0.8 * Math.max(0.25, near)); this.cam.bob(near); this.input.rumble(0.9, 320); this.stop = 0.07; break; case 'tilt': case 'slip': if (p.st === PS.Carry) { this.cam.shake(0.28); this.input.rumble(0.45, 140); } break;
      case 'break': this.input.rumble(1, 400); this.cam.shake(0.9); this.stop = 0.1; break; case 'buried': case 'icebreak': case 'linedrop': this.cam.shake(0.7 * Math.max(0.3, near)); break;
      case 'fade': this.fadeV = Math.max(this.fadeV, 0.02); this.fadeGoal = 1; setTimeout(() => { this.fadeGoal = 0; }, 420); break; case 'returned': this.fadeV = 1; this.fadeGoal = 0; this.cam.snap(); break;
      case 'finalring': this.finT = 0; this.input.drop(); break; case 'results': if (this.finT >= 0) this.finT = Math.max(this.finT, 24); this.results(); break;
    }
  }

  // ---------------------------------------------------------------- one frame
  private frame = (now: number) => {
    requestAnimationFrame(this.frame); if (document.hidden) return; const raw = (now - this.last) / 1000; this.last = now; const dt = clamp(raw, 0.001, 0.1); this.time += dt; this.tune(raw);
    this.input.poll(dt); this.menus(dt); const s = this.session, i = this.controls(dt); s.update(dt, i);
    if (s.closed && this.playing) { this.toTitle(s.closed); return; } this.draw(dt); this.render();
  };
  private menus(dt: number) {
    this.ui.pad = this.input.device === 'pad'; const g = this.input; this.padT -= dt; if (g.device !== 'pad') return; const pad = [...(navigator.getGamepads?.() ?? [])].find((q) => q?.connected && q.mapping === 'standard'); if (!pad) return; const b = (i: number) => pad.buttons[i].pressed, active = this.ui.open && !(this.ui.now === 'lobby' && !this.menuPad); const x = (b(15) || pad.axes[0] > 0.6 ? 1 : 0) - (b(14) || pad.axes[0] < -0.6 ? 1 : 0), y = (b(13) || pad.axes[1] > 0.6 ? 1 : 0) - (b(12) || pad.axes[1] < -0.6 ? 1 : 0), key = `${x},${y},${b(0)},${b(1)}`;
    if (this.ui.now === 'lobby') { const st = b(9); if (st && !this.padMenu) { this.menuPad = !this.menuPad; this.input.drop(); } this.padMenu = st; } if (!active) { this.padKey = key; return; } if (key !== this.padKey) { this.padT = 0.4; this.ui.nav(x, y, b(0) && !this.padA, b(1) && !this.padB); } else if ((x || y) && this.padT <= 0) { this.padT = 0.13; this.ui.nav(x, y, false, false); } this.padKey = key; this.padA = b(0); this.padB = b(1);
  }
  private padKey = ''; private padA = false; private padB = false; private menuPad = false; private padMenu = false;
  private controls(dt: number): Input {
    const s = this.session, g = this.input, p = s.own, n = this.ui.now, on = this.playing && (n === '' || (n === 'lobby' && !(g.device === 'pad' && this.menuPad))) && this.finT < 0; g.enabled = on; const none = { mx: 0, my: 0, yaw: this.cam.yaw, b: 0 };
    if (!on) { if (g.take('pause') && n === 'pause' && g.device === 'pad') this.resume(); g.drop(); this.hud.openWheel(false, 0, 0); this.wheel = false; return none; }
    if (g.take('pause') && n === '' && g.device === 'pad') { this.pause(); return none; } this.lookT = g.locked || g.device === 'pad' || n === 'lobby' ? 0 : this.lookT + dt; if (this.lookT > 2.5) { this.lookT = -1e9; this.hud.tell('Click to look around.'); }
    // Shout wheel: hold, point, release. The number keys work without the wheel.
    const wh = g.held('shout'); if (wh || this.wheel) { const pick = this.hud.openWheel(wh, g.wheelX, g.wheelY); if (this.wheel && !wh && pick >= 0) s.command({ t: 'shout', i: pick }); this.wheel = wh; }
    if (g.take('grip')) s.command({ t: 'grip' }); if (g.let('grip') && settings.holdGrip && (p.st === PS.Grip || p.st === PS.Carry)) s.command({ t: 'grip' });
    if (g.take('interact')) { const a = this.hud.action; if (a?.id === 'bench') { g.unlock(); g.clear(); this.ui.bench(() => s.S, (i) => s.command({ t: 'buy', i }), () => { if (!this.ui.open) this.grab(); }); return none; } s.command({ t: 'interact' }); }
    if (g.take('use')) s.command({ t: 'use' }); if (g.take('shove')) s.command({ t: 'shove' }); if (g.take('stow')) s.command({ t: 'stow' }); if (g.take('jump')) { this.jumpT = 0.13; if (p.st === PS.Grip) s.command({ t: 'heave' }); if (p.st === PS.Hang) s.command({ t: 'jump' }); } this.jumpT -= dt;
    if (g.take('ping')) { const c = this.stage.camera, d = new THREE.Vector3(0, 0, -1).applyQuaternion(c.quaternion), h = s.sim.phys.cast(c.position.x + d.x * 2, c.position.y + d.y * 2, c.position.z + d.z * 2, d.x, d.y, d.z, 140, G_STATIC | G_CART); if (!h) this.hud.tell('Too far away to point at.'); else s.command({ t: 'ping', x: h.x, y: h.y, z: h.z }); }
    if (this.digit >= 0) { s.command({ t: 'shout', i: this.digit }); this.digit = -1; }
    if (g.held('home') && s.S.phase === 'run') { this.homeT += dt; if (this.homeT > 1.2) { this.homeT = -3; s.command({ t: 'return' }); } } else this.homeT = Math.max(0, this.homeT - dt * 4);
    let b = 0; if (g.held('run')) b |= B.Run; if (this.jumpT > 0) b |= B.Jump; if (g.held('brace')) b |= B.Brace; if (g.held('interact')) b |= B.Interact; if (g.held('use')) b |= B.Use; const m = Math.max(1, Math.hypot(g.mx, g.my)); return { mx: g.mx / m, my: g.my / m, yaw: this.cam.yaw, b };
  }
  private draw(dt: number) {
    const s = this.session, w = s.view, S = w.S, c = w.cart, t = this.time, me = s.me, p = w.players[me], cam = this.stage.camera; uni.uTime.value = t; this.fadeV = this.fadeGoal ? Math.min(1, this.fadeV + dt * 3.2) : Math.max(0, this.fadeV - dt * 1.7); this.stage.pipe.fade.value = this.fadeV * this.fadeV * (3 - 2 * this.fadeV);
    const at = this.actors.place(w, p), on = S.players.filter((q) => q.on); const push = on.length > 0 && on.every((q) => (w.players[q.id].st === PS.Grip || w.players[q.id].st === PS.Carry) && w.players[q.id].my > 0.3) && (S.carry.step ? w.rig.v : c.speed) > 0.3; this.together = push ? this.together + dt : 0;
    const fy = 2 * (c.qy * c.qz - c.qw * c.qx), slope = Math.asin(clamp(-fy, -1, 1)) * 57.3; this.slopeA = lerp(this.slopeA, slope, damp(6, dt));
    this.finT = S.end.step === 4 ? Math.max(this.finT, 0) + dt : S.end.step === 5 ? Math.max(this.finT, 24) + dt : this.finT >= 0 && this.finT < 1 ? this.finT + dt : -1; if (S.end.step === 4 && S.end.t > this.finT + 0.6) this.finT = S.end.t; if (!this.playing) this.cam.title(t, dt); else if (this.finT >= 0) this.cam.finale(this.finT, TOWER.hook); else { this.cam.update(w, me, at, this.wheel ? 0 : this.input.lookX, this.wheel ? 0 : this.input.lookY, dt, t, this.together); }
    // Morning at the foundry, night in the snow, sunrise at the top.
    this.light = lerp(this.light, S.best, damp(0.6, dt)); setMood(this.finT >= 0 ? ROUTE_LENGTH + 50 : this.light); if (this.playing && this.finT < 0) this.actors.storm.light(); if (this.actors.gale > 0.3 || this.actors.storm.inside > 0.4 || (S.aval && this.playing)) this.cam.rumble(Math.max(S.aval ? 0.5 * clamp((w.time - S.aval.t0) / 4, 0, 1) * clamp((S.aval.t0 + 12 - w.time) / 2, 0, 1) : 0, this.actors.gale * 0.42, this.actors.storm.inside * 0.22)); const cave = this.terrain.ceiling(cam.position.x, cam.position.z), inCave = cave > cam.position.y && cam.position.y > cave - 40 && cave < 200 ? 1 : 0; const f = this.cam.focus; this.focus.copy(f); uni.uFocus.value.set(at.x, at.y + 0.9, at.z, lerp(uni.uFocus.value.w, inCave, damp(2.2, dt))); this.stage.pipe.focusBlur.value = lerp(this.stage.pipe.focusBlur.value, this.playing ? 0 : 0.7, damp(3, dt));
    this.stage.pipe.cold.value = this.playing && this.finT < 0 ? clamp(this.actors.storm.near * 0.6 + this.actors.storm.inside * 0.6, 0, 1) : 0; this.stage.pipe.flash.value = this.finT > 0.5 ? Math.max(0, 0.55 * Math.exp(-(this.finT - 0.5) * 3.2)) : 0; this.stop -= dt; this.actors.update(w, me, this.stop > 0 ? dt * 0.06 : dt, t, cam.position); this.actors.trail.update(this.stage.gl, this.finT > 5 ? cam.position.x : at.x, this.finT > 5 ? cam.position.z : at.z);
    this.hint = nearestRoute(this.playing ? at.x : 0, at.y, at.z, this.hint, 120); const zone = ROUTE[this.hint].zone; if (S.stuck && !this.stuckSaid) { this.stuckSaid = true; this.hud.say(`Stuck? Hold ${this.hud.key('home', this.input.device === 'pad')} to return to the last waystone.`); }
    this.hud.update(w, me, cam, dt, t, { pad: this.input.device === 'pad', paused: this.ui.now === 'pause' || this.ui.now === 'bench' || this.wheel, waiting: s.waiting, mine: at, zone, slope: Math.abs(this.slopeA), playing: this.playing && this.ui.now !== 'results', lead: s.lead, s: ROUTE[nearestRoute(c.x, c.y, c.z, -1)].s }); this.ui.lobbyUpdate(S, me, s.isHost, s.code);
    const surf = this.actors.surface(c.x, c.y + 0.1, c.z); this.sound.update(w, me, cam, dt, t, { surface: surf, gust: this.actors.gust, zone: this.playing ? zone : 0, slope: this.slopeA, together: this.together, title: !this.playing || S.phase === 'lobby', at, storm: this.actors.storm.near, inside: this.actors.storm.inside, gale: this.actors.gale, roll: this.actors.rolling.near, rollAt: this.actors.rolling.pos, lead: s.lead, breath: this.actors.giant.breath });
  }
  private render() { this.stage.render(this.focus); }
  /** Keep the frame rate: first a little less resolution, then a lower level. */
  private tune(dt: number) {
    this.frames++; this.acc += dt; if (dt > 1) { this.frames = 0; this.acc = 0; return; } if (this.acc < 1.6) return; const ms = (this.acc / this.frames) * 1000; this.fps = 1000 / ms; this.frames = 0; this.acc = 0; if (settings.quality >= 0 || this.stage.pipe.quality !== QUALITY[this.applied]) return; const P = this.stage.pipe;
    if (ms > 21) { this.good = 0; if (P.scale > 0.75) { P.scale = Math.max(0.7, P.scale - (ms > 32 ? 0.2 : 0.1)); this.resize(); if (this.raised) this.raised = 9; } else if (this.level > 0) { this.level--; P.scale = 0.9; this.quality(); if (this.raised) this.raised = 9; } else if (P.scale > 0.56 && ms > 34) { P.scale = Math.max(0.55, P.scale - 0.1); this.resize(); } }
    else if (ms < 17.6 && this.raised < 9) { if (++this.good > 7) { this.good = 0; this.raised++; if (P.scale < 1) { P.scale = Math.min(1, P.scale + 0.15); this.resize(); } else if (this.level < 2) { this.level++; this.quality(); } } }
  }
}

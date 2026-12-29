/** Title, name and porter, lobby, pause, settings, workbench and results. */
import { fmt } from '../core/math.ts';
import { PORTERS, UPGRADES, type Shared } from '../sim/types.ts';
import { medalIcon, PORTRAIT, SCRAP } from './icons.ts';
import { ACTIONS, keyName, keysOf, saveSettings, settings, type ActionId } from './settings.ts';

export type Html = string;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export class Screens {
  root: HTMLElement; now = ''; onSettings: () => void = () => {}; onClick: () => void = () => {}; onHover: () => void = () => {};
  private stack: { name: string; e: HTMLElement; back?: () => void }[] = [];
  constructor(private ui: HTMLElement) {
    this.root = document.createElement('div'); ui.append(this.root);
    this.root.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('button:not(:disabled)')) this.onClick(); }); let last: Element = null; this.root.addEventListener('pointerover', (e) => { const b = (e.target as HTMLElement).closest('button:not(:disabled)'); if (b && b !== last) this.onHover(); last = b; });
  }
  get open() { return this.stack.length > 0; }
  clear() { for (const s of this.stack) s.e.remove(); this.stack.length = 0; this.now = ''; }
  close() { const s = this.stack.pop(); s?.e.remove(); const t = this.stack[this.stack.length - 1]; this.now = t?.name ?? ''; if (t) { t.e.classList.remove('hide'); this.focus(t.e); } s?.back?.(); }
  private make(name: string, cls: string, html: Html, back?: () => void) { const e = document.createElement('div'); e.className = 'screen ' + cls; e.id = name; e.innerHTML = html; this.stack[this.stack.length - 1]?.e.classList.add('hide'); this.root.append(e); this.stack.push({ name, e, back }); this.now = name; this.focus(e); return e; }
  private focus(e: HTMLElement) { if (this.pad) (e.querySelector('button:not(:disabled)') as HTMLElement)?.focus({ preventScroll: true }); }
  pad = false;
  /** Gamepad: move between buttons, press, go back. */
  nav(dx: number, dy: number, press: boolean, back: boolean) {
    const s = this.stack[this.stack.length - 1]; if (!s) return; const all = [...s.e.querySelectorAll('button:not(:disabled), input')].filter((q) => (q as HTMLElement).offsetParent) as HTMLElement[]; const at = document.activeElement as HTMLElement;
    if (back) { (s.e.querySelector('[data-back]') as HTMLElement)?.click(); return; } if (press) { if (all.includes(at)) at.click(); return; } if (!dx && !dy) return; if (!all.includes(at)) { all[0]?.focus(); return; }
    if (dx && (at as HTMLInputElement).type === 'range') { const r = at as HTMLInputElement; r.value = String(+r.value + dx * (+r.max - +r.min) / 12); r.dispatchEvent(new Event('input')); return; }
    const a = at.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2; let best: HTMLElement = null, bd = 1e9; for (const q of all) { if (q === at) continue; const r = q.getBoundingClientRect(), x = r.left + r.width / 2 - ax, y = r.top + r.height / 2 - ay, f = dx ? x * dx : y * dy, g = dx ? Math.abs(y) : Math.abs(x); if (f < 4) continue; const d = f + g * 2.2; if (d < bd) { bd = d; best = q; } } best?.focus(); best?.scrollIntoView({ block: 'nearest' }); this.onHover();
  }

  title(o: { save: any; host(): void; join(): void; practice(): void; cont(): void; msg?: string }) {
    this.clear(); const camp = ['', 'the Pines', 'the Ledge', 'the Bowl', 'the Hollow'][0]; void camp;
    const e = this.make('title', 'shade', `<div class="col"><h1 class="serif">Carry<br>the Bell</h1><p class="sub">A very heavy bell. A very large mountain.</p><div class="menu">${o.save ? `<button data-a="cont">Continue from camp ${o.save.camp + 1}</button>` : ''}<button data-a="host">Host</button><button data-a="join">Join</button><button data-a="practice">Practice</button><button data-a="set">Settings</button></div><p class="err">${esc(o.msg ?? '')}</p></div>`);
    this.on(e, { host: o.host, join: o.join, practice: o.practice, cont: o.cont, set: () => this.settings() });
  }
  private on(e: HTMLElement, m: Record<string, (b: HTMLButtonElement) => void>) { e.querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', () => m[(b as HTMLElement).dataset.a]?.(b as HTMLButtonElement))); }
  private porters(sel: number, taken: number[]) { return PORTERS.map((p, i) => `<button data-p="${i}" class="${i === sel ? 'on' : ''}" ${taken.includes(i) ? 'disabled' : ''}>${PORTRAIT[i]}${p.name}</button>`).join(''); }

  /** Name and porter, with a code to type when joining. */
  who(o: { mode: 'host' | 'join' | 'practice'; code?: string; save?: any; go(name: string, porter: number, code: string, fresh: boolean): void }) {
    const head = { host: 'Host a room', join: 'Join a room', practice: 'Practice alone' }[o.mode], go = { host: 'Open room', join: 'Join', practice: o.save ? `Continue from camp ${o.save.camp + 1}` : 'Set off' }[o.mode];
    const e = this.make('who', 'shade', `<div class="col"><h2>${head}</h2>${o.mode === 'join' ? `<label class="t">Room code</label><input type="text" class="code serif" maxlength="5" autocomplete="off" spellcheck="false" value="${esc(o.code ?? '')}" aria-label="Room code">` : ''}<label class="t">Your name</label><input type="text" class="name" maxlength="12" autocomplete="off" spellcheck="false" placeholder="Up to 12 letters" value="${esc(settings.name)}" aria-label="Your name"><label class="t">Your porter</label><div class="porters">${this.porters(settings.porter, [])}</div><button class="big" data-a="go">${go}</button><div class="small">${o.mode === 'practice' && o.save ? '<button data-a="fresh">Start from the foundry</button>' : ''}<button data-a="back" data-back>Back</button></div><p class="err"></p></div>`);
    const name = e.querySelector('.name') as HTMLInputElement, code = e.querySelector('.code') as HTMLInputElement; const pick = () => e.querySelectorAll('[data-p]').forEach((b) => b.classList.toggle('on', +(b as HTMLElement).dataset.p === settings.porter));
    e.querySelectorAll('[data-p]').forEach((b) => b.addEventListener('click', () => { settings.porter = +(b as HTMLElement).dataset.p; saveSettings(); pick(); }));
    name.addEventListener('input', () => { const v = name.value.replace(/[^\p{L}\p{N} .'-]/gu, '').slice(0, 12); if (v !== name.value) name.value = v; settings.name = v.trim(); saveSettings(); }); code?.addEventListener('input', () => { code.value = code.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5); });
    const send = (fresh: boolean) => { const n = name.value.trim(); if (!n) { this.error('Please enter a name first.'); name.focus(); return; } if (code && code.value.length !== 5) { this.error('A room code has five letters.'); code.focus(); return; } this.busy(true); o.go(n, settings.porter, code?.value ?? '', fresh); };
    this.on(e, { go: () => send(false), fresh: () => send(true), back: () => this.close() }); e.addEventListener('keydown', (k) => { if (k.key === 'Enter' && (k.target as HTMLElement).tagName === 'INPUT') send(false); if (k.key === 'Escape') this.close(); }); if (!this.pad) (code && !code.value ? code : name.value ? null : name)?.focus();
  }
  busy(on: boolean, s = '') { const e = this.stack[this.stack.length - 1]?.e; if (!e) return; (e.querySelector('[data-a=go]') as HTMLButtonElement).disabled = on; if (on) this.error(s); }
  error(s: string) { const p = this.stack[this.stack.length - 1]?.e.querySelector('.err'); if (p) p.textContent = s; }

  private lob = '';
  lobby(o: { host: boolean; porter(i: number): void; ready(): void; go(): void; copy(): Promise<boolean>; leave(): void }) {
    this.clear(); this.lob = ''; const e = this.make('lobby', '', `<div class="top"><div>Room code</div><div class="code serif"></div><button data-a="copy" style="font-size:1.15em">Copy invite link</button></div><div class="swap"><div class="porters" style="gap:.2em;margin:0;font-size:.82em"></div></div><div class="people"></div><div class="go"><button class="big" data-a="${o.host ? 'go' : 'ready'}"></button><div class="small" style="justify-content:flex-end"><button data-a="leave" data-back>Leave</button></div></div><div class="hint">Click the mountain to move about. Escape brings the pointer back.</div>`);
    this.on(e, { copy: async (b) => { b.textContent = (await o.copy()) ? 'Link copied' : 'Copy failed, share the code'; setTimeout(() => { b.textContent = 'Copy invite link'; }, 1800); }, go: o.go, ready: o.ready, leave: o.leave }); e.querySelector('.porters').addEventListener('click', (k) => { const b = (k.target as HTMLElement).closest('[data-p]') as HTMLElement; if (b) o.porter(+b.dataset.p); });
  }
  lobbyUpdate(S: Shared, me: number, host: boolean, code: string) {
    if (this.now !== 'lobby') return; const k = JSON.stringify([S.players, me, code]); if (k === this.lob) return; this.lob = k; const e = this.stack[0].e, on = S.players.filter((p) => p.on), ready = on.every((p) => p.ready || p.id === 0);
    e.querySelector('.code').textContent = code; e.querySelector('.people').innerHTML = on.map((p) => `<div><i style="background:${PORTERS[p.porter].color}"></i>${esc(p.name)}${p.id === me ? ' (you)' : ''} <span style="opacity:.7">${p.id === 0 ? 'host' : p.ready ? 'ready' : 'not ready yet'}</span></div>`).join('') + (on.length < 4 ? `<div style="opacity:.7">${on.length < 2 ? 'Waiting for a friend' : 'Room for ' + (4 - on.length) + ' more'}</div>` : '');
    e.querySelector('.porters').innerHTML = this.porters(S.players[me].porter, on.filter((p) => p.id !== me).map((p) => p.porter)); const b = e.querySelector('.go .big') as HTMLButtonElement; b.textContent = host ? 'Set off' : S.players[me].ready ? 'Not ready' : 'Ready'; b.disabled = host && !(on.length >= 2 && ready);
  }
  pause(o: { host: boolean; practice: boolean; run: boolean; room: boolean; code: string; resume(): void; home(): void; reopen(b: HTMLElement): void; leave(): void }) {
    if (this.now === 'pause') return; const e = this.make('pause', 'shade', `<div class="col"><h2>Paused</h2><div class="menu"><button data-a="resume" data-back>Resume</button><button data-a="set">Settings</button>${o.run ? '<button data-a="home">Return to waystone</button>' : ''}${o.host ? `<button data-a="reopen">Reopen room</button>` : ''}<button data-a="leave">Leave</button></div><p class="err" style="color:var(--dim)">${o.practice ? '' : 'The game continues while you are here.'}${o.host ? `<br>Room code <span class="serif" style="font-size:1.3em;letter-spacing:.15em;color:var(--ink)">${esc(o.code)}</span>` : ''}</p></div>`);
    this.on(e, { resume: o.resume, set: () => this.settings(), home: o.home, reopen: o.reopen, leave: o.leave });
  }
  settings() {
    const e = this.make('settings', 'shade mid', '<div class="col set"><h2>Settings</h2><div class="tabs"><button data-t="0">Play</button><button data-t="1">Picture and sound</button><button data-t="2">Keys</button></div><div class="rows"></div><div class="small"><button data-a="reset">Defaults for keys</button><button data-a="back" data-back style="font-size:1.25em">Done</button></div></div>'), rows = e.querySelector('.rows') as HTMLElement; let tab = 0;
    const save = () => { saveSettings(); this.onSettings(); }; const range = (k: keyof typeof settings, name: string, a: number, b: number) => { const r = document.createElement('div'); r.className = 'row'; r.innerHTML = `<span>${name}</span><input type="range" min="${a}" max="${b}" step="0.01" aria-label="${name}">`; const i = r.lastElementChild as HTMLInputElement; i.value = String(settings[k]); i.addEventListener('input', () => { (settings as any)[k] = +i.value; save(); }); rows.append(r); };
    const pick = (k: keyof typeof settings, name: string, vals: [string, any][]) => { const r = document.createElement('div'); r.className = 'row'; r.innerHTML = `<span>${name}</span><div class="pick">${vals.map(([t], i) => `<button data-i="${i}">${t}</button>`).join('')}</div>`; const upd = () => r.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', settings[k] === vals[i][1])); r.querySelectorAll('button').forEach((b, i) => b.addEventListener('click', () => { (settings as any)[k] = vals[i][1]; if (k === 'quality') settings.touched = vals[i][1] >= 0; save(); upd(); })); upd(); rows.append(r); }; const yes: [string, any][] = [['Off', false], ['On', true]];
    const draw = () => {
      e.querySelectorAll('[data-t]').forEach((b, i) => b.classList.toggle('on', i === tab)); (e.querySelector('[data-a=reset]') as HTMLElement).style.display = tab === 2 ? '' : 'none'; rows.innerHTML = '';
      if (tab === 0) { range('mouse', 'Mouse sensitivity', 0.2, 3); range('stick', 'Stick sensitivity', 0.3, 2.5); pick('invert', 'Inverted look', yes); pick('holdGrip', 'Grip', [['Press', false], ['Hold', true]]); pick('follow', 'Camera follows the cart', yes); range('shake', 'Camera shake', 0, 1); range('ui', 'Interface size', 0.75, 1.5); pick('marks', 'Colour-blind friendly markers', yes); }
      if (tab === 1) { pick('quality', 'Quality', [['Automatic', -1], ['Low', 0], ['Medium', 1], ['High', 2]]); range('music', 'Music', 0, 1); range('effects', 'Effects', 0, 1); const b = document.createElement('div'); b.className = 'row'; b.innerHTML = '<span>Full screen</span><div class="pick"><button>Switch</button></div>'; b.querySelector('button').addEventListener('click', () => { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen?.().catch(() => {}); }); rows.append(b); }
      if (tab === 2) for (const a of ACTIONS) { const r = document.createElement('div'); r.className = 'row'; r.style.gridTemplateColumns = '19em 8em 1fr'; r.innerHTML = `<span>${a.name}</span><button class="bind"></button><span style="color:var(--dim)">${a.pad}</span>`; const b = r.querySelector('button'); b.textContent = keyName(keysOf(a.id)[0] ?? '\u2014'); if (a.id === 'pause') b.disabled = true; b.addEventListener('click', () => { if (b.classList.contains('wait')) return; b.classList.add('wait'); b.textContent = 'Press a key'; setTimeout(() => this.capture((c) => { if (c !== 'Escape') { const old = keysOf(a.id)[0]; for (const o of ACTIONS) if (o.id !== a.id && keysOf(o.id).includes(c)) settings.keys[o.id] = keysOf(o.id).filter((q) => q !== c).concat(keysOf(o.id).length === 1 ? [old] : []); settings.keys[a.id as ActionId] = [c]; save(); } draw(); }), 30); }); rows.append(r); }
    };
    e.querySelectorAll('[data-t]').forEach((b, i) => b.addEventListener('click', () => { tab = i; draw(); })); this.on(e, { back: () => this.close(), reset: () => { settings.keys = {}; save(); draw(); } }); draw();
  }
  capture: (f: (code: string) => void) => void = () => {};
  bench(S: () => Shared, buy: (i: number) => void, back: () => void) {
    const e = this.make('bench', 'shade', `<div class="col bench"><h2 style="display:flex;align-items:center;gap:.6em">Workbench <span class="price" style="font-size:.6em;font-family:Cabin">${SCRAP}<b class="w" style="font-family:Cabin;font-weight:700"></b></span></h2><div class="list"></div><div class="small"><button data-a="back" data-back style="font-size:1.25em">Done</button></div></div>`, back), list = e.querySelector('.list'); let key = '';
    const draw = () => { if (!e.isConnected) return; const s = S(), k = s.up + '/' + s.wallet; if (k !== key) { key = k; e.querySelector('.w').textContent = String(s.wallet); list.innerHTML = UPGRADES.map((u, i) => { const own = s.up >> i & 1; return `<button data-i="${i}" class="${own ? 'own' : ''}" ${own || s.wallet < u.price ? 'disabled' : ''}><b>${u.name}</b><div class="price">${own ? 'Fitted' : SCRAP + u.price}</div><span>${u.text}</span></button>`; }).join(''); if (this.pad) this.focus(e); } requestAnimationFrame(draw); }; draw();
    list.addEventListener('click', (k) => { const b = (k.target as HTMLElement).closest('[data-i]') as HTMLButtonElement; if (b && !b.disabled) buy(+b.dataset.i); }); this.on(e, { back: () => this.close() });
  }
  results(S: Shared, me: number, o: { host: boolean; again(): void; title(): void }) {
    this.clear(); const min = S.time / 60, k = min < 25 && S.bell > 60 ? 0 : min < 40 ? 1 : 2, on = S.players.filter((p) => p.on), aw = awards(S);
    const e = this.make('results', 'shade mid', `<div class="col">${medalIcon(k)}<h2 style="margin:0">${['Gold', 'Silver', 'Bronze'][k]}</h2><div class="nums"><div><b>${fmt(S.time)}</b>Time</div><div><b>${Math.round(S.bell)}</b>Bell condition</div><div><b>${S.falls}</b>${S.falls === 1 ? 'Fall' : 'Falls'}</div></div><div class="awards">${on.map((p) => `<div>${PORTRAIT[p.porter]}<b>${aw[p.id].name}</b>${esc(p.name)}<br><span>${aw[p.id].text}</span></div>`).join('')}</div><div class="line2">${o.host ? '<button class="big" data-a="again">Again</button>' : ''}<button class="big" data-a="title" data-back style="${o.host ? 'background:none;color:var(--ink)!important;text-shadow:inherit!important' : ''}">Back to title</button></div>${o.host ? '' : '<p style="margin-top:1em;color:var(--dim)">The host can take everybody up again.</p>'}</div>`); void me; this.on(e, { again: o.again, title: o.title });
  }
}
/** For porters who left no mark at all. */
const CALM = [{ name: 'Best Company', text: 'never complained' }, { name: 'Calmest Porter', text: 'enjoyed the view' }, { name: 'Quietest Feet', text: 'no wolf noticed' }, { name: 'Moral Support', text: 'believed in the bell' }];
/** One award each, from what people really did. The clearest lead is handed out first. */
export function awards(S: Shared): Record<number, { name: string; text: string }> {
  const on = S.players.filter((p) => p.on).map((p) => p.id), st = S.stats, many = (n: number, a: string, b: string) => `${Math.round(n)} ${Math.round(n) === 1 ? a : b}`;
  const kinds = [
    { name: 'Loudest Porter', v: (i: number) => st[i].shouts, w: 0.12, t: (n: number) => many(n, 'shout', 'shouts') }, { name: 'Most Let-Gos', v: (i: number) => st[i].letgo, w: 0.25, t: (n: number) => many(n, 'time', 'times') }, { name: 'Longest Fall', v: (i: number) => st[i].fall, w: 0.12, t: (n: number) => many(n, 'metre', 'metres') },
    { name: "Wolf's Favourite", v: (i: number) => st[i].bites, w: 1.4, t: (n: number) => many(n, 'bite', 'bites') }, { name: 'Strongest Back', v: (i: number) => st[i].push, w: 0.002, t: (n: number) => `${many(n, 'metre', 'metres')} of pushing` }, { name: 'Best Rescuer', v: (i: number) => st[i].rescues, w: 1.5, t: (n: number) => many(n, 'rescue', 'rescues') }, { name: 'Wedge Master', v: (i: number) => st[i].wedges, w: 0.5, t: (n: number) => many(n, 'wedge', 'wedges') },
  ];
  const out: Record<number, { name: string; text: string }> = {}, used = new Set<string>(), left = new Set(on); let calm = 0;
  while (left.size) { let best: { i: number; k: (typeof kinds)[0]; s: number } = null; for (const k of kinds) { if (used.has(k.name)) continue; const top = Math.max(...on.map(k.v)); for (const i of left) { const v = k.v(i); if (v <= 0 && k.name !== 'Strongest Back') continue; const s = (v / Math.max(top, 1e-6)) * 2 + Math.min(1.6, v * k.w) + (v === top ? 1 : 0); if (!best || s > best.s) best = { i, k, s }; } } if (!best) { const i = [...left][0]; out[i] = CALM[calm++ % CALM.length]; left.delete(i); continue; } const n = best.k.v(best.i); out[best.i] = { name: best.k.name, text: best.k.t(n) }; used.add(best.k.name); left.delete(best.i); }
  return out;
}

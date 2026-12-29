/** Keyboard, mouse and gamepad turned into the same few signals. */
import { clamp, hypot } from '../core/math.ts';
import { ACTIONS, keysOf, settings, type ActionId } from './settings.ts';

const PAD: Partial<Record<ActionId, number>> = { jump: 0, shove: 1, grip: 2, interact: 3, shout: 4, ping: 5, brace: 6, use: 7, pause: 9, run: 10, home: 12, stow: 13 };
export class InputDevice {
  device: 'keys' | 'pad' = 'keys'; locked = false; enabled = false;
  private down = new Set<string>(); private pressed = new Set<ActionId>(); private released = new Set<ActionId>(); private pad: boolean[] = []; private dx = 0; private dy = 0; private runPad = false;
  mx = 0; my = 0; lookX = 0; lookY = 0; wheelX = 0; wheelY = 0;
  capture: ((code: string) => void) | null = null;
  onLock: (locked: boolean) => void = () => {};
  constructor(public canvas: HTMLElement) {
    const act = (code: string) => ACTIONS.filter((a) => keysOf(a.id).includes(code)).map((a) => a.id);
    const press = (code: string) => { if (this.down.has(code)) return; this.down.add(code); this.device = 'keys'; if (this.enabled) for (const a of act(code)) this.pressed.add(a); };
    const lift = (code: string) => { if (!this.down.delete(code)) return; for (const a of act(code)) this.released.add(a); };
    addEventListener('keydown', (e) => {
      if (this.capture) { e.preventDefault(); this.capture(e.code); return; }
      if (e.repeat) return; if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (this.enabled && (e.code === 'Space' || e.code === 'Tab' || e.code.startsWith('Arrow') || (e.ctrlKey && e.code !== 'KeyR'))) e.preventDefault();
      press(e.code);
    });
    addEventListener('keyup', (e) => lift(e.code));
    addEventListener('mousedown', (e) => { if (this.capture && !(e.target as HTMLElement).closest?.('button')) { e.preventDefault(); this.capture('Mouse' + e.button); return; } if (e.target !== canvas) return; if (e.button === 1) e.preventDefault(); if (this.enabled && !this.locked) { this.lock(); return; } press('Mouse' + e.button); });
    addEventListener('mouseup', (e) => lift('Mouse' + e.button));
    addEventListener('contextmenu', (e) => { if (e.target === canvas || this.locked) e.preventDefault(); });
    addEventListener('mousemove', (e) => { if (!this.locked) return; if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return; this.dx += e.movementX; this.dy += e.movementY; });
    addEventListener('blur', () => this.clear());
    document.addEventListener('pointerlockchange', () => { const l = document.pointerLockElement === canvas; if (l !== this.locked) { this.locked = l; if (!l) this.clear(); this.onLock(l); } });
  }
  lock() { try { const p = this.canvas.requestPointerLock?.() as any; p?.catch?.(() => {}); } catch { /* not allowed right now */ } }
  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }
  clear() { for (const c of [...this.down]) for (const a of ACTIONS) if (keysOf(a.id).includes(c)) this.released.add(a.id); this.down.clear(); }
  held(a: ActionId) { if (!this.enabled) return false; if (a === 'run' && this.runPad) return true; return keysOf(a).some((k) => this.down.has(k)) || !!this.pad[PAD[a]]; }
  /** True once for each press. */
  take(a: ActionId) { return this.pressed.delete(a); }
  let(a: ActionId) { return this.released.delete(a); }
  /** strength 0 to 1, time in ms */
  rumble(k: number, ms: number) { if (this.device !== 'pad' || !settings.rumble) return; const g = [...(navigator.getGamepads?.() ?? [])].find((q) => q?.connected && q.mapping === 'standard') as any; g?.vibrationActuator?.playEffect?.('dual-rumble', { duration: Math.min(500, ms), strongMagnitude: clamp(k, 0, 1), weakMagnitude: clamp(k * 0.7, 0, 1) })?.catch?.(() => {}); }
  drop() { this.pressed.clear(); this.released.clear(); this.dx = this.dy = 0; }
  poll(dt: number) {
    let mx = 0, my = 0, lx = 0, ly = 0; this.wheelX = this.dx; this.wheelY = this.dy;
    if (this.enabled) { mx = +this.held('right') - +this.held('left'); my = +this.held('fwd') - +this.held('back'); }
    const g = navigator.getGamepads ? [...navigator.getGamepads()].find((q) => q && q.connected && q.mapping === 'standard') ?? null : null;
    if (g) {
      const dz = (x: number, y: number) => { const l = hypot(x, y); if (l < 0.16) return [0, 0]; const k = Math.min(1, (l - 0.16) / 0.8) / l; return [x * k, y * k]; }, [ax, ay] = dz(g.axes[0], g.axes[1]), [bx, by] = dz(g.axes[2], g.axes[3]);
      const now = g.buttons.map((b) => b.pressed || b.value > 0.4); if (ax || ay || bx || by || now.some(Boolean)) this.device = 'pad';
      for (const a of ACTIONS) { const i = PAD[a.id]; if (i === undefined) continue; if (now[i] && !this.pad[i] && (this.enabled || a.id === 'pause')) this.pressed.add(a.id); if (!now[i] && this.pad[i]) this.released.add(a.id); }
      if (now[10] && !this.pad[10]) this.runPad = !this.runPad; if (hypot(ax, ay) < 0.3) this.runPad = false; this.pad = now;
      if (this.enabled) { if (ax || ay) { mx = ax; my = -ay; } const s = settings.stick * 2.6 * dt; lx += bx * Math.abs(bx) ** 0.6 * s; ly += by * Math.abs(by) ** 0.6 * s * 0.7; if (bx || by) { this.wheelX = bx * 60; this.wheelY = by * 60; } }
    } else this.pad = [];
    const m = settings.mouse * 0.0023; lx += this.dx * m; ly += this.dy * m; this.dx = this.dy = 0;
    this.mx = clamp(mx, -1, 1); this.my = clamp(my, -1, 1); this.lookX = lx; this.lookY = settings.invert ? -ly : ly;
  }
}

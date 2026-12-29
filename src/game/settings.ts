/** Player settings, kept in this browser only. */
export type ActionId = 'fwd' | 'back' | 'left' | 'right' | 'jump' | 'run' | 'grip' | 'interact' | 'brace' | 'use' | 'shove' | 'shout' | 'ping' | 'stow' | 'home' | 'pause';
export const ACTIONS: { id: ActionId; name: string; keys: string[]; pad: string }[] = [
  { id: 'fwd', name: 'Forward', keys: ['KeyW', 'ArrowUp'], pad: 'Left stick' }, { id: 'back', name: 'Back', keys: ['KeyS', 'ArrowDown'], pad: 'Left stick' },
  { id: 'left', name: 'Left', keys: ['KeyA', 'ArrowLeft'], pad: 'Left stick' }, { id: 'right', name: 'Right', keys: ['KeyD', 'ArrowRight'], pad: 'Left stick' },
  { id: 'jump', name: 'Jump, climb up, heave', keys: ['Space'], pad: 'A' }, { id: 'run', name: 'Run', keys: ['ShiftLeft', 'ShiftRight'], pad: 'L3' },
  { id: 'grip', name: 'Grip or release', keys: ['KeyE'], pad: 'X' }, { id: 'interact', name: 'Interact, tools', keys: ['KeyF'], pad: 'Y' },
  { id: 'brace', name: 'Brace', keys: ['Mouse2'], pad: 'LT' }, { id: 'use', name: 'Use or throw tool', keys: ['Mouse0'], pad: 'RT' },
  { id: 'shove', name: 'Shove', keys: ['KeyQ'], pad: 'B' }, { id: 'shout', name: 'Shout wheel (hold)', keys: ['KeyC'], pad: 'LB' },
  { id: 'ping', name: 'Ping', keys: ['KeyG', 'Mouse1'], pad: 'RB' }, { id: 'stow', name: 'Put tool back', keys: ['KeyR'], pad: '\u2193' },
  { id: 'home', name: 'Return to waystone (hold)', keys: ['KeyT'], pad: '\u2191' }, { id: 'pause', name: 'Pause', keys: ['Escape'], pad: 'Menu' },
];
export interface Settings {
  mouse: number; stick: number; invert: boolean; shake: number; music: number; effects: number; quality: number; auto: boolean; ui: number; marks: boolean; holdGrip: boolean; follow: boolean;
  keys: Record<string, string[]>; name: string; porter: number; touched: boolean; level: number; rumble: boolean;
}
const DEF: Settings = { mouse: 1, stick: 1, invert: false, shake: 1, music: 0.8, effects: 0.9, quality: -1, auto: true, ui: 1, marks: false, holdGrip: false, follow: true, keys: {}, name: '', porter: 0, touched: false, level: 1, rumble: true };
const KEY = 'carry-the-bell.settings', SAVE = 'carry-the-bell.save';
const read = (k: string) => { try { return JSON.parse(localStorage.getItem(k) ?? 'null'); } catch { return null; } };
const write = (k: string, v: any) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* private window */ } };

export const settings: Settings = { ...DEF, ...(read(KEY) ?? {}) };
export const saveSettings = () => write(KEY, settings);
export const keysOf = (a: ActionId) => settings.keys[a] ?? ACTIONS.find((q) => q.id === a).keys;
export const loadRun = (solo = false) => { const s = read(SAVE + (solo ? '.solo' : '')); return s && s.v === 1 && s.camp >= 0 && s.camp <= 3 ? s : null; };
export const saveRun = (s: any, solo = false) => write(SAVE + (solo ? '.solo' : ''), s);

const NAMES: Record<string, string> = { Mouse0: 'LMB', Mouse1: 'MMB', Mouse2: 'RMB', Space: 'Space', ShiftLeft: 'Shift', ShiftRight: 'Shift', ControlLeft: 'Ctrl', Escape: 'Esc', ArrowUp: '\u2191', ArrowDown: '\u2193', ArrowLeft: '\u2190', ArrowRight: '\u2192', Enter: 'Enter', Tab: 'Tab', Backspace: 'Back' };
export const keyName = (c: string) => NAMES[c] ?? c.replace(/^Key|^Digit/, '').replace('Numpad', 'Num ');

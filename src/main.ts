import '@fontsource/marcellus/latin-400.css';
import '@fontsource/cabin/latin-400.css';
import '@fontsource/cabin/latin-600.css';
import '@fontsource/cabin/latin-700.css';
import './game/ui.css';
import { Game } from './game/game.ts';

const TIPS = ['The bell is patient. The slope is not.', 'Release only when somebody has the wedge.', 'A shout carries. So does what it wakes.', 'Front handles steer. Back handles push.', 'Quiet feet on fresh snow.', 'The wedge holds any slope. Friends hold most.', 'A rope tied to a stone post forgives mistakes.'];
const ui = document.getElementById('ui'), canvas = document.getElementById('view') as HTMLCanvasElement;
const wall = (s: string) => { ui.innerHTML = `<div class="screen" id="load"><div class="c"><h1 class="serif">Carry the Bell</h1><p style="margin-top:1.4em;font-size:1.3em"></p></div></div>`; ui.querySelector('p').textContent = s; };

const touch = matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches, small = Math.min(screen.width, screen.height) < 820;
if (touch && small) wall('Carry the Bell needs a computer with a keyboard or gamepad.');
else {
  const e = document.createElement('div'); e.className = 'screen fade'; e.id = 'load'; e.innerHTML = '<div class="c"><h1 class="serif">Carry the Bell</h1><div class="bar"><i></i></div><p></p></div>'; e.querySelector('p').textContent = TIPS[Math.floor(Math.random() * TIPS.length)]; ui.append(e);
  const bar = e.querySelector('i') as HTMLElement;
  Game.boot(canvas, ui, (k) => { bar.style.width = Math.round(k * 100) + '%'; }).then((g) => { e.classList.add('hide'); setTimeout(() => e.remove(), 1200); if (new URLSearchParams(location.search).has('debug')) { (window as any).game = g; (window as any).bots = async () => ({ ...await import('./sim/bots.ts'), ...await import('./world/route.ts') }); } }).catch((err) => { console.error(err); wall(/WebGL/i.test(String(err)) ? 'This browser cannot draw the mountain. Please update it, or switch on hardware acceleration.' : 'Something went wrong while loading. Please refresh the page.'); });
}

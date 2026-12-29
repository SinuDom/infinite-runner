// Bots play the built game; pictures at chosen route metres. node dev/auto.cjs out-prefix players "300,620,end3,strike+2,results"
const { chromium } = require('playwright');
(async () => {
  const [out, n = '2', list = 'results', size = '960x540'] = process.argv.slice(2), [w, h] = size.split('x').map(Number);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), p = await b.newPage({ viewport: { width: w, height: h } });
  p.on('pageerror', (e) => console.log('PAGE', e.stack?.slice(0, 500))); p.on('console', (m) => { if (m.type() === 'error') console.log('ERR', m.text().slice(0, 300)); });
  await p.addInitScript(() => localStorage.setItem('carry-the-bell.settings', JSON.stringify({ quality: 1 }))); await p.goto('http://localhost:4173/?debug'); await p.waitForFunction(() => window.game, null, { timeout: 60000 });
  await p.evaluate(async (n) => { const { Bots: B, sampleAt } = await window.bots(); const draw = game.stage.render; window.draw = (on) => { if (on) delete game.stage.render; else game.stage.render = () => {}; }; void draw; window.go = (m) => { const s = game.sim, p = sampleAt(m); s.S.gate = 1; s.phys.setGate(true); s.S.best = game.light = m; s.cart.place(p.x, p.y, p.z, Math.atan2(-p.tx, -p.tz)); s.hint = -1; s.parked = true; s.on.forEach((q) => s.toCart(q)); return ff((q) => q.time > window.t0); }; game.practice('Anna', 0, null); const s = game.sim; for (let i = 1; i < n; i++) s.join(['Ben', 'Cleo', 'Dan'][i - 1], i, i); const bots = new B(s, [...Array(n).keys()]), step = s.step.bind(s); s.step = () => { bots.step(1 / 60); step(); };
    window.ff = (stop) => { const t = performance.now(); while (!stop(s) && performance.now() - t < 40000) { s.step(); if (s.events.length > 40) s.events.splice(0, 30); } s.events.length = 0; return [s.cartS | 0, s.S.end.step, s.time | 0, bots.note]; }; }, +n);
  for (const [i, m] of list.split(',').entries()) {
    const r = await p.evaluate((m) => m[0] === '@' ? (window.t0 = game.sim.time + 1, go(+m.slice(1))) : m[0] === '+' ? (() => { const t = game.sim.time + +m.slice(1); return ff((s) => s.time >= t || s.S.phase === 'results'); })() : m.startsWith('end') ? ff((s) => s.S.end.step >= +m.slice(3)) : m === 'results' ? ff((s) => s.S.end.step === 4 && s.S.end.t > 23.7) : ff((s) => s.cartS >= +m), m);
    await p.evaluate(() => { game.cam.snap?.(); }); if (m[0] === "@") continue; await p.waitForTimeout(m === "results" ? 3500 : 1100); await p.screenshot({ path: `${out}_${i}.png` }); console.log(m, JSON.stringify(r), await p.evaluate(() => [game.sim.S.end.step, +game.sim.S.end.t.toFixed(1), game.ui.now]));
  } await b.close();
})();

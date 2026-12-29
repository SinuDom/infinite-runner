// Pictures of the new mechanics. node dev/trouble.cjs out "gale@120,rolls@230+2,wheel@60,ride@60,thief@60+6,storm@200:12,in@200:-9,lost"
const { chromium } = require('playwright');
(async () => {
  const [out, list, size = '960x540'] = process.argv.slice(2), [w, h] = size.split('x').map(Number), b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), p = await b.newPage({ viewport: { width: w, height: h } });
  p.on('pageerror', (e) => console.log('PAGE', e.stack?.slice(0, 500))); p.on('console', (m) => { if (m.type() === 'error') console.log('ERR', m.text().slice(0, 500)); });
  await p.addInitScript(() => localStorage.setItem('carry-the-bell.settings', JSON.stringify({ quality: 1 }))); await p.goto(`http://localhost:${process.env.PORT ?? 4173}/?debug`); await p.waitForFunction(() => window.game, null, { timeout: 60000 });
  await p.evaluate(async () => { const { Bots, sampleAt } = await window.bots(); game.practice('Anna', 0, null); const s = game.sim; ['Ben', 'Cleo', 'Dan'].forEach((n, i) => s.join(n, i + 1, i + 1)); const bots = new Bots(s, [0, 1, 2, 3]), step = s.step.bind(s); window.botsOn = true; s.step = () => { if (window.botsOn) bots.step(1 / 60); step(); };
    window.go = (m) => { const q = sampleAt(m); s.S.gate = 1; s.phys.setGate(true); s.S.best = game.light = m; s.cart.place(q.x, q.y, q.z, Math.atan2(-q.tx, -q.tz)); s.hint = -1; s.parked = true; s.on.forEach((r) => s.toCart(r)); s.trouble.next = 999; s.S.wheel = s.S.thief = null; s.S.rolls = []; s.S.gale = s.S.clapper = 0; s.S.storm = m - 90; for (let i = 0; i < 200; i++) s.step(); s.events.length = 0; game.cam.snap(Math.atan2(-q.tx, -q.tz)); }; });
  for (const [i, e] of list.split(',').entries()) {
    const m = e.match(/^(\w+)(?:@(\d+))?(?:\+([\d.]+))?(?::(-?\d+))?(?:~(-?[\d.]+))?$/);
    await p.evaluate(([k, s, wait, gap, turn]) => { const S = game.sim.S, sim = game.sim; if (s) go(+s); if (gap !== undefined) { S.storm = +s - +gap; } if (['gale', 'rolls', 'wheel', 'thief', 'clapper'].includes(k)) sim.trouble.start(k); if (k === 'ride') { botsOn = false; const q = sim.players[2]; if (q.st === 1) sim.command(2, { t: 'grip' }); q.st = 13; q.t = 0; } else botsOn = true; if (k === 'lost') { S.forge = 0; sim.damage(200); } for (let i = 0; i < (+wait || 0) * 60; i++) sim.step(); if (turn !== undefined) { game.cam.yaw += +turn; } }, [m[1], m[2], m[3], m[4], m[5]]);
    await p.waitForTimeout(m[1] === 'lost' ? 1500 : 1300); await p.screenshot({ path: `${out}_${i}.png` }); console.log(e, await p.evaluate(() => [game.sim.cartS | 0, +game.fps.toFixed(1), game.stage.gl.info.render.calls, game.stage.gl.info.render.triangles]));
  } await b.close();
})();

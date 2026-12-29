// node dev/play.cjs out.png "<js run in page after load>" [waitMs] [query]
const { chromium } = require('playwright');
(async () => {
  const [out, js = '', wait = '1500', q = 'debug'] = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log(m.type(), m.text().slice(0, 400)); }); p.on('pageerror', (e) => console.log('PAGE', e.stack?.slice(0, 600)));
  const t = Date.now(); await p.goto(`http://localhost:${process.env.PORT ?? 4173}/?` + q); await p.waitForFunction(() => window.game, null, { timeout: 90000 }).catch(() => console.log('no game')); console.log('loaded', Date.now() - t, 'ms');
  await p.waitForTimeout(+wait); if (js) { const parts = js.split('@@'); for (const [i, s] of parts.entries()) { const r = await p.evaluate(s).catch((e) => String(e)); if (r !== undefined) console.log(JSON.stringify(r)); await p.waitForTimeout(+wait); if (parts.length > 1) await p.screenshot({ path: out.replace('.png', `_${i}.png`) }); } }
  await p.screenshot({ path: out }); console.log(await p.evaluate(() => window.game && [game.fps, game.session.mode, game.ui.now])); await b.close();
})();

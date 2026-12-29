// node dev/shot.cjs out.png "x,y,z,yaw,pitch,mood,time,fov" ... ; several views make several files
const { chromium } = require('playwright');
(async () => {
  const [out, ...views] = process.argv.slice(2);
  const [W, H] = (process.env.SIZE || '1280x720').split('x').map(Number);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: W, height: H } });
  const seen = new Set();
  p.on('console', (m) => { const t = m.text(); if (m.type() === 'error' || m.type() === 'warning') { const k = t.slice(0, 80); if (!seen.has(k) && !/GPU stall/.test(t)) { seen.add(k); console.log(m.type(), t.slice(0, 1800)); } } });
  p.on('pageerror', (e) => console.log('pageerror', e.message));
  await p.goto(`http://127.0.0.1:${process.env.DEV ?? 5173}/dev/view.html`);
  await p.waitForFunction(() => window.ok || window.err, null, { timeout: 90000 });
  const err = await p.evaluate(() => window.err); if (err) console.log(err);
  let i = 0;
  for (const v of views) {
    const a = v.split(',').map((q, k) => (k === 5 ? q || undefined : k === 8 ? q : Number(q)));
    const r = await p.evaluate((a) => { window.shot(...a); return window.shot(...a); }, a);
    const url = await p.evaluate((a) => { window.shot(...a); return document.querySelector('canvas').toDataURL('image/png'); }, a);
    const f = views.length > 1 ? out.replace('.png', `_${i++}.png`) : out;
    require('fs').writeFileSync(f, Buffer.from(url.split(',')[1], 'base64'));
    console.log(f, JSON.stringify(r));
  }
  await b.close();
})();

import * as THREE from 'three';
import { loadTerrain } from '../src/world/load.ts';
import { buildProps } from '../src/world/props.ts';
import { Stage } from '../src/render/stage.ts';
import { Actors } from '../src/render/actors.ts';
import { initPhysics } from '../src/sim/phys.ts';
import { Sim } from '../src/sim/sim.ts';
import { setMood, uni } from '../src/render/env.ts';
import { loadFigures } from '../src/render/figures.ts';
import { lineup } from './pose.ts';
import { nearestRoute, ROUTE, sampleAt } from '../src/world/route.ts';
(async () => {
  await initPhysics();
  const t = await loadTerrain('/world.bin', () => {}); await loadFigures('/porters.bin');
  const c = document.createElement('canvas'); document.body.append(c);
  const props = buildProps(t), st = new Stage(c, t, props), sim = new Sim(t, props), W = window as any;
  const act = new Actors(st, props, t, sim.phys);
  Object.assign(W, { st, sim, act, sampleAt, uni, THREE });
  st.resize(innerWidth, innerHeight); st.ready();
  let time = 0;
  /** Run the rules and the drawing side by side. */
  W.run = (secs: number, each?: (s: any) => void) => { const n = Math.round(secs * 60); for (let i = 0; i < n; i++) { each?.(sim); sim.step(); time += 1 / 60; const ev = sim.events.splice(0); for (const e of ev) act.event(e, sim); if (i % 2 || n - i < 3) { act.update(sim, 0, 1 / 30, time, st.camera.position); act.trail.update(st.gl, sim.cart.x, sim.cart.z); } } };
  W.team = (n: number) => { for (let i = 0; i < n; i++) sim.join(['Bram', 'Suri', 'Pell', 'Odo'][i], i); };
  W.go = (s: number) => { const p = sampleAt(s); sim.S.phase = 'run'; sim.S.gate = 1; sim.phys.setGate(true); sim.S.best = s; sim.cart.place(p.x, p.y, p.z, Math.atan2(-p.tx, -p.tz)); (sim as any).hint = -1; (sim as any).parked = true; sim.players.forEach((q: any) => sim.S.players[q.id].on && (sim as any).toCart(q)); };
  W.shot = (x: number, y: number, z: number, yaw: number, pitch: number, mood?: string, tm = 3, fov = 60, setup?: any) => {
    st.camera.fov = fov; st.camera.updateProjectionMatrix();
    if (setup && !W.done) { W.done = 1; if (setup.startsWith('js')) new Function(setup.slice(2).replace(/§/g, ','))(); else { const [spec, a, b, c, d] = setup.split('|'); sim.cart.place(0, -60, 0, 0); act.update(sim, 0, 1 / 60, 0, st.camera.position); lineup(st, spec, +a, +b, +c, +d); } }
    // Camera relative to the cart: rel mode when y > 1e4
    if (y > 9000) { const q = sim.cart, a = q.yaw + yaw, r = x, h = y - 10000; const look = new THREE.Vector3(q.x, q.y + 1.3, q.z); st.camera.position.set(q.x + Math.sin(a) * r, q.y + h, q.z + Math.cos(a) * r); st.camera.lookAt(look); st.camera.rotation.reorder('YXZ'); x = st.camera.position.x; y = st.camera.position.y; z = st.camera.position.z; const e = new THREE.Euler().setFromQuaternion(st.camera.quaternion, 'YXZ'); yaw = e.y; pitch = e.x + pitch; }
    else if (y < 0 || y > 990) y = t.height(x, z) + (y < 0 ? -y : y - 1000);
    st.camera.position.set(x, y, z); st.camera.rotation.set(pitch, yaw, 0, 'YXZ');
    const i = nearestRoute(x, y, z); setMood(ROUTE[i].s, mood); uni.uTime.value = Math.max(tm, time); if (!W.done) uni.uWake.value = ROUTE[i].s;
    const f = new THREE.Vector3(x - Math.sin(yaw) * 5, y - 1.5, z - Math.cos(yaw) * 5); uni.uFocus.value.set(f.x, f.y, f.z, st.t.ceiling(x, z) > y ? 1 : 0);
    const a = performance.now(); if (W.done && setup.startsWith('js')) { act.update(sim, 0, 1 / 60, time, st.camera.position); act.trail.update(st.gl, sim.cart.x, sim.cart.z); }
    st.render(f); (st.gl.getContext() as any).finish();
    return { ms: performance.now() - a, calls: st.gl.info.render.calls, tris: st.gl.info.render.triangles, s: ROUTE[i].s };
  };
  W.ok = true;
})().catch((e) => { console.error(e); (window as any).err = String(e.stack); });

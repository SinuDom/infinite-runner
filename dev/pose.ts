import * as THREE from 'three';
import { Porter, type Drive } from '../src/render/porter.ts';
import { PS } from '../src/sim/types.ts';
/** Poses for the porter sheet: one entry per figure "kind:state:speed:act:actT:hold" */
export function lineup(st: any, spec: string, x0: number, z0: number, dx: number, yaw: number) {
  const ps: Porter[] = (st.lp ??= []);
  spec.split('/').forEach((e, i) => {
    const [k, s, v, act, at, hold] = e.split(':'); const kind = +k;
    const p = new Porter(kind, st.scene); ps.push(p);
    const x = x0 + i * dx, z = z0; const floor = (a: number, b: number) => st.t.height(a, b); const sp = +(v || 0);
    const S = +s as PS, d: Drive = { x, y: floor(x, z), z, yaw, vx: -Math.sin(yaw) * sp, vy: 0, vz: -Math.cos(yaw) * sp, st: S, t: 1, ground: true, handle: 0, mx: 0, my: sp ? 1 : 0, strain: sp ? 0.9 : 0.2, slip: 0, brace: act === 'brace', slope: 5, stam: 80, hold: +(hold || -1), floor };
    if (S === PS.Walk && act === 'fall') { d.y += 1.5; d.ground = false; d.vy = -5; }
    if (S === PS.Hang) d.y += 1.2;
    if (S === PS.Grip) { const c = Math.cos(yaw), si = Math.sin(yaw), h = (a: number) => new THREE.Vector3(x + c * a + si * -0.47, d.y + 1.05, z - si * a + c * -0.47); d.hands = [h(-0.2), h(0.2)]; }
    if (act && act !== 'brace' && act !== 'fall') p.play(act, +(at || 0));
    for (let f = 0; f < 45 + kind * 7; f++) { if (act === 'shout' && f < 30) p.actT = 0; p.update(d, 1 / 60, f / 60); }
  });
  st.scene.updateMatrixWorld(); st.pipe.collect(st.scene);
}

import * as THREE from 'three';
import { loadTerrain } from '../src/world/load.ts';
import { buildProps } from '../src/world/props.ts';
import { Stage } from '../src/render/stage.ts';
import { setMood, uni } from '../src/render/env.ts';
import { nearestRoute, ROUTE } from '../src/world/route.ts';
(async () => {
  const t = await loadTerrain('/world.bin', () => {});
  const c = document.createElement('canvas'); document.body.append(c);
  const st = new Stage(c, t, buildProps(t));
  (window as any).st = st;
  st.resize(innerWidth, innerHeight);
  st.ready();
  (window as any).shot = (x: number, y: number, z: number, yaw: number, pitch: number, mood?: string, time = 3, fov = 60, setup?: any) => {
    st.camera.fov = fov; st.camera.updateProjectionMatrix();
    if (y < 0 || y > 990) y = t.height(x, z) + (y < 0 ? -y : y - 1000);
    st.camera.position.set(x, y, z); st.camera.rotation.set(pitch, yaw, 0, 'YXZ');
    let cave = 0; const i = nearestRoute(x, y, z);
    setMood(ROUTE[i].s, mood); uni.uTime.value = time; uni.uWake.value = ROUTE[i].s; const cv = st.t.ceiling(x, z) > y ? 1 : 0; cave = cv;
    const f = new THREE.Vector3(x - Math.sin(yaw) * 5, y - 1.5, z - Math.cos(yaw) * 5);
    uni.uFocus.value.set(f.x, f.y, f.z, cave);
    const a = performance.now();
    (st as any).tick?.(time, f, setup);
    st.render(f); st.gl.finish?.(); (st.gl.getContext() as any).finish();
    return { ms: performance.now() - a, calls: st.gl.info.render.calls, tris: st.gl.info.render.triangles, s: ROUTE[i].s };
  };
  (window as any).ok = true;
})().catch((e) => { console.error(e); (window as any).err = String(e.stack); });

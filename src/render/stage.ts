/** Puts the whole mountain together and draws it. */
import * as THREE from 'three';
import type { Props } from '../world/props.ts';
import type { Terrain } from '../world/terrain.ts';
import { uni } from './env.ts';
import { caveRoof, roofTexture, farLand, Grass, Ground, heightTextures, Water } from './ground.ts';
import { Pipeline, QUALITY } from './pipeline.ts';
import { buildDressing, Flutter } from './dressing.ts';
import { makeSky } from './sky.ts';
import { buildFlora, apples } from './flora.ts';
import { buildRocks } from './rocks.ts';
import { Scatter, updateScatter } from './scatter.ts';
import { buildStructures, type Built } from './structures.ts';
import { noiseTexture } from './textures.ts';

export class Stage {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 9000);
  gl: THREE.WebGLRenderer;
  pipe: Pipeline;
  ground: Ground; grass: Grass; built: Built; private flutter: Flutter;
  constructor(canvas: HTMLCanvasElement, public t: Terrain, public props: Props) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false });
    this.gl.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.gl.autoClear = false; this.gl.info.autoReset = false;
    this.gl.setClearColor(0x000000, 0);
    this.scene.matrixWorldAutoUpdate = true;
    this.pipe = new Pipeline(this.gl);
    heightTextures(t, noiseTexture()); roofTexture(t);
    const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1); blank.needsUpdate = true;
    uni.uTrail.value = blank;
    this.scene.add(makeSky(), farLand(t));
    this.ground = new Ground(t); this.scene.add(this.ground.group);
    this.scene.add(caveRoof(t), new Water(t).group);
    buildFlora(this.scene, props); buildRocks(this.scene, props); this.scene.add(apples(props)); buildDressing(this.scene, props); this.flutter = new Flutter(this.scene, t);
    this.built = buildStructures(this.scene, props, t);
    this.grass = new Grass(); this.scene.add(this.grass.group);
  }
  ready() { this.scene.updateMatrixWorld(); this.pipe.collect(this.scene); }
  setQuality(i: number) { const q = QUALITY[i]; this.pipe.setQuality(q); this.grass.setDensity(q.grass); this.ground.detail = q.detail; Scatter.detail = q.detail; updateScatter(this.camera, true); }
  resize(w: number, h: number) { this.gl.setPixelRatio(1); this.gl.setSize(w, h, false); this.pipe.resize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  /** The five strongest lights near the camera, one slot stays free for the lantern. */
  lights(time: number) {
    const cam = this.camera.position, near = this.built.lights.map((l) => ({ l, d: Math.hypot(l.x - cam.x, l.y - cam.y, l.z - cam.z) - l.r, k: l.on() })).filter((q) => q.k > 0.01 && q.d < 120).sort((a, b) => a.d - b.d).slice(0, 5);
    for (let i = 0; i < 5; i++) {
      const q = near[i], v = uni.uLights.value[i + 1], c = uni.uLightCol.value[i + 1];
      if (!q) { v.set(0, -999, 0, 1); continue; }
      const f = q.k * (0.94 + 0.06 * Math.sin(time * 9 + i * 3) * Math.sin(time * 13.7 + i));
      v.set(q.l.x, q.l.y, q.l.z, q.l.r * (0.98 + 0.02 * f)); c.set(q.l.c[0] * f, q.l.c[1] * f, q.l.c[2] * f);
    }
  }
  render(focus: THREE.Vector3) {
    this.lights(uni.uTime.value); this.flutter.update(uni.uTime.value, this.camera.position);
    this.camera.updateMatrixWorld();
    uni.uCam.value.copy(this.camera.position);
    this.ground.update(this.camera.position);
    updateScatter(this.camera);
    for (const o of this.scene.children) if (o.userData.far) { const s = (o as THREE.Mesh).geometry.boundingSphere; o.visible = s.center.distanceTo(this.camera.position) < o.userData.far * (0.55 + 0.45 * Scatter.detail) + s.radius; }
    this.gl.info.reset();
    this.pipe.render(this.scene, this.camera, focus);
  }
}

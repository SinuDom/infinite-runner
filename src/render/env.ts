/** Light, haze and sky colours. They follow the cart's furthest progress, never a clock. */
import * as THREE from 'three';
import { clamp01, lerp } from '../core/math.ts';
import { routeS } from '../world/route.ts';

THREE.ColorManagement.enabled = false;

type C = [number, number, number];
export interface Mood { sun: C; tint: C; zen: C; hor: C; haze: C; dens: number; dir: C; crest: C; base: C; stars: number; glow: number }

// Morning, midday, dusk and night use the values of the style guide. Dawn is mixed in the same spirit.
export const MOODS: Record<string, Mood> = {
  morning: { sun: [1.04, 0.90, 0.76], tint: [0.58, 0.60, 0.76], zen: [0.40, 0.58, 0.84], hor: [0.95, 0.83, 0.76], haze: [0.83, 0.78, 0.80], dens: 0.0040, dir: [0.74, 0.50, 0.46], crest: [1.0, 0.94, 0.84], base: [0.78, 0.74, 0.82], stars: 0, glow: 0.5 },
  midday: { sun: [1.03, 0.99, 0.88], tint: [0.50, 0.62, 0.78], zen: [0.25, 0.51, 0.86], hor: [0.73, 0.87, 0.94], haze: [0.62, 0.76, 0.88], dens: 0.0031, dir: [-0.62, 0.72, 0.30], crest: [0.975, 0.965, 0.91], base: [0.705, 0.80, 0.88], stars: 0, glow: 0.2 },
  dusk: { sun: [1.10, 0.68, 0.38], tint: [0.48, 0.40, 0.62], zen: [0.27, 0.29, 0.55], hor: [0.99, 0.62, 0.40], haze: [0.76, 0.50, 0.52], dens: 0.0036, dir: [-0.86, 0.30, 0.40], crest: [1.0, 0.70, 0.42], base: [0.62, 0.42, 0.52], stars: 0.05, glow: 0.9 },
  night: { sun: [0.40, 0.54, 0.80], tint: [0.18, 0.24, 0.45], zen: [0.04, 0.07, 0.18], hor: [0.14, 0.24, 0.40], haze: [0.11, 0.19, 0.33], dens: 0.0032, dir: [-0.42, 0.50, -0.76], crest: [0.36, 0.47, 0.75], base: [0.13, 0.19, 0.36], stars: 1, glow: 0.35 },
  dawn: { sun: [1.10, 0.80, 0.60], tint: [0.54, 0.52, 0.74], zen: [0.34, 0.47, 0.78], hor: [1.0, 0.75, 0.58], haze: [0.88, 0.71, 0.70], dens: 0.0030, dir: [0.72, 0.30, -0.52], crest: [1.0, 0.86, 0.70], base: [0.70, 0.58, 0.72], stars: 0.12, glow: 1 },
};

const S = {
  pines: routeS(-10, 12, 200), camp2: routeS(-40, 26, 345), shelf: routeS(60, 52, 395), camp3: routeS(80, 80, 440), exit: routeS(-45, 90, 540),
  hall: routeS(35, 74, 470), camp4: routeS(0, 114, 710), top: routeS(0, 152, 860),
};
const KEYS: [number, string][] = [
  [0, 'morning'], [S.pines - 65, 'morning'], [S.pines + 25, 'midday'], [S.camp2 + 45, 'midday'], [S.shelf + 25, 'dusk'], [S.hall, 'dusk'],
  [S.exit - 20, 'night'], [S.camp4 + 2, 'night'], [S.top, 'dawn'],
];

export const uni = {
  uTime: { value: 0 },
  uCam: { value: new THREE.Vector3() },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunColor: { value: new THREE.Vector3(1, 1, 1) },
  uTint: { value: new THREE.Vector3(0.5, 0.62, 0.78) },
  uZen: { value: new THREE.Vector3() },
  uHor: { value: new THREE.Vector3() },
  uHaze: { value: new THREE.Vector3() },
  uDens: { value: 0.0031 },
  uCrest: { value: new THREE.Vector3() },
  uBase: { value: new THREE.Vector3() },
  uStars: { value: 0 },
  uGlow: { value: 0 },
  uWind: { value: new THREE.Vector4(1, 0.35, 0.6, 0) },     // direction, strength, gust
  uFocus: { value: new THREE.Vector4(0, 0, 0, 0) },          // own player, cave amount
  uLights: { value: [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector4(0, -999, 0, 1)) },
  uLightCol: { value: [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector3(0, 0, 0)) },
  uShadowMat0: { value: new THREE.Matrix4() },
  uShadowMat1: { value: new THREE.Matrix4() },
  uShadow0: { value: null as THREE.Texture },
  uShadow1: { value: null as THREE.Texture },
  uShadowOn: { value: new THREE.Vector4(1, 1, 1 / 2048, 1 / 2048) },
  uNoise: { value: null as THREE.Texture },
  uM1: { value: null as THREE.Texture },
  uM2: { value: null as THREE.Texture },
  uRoof: { value: null as THREE.Texture },
  uHeight: { value: null as THREE.Texture },
  uTrail: { value: null as THREE.Texture },
  uTrailPos: { value: new THREE.Vector4(0, 0, 1 / 64, 0) },
  uWave: { value: new THREE.Vector4(0, -999, 0, 0) },        // golden wave of the ending: centre, radius
  uWake: { value: 0 },                                        // route progress for waking patterns
  uLantern: { value: new THREE.Vector4(0, -999, 0, 12) },
  uBreath: { value: new THREE.Vector4(0, 0, 1, 0) },         // the giant's chest: centre x and z, radius, lift
};
export type Uni = typeof uni;

const mix = (a: C, b: C, t: number): C => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const current: Mood = JSON.parse(JSON.stringify(MOODS.morning));
export let nightness = 0;

/** Set the light for a distance along the route. */
export function setMood(s: number, name?: string) {
  let a = MOODS[name ?? 'morning'], b = a, t = 0;
  if (!name) {
    if (s >= KEYS[KEYS.length - 1][0]) a = b = MOODS[KEYS[KEYS.length - 1][1]];
    else for (let i = 1; i < KEYS.length; i++) if (s <= KEYS[i][0]) {
      a = MOODS[KEYS[i - 1][1]]; b = MOODS[KEYS[i][1]];
      t = clamp01((s - KEYS[i - 1][0]) / (KEYS[i][0] - KEYS[i - 1][0]));
      t = t * t * (3 - 2 * t);
      break;
    }
  }
  for (const k of ['sun', 'tint', 'zen', 'hor', 'haze', 'crest', 'base'] as const) current[k] = mix(a[k], b[k], t);
  // The light swings around over the sky, so it never sinks below the ground in between.
  const d = mix(a.dir, b.dir, t);
  d[1] = Math.max(d[1], 0.24);
  current.dir = d;
  current.dens = lerp(a.dens, b.dens, t); current.stars = lerp(a.stars, b.stars, t); current.glow = lerp(a.glow, b.glow, t);
  nightness = a === MOODS.night ? 1 - t * (b === a ? 0 : 1) : b === MOODS.night ? t : 0;
  uni.uSunColor.value.set(...current.sun); uni.uTint.value.set(...current.tint); uni.uZen.value.set(...current.zen);
  uni.uHor.value.set(...current.hor); uni.uHaze.value.set(...current.haze); uni.uCrest.value.set(...current.crest); uni.uBase.value.set(...current.base);
  uni.uDens.value = current.dens; uni.uStars.value = current.stars; uni.uGlow.value = current.glow;
  uni.uSunDir.value.set(...d).normalize();
}
setMood(0);

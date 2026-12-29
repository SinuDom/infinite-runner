/** The painterly two-band surface from the art direction, as one material factory for every object. */
import * as THREE from 'three';
import { GRID, ROOF } from '../world/layout.ts';
import { uni } from './env.ts';

const f = (n: number) => (Number.isInteger(n) ? n + '.0' : String(n));

export const COMMON = /* glsl */ `
precision highp float;
precision highp sampler2DShadow;
uniform float uTime, uDens, uGlow, uWake;
uniform vec3 uCam, uSunDir, uSunColor, uTint, uHaze, uHor, uZen;
uniform vec4 uBreath, uWind, uFocus, uShadowOn, uTrailPos, uWave, uLantern;
uniform vec4 uLights[6];
uniform vec3 uLightCol[6];
uniform sampler2D uNoise, uM1, uM2, uTrail, uRoof;
vec2 gridUv(vec2 p) { return (p - vec2(${f(GRID.x0)}, ${f(GRID.z0)}) + 0.5) / vec2(${f(GRID.nx)}, ${f(GRID.nz)}); }
vec4 mask1(vec2 p) { return texture(uM1, gridUv(p)); }
vec4 mask2(vec2 p) { return texture(uM2, gridUv(p)); }
vec4 nz(vec2 p) { return texture(uNoise, p); }
float caveAt(vec3 p) {
  float zone = step(-552.0, p.z) * step(p.z, -444.0);
  if (zone < 0.5) return 0.0;
  // Only what lies below the ceiling is dark, not the hill on top of it.
  vec2 r = texture(uRoof, (p.xz - vec2(${f(ROOF.x0)}, ${f(ROOF.z0)}) + ${f(ROOF.cell / 2)}) / vec2(${f(ROOF.nx * ROOF.cell)}, ${f(ROOF.nz * ROOF.cell)})).rg;
  // From far outside, an opening is only a shaded hollow in the haze.
  float away = mix(1.0 - smoothstep(45.0, 130.0, distance(p, uCam)), 1.0, uFocus.w);
  return away * smoothstep(0.25, 0.75, mask2(p.xz).g) * smoothstep(0.2, 0.8, r.g) * (1.0 - smoothstep(0.15, 0.8, p.y - r.r));
}
`;

export const GROUND = /* glsl */ `
// One colour function for ground and grass roots, so the meadow melts into plain terrain far away.
vec3 meadowColor(vec2 p, out float dry) {
  float a = nz(p * 0.0061).r, b = nz(p * 0.0173 + 0.31).g, c = nz(p * 0.071).b;
  vec3 cool = vec3(0.345, 0.575, 0.235), lit = vec3(0.545, 0.70, 0.245), yel = vec3(0.735, 0.735, 0.30);
  float k = a * 0.62 + b * 0.38;
  vec3 g = mix(cool, lit, smoothstep(0.36, 0.60, k + (c - 0.5) * 0.10));
  dry = smoothstep(0.57, 0.73, k + (c - 0.5) * 0.08);
  return mix(g, yel, dry * 0.75);
}
vec3 forestColor(vec2 p) {
  float a = nz(p * 0.021).g, c = nz(p * 0.13).b;
  vec3 needle = vec3(0.52, 0.42, 0.265), moss = vec3(0.36, 0.49, 0.225);
  return mix(needle, moss, smoothstep(0.44, 0.60, a + (c - 0.5) * 0.25));
}
vec3 grassRoot(vec2 p, vec4 m2, out float dry) {
  vec3 g = meadowColor(p, dry);
  // Cooler, greyer greens higher up on the mountain.
  g = mix(g, vec3(0.50, 0.60, 0.34), smoothstep(-330.0, -430.0, p.y) * 0.45);
  return mix(g, forestColor(p) * 1.02, m2.r * 0.62);
}
`;

/** Big broken planes for steep rock: every cell tilts the surface a little, so light and shade fall in blocks. */
export const FACET = /* glsl */ `
vec2 h22(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
vec3 facet(vec3 wp, inout vec3 n, float amount) {
  vec2 side = normalize(vec2(n.z, -n.x) + 1e-4);
  float dirK = floor(atan(n.x, n.z) * 1.2 + 0.5) / 1.2; vec2 s2 = vec2(cos(dirK), -sin(dirK));
  vec2 p = vec2(dot(wp.xz, s2) * 0.24, wp.y * 0.34); p += (nz(p * 0.09).rg - 0.5) * 1.6;
  vec2 i = floor(p), f = fract(p); float d1 = 9.0, d2 = 9.0; vec2 id = vec2(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y)), o = h22(i + g), r = g + o - f; float d = max(abs(r.x) * 0.9 + abs(r.y) * 0.35, abs(r.y));
    if (d < d1) { d2 = d1; d1 = d; id = i + g; } else if (d < d2) d2 = d;
  }
  vec2 t = h22(id + 7.3) - 0.5;
  n = normalize(n + (vec3(side.x, 0.0, side.y) * t.x * 0.95 + vec3(0.0, 1.0, 0.0) * t.y * 0.65) * amount);
  return vec3(d2 - d1, h22(id + 3.1));
}
`;

const SHADE = /* glsl */ `
uniform sampler2DShadow uShadow0, uShadow1;
uniform mat4 uShadowMat0, uShadowMat1;
float tapShadow(sampler2DShadow s, vec3 c, float texel) {
  float r = 0.0;
  r += texture(s, c + vec3(-0.5, -0.9, 0.0) * vec3(texel, texel, 1.0));
  r += texture(s, c + vec3(0.9, -0.4, 0.0) * vec3(texel, texel, 1.0));
  r += texture(s, c + vec3(0.4, 0.9, 0.0) * vec3(texel, texel, 1.0));
  r += texture(s, c + vec3(-0.9, 0.5, 0.0) * vec3(texel, texel, 1.0));
  return r * 0.25;
}
float cloudShade(vec3 wp) {
  vec2 p = wp.xz + uSunDir.xz / max(uSunDir.y, 0.25) * (300.0 - wp.y);
  float n = nz(p * 0.00115 + uTime * vec2(0.00055, 0.0002)).r * 0.65 + nz(p * 0.0031 + uTime * 0.0004).g * 0.35;
  return 1.0 - smoothstep(0.60, 0.655, n) * 0.85;
}
float sunShadow(vec3 wp, vec3 n) {
  float d = distance(wp, uCam);
  float s = 1.0;
  if (uShadowOn.x > 0.5) {
    vec3 p = wp + n * 0.05;
    vec3 c = (uShadowMat0 * vec4(p, 1.0)).xyz;
    vec2 e = abs(c.xy - 0.5);
    if (max(e.x, e.y) < 0.485 && c.z < 1.0) s = tapShadow(uShadow0, c, uShadowOn.z * 1.1);
    else {
      c = (uShadowMat1 * vec4(wp + n * 0.28, 1.0)).xyz;
      e = abs(c.xy - 0.5);
      float m = max(e.x, e.y);
      if (m < 0.49 && c.z < 1.0) s = mix(tapShadow(uShadow1, c, uShadowOn.w), 1.0, smoothstep(0.42, 0.49, m));
    }
  }
  return smoothstep(0.3, 0.7, s) * mix(1.0, cloudShade(wp), (1.0 - uFocus.w) * smoothstep(25.0, 90.0, length(wp.xz)));
}
// Fire and lantern light, in two clear steps like everything else.
vec3 lamps(vec3 wp, vec3 n, vec3 albedo, float wrap) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 6; i++) {
    vec3 L = uLights[i].xyz - wp;
    float r = uLights[i].w, d = length(L);
    if (d > r) continue;
    float a = 1.0 - d / r;
    float ndl = dot(n, L / max(d, 0.001));
    float lit = smoothstep(-0.12 - wrap, 0.02 - wrap, ndl);
    float band = smoothstep(0.02, 0.10, a) * 0.34 + smoothstep(0.30, 0.36, a) * 0.30 + smoothstep(0.62, 0.70, a) * 0.36;
    sum += uLightCol[i] * band * mix(0.25, 1.0, lit);
  }
  // By day a fire is only a warm hint, at night and in the cave it rules.
  float night = clamp(1.32 - dot(uTint, vec3(0.55)), 0.22, 1.0);
  // Several fires together, or pale snow beside one, must keep their colour.
  sum /= max(1.0, max(sum.r, max(sum.g, sum.b)) / 0.95);
  sum *= 1.0 - 0.52 * smoothstep(0.55, 0.92, albedo.b);
  return sum * albedo * mix(night, 1.0, caveAt(wp));
}
vec3 hazeOver(vec3 col, vec3 wp, float amount) {
  vec3 v = wp - uCam;
  float dist = length(v);
  v /= dist;
  float haze = 1.0 - exp(-max(dist - 18.0, 0.0) * uDens);
  float low = uCam.y - 34.0;
  float mist = (1.0 - smoothstep(low - 24.0, low + 14.0, wp.y)) * smoothstep(40.0, 190.0, dist) * 0.42;
  float k = min(haze + mist * (1.0 - haze), 0.93) * amount;
  float glow = pow(max(dot(v, uSunDir), 0.0), 6.0) * (0.10 + uGlow * 0.16);
  vec3 air = mix(uHaze, uHor, smoothstep(700.0, 2600.0, dist) * 0.55) + uSunColor * glow;
  float cv = caveAt(wp);
  if (cv > 0.0) { // cold, faint mist: pillars stand in front of it as dark shapes
    vec3 deep = mix(vec3(0.055, 0.118, 0.155), vec3(0.095, 0.205, 0.250), smoothstep(10.0, 70.0, dist));
    air = mix(air, deep, cv * mix(0.75, 1.0, uFocus.w)); k = mix(k, 1.0 - exp(-max(dist - 5.0, 0.0) * 0.028), cv);
  }
  return mix(col, air, k);
}
vec3 toon(vec3 albedo, vec3 n, vec3 wp, float edge, float rimS, float specS, float ao, float shadow, vec3 tintMul) {
  vec3 toCam = uCam - wp;
  float dist = length(toCam);
  vec3 v = toCam / dist;
  float cave = caveAt(wp);
  float lit = smoothstep(edge - 0.045, edge + 0.045, dot(n, uSunDir)) * shadow;
  lit *= 1.0 - cave * 0.96;
  vec3 dark = uTint * tintMul * (0.80 + 0.28 * (0.5 + 0.5 * n.y));
  // Deep in the cave only shapes close to the player can be made out.
  float near = 1.0 - smoothstep(1.5, 5.5, distance(wp, uFocus.xyz));
  dark = mix(dark, vec3(0.135, 0.190, 0.265) * (0.70 + 0.45 * (0.5 + 0.5 * n.y)) * (1.0 + near * 1.5), cave);
  dark *= mix(0.62, 1.0, ao);
  vec3 col = albedo * mix(dark, uSunColor * 1.08 * mix(0.86, 1.0, ao), lit);
  float facing = 1.0 - max(dot(n, v), 0.0);
  float rim = smoothstep(0.62, 0.70, facing) * lit;
  col += uSunColor * rim * rimS * (0.35 + albedo);
  col += vec3(0.30, 0.42, 0.62) * smoothstep(0.60, 0.72, facing) * near * cave * 0.22;
  vec3 h = normalize(uSunDir + v);
  float spec = smoothstep(0.35, 0.45, pow(max(dot(n, h), 0.0), 40.0));
  col += uSunColor * spec * lit * specS;
  col += lamps(wp, n, albedo, 0.0);
  return col;
}
// The golden wave of the final note.
vec3 waveOver(vec3 col, vec3 wp) {
  if (uWave.w <= 0.0) return col;
  float d = distance(wp, uWave.xyz) - uWave.w;
  float front = exp(-abs(d) * 0.05) + smoothstep(0.0, -140.0, d) * 0.12 * step(d, 0.0);
  return col + vec3(1.0, 0.74, 0.30) * front * 0.75;
}
`;
export { SHADE };

export interface ToonOpts {
  uniforms?: Record<string, { value: any }>;
  /** GLSL before main() in the vertex shader. */
  vhead?: string;
  /** May change p (local position), n (local normal). Runs before the instance and model matrices. */
  vlocal?: string;
  /** May change w (world position). Runs after them. */
  vworld?: string;
  fhead?: string;
  /** Sets albedo (vec3), and may set n, edge, rimS, specS, ao, emit, haze, alpha, tintMul. */
  frag: string;
  edge?: number; rim?: number; spec?: number;
  color?: boolean; skin?: boolean; uv?: boolean;
  side?: THREE.Side; transparent?: boolean; depthWrite?: boolean;
  cut?: string;                 // GLSL for discarding, also used in the shadow pass
  depth?: boolean;              // casts shadows
  name?: string;
}

const VERT = (o: ToonOpts, depth: boolean) => /* glsl */ `
${COMMON}
${o.skin ? '#include <common>\n#include <skinning_pars_vertex>' : ''}
${o.color ? 'attribute vec4 aColor; varying vec4 vColor;' : ''}
varying vec3 vWp, vN; varying vec2 vUv; varying float vSeed;
${o.vhead ?? ''}
void main() {
  vec3 p = position, n = normal;
  vUv = uv; vSeed = 0.0;
  ${o.color ? 'vColor = aColor;' : ''}
  vec3 org = vec3(0.0);
  #ifdef USE_INSTANCING
    org = instanceMatrix[3].xyz;
    vSeed = fract(org.x * 0.731 + org.z * 0.417);
  #endif
  ${o.vlocal ?? ''}
  ${o.skin ? `
  vec3 transformed = p; vec3 objectNormal = n;
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <skinning_vertex>
  p = transformed; n = objectNormal;` : ''}
  mat4 M = modelMatrix;
  #ifdef USE_INSTANCING
    M = M * instanceMatrix;
  #endif
  vec3 w = (M * vec4(p, 1.0)).xyz;
  mat3 R = mat3(M);
  // Correct for uneven scaling.
  vec3 s2 = vec3(dot(R[0], R[0]), dot(R[1], R[1]), dot(R[2], R[2]));
  vN = normalize(R * (n / s2));
  ${o.vworld ?? ''}
  vWp = w;
  // The mountain breathes, and everything on it goes along.
  if (uBreath.w > 0.0005) { vec2 bq = (w.xz - uBreath.xy) / uBreath.z; float bk = max(0.0, 1.0 - dot(bq, bq)); w.y += uBreath.w * bk * bk * (3.0 - 2.0 * bk); }
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

const FRAG = (o: ToonOpts) => /* glsl */ `
${COMMON}
${GROUND}
${FACET}
${SHADE}
${o.color ? 'varying vec4 vColor;' : ''}
varying vec3 vWp, vN; varying vec2 vUv; varying float vSeed;
layout(location = 0) out vec4 outColor;
${o.fhead ?? ''}
void main() {
  ${o.cut ?? ''}
  vec3 n = normalize(vN);
  ${o.side === THREE.DoubleSide ? 'if (!gl_FrontFacing) n = -n;' : ''}
  vec3 albedo = vec3(0.8), emit = vec3(0.0), tintMul = vec3(1.0);
  float edge = ${f(o.edge ?? 0.12)}, rimS = ${f(o.rim ?? 0.35)}, specS = ${f(o.spec ?? 0)}, ao = 1.0, haze = 1.0, alpha = 1.0;
  vec3 wp = vWp;
  { ${o.frag} }
  float sh = sunShadow(wp, n);
  vec3 col = toon(albedo, n, wp, edge, rimS, specS, ao, sh, tintMul);
  col += emit;
  col = waveOver(col, wp);
  col = hazeOver(col, wp, haze);
  outColor = vec4(col, alpha);
}`;

const DEPTH_FRAG = (o: ToonOpts) => /* glsl */ `
${COMMON}
${o.color ? 'varying vec4 vColor;' : ''}
varying vec3 vWp, vN; varying vec2 vUv; varying float vSeed;
layout(location = 0) out vec4 outColor;
${o.fhead ?? ''}
void main() { ${o.cut ?? ''} outColor = vec4(1.0); }`;

export interface ToonMat extends THREE.ShaderMaterial { depthMat?: THREE.ShaderMaterial }

export function toonMaterial(o: ToonOpts): ToonMat {
  const uniforms = { ...uni, ...(o.uniforms ?? {}) } as any;
  const base = { uniforms, glslVersion: THREE.GLSL3, side: o.side ?? THREE.FrontSide } as const;
  const m = new THREE.ShaderMaterial({ ...base, vertexShader: VERT(o, false), fragmentShader: FRAG(o), transparent: !!o.transparent, depthWrite: o.depthWrite ?? !o.transparent, name: o.name }) as ToonMat;
  if (o.depth !== false && !o.transparent) {
    m.depthMat = new THREE.ShaderMaterial({ ...base, side: o.side ?? THREE.FrontSide, vertexShader: VERT(o, true), fragmentShader: DEPTH_FRAG(o), name: (o.name ?? '') + 'Depth' });
    m.depthMat.polygonOffset = true; m.depthMat.polygonOffsetFactor = 1.6; m.depthMat.polygonOffsetUnits = 3;
  }
  return m;
}

/** Plain painted object: colour comes from the vertices. aColor.a: 0 matte, above 0.5 shiny metal, 0.25 glowing. */
export function paintMaterial(extra: Partial<ToonOpts> = {}): ToonMat {
  return toonMaterial({
    color: true, name: 'paint', ...extra,
    frag: /* glsl */ `
      albedo = vColor.rgb;
      float grain = nz(vec2(wp.x + wp.z, wp.y * 1.7) * 0.11).b;
      albedo *= 0.94 + 0.12 * smoothstep(0.42, 0.58, grain);
      if (vColor.a > 0.5) { specS = 0.55; rimS = 0.6; }
      else if (vColor.a > 0.1) { emit = albedo * (vColor.a * 5.0); }
      ${extra.frag ?? ''}`,
  });
}

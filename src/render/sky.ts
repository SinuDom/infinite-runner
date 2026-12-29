/** Painted sky: gradient, two-tone clouds, sun, moon, stars, and the temple's beacon. */
import * as THREE from 'three';
import { TOWER } from '../world/layout.ts';
import { uni } from './env.ts';
import { COMMON } from './toon.ts';

export function makeSky(): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, depthWrite: false, depthTest: false, side: THREE.BackSide, uniforms: uni as any, name: 'sky',
    vertexShader: 'varying vec3 vD; void main() { vD = position; vec4 q = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position = q.xyww; }',
    fragmentShader: /* glsl */ `
      ${COMMON}
      uniform vec3 uCrest, uBase; uniform float uStars;
      varying vec3 vD; layout(location = 0) out vec4 outColor;
      float puff(vec2 p) {
        vec2 q = vec2(nz(p * 0.10 + 0.17).r, nz(p * 0.085 + 0.61).r) - 0.5;
        p += q * vec2(2.3, 1.0);
        return nz(p * 0.052 + 0.13).r * 0.50 + nz(p * 0.115 + 0.2).r * 0.30 + nz(p * 0.21 + 0.5).g * 0.14 + nz(p * 0.42).b * 0.06;
      }
      void main() {
        vec3 d = normalize(vD);
        float up = max(d.y, 0.0);
        vec3 col = mix(uHor, uZen, pow(smoothstep(-0.02, 0.62, up), 0.62));
        float sd = max(dot(d, uSunDir), 0.0);
        col += uSunColor * (pow(sd, 6.0) * (0.06 + uGlow * 0.16) + pow(sd, 48.0) * (0.10 + uGlow * 0.18));
        // Stars.
        if (uStars > 0.02) {
          vec3 a = abs(d); vec2 s = a.y > max(a.x, a.z) ? d.xz / a.y : a.x > a.z ? d.yz / a.x + 3.0 : d.xy / a.z + 7.0;
          vec2 cell = floor(s * 46.0), f = fract(s * 46.0) - 0.5;
          vec4 h = fract(sin(vec4(dot(cell, vec2(12.99, 78.23)), dot(cell, vec2(39.35, 11.14)), dot(cell, vec2(73.16, 52.24)), dot(cell, vec2(26.65, 97.31)))) * 43758.55);
          float r = length(f - (h.gb - 0.5) * 0.6);
          float tw = 0.75 + 0.25 * sin(uTime * (1.0 + h.g * 3.0) + h.b * 40.0);
          col += vec3(0.85, 0.92, 1.0) * step(0.90, h.a) * smoothstep(0.05 + 0.07 * h.g, 0.02, r) * (0.45 + 0.75 * h.r) * uStars * tw * smoothstep(0.02, 0.2, up);
          float band = 1.0 - smoothstep(0.0, 0.34, abs(dot(d, normalize(vec3(0.75, 0.35, 0.55)))));
          col += vec3(0.10, 0.13, 0.24) * band * smoothstep(0.42, 0.66, dot(vec3(nz(d.yz * 0.55 + 0.2).r, nz(d.xz * 0.55).r, nz(d.xy * 0.55 + 0.6).r), a * a)) * uStars;
        }
        // Sun or moon.
        float ang = acos(clamp(dot(d, uSunDir), -1.0, 1.0));
        if (uStars > 0.5) {
          float m = 1.0 - smoothstep(0.0515, 0.0545, ang);
          vec3 u = normalize(cross(uSunDir, vec3(0.0, 1.0, 0.0))), v = cross(u, uSunDir);
          vec2 q = vec2(dot(d, u), dot(d, v)) / 0.052;
          float sea = smoothstep(0.52, 0.60, nz(q * 0.19 + 0.37).r);
          col = mix(col, mix(vec3(0.98, 0.97, 0.90), vec3(0.80, 0.84, 0.88), sea * 0.8), m);
          col += vec3(0.42, 0.55, 0.80) * exp(-max(ang - 0.052, 0.0) * 9.0) * 0.42 * (1.0 - m);
        } else col += uSunColor * (1.0 - smoothstep(0.030, 0.034, ang)) * 1.2 * (1.0 - uStars);
        // High, streaked clouds on a flat layer.
        if (d.y > 0.015) {
          vec2 p = d.xz / (d.y + 0.12) * vec2(1.15, 2.5) + uTime * vec2(0.010, 0.003);
          float n = puff(p);
          vec2 toSun = normalize(uSunDir.xz + 0.001) * 0.42;
          float n2 = puff(p + toSun);
          float cover = smoothstep(0.545, 0.595, n) * smoothstep(0.015, 0.10, d.y);
          float crest = smoothstep(-0.014, 0.016, n - n2 + (0.655 - n) * 0.26);
          vec3 cl = mix(uBase, uCrest, crest);
          cl = mix(cl, col, 0.35 * (1.0 - smoothstep(0.05, 0.28, d.y)));
          col = mix(col, cl, cover * 0.94);
        }
        // Tall cumulus banks standing on the horizon.
        {
          float az = atan(d.x, -d.z);
          float drift = uTime * 0.0011;
          float base = nz(vec2(az * 0.159155 * 2.0 + drift, 0.23)).r * 0.62 + nz(vec2(az * 0.159155 * 5.0 + drift * 1.6, 0.71)).g * 0.38;
          float top = 0.035 + 0.30 * smoothstep(0.40, 0.95, base);
          vec2 q = vec2(az * 3.1 + drift * 19.0, d.y * 5.2);
          float lump = nz(q * 0.33).g * 0.55 + nz(q * 0.83 + 0.4).b * 0.30 + nz(q * 2.1).a * 0.15;
          float edge = top * (0.52 + lump * 0.92) - d.y;
          float c = smoothstep(0.0, 0.010, edge) * smoothstep(-0.05, 0.02, d.y);
          vec2 sdir = vec2(sign(sin(atan(uSunDir.x, -uSunDir.z) - az)) * 0.16, 0.20);
          vec2 q2 = q + sdir;
          float lump2 = nz(q2 * 0.33).g * 0.55 + nz(q2 * 0.83 + 0.4).b * 0.30 + nz(q2 * 2.1).a * 0.15;
          float lit = smoothstep(-0.02, 0.03, lump - lump2 + (0.055 - edge) * 0.9);
          vec3 cc = mix(mix(uBase, uHor, 0.35), uCrest, lit);
          cc = mix(cc, uHor, 0.75 * (1.0 - smoothstep(0.0, 0.15, d.y)) + 0.12);
          col = mix(col, cc, c * 0.92);
        }
        col = mix(col, mix(uHaze, uHor, 0.6), 1.0 - smoothstep(-0.03, 0.035, d.y));
        // A soft pillar of light over the temple: the goal shows even where rock hides the roof.
        {
          vec3 t = vec3(${TOWER.e}.0, ${TOWER.h + 40}.0, -${TOWER.n}.0) - uCam;
          float dist = length(t.xz);
          vec2 td = t.xz / max(dist, 1.0);
          float side = abs(d.x * td.y - d.z * td.x) / max(length(d.xz), 0.001), ahead = step(0.0, dot(d.xz, td));
          float w = 11.0 / max(dist, 30.0);
          float beam = exp(-side * side / (w * w)) * ahead * smoothstep(t.y / dist - 0.02, t.y / dist + 0.02, d.y / max(length(d.xz), 0.001)) * (1.0 - smoothstep(0.12, 0.62, d.y / max(length(d.xz), 0.001)));
          col += mix(vec3(1.0, 0.86, 0.55), vec3(0.55, 0.85, 1.0), uStars) * beam * (0.17 + 0.03 * sin(uTime * 0.8)) * (1.0 - uFocus.w) * smoothstep(40.0, 120.0, dist);
        }
        outColor = vec4(col, 1.0);
      }`,
  });
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), mat);
  m.frustumCulled = false; m.renderOrder = -10;
  return m;
}

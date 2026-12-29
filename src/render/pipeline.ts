/** Shadow passes, the main image, light shafts and gentle bloom. */
import * as THREE from 'three';
import { uni } from './env.ts';
import type { ToonMat } from './toon.ts';

const QUAD_V = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const pass = (frag: string, uniforms: any) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, depthTest: false, depthWrite: false, uniforms, vertexShader: QUAD_V, fragmentShader: 'precision highp float; varying vec2 vUv; layout(location = 0) out vec4 o;\n' + frag });

export interface Quality { name: string; scale: number; grass: number; shadow: number; msaa: number; bloom: boolean; shafts: boolean; far: number; detail: number }
export const QUALITY: Quality[] = [
  { name: 'Low', scale: 0.72, grass: 0.28, shadow: 1024, msaa: 0, bloom: true, shafts: false, far: 0.55, detail: 0.6 },
  { name: 'Medium', scale: 0.9, grass: 0.6, shadow: 1536, msaa: 2, bloom: true, shafts: true, far: 0.8, detail: 0.85 },
  { name: 'High', scale: 1, grass: 1, shadow: 2048, msaa: 4, bloom: true, shafts: true, far: 1, detail: 1 },
];

export class Pipeline {
  main: THREE.WebGLRenderTarget; half: THREE.WebGLRenderTarget; a: THREE.WebGLRenderTarget; b: THREE.WebGLRenderTarget; ray: THREE.WebGLRenderTarget;
  shadow: THREE.WebGLRenderTarget[] = [];
  quality = QUALITY[2];
  scale = 1;                                   // changes with the frame rate
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private qs = new THREE.Scene();
  private lights = [new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 800), new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 1600)];
  private frame = 0; private lastFar = new THREE.Vector3(1e9, 0, 0); private lastSun = new THREE.Vector3();
  private down: THREE.ShaderMaterial; private blur: THREE.ShaderMaterial; private comp: THREE.ShaderMaterial; private rays: THREE.ShaderMaterial;
  fade = { value: 0 }; flash = { value: 0 }; focusBlur = { value: 0 }; cold = { value: 0 };
  w = 1; h = 1;

  constructor(public gl: THREE.WebGLRenderer) {
    this.quad.frustumCulled = false; this.qs.add(this.quad);
    this.down = pass('uniform sampler2D t; uniform vec2 px; uniform float cut; void main() { vec3 c = vec3(0.0); for (int i = 0; i < 4; i++) { vec2 q = vec2(i % 2 == 0 ? -1.0 : 1.0, i < 2 ? -1.0 : 1.0); c += min(texture(t, vUv + q * px).rgb, vec3(3.0)); } c *= 0.25; float l = max(c.r, max(c.g, c.b)); o = vec4(c * smoothstep(cut, cut + 0.45, l), 1.0); }', { t: { value: null }, px: { value: new THREE.Vector2() }, cut: { value: 0.96 } });
    this.blur = pass('uniform sampler2D t; uniform vec2 px; void main() { vec3 c = texture(t, vUv).rgb * 0.227; c += (texture(t, vUv + px * 1.385).rgb + texture(t, vUv - px * 1.385).rgb) * 0.316; c += (texture(t, vUv + px * 3.231).rgb + texture(t, vUv - px * 3.231).rgb) * 0.0703; o = vec4(c, 1.0); }', { t: { value: null }, px: { value: new THREE.Vector2() } });
    this.rays = pass('uniform sampler2D t, d; uniform vec2 sun; uniform float k; void main() { vec2 q = vUv, s = (sun - vUv) / 22.0 * 0.85; float a = 0.0, w = 1.0; float j = fract(sin(dot(gl_FragCoord.xy, vec2(12.99, 78.23))) * 43758.5); q += s * j; for (int i = 0; i < 22; i++) { q += s; a += step(0.99999, texture(d, clamp(q, 0.0, 1.0)).r) * w; w *= 0.945; } float r = length((vUv - sun) * vec2(1.7, 1.0)); o = vec4(vec3(a / 13.0 * k * smoothstep(1.15, 0.1, r)), 1.0); }', { t: { value: null }, d: { value: null }, sun: { value: new THREE.Vector2() }, k: { value: 0 } });
    this.comp = pass(/* glsl */ `
      uniform sampler2D t, b, r; uniform vec3 sunCol; uniform float fade, flash, bloom, soft, cold, clock; uniform vec2 px;
      void main() {
        vec3 c = texture(t, vUv).rgb;
        if (soft > 0.01) { // gentle depth of field for portraits and the title
          float e = smoothstep(0.25, 0.62, abs(vUv.y - 0.46)) * soft;
          vec3 s = c; for (int i = 0; i < 8; i++) { float a = float(i) * 0.785; s += texture(t, vUv + vec2(cos(a), sin(a)) * px * 3.2 * e).rgb; } c = s / 9.0;
        }
        vec3 g = texture(b, vUv).rgb;
        c += g * bloom;
        c += sunCol * texture(r, vUv).r * 0.55;
        if (cold > 0.004) { // the storm: colours drain, the edges close in and frost over
          vec2 q = (vUv - 0.5) * vec2(1.1, 1.25); float a = atan(q.y, q.x), e = length(q) + 0.030 * sin(a * 9.0 + clock * 0.7) + 0.022 * sin(a * 23.0 - clock * 0.5) + 0.012 * sin(a * 61.0);
          float l = dot(c, vec3(0.30, 0.55, 0.15)); c = mix(c, l * vec3(0.84, 0.92, 1.16), cold * 0.34);
          c = mix(c, vec3(0.13, 0.15, 0.30), smoothstep(0.34, 0.86, e) * cold * 0.62); c = mix(c, vec3(0.66, 0.76, 0.95), (smoothstep(0.70, 0.715, e) * 0.30 + smoothstep(0.77, 0.78, e) * 0.35) * smoothstep(0.55, 1.0, cold));
        }
        // Keep bright colours painterly: roll off instead of clipping.
        vec3 over = max(c - 0.86, 0.0); c = min(c, 0.86) + 0.14 * (1.0 - exp(-over / 0.14 * 0.9));
        c = mix(c, vec3(1.0, 0.96, 0.86), flash);
        c = mix(c, vec3(0.055, 0.06, 0.09), fade);
        float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        o = vec4(c + (n - 0.5) / 255.0, 1.0);
      }`, { t: { value: null }, b: { value: null }, r: { value: null }, sunCol: uni.uSunColor, fade: this.fade, flash: this.flash, cold: this.cold, clock: uni.uTime, bloom: { value: 0.55 }, soft: this.focusBlur, px: { value: new THREE.Vector2() } });
    this.setQuality(QUALITY[2]);
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.shadow.forEach((s) => { s.depthTexture?.dispose(); s.dispose(); });
    this.shadow = [0, 1].map((i) => {
      const size = q.shadow;
      const rt = new THREE.WebGLRenderTarget(size, size, { depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
      const d = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
      d.compareFunction = THREE.LessEqualCompare; d.minFilter = d.magFilter = THREE.LinearFilter;
      rt.depthTexture = d;
      (i ? uni.uShadow1 : uni.uShadow0).value = d;
      return rt;
    });
    uni.uShadowOn.value.set(1, 1, 1 / q.shadow, 1 / q.shadow);
    this.lastFar.set(1e9, 0, 0);
    if (this.w > 1) this.resize(this.w, this.h);
  }

  resize(w: number, h: number) {
    this.w = w; this.h = h;
    for (const t of [this.main, this.half, this.a, this.b, this.ray]) { t?.depthTexture?.dispose(); t?.dispose(); }
    const k = this.quality.scale * this.scale;
    const W = Math.max(64, Math.round(w * k)), H = Math.max(64, Math.round(h * k));
    const opt = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false } as const;
    this.main = new THREE.WebGLRenderTarget(W, H, { ...opt, depthBuffer: true, samples: this.quality.msaa });
    this.main.depthTexture = new THREE.DepthTexture(W, H, THREE.UnsignedIntType);
    this.half = new THREE.WebGLRenderTarget(W >> 2, H >> 2, opt);
    this.a = new THREE.WebGLRenderTarget(W >> 2, H >> 2, opt); this.b = new THREE.WebGLRenderTarget(W >> 2, H >> 2, opt);
    this.ray = new THREE.WebGLRenderTarget(W >> 2, H >> 2, { ...opt, type: THREE.UnsignedByteType });
  }

  private casters: THREE.Mesh[] = [];
  /** Collect shadow casters once after the scene is built, and again when objects are added. */
  collect(scene: THREE.Object3D) {
    this.casters = [];
    scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.userData.cast && (m.material as ToonMat).depthMat) this.casters.push(m); });
  }

  private shadowPass(scene: THREE.Scene, i: number, focus: THREE.Vector3, size: number) {
    const L = this.lights[i], sun = uni.uSunDir.value, depth = i ? 900 : 260;
    L.left = L.bottom = -size; L.right = L.top = size; L.near = 1; L.far = depth * 2;
    L.position.copy(focus).addScaledVector(sun, depth);
    L.up.set(0, 1, 0); if (Math.abs(sun.y) > 0.98) L.up.set(0, 0, 1);
    L.lookAt(focus);
    L.updateMatrixWorld(); L.updateProjectionMatrix();
    // Snap to whole texels, so edges do not swim while walking.
    const texel = (size * 2) / this.quality.shadow, inv = L.matrixWorldInverse;
    const p = new THREE.Vector3(0, 0, 0).applyMatrix4(inv);
    const ox = p.x - Math.round(p.x / texel) * texel, oy = p.y - Math.round(p.y / texel) * texel;
    L.left += ox; L.right += ox; L.bottom += oy; L.top += oy;
    L.updateProjectionMatrix();
    const m = (i ? uni.uShadowMat1 : uni.uShadowMat0).value;
    m.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(L.projectionMatrix).multiply(L.matrixWorldInverse);
    const keep: [THREE.Mesh, THREE.Material][] = [], hidden: THREE.Object3D[] = [];
    const set = new Set<THREE.Object3D>(this.casters);
    scene.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh || (o as any).isPoints || (o as any).isLine) { if (!set.has(o)) hidden.push(o); } });
    for (const o of hidden) o.visible = false;
    for (const c of this.casters) { keep.push([c, c.material as THREE.Material]); c.material = (c.material as ToonMat).depthMat; }
    const gl = this.gl;
    gl.setRenderTarget(this.shadow[i]);
    gl.clear(true, true, false);
    gl.render(scene, L);
    for (const [c, mat] of keep) c.material = mat;
    for (const o of hidden) o.visible = true;
  }

  private draw(mat: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.quad.material = mat;
    this.gl.setRenderTarget(to);
    this.gl.render(this.qs, this.cam);
  }

  render(scene: THREE.Scene, cam: THREE.PerspectiveCamera, focus: THREE.Vector3) {
    const gl = this.gl, q = this.quality;
    this.frame++;
    if (uni.uShadowOn.value.x > 0.5) {
      const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion); f.y = 0; f.normalize();
      this.shadowPass(scene, 0, focus.clone().addScaledVector(f, 12), 27);
      const far = focus.clone().addScaledVector(f, 70);
      if (far.distanceTo(this.lastFar) > 9 || this.lastSun.distanceTo(uni.uSunDir.value) > 0.004 || this.frame % 40 === 0) {
        this.lastFar.copy(far); this.lastSun.copy(uni.uSunDir.value);
        this.shadowPass(scene, 1, far, 135);
      }
    }
    gl.setRenderTarget(this.main);
    gl.clear(true, true, false);
    gl.render(scene, cam);
    const u = this.down.uniforms;
    u.t.value = this.main.texture; u.px.value.set(1 / this.main.width, 1 / this.main.height);
    this.draw(this.down, this.half);
    const px = this.blur.uniforms;
    let src = this.half;
    for (const r of [1, 2.2]) {
      px.t.value = src.texture; px.px.value.set(r / this.half.width, 0); this.draw(this.blur, this.a);
      px.t.value = this.a.texture; px.px.value.set(0, r / this.half.height); this.draw(this.blur, this.b);
      src = this.b;
      if (r === 1) { px.t.value = this.b.texture; }
    }
    // Light shafts when the sun is near the frame.
    const s = uni.uSunDir.value.clone().multiplyScalar(1000).add(cam.position).project(cam);
    const facing = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion).dot(uni.uSunDir.value);
    const k = q.shafts && facing > 0.15 ? Math.min(1, (facing - 0.15) * 2.4) * (0.30 + uni.uGlow.value * 0.45) * (1 - uni.uFocus.value.w) : 0;
    const ru = this.rays.uniforms;
    ru.d.value = this.main.depthTexture; ru.k.value = k; ru.sun.value.set(s.x * 0.5 + 0.5, s.y * 0.5 + 0.5);
    if (k > 0) this.draw(this.rays, this.ray); else { gl.setRenderTarget(this.ray); gl.clear(true, false, false); }
    const c = this.comp.uniforms;
    c.t.value = this.main.texture; c.b.value = this.b.texture; c.r.value = this.ray.texture; c.px.value.set(1 / this.main.width, 1 / this.main.height);
    this.draw(this.comp, null);
  }
}

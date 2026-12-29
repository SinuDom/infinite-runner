/** Keeps every moving thing on screen in step with the world, whether it comes from the rules or over the wire. */
import * as THREE from 'three';
import { settings } from '../game/settings.ts';
import { clamp, clamp01, damp, dist3d, hypot, lerp, rng, smoothstep, TAU } from '../core/math.ts';
import { cartPoint, heldTool, ladderOf, lineOf, ropeLength } from '../sim/actions.ts';
import { HANDLES, HOOKS, RING } from '../sim/cart.ts';
import type { Phys } from '../sim/phys.ts';
import { AVAL, SPOTS } from '../sim/sim.ts';
import { SEAT } from '../sim/trouble.ts';
import { PORTERS, PS, Tool, WS, type GameEvent, type PlayerDyn, type World } from '../sim/types.ts';
import { LIFTS, TOWER } from '../world/layout.ts';
import { DARK_GAPS, DECKS, deckPoint, GAP_W, waterLevel, type Props } from '../world/props.ts';
import { nearestRoute, ROUTE, ROUTE_LENGTH, sampleAt } from '../world/route.ts';
import type { Terrain } from '../world/terrain.ts';
import { Builder, M, paintMaterial } from './builder.ts';
import { CartModel, Rope, ropeMaterial, toolModels } from './cartmodel.ts';
import { CORNERS, rigPoint } from '../sim/carry.ts';
import { CarryView } from './carry.ts';
import { GiantView } from './giant.ts';
import { Birds, WolfModel } from './critters.ts';
import { uni } from './env.ts';
import { Avalanche, Flames, IceCracks, K, Particles, Rocks, Trail, Weather } from './fx.ts';
import { Porter, type Drive } from './porter.ts';
import { cutRock } from './rocks.ts';
import type { Stage } from './stage.ts';
import { galeFx, Rolling, Storm, ThiefBird } from './trouble.ts';
import { C } from './structures.ts';
import { toonMaterial, type ToonMat } from './toon.ts';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export type Surface = 'grass' | 'wood' | 'stone' | 'snow' | 'ice' | 'water' | 'dirt';

/** Held handles shine in the colour of whoever holds them. */
const GRIPS = [[1, 0.46, 0.16], [0.16, 0.86, 0.80], [0.80, 0.40, 0.95], [1, 0.80, 0.22]];
export class Actors {
  cart: CartModel; porters: Porter[] = []; wolves: WolfModel[] = []; P: Particles; birds: Birds; rocks: Rocks; aval: Avalanche; ice: IceCracks; trail = new Trail(); weather: Weather; flames: Flames; storm: Storm; rolling: Rolling; thief: ThiefBird; giant: GiantView; carry: CarryView; gale = 0;
  tools: THREE.Object3D[] = []; private tm: ReturnType<typeof toolModels>; private ropes: { tie: Rope; line: Rope; line2: Rope; bell: Rope; toss: Rope }; private ropeMat: ToonMat; private toss: { a: number; b: THREE.Vector3; t: number } = null;
  private scraps: THREE.Object3D[] = []; private cages: { g: THREE.Object3D; plate: THREE.Object3D; id: number; k: number }[] = []; private rings: THREE.InstancedMesh; private uMarks = { value: 0 }; private ringK: Float32Array; private marks: THREE.Mesh; private fires: { on: number; f: Flames['list'][0] }[] = []; private gate = 0; private pull: THREE.Object3D;
  private lastStep: number[] = [0, 0, 0, 0]; private wheelD = 0; private smoke = 0; private together = 0; private eyes: { p: THREE.Vector3; t: number }[] = []; lantern = V(0, -999, 0); private wake = 0; private bellLift = 0; private prev: THREE.Vector3 = V(1e9); private lx = 0;
  gust = 0; private hintR = -1; drives: Drive[] = [];
  onStep: (p: number, x: number, y: number, z: number, s: Surface, run: boolean) => void = () => {};
  onRock: (x: number, y: number, z: number, cave: boolean, bolt: boolean) => void = () => {};
  constructor(public stage: Stage, public props: Props, public t: Terrain, public phys: Phys) {
    const sc = stage.scene, mat = stage.built.mat;
    this.cart = new CartModel(sc, mat); this.tm = toolModels(mat);
    for (const m of [...this.tm.rope, this.tm.wedge, this.tm.lantern, ...this.tm.pulley]) { sc.add(m); m.visible = false; }
    this.ropeMat = ropeMaterial(); const r = (n = 22, q = 0.028) => new Rope(sc, this.ropeMat, n, q); this.ropes = { tie: r(), line: r(12), line2: r(8), bell: r(14, 0.045), toss: r(16) };
    this.P = new Particles(sc); this.flames = new Flames(sc); this.weather = new Weather(sc); this.birds = new Birds(sc, props, t);
    this.rocks = new Rocks(sc, cutRock(7, 2, 6, [0.42, 1.9, 0.42], 0.2)); this.aval = new Avalanche(sc, t, AVAL); this.ice = new IceCracks(sc); this.storm = new Storm(sc, t); this.rolling = new Rolling(sc); this.thief = new ThiefBird(sc, mat);
    for (let i = 0; i < 4; i++) { const p = new Porter(i, sc); p.show(false); this.porters.push(p); } for (let i = 0; i < 5; i++) this.wolves.push(new WolfModel(sc));
    for (const f of stage.built.bigFlames) this.flames.list.push({ p: f.p, s: f.s, on: 1 });
    stage.built.fires.forEach((f) => { const q = { p: f.clone().add(V(0, 0.18, 0)), s: 1.05, on: 0 }; this.flames.list.push(q); const o = { on: 0, f: q }; this.fires.push(o); stage.built.lights.push({ x: f.x, y: f.y + 1.1, z: f.z, r: 12, c: [0.8, 0.47, 0.20], on: () => o.on }); });
    this.giant = new GiantView(stage, t); this.carry = new CarryView(sc, mat, this.cart); this.carry.build(phys, mat);
    this.statics(sc, mat); this.pull = this.tm.pulley[0];
  }
  private statics(sc: THREE.Object3D, mat: ToonMat) {
    const P = this.props, groups = new Map<number, Builder>();
    // Waystones: waist-high carved stones that change from orange to blue as the cart arrives.
    P.waystones.forEach((w) => { const k = w.id >> 2, b = groups.get(k) ?? new Builder(); groups.set(k, b); b.at(w.x, w.y, w.z, w.yaw + Math.PI / 2); b.ink(C.stoneD, M.stone).box(0, 0.04, 0, 0.86, 0.22, 0.72, 0.05); b.relic(w.s, w.id).lathe([[0.23, 0.12], [0.20, 0.34], [0.245, 0.66], [0.30, 0.88]], 9); b.ink(C.stone, M.stone).lathe([[0.30, 0.88], [0.36, 0.97], [0.31, 1.07], [0.20, 1.10], [0.001, 1.08]], 9, false); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.78; b.at(Math.cos(a) * 0.29, 1.07, Math.sin(a) * 0.29, -a); b.box(0, 0.06, 0, 0.09, 0.2, 0.17, 0.03, 0.5); b.pop(); } b.relic(w.s, 3).box(0, 0.97, 0, 0.75, 0.055, 0.75, 0.02); b.pop(); });
    for (const b of groups.values()) { const m = b.mesh(mat); m.userData.far = 150; sc.add(m); }
    const an = new Map<number, Builder>(); P.anchors.forEach((a) => { const k = Math.round(a.s / 90), b = an.get(k) ?? new Builder(); an.set(k, b); const q = sampleAt(a.s); b.at(a.x, a.y, a.z, Math.atan2(q.x - a.x, q.z - a.z)); b.ink(C.stoneD, M.stone).lathe([[0.30, -0.5], [0.29, 0.1], [0.22, 0.24], [0.21, 0.92], [0.27, 0.98], [0.26, 1.12], [0.15, 1.2], [0.001, 1.2]], 9); b.ink(C.iron, M.metal).lathe([[0.235, 0.66], [0.245, 0.66], [0.245, 0.76], [0.235, 0.76]], 9, false); b.tube(Array.from({ length: 13 }, (_, i) => [Math.cos((i / 12) * TAU) * 0.11, 0.62 + Math.sin((i / 12) * TAU) * 0.11, 0.27] as [number, number, number]), 0.022, 5); b.pop(); });
    for (const b of an.values()) { const m = b.mesh(mat); m.userData.far = 120; sc.add(m); }
    // Pale ring of light on each post: orange while free, blue while in use.
    const g = new THREE.TorusGeometry(0.262, 0.024, 5, 18); g.rotateX(Math.PI / 2); this.ringK = new Float32Array(P.anchors.length); g.setAttribute('aOn', new THREE.InstancedBufferAttribute(this.ringK, 1));
    this.rings = new THREE.InstancedMesh(g, toonMaterial({ name: 'anchorRing', uniforms: { uMarks: this.uMarks }, vhead: 'attribute float aOn; varying float vOn; varying float vRa;', vlocal: 'vOn = aOn; vRa = atan(position.z, position.x);', fhead: 'varying float vOn; varying float vRa; uniform float uMarks;', frag: 'if (uMarks > 0.5 && vOn < 0.5 && fract(vRa * 0.95493 + 0.25) > 0.55) discard; albedo = vec3(0.2); emit = mix(vec3(1.0, 0.70, 0.36), vec3(0.45, 0.88, 1.0), vOn) * (0.75 + 0.15 * sin(uTime * 2.0 + wp.x)); haze = 1.0;', depth: false }), P.anchors.length); P.anchors.forEach((a, i) => this.rings.setMatrixAt(i, new THREE.Matrix4().makeTranslation(a.x, a.y + 1.05, a.z))); this.rings.frustumCulled = false; sc.add(this.rings);
    // Scraps of bronze, some of them in iron cages.
    P.scraps.forEach((s) => {
      const b = new Builder(); b.R = rng(s.id + 3); b.ink(0xe0a040, M.metal); b.at(0, 0, 0, 0.4, 0.5); b.lathe([[0.001, -0.10], [0.15, -0.08], [0.17, 0.02], [0.12, 0.10], [0.001, 0.06]], 7, false, TAU * 0.8); b.pop(); b.at(0.13, 0.06, 0.05, 1, 0.3, 0.7); b.box(0, 0, 0, 0.20, 0.08, 0.13, 0.02); b.pop(); b.at(-0.12, -0.02, 0.08, 2, 0.8, 0.2); b.box(0, 0, 0, 0.15, 0.10, 0.10, 0.02, 0.6); b.pop(); b.ink(0xffd070, M.glow).lathe([[0.176, -0.03], [0.176, 0.005]], 7, false, TAU * 0.8);
      const m = b.mesh(mat); m.position.set(s.x, s.y, s.z); sc.add(m); this.scraps.push(m);
      if (s.kind !== 'plate') return;
      const c = new Builder(); c.ink(C.iron, M.metal); for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU, pts: [number, number, number][] = []; for (let k = 0; k <= 6; k++) { const q = k / 6; pts.push([Math.cos(a) * 0.62 * Math.cos(Math.max(0, q - 0.55) * 3.2), q * 1.7, Math.sin(a) * 0.62 * Math.cos(Math.max(0, q - 0.55) * 3.2)]); } c.tube(pts, 0.028, 5); } for (const y of [0.06, 0.85]) c.lathe([[0.60, y - 0.04], [0.66, y - 0.04], [0.66, y + 0.04], [0.60, y + 0.04]], 16, false); c.box(0, 1.72, 0, 0.16, 0.14, 0.16, 0.03);
      const cg = c.mesh(mat), base = this.t.height(s.x, s.z); cg.position.set(s.x, base, s.z); cg.userData.y = base; sc.add(cg);
      const p = new Builder(); p.relic(0, 2).lathe([[0.82, 0], [0.80, 0.10], [0.70, 0.15], [0.001, 0.15]], 16, false); p.ink(C.blue, M.glow).lathe([[0.60, 0.152], [0.54, 0.158]], 18, false); const pm = p.mesh(mat); pm.position.set(s.px, s.py, s.pz); pm.userData.y = s.py; sc.add(pm); const rim = new Builder(); rim.ink(C.stoneD, M.stone).lathe([[1.05, -0.1], [1.05, 0.06], [0.85, 0.08], [0.85, -0.1]], 16, false); const rm = rim.mesh(mat); rm.position.set(s.px, s.py, s.pz); sc.add(rm); this.cages.push({ g: cg, plate: pm, id: s.id, k: 0 });
    });
    // The round plate that receives the cart.
    const b = new Builder(); b.at(TOWER.e, TOWER.h, -TOWER.n); b.ink(C.stoneD, M.stone).lathe([[2.75, -0.05], [2.72, 0.02], [2.5, 0.03]], 30, false); for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU, s2 = ROUTE_LENGTH + 10; b.relic(s2, i); const q = (r: number, a2: number) => V(Math.cos(a2) * r, 0.025, Math.sin(a2) * r), a1 = a + TAU / 24; b.face([q(2.5, a), q(1.1, a), q(1.1, a1), q(2.5, a1)], [[i * 0.3, 0.05], [i * 0.3, 1.5], [i * 0.3 + 0.3, 1.5], [i * 0.3 + 0.3, 0.05]]); } b.ink(C.stone, M.stone).lathe([[1.1, 0.026], [0.001, 0.03]], 20, false); b.pop();
    const pm = b.mesh(paintMaterial({ frag: 'if (kind > 0.85 && kind < 0.95) { float awk = smoothstep(vColor.r * 1400.0 - 4.0, vColor.r * 1400.0 + 3.0, uWake); vec2 q2 = wp.xz - vec2(0.0, -880.0); float rr = length(q2), aa = atan(q2.y, q2.x); float ln = abs(fract(aa * 1.9099 + 0.35 * sin(rr * 3.2)) - 0.5); float g2 = (1.0 - smoothstep(0.03, 0.05, ln)) * step(1.2, rr) * step(rr, 2.35); g2 = max(g2, 1.0 - smoothstep(0.02, 0.04, abs(rr - 2.42))); g2 = max(g2, 1.0 - smoothstep(0.02, 0.04, abs(rr - 1.15))); albedo = vec3(0.68, 0.625, 0.51); emit = relicGlow(awk) * g2 * mix(0.55, 1.25, awk); }' })); sc.add(pm);
    // Safe stones of the dark bridge, and small arrows along the cave, answer only to the lantern.
    const mk = new Builder(); mk.ink(C.blue, M.matte); const d = DECKS.find((q) => q.id === 'dark'), yaw = Math.atan2(-(d.bx - d.ax), -(d.bz - d.az));
    for (let i = 0; i < 12; i++) { const q = (i + 0.5) / 12, gap = DARK_GAPS.find((w) => q > w.a - 0.03 && q < w.b + 0.03); for (const s of [-1, 1]) { const lat = s * 1.18 - (gap && gap.side === s ? s * GAP_W : 0), p = deckPoint(d, q, lat); mk.at(p.x, p.y + 0.012, p.z, yaw); mk.box(0, 0, 0, 0.10, 0.02, 0.62, 0.004); mk.box(0, 0, -0.42, 0.24, 0.02, 0.08, 0.004); mk.pop(); } }
    for (let s = SPOTS.hall - 6; s < SPOTS.exit; s += 5) { const p = sampleAt(s); if (p.bridge || !p.cave) continue; for (const e of [-1, 1]) { const x = p.x - p.tz * e * (p.w / 2 - 0.35), z = p.z + p.tx * e * (p.w / 2 - 0.35); mk.at(x, this.t.height(x, z) + 0.04, z, Math.atan2(-p.tx, -p.tz), Math.atan2(p.y - sampleAt(s - 1).y, 1)); mk.box(0, 0, 0, 0.08, 0.02, 0.4, 0.004); mk.box(0, 0, -0.27, 0.22, 0.02, 0.07, 0.004); mk.pop(); } }
    this.marks = mk.mesh(toonMaterial({ name: 'marks', color: true, transparent: true, depthWrite: false, frag: 'float ld = distance(wp, uLantern.xyz); float k = 1.0 - smoothstep(uLantern.w * 0.62, uLantern.w * 0.95, ld); if (k < 0.01) discard; albedo = vec3(0.0); emit = vec3(0.45, 0.92, 1.0) * (1.0 + 0.2 * sin(uTime * 2.5 + wp.x)); alpha = k; haze = 0.0;' }), false); sc.add(this.marks);
  }

  surface(x: number, y: number, z: number): Surface {
    for (const d of DECKS) if (d.id !== 'dark' && Math.abs(y - d.ay) < 2 && x > Math.min(d.ax, d.bx) - 1.6 && x < Math.max(d.ax, d.bx) + 1.6 && z > Math.min(d.az, d.bz) - 1.6 && z < Math.max(d.az, d.bz) + 1.6 && y > this.t.height(x, z) + 0.35) return 'wood';
    const w = waterLevel(x, z); if (w > -900 && y < w) return 'water';
    if (hypot(x - 51, z + 647) < 21.5 && Math.abs(y - 106) < 1) return 'ice';
    const T = this.t; if (T.mask(1, 2, x, z) > 0.5) return 'snow'; if (T.mask(2, 1, x, z) > 0.4 || y > 113 && z < -712) return 'stone'; if (T.mask(1, 1, x, z) > 0.45) return 'grass'; return T.mask(2, 3, x, z) > 0.35 ? 'dirt' : z < -355 && z > -545 ? 'stone' : 'dirt';
  }
  private dust(s: Surface) { return s === 'snow' ? 0xf0f5ff : s === 'ice' ? 0xd8ecf7 : s === 'stone' ? 0xb9b2a3 : s === 'grass' ? 0xa9b878 : s === 'water' ? 0xd6f0fa : 0xd8ab72; }

  /** World point of a player's feet. While gripping it always follows the cart on this screen. */
  place(w: World, p: PlayerDyn) {
    if (p.st === PS.Grip && p.handle >= 0 && p.t > 0.3) { const h = HANDLES[p.handle], q = cartPoint(w.cart, h.x, 0, h.z), f = this.phys.floor(q.x, q.y + 1.1, q.z, 2.6); return V(q.x, f > -900 ? f : q.y, q.z); }
    if (p.st === PS.Carry && p.t > 0.3 && p.handle >= 0) { const k = CORNERS[p.handle], q = rigPoint(w.rig, k.x, k.z), f = this.phys.floor(q.x, q.y + 1.3, q.z, 4); return V(q.x, f > -900 ? f : q.y, q.z); }
    if (p.st === PS.Ride && p.t > 0.3) { const q = cartPoint(w.cart, SEAT.x, SEAT.y, SEAT.z); return V(q.x, q.y, q.z); }
    return V(p.x, p.y, p.z);
  }
  private hy: number[] = [0, 0, 0, 0];
  update(w: World, me: number, dt: number, time: number, cam: THREE.Vector3) {
    const S = w.S, c = w.cart, sc = this.cart, mt = w.time;
    const wy = -cam.y; void wy;
    this.hintR = nearestRoute(c.x, c.y, c.z, this.hintR, 90); const route = ROUTE[this.hintR];
    // ---------------------------------------------------------------- cart and bell
    sc.loose = S.wheel ? S.wheel.i : -1; const rider = w.players.some((p) => S.players[p.id]?.on && p.st === PS.Ride); sc.clap = lerp(sc.clap, S.clapper && !rider ? 1 : 0, damp(4, dt)); sc.update(c, S.up, S.bell, dt, time);
    const e = S.end; this.bellLift = e.step >= 3 ? TOWER.hook : S.lift.frame === 3 ? lerp(this.bellLift, S.lift.y, damp(12, dt)) : 0; sc.bell.position.y = 2.44 + this.bellLift; sc.edge.visible = S.tipped; sc.edge.scale.setScalar(1 + 0.012 * Math.sin(time * 5));
    if (e.step >= 3) { const k = e.step >= 4 ? 0.34 * Math.exp(-Math.max(0, e.t - 0.5) * 0.09) * (e.t > 0.5 ? 1 : 0) : this.swing * 0.16; sc.bell.rotation.z = Math.sin((e.step >= 4 ? e.t - 0.5 : time) * 2.6) * k; sc.clapper.rotation.z = -Math.sin((e.step >= 4 ? e.t - 0.5 : time) * 2.6 - 0.6) * k * 1.6; } this.swing = Math.max(0, this.swing - dt * 0.25);
    const active = S.players.filter((p) => p.on), taken = w.players.filter((p) => S.players[p.id]?.on && p.st === PS.Grip).map((p) => p.handle), mine = w.players[me];
    for (let i = 0; i < 4; i++) { const h = cartPoint(c, HANDLES[i].x, 0.5, HANDLES[i].z), near = mine && dist3d(mine, h) < 9, free = !taken.includes(i) && !S.carry.step && !S.lift.line && !S.tipped && e.step === 0; const by = free ? undefined : w.players.find((p) => S.players[p.id]?.on && p.st === PS.Grip && p.handle === i); if (by) { const c0 = GRIPS[S.players[by.id].porter]; sc.setGlow(i, by.my > 0.3 ? 0.85 : by.my < -0.3 ? 0.7 : 0.28, V(c0[0], c0[1], c0[2])); } else sc.setGlow(i, free ? (S.runaway ? 0.25 : near ? 1 : 0.45) : 0, S.runaway ? V(1, 0.3, 0.15) : V(1, 0.80, 0.42)); }
    this.giant.update(w, dt, time, cam, S.carry.step ? w.rig.s : route.s, this.P); this.carry.update(w, this.phys, dt, time, cam, this.P);
    // ---------------------------------------------------------------- porters
    this.porters.forEach((q) => { q.act; }); const shown = new Set<number>(); this.drives.length = 0;
    for (const p of w.players) {
      const info = S.players[p.id]; if (!info?.on) continue; const m = this.porters[info.porter]; shown.add(info.porter);
      const at = this.place(w, p), hold = heldTool(w, p.id), slope = Math.asin(clamp(2 * (c.qy * c.qz - c.qw * c.qx) * -1, -1, 1)) * 57.3;
      const yaw = p.st === PS.Grip ? Math.atan2(-(-2 * (c.qx * c.qz + c.qw * c.qy)), -(-(1 - 2 * (c.qx * c.qx + c.qy * c.qy)))) : p.st === PS.Ride && p.t > 0.3 ? Math.atan2(2 * (c.qx * c.qz + c.qw * c.qy), 1 - 2 * (c.qx * c.qx + c.qy * c.qy)) + Math.PI : p.yaw;
      // Tiny steps in height are smoothed, so stairs do not shake the body.
      if (p.ground && (p.st === PS.Walk || p.st === PS.Grip || p.st === PS.Carry) && Math.abs(at.y - this.hy[p.id]) < 0.5) this.hy[p.id] = lerp(this.hy[p.id], at.y, damp(22, dt)); else this.hy[p.id] = at.y; at.y = this.hy[p.id];
      const grip = p.st === PS.Grip, going = grip && Math.abs(p.my) > 0.2, moving = Math.abs(c.speed) > 0.15;
      const d: Drive = { x: at.x, y: at.y, z: at.z, yaw, vx: grip ? c.vx : p.vx, vy: p.vy, vz: grip ? c.vz : p.vz, st: p.st, t: p.t, ground: p.ground, handle: p.handle, mx: p.mx, my: p.my, strain: clamp01(c.strain + (slope > 8 ? 0.25 : 0)), slip: going && !moving ? 0.7 : going && Math.sign(p.my) !== Math.sign(c.speed) ? 1 : 0, brace: (p.b & 4) !== 0, slope, stam: p.stam, hold: hold, floor: (x, z) => this.phys.floor(x, at.y + 0.75, z, 1.6) };
      if (p.st === PS.Carry && p.handle >= 0) { const e1 = CORNERS[p.handle], a1 = V(Math.sign(e1.x) * 0.6, 0, e1.z).applyMatrix4(this.carry.group.matrixWorld), m1 = rigPoint(w.rig, e1.x, e1.z); d.pole = { h: a1.y - at.y, side: -Math.sign(e1.x), load: w.rig.h, swing: this.carry.swing }; d.yaw = m1.yaw; d.x = at.x + (a1.x - m1.x) * 0.12; d.z = at.z + (a1.z - m1.z) * 0.12; }
      if (grip && p.handle >= 0) { const h = HANDLES[p.handle], a = cartPoint(c, h.x - 0.17, 1.07, h.bar), b = cartPoint(c, h.x + 0.17, 1.07, h.bar); d.hands = [V(a.x, a.y, a.z), V(b.x, b.y, b.z)]; }
      if (!grip && p.id !== me && mine && dist3d(p, mine) < 5) d.look = V(mine.x, mine.y + 1.5, mine.z);
      if (p.st === PS.BellRope) { d.yaw = Math.atan2(at.x - TOWER.e, at.z + TOWER.n); }
      if (p.st === PS.Lost && p.t > 2.4) { m.show(false); shown.delete(info.porter); continue; }
      m.show(Math.hypot(at.x - cam.x, at.y + 1.25 - cam.y, at.z - cam.z) > (p.id === me ? 0.8 : 1.5)); m.update(d, dt, time); this.drives[p.id] = d;
      // Steps: prints, dust and sound.
      const k = Math.floor(m.phase * 2), spd = hypot(d.vx, d.vz); if (k !== this.lastStep[p.id]) { this.lastStep[p.id] = k; if (p.ground && spd > 0.4 && (p.st === PS.Walk || grip || p.st === PS.Carry)) { const s = this.surface(at.x, at.y, at.z), sd = k ? 0.12 : -0.12, x = at.x + Math.cos(d.yaw) * sd, z = at.z - Math.sin(d.yaw) * sd; if (s === 'snow' || s === 'grass') this.trail.stamp(x, z, 0.24, s === 'snow' ? 0.9 : -0.55); this.onStep(p.id, at.x, at.y, at.z, s, spd > 4.2); if (spd > 4.2 || s === 'snow') this.P.burst(K.Puff, { x, y: at.y + 0.08, z }, s === 'snow' ? 2 : 1, 0.5, 0.5, [0.08, 0.28], 0.55, this.dust(s), { a: 0.6 }); if (s === 'water') this.P.burst(K.Flake, { x, y: at.y + 0.2, z }, 6, 1.4, 2.2, [0.05, 0.03], 0.5, 0xe8f8ff, { g: 9 }); } }
      if (grip && d.slip > 0.6 && Math.random() < dt * 9) { const s = this.surface(at.x, at.y, at.z); this.P.burst(K.Puff, { x: at.x, y: at.y + 0.06, z: at.z }, 1, 0.8, 0.5, [0.09, 0.32], 0.6, this.dust(s), { a: 0.6 }); }
      if (p.st === PS.Tumble && p.ground && spd > 2 && Math.random() < dt * 16) this.P.burst(K.Puff, { x: at.x, y: at.y + 0.1, z: at.z }, 1, 1, 0.9, [0.14, 0.5], 0.7, this.dust(this.surface(at.x, at.y, at.z)), { a: 0.7 });
      if ((p.st === PS.Pant || d.strain > 0.85 && going) && Math.random() < dt * 3) this.P.add(K.Flake, { x: m.headPos.x, y: m.headPos.y + 0.2, z: m.headPos.z }, [(Math.random() - 0.5) * 1.4, 1.5, (Math.random() - 0.5) * 1.4], [0.03, 0.02], 0.5, 0xbfe6f5, { g: 6 });
      if (route.zone >= 4 && at.y > 88 && Math.random() < dt * (spd > 3 || grip ? 1.1 : 0.35)) { const f = V(-Math.sin(d.yaw), 0, -Math.cos(d.yaw)); this.P.add(K.Puff, { x: m.headPos.x + f.x * 0.25, y: m.headPos.y + 0.05, z: m.headPos.z + f.z * 0.25 }, [f.x * 0.5, 0.18, f.z * 0.5], [0.05, 0.26], 1.1, 0xe6efff, { a: 0.35 }); }
    }
    this.porters.forEach((m, i) => { if (!shown.has(i)) m.show(false); });
    // ---------------------------------------------------------------- tools
    this.toolsUpdate(w, me, time, dt);
    // ---------------------------------------------------------------- wolves
    const zone = route.zone, fl = (x: number, z: number) => this.t.height(x, z);
    this.wolves.forEach((m, i) => { const q = w.wolves[i], on = !!q && q.st !== WS.Gone && !(q.st === WS.Creep && q.t < 0 && q.scares === 0 && q.sp === 0 && q.target < 0); m.show(on); if (on) { m.update(q, dt, time, fl, i); if (q.sp > 3 && Math.random() < dt * 8) this.P.burst(K.Puff, { x: q.x, y: q.y + 0.1, z: q.z }, 1, 0.5, 0.6, [0.1, 0.35], 0.6, 0xb59a68, { a: 0.6 }); if (q.st === WS.Leap || q.st === WS.Drag) this.trail.stamp(q.x, q.z, 0.4, -0.7); } });
    this.eyes = this.eyes.filter((q) => (q.t -= dt) > 0); for (const q of this.eyes) if (Math.random() < 0.5 && Math.sin(q.t * 5) > -0.85) for (const s of [-1, 1]) this.P.add(K.Flake, { x: q.p.x + s * 0.13 * Math.cos(q.t * 0.1), y: q.p.y, z: q.p.z + s * 0.08 }, [0, 0, 0], [0.055, 0.055], 0.09, 0xffe680, { drag: 0, a: 1 });
    // ---------------------------------------------------------------- hazards
    this.rocks.update(mt, (x, y, z, cave, bolt) => { if (bolt) { this.storm.bolt(x, y, z); this.P.burst(K.Spark, { x, y: y + 0.3, z }, 26, 6, 6, [0.09, 0.01], 0.7, 0xdfe4ff, { g: 10 }); } this.P.burst(K.Puff, { x, y: y + 0.3, z }, 14, 3.4, 2.2, [0.35, 1.3], 1.1, cave ? 0x8f9aa3 : 0xc9bda5, { a: 0.8 }); this.P.burst(K.Leaf, { x, y: y + 0.4, z }, 9, 4, 5, [0.09, 0.06], 1, cave ? 0x767f88 : 0xa59a84, { g: 13, drag: 0.1 }); this.onRock(x, y, z, cave, bolt); });
    this.storm.update(w, dt, time, cam, route.s, this.P); this.rolling.update(w, dt, cam, this.P); { let best: PlayerDyn = null, bd = 1e9; if (S.thief) for (const p of w.players) if (S.players[p.id]?.on) { const d = hypot(p.x - S.thief.tx, p.z - S.thief.tz); if (d < bd) { bd = d; best = p; } } this.thief.update(w, dt, time, best, this.P); }
    if (S.wheel && Math.random() < dt * 5) { const q = cartPoint(c, S.wheel.i % 2 ? 1.05 : -1.05, 0.5, S.wheel.i < 2 ? -1.08 : 1.08); this.P.add(K.Star, q, [(Math.random() - 0.5), 1, (Math.random() - 0.5)], [0.15, 0.02], 0.6, 0xffc46a); }
    this.aval.update(S.aval ? mt - S.aval.t0 : 0, !!S.aval, this.P, dt); this.ice.update(S.ice.t, S.ice.broken, c.x, c.z, dt);
    // ---------------------------------------------------------------- places that react
    if (this.gate !== S.gate) this.gate = clamp01(this.gate + Math.sign(S.gate - this.gate) * dt * 0.7); const go = smoothstep(0, 1, this.gate) * 1.75 + (this.gate >= 1 ? 0 : Math.sin(this.gate * 9) * 0.05 * this.gate); this.stage.built.gate.forEach((g, i) => { g.rotation.y = (i ? -1 : 1) * go; });
    this.fires.forEach((f, i) => { f.on = lerp(f.on, S.campMask >> i & 1 ? 1 : 0, damp(1.6, dt)); f.f.on = f.on; if (f.on > 0.5 && dist3d(f.f.p, cam) < 60 && Math.random() < dt * 7) this.P.add(K.Spark, { x: f.f.p.x + (Math.random() - 0.5) * 0.5, y: f.f.p.y + 0.7, z: f.f.p.z + (Math.random() - 0.5) * 0.5 }, [(Math.random() - 0.5) * 0.6, 1.4 + Math.random(), (Math.random() - 0.5) * 0.6], [0.035, 0.008], 1.6, 0xffa040, { g: -0.4 }); if (f.on > 0.5 && dist3d(f.f.p, cam) < 160 && Math.random() < dt * 1.6) this.P.add(K.Puff, { x: f.f.p.x, y: f.f.p.y + 1.5, z: f.f.p.z }, [0, 1.3, 0], [0.18, 1.0], 3.6, 0x9b9aa8, { a: 0.35, g: -0.05 }); });
    this.smoke -= dt; if (this.smoke < 0) { this.smoke = 0.42; for (const s of this.stage.built.smoke) if (dist3d(s, cam) < 260) this.P.add(K.Puff, s, [0.1, 1.7, 0], [0.45, 2.6], 7, 0xc9c6cf, { a: 0.55, g: -0.08, drag: 0.25 }); }
    for (const q of this.cages) { const on = S.open >> q.id & 1 || S.scraps >> q.id & 1; q.k = lerp(q.k, on ? 1 : 0, damp(4, dt)); q.g.position.y = q.g.userData.y + q.k * 1.75; q.plate.position.y = q.plate.userData.y + 0.03 - (S.open >> q.id & 1 ? 0.10 : 0); }
    const lit = S.tools[Tool.Lantern].st === 'held';
    this.scraps.forEach((m, i) => { const s = this.props.scraps[i], got = S.scraps >> i & 1, d = Math.hypot(this.lantern.x - s.x, this.lantern.z - s.z), show = !got && (s.kind !== 'lantern' || (lit && d < 11)); m.visible = show && dist3d(s, cam) < 130; if (!m.visible) return; m.rotation.y = time * 1.3 + i; m.position.y = s.y + Math.sin(time * 2 + i) * 0.07; m.scale.setScalar(s.kind === 'lantern' ? 1.35 * clamp01((11 - d) / 3) : 1.35); if (Math.random() < dt * 2.2) this.P.add(K.Star, { x: s.x + (Math.random() - 0.5) * 0.5, y: s.y + (Math.random() - 0.3) * 0.5, z: s.z + (Math.random() - 0.5) * 0.5 }, [0, 0.25, 0], [0.10, 0.02], 0.8, 0xffd27a, { vr: 0 }); });
    P: { const n = this.props.anchors.length; for (let i = 0; i < n; i++) this.ringK[i] = S.rope.anchor === i ? 1 : 0; this.rings.geometry.attributes.aOn.needsUpdate = true; this.uMarks.value = settings.marks ? 1 : 0; }
    // ---------------------------------------------------------------- wheels: ruts, dust, spray
    const moved = this.prev.x > 1e8 ? 0 : hypot(c.x - this.prev.x, c.z - this.prev.z); this.prev.set(c.x, c.y, c.z); this.wheelD += moved < 3 ? moved : 0; const s0 = this.surface(c.x, c.y + 0.1, c.z), sp = Math.hypot(c.vx, c.vz);
    if (this.wheelD > 0.16 && S.lift.ph !== 'up') { this.wheelD = 0; for (const [x, z] of [[-0.86, 1.08], [0.86, 1.08]]) { const q = cartPoint(c, x, 0, z), s = this.surface(q.x, q.y + 0.1, q.z); if ((s === 'snow' || s === 'grass') && Math.abs(q.y - this.t.height(q.x, q.z)) < 0.5) this.trail.stamp(q.x, q.z, s === 'snow' ? 0.21 : 0.26, s === 'snow' ? 1 : -0.85); } }
    const push = taken.length >= active.length && active.length > 0 && w.players.filter((p) => S.players[p.id]?.on).every((p) => p.st === PS.Grip && p.my > 0.3) && sp > 0.4; this.together = push ? this.together + dt : 0;
    if (sp > 0.6 && !S.lift.line && Math.random() < dt * (2 + sp * 2.5 + (this.together > 3 ? 9 : 0) + (S.runaway ? 22 : 0))) { const q = cartPoint(c, Math.random() < 0.5 ? -0.86 : 0.86, 0.05, 1.15); this.P.burst(K.Puff, q, 1, 0.5, 0.6 + sp * 0.1, [0.10, 0.36 + sp * 0.06], 0.8, this.dust(s0), { a: 0.65 }); }
    // ---------------------------------------------------------------- grass, wind, light
    const bend = this.stage.grass.bend.value; let bi = 0; for (const p of w.players) if (S.players[p.id]?.on && bi < 4) { const d = this.drives[p.id]; if (d) bend[bi++].set(d.x, d.y, d.z, p.st === PS.Tumble ? 1.0 : 0.62); } while (bi < 4) bend[bi++].set(0, -999, 0, 0);
    for (const [i, z] of [[4, -0.9], [5, 0.9]]) { const q = cartPoint(c, 0, 0, z); bend[i].set(q.x, q.y, q.z, 1.45); } for (let i = 0; i < 2; i++) { const q = w.wolves[i]; if (q && q.st !== WS.Gone) bend[6 + i].set(q.x, q.y, q.z, 0.7); else bend[6 + i].set(0, -999, 0, 0); }
    const g = mt % 12, n = -cam.z, shelf = n > 378 && n < 416 && cam.x > 34 && cam.x < 90 && cam.y > 40, steps = n > 762 && n < 820 && cam.y > 120, windy = shelf || steps, W = uni.uWind.value, base = zone === 4 ? 0.75 : zone === 2 ? 0.7 : zone === 5 ? 0.6 : 0.45; let str = base + 0.25 * Math.sin(time * 0.31) * Math.sin(time * 0.17), gs = 0, wx = 0.94, wz = 0.33;
    if (windy) { if (shelf) { wx = 0.25; wz = 0.97; } else { wx = 1; wz = 0.05; } if (g > 7 && g < 9) str = 1.1 + Math.sin(time * 9) * 0.15; if (g >= 9) { str = 1.3; gs = clamp01((g - 9) * 3) * clamp01((12 - g) * 3); } }
    this.gale = galeFx(w, dt, cam, route, this.P); if (this.gale > 0.02) { wx = -route.tx; wz = -route.tz; str = 0.8 + this.gale * 0.6; gs = Math.max(gs, this.gale); } if (this.storm.inside > 0.1) { wx = route.tx; wz = route.tz; str = Math.max(str, 1.1); gs = Math.max(gs, this.storm.inside * 0.45); }
    if (e.step === 4 && e.t > 0.5) { const r = Math.pow(e.t - 0.5, 1.5) * 24, dd = Math.abs(Math.hypot(cam.x, cam.y - 160, cam.z + 880) - r); if (dd < 40) gs = Math.max(gs, 1 - dd / 40); uni.uWave.value.set(0, TOWER.h + 11, -TOWER.n, r); } else uni.uWave.value.w = 0;
    this.gust = gs; W.x = lerp(W.x, wx, damp(1.5, dt)); W.y = lerp(W.y, wz, damp(1.5, dt)); W.z = lerp(W.z, str, damp(3, dt)); W.w = lerp(W.w, gs, damp(6, dt));
    if (gs > 0.3 && Math.random() < dt * 40) { const a = V((Math.random() - 0.5) * 16, Math.random() * 5, (Math.random() - 0.5) * 16).add(cam); this.P.add(K.Leaf, a, [wx * 11, 0.3, wz * 11], [0.07, 0.07], 1.1, zone === 5 ? 0xf4f7ff : 0x9aa95a, { drag: 0, vr: 9 }); }
    this.wake = Math.max(e.step >= 1 ? ROUTE_LENGTH + 40 : 0, lerp(this.wake, S.best + 1.5, damp(3, dt))); uni.uWake.value = this.wake;
    const cs = route.s, snow = smoothstep(SPOTS.exit - 10, SPOTS.exit + 40, cs) * (cs > ROUTE_LENGTH - 180 ? 0.35 : 0.8); this.weather.set(snow, zone === 1 ? 1 : 0, zone === 0 ? 1 : zone === 5 ? 0.6 : zone === 2 ? 0.4 : 0, route.s < 800 && this.storm.near > 0.35 ? clamp01((this.storm.near - 0.35) * 0.9 + this.storm.inside) * 0.9 : 0);
    this.birds.update(dt, time, cam); this.flames.update(cam); this.P.update(dt); void me;
  }
  swing = 0;

  private toolsUpdate(w: World, me: number, time: number, dt: number) {
    const S = w.S, c = w.cart, T = this.tm; for (const m of [...T.rope, T.wedge, T.lantern, ...T.pulley]) m.visible = false;
    const long = S.up & 4 ? 1 : 0, rat = S.up & 8 ? 1 : 0, M4 = new THREE.Matrix4(), cg = this.cart.group.matrixWorld;
    const put = (m: THREE.Object3D, mt: THREE.Matrix4) => { m.visible = true; mt.decompose(m.position, m.quaternion, m.scale); m.scale.setScalar(1); };
    const models = [T.rope[long], T.wedge, T.lantern, T.pulley[rat]]; let lan: THREE.Vector3 = null, lr = 0; this.ropeMat.uniforms.uTight.value = 0;
    S.tools.forEach((t, i) => {
      const m = models[i]; if (S.end.step >= 3 && i === Tool.Pulley && t.st === 'hook') { /* back on the cart */ }
      if (t.st === 'hook') { const h = HOOKS[i], yaw = i === Tool.Wedge ? Math.PI / 2 : i === Tool.Lantern ? 0 : 0; put(m, M4.multiplyMatrices(cg, new THREE.Matrix4().makeRotationY(yaw).setPosition(h.x + (i === Tool.Wedge ? 0.12 : i === Tool.Pulley || i === Tool.Rope ? -0.02 : 0), h.y - (i === Tool.Wedge ? 0.30 : 0), h.z))); if (i === Tool.Lantern) { lan = m.position.clone(); lr = 5.5; m.rotation.z += this.cart.sway.z * 2; } }
      else if (t.st === 'held') {
        const p = w.players[t.p], info = S.players[t.p]; if (!p || !info) return; const pm = this.porters[info.porter]; if (!pm.rig.group.visible) return;
        if ((p.st === PS.Walk || p.st === PS.Pant || p.st === PS.GetUp || (p.st === PS.Sit && i === Tool.Lantern)) && !(i !== Tool.Lantern && p.st !== PS.Walk)) { const q = V(0, -0.10, 0).applyMatrix4(pm.handR), yaw = pm.yaw; m.visible = true; m.position.copy(q); m.quaternion.setFromEuler(new THREE.Euler(i === Tool.Lantern ? Math.sin(time * 6 + p.x) * 0.06 : 0, yaw + (i === Tool.Wedge ? Math.PI / 2 : 0), 0)); m.scale.setScalar(1); if (i === Tool.Wedge) m.position.y -= 0.22; }
        else put(m, M4.multiplyMatrices(pm.backM, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, i === Tool.Rope ? Math.PI / 2 : 0, 0)).setPosition(0, i === Tool.Wedge ? -0.12 : 0.12, 0.30)));
        if (i === Tool.Lantern) { lan = m.position.clone(); lr = 13; }
      } else if (t.st === 'ground') { m.visible = true; m.position.set(t.x, t.y + (i === Tool.Wedge ? 0 : i === Tool.Rope ? 0.12 : 0.44), t.z); m.quaternion.setFromEuler(new THREE.Euler(0, t.x * 3, i === Tool.Rope ? Math.PI / 2 : 0)); m.scale.setScalar(1); if (i === Tool.Lantern) { lan = m.position.clone(); lr = 9; } if (Math.random() < dt * 1.5) this.P.add(K.Star, { x: t.x, y: t.y + 0.6, z: t.z }, [0, 0.4, 0], [0.12, 0.02], 0.8, 0xfff0c0); }
      else if (t.st === 'gone') { if (S.thief && this.thief.on && S.thief.tool === i && S.thief.st < 3) { m.visible = true; m.position.copy(this.thief.feet); m.quaternion.setFromEuler(new THREE.Euler(0, time, 0.3)); m.scale.setScalar(1); } }
      else if (i === Tool.Wedge) { const sgn = c.speed < 0 || true ? 1 : -1; put(m, M4.multiplyMatrices(cg, new THREE.Matrix4().makeRotationY(Math.PI).setPosition(0.86, 0.0, sgn * 1.68))); }
      else if (i === Tool.Pulley) { const f = S.lift.frame; if (f) { const p = this.liftTop(f); m.visible = true; m.position.copy(p); m.quaternion.setFromEuler(new THREE.Euler(0, Math.PI / 2, 0)); m.scale.setScalar(1.5); m.children.length; } }
    });
    // Lantern light, breathing a little.
    if (lan) { const f = 0.94 + 0.06 * Math.sin(time * 11) * Math.sin(time * 7.3); this.lantern.copy(lan); uni.uLights.value[0].set(lan.x, lan.y - 0.1, lan.z, lr * (0.985 + 0.015 * f)); uni.uLightCol.value[0].set(1.05 * f, 0.74 * f, 0.38 * f); uni.uLantern.value.set(lan.x, lan.y, lan.z, S.tools[Tool.Lantern].st === 'held' ? 12 : 5); } else { uni.uLights.value[0].set(0, -999, 0, 1); uni.uLantern.value.set(0, -999, 0, 1); }
    // The rope between cart, post and hand.
    const R = this.ropes, fl = (x: number, z: number) => this.t.height(x, z), rt = S.tools[Tool.Rope], hand = (id: number) => { const i = S.players[id]; return V(0, -0.05, 0).applyMatrix4(this.porters[i.porter].handR); }; R.tie.hide();
    const ring = cartPoint(c, RING.x, RING.y - 0.08, RING.z), post = S.rope.anchor >= 0 ? this.props.anchors[S.rope.anchor] : null, ends: THREE.Vector3[] = []; if (S.rope.cart) ends.push(V(ring.x, ring.y, ring.z)); if (post) ends.push(V(post.x, post.y + 0.70, post.z)); if (ends.length === 1 && rt.st === 'held') ends.push(hand(rt.p));
    if (ends.length === 2) { const d = ends[0].distanceTo(ends[1]), L = ropeLength(w), slack = Math.max(0, L - d); R.tie.set(ends, Math.min(2.4, Math.sqrt(0.375 * slack * Math.max(1, d)) * 0.8), fl); this.ropeMat.uniforms.uTight.value = post && S.rope.cart ? clamp01(1 - slack / 1.2) : 0; }
    // Lift lines.
    R.line.hide(); R.line2.hide(); if (S.lift.frame) { const top = this.liftTop(S.lift.frame), l = lineOf(S.lift.frame, 0), pulling = w.players.filter((p) => p.st === PS.Line && S.players[p.id]?.on); let low = V(l.x, l.y + 0.15, l.z); const pts = [top.clone().add(V(0, -0.1, 0.2))]; if (S.lift.frame === 3) pts.push(V(l.x + 1.4, l.y + 3.2, l.z - 0.5)); if (pulling.length) { pulling.sort((a, b) => a.handle - b.handle); for (const p of pulling) pts.push(hand(p.id)); const q = pulling[pulling.length - 1]; low = V(q.x, q.y + 0.1, q.z + 0.8); } else pts.push(V(l.x, l.y + 1.3, l.z)); pts.push(low); R.line.set(pts, 0); const up = S.lift.frame === 3 ? V(TOWER.e, TOWER.h + 2.52 + this.bellLift, -TOWER.n) : S.lift.line ? (() => { const q = cartPoint(c, 0, 2.62, 0); return V(q.x, q.y, q.z); })() : V(top.x, LIFTS[S.lift.frame - 1].bottom + 2.9, top.z); if (S.end.step < 3) R.line2.set([top.clone().add(V(0, -0.35, 0)), up], 0); }
    if (S.end.step === 3) { const y = TOWER.h + 1.0 + this.bellLift, sw = Math.sin(time * 2.6) * this.swing * 0.5; R.bell.set([V(TOWER.e, y, -TOWER.n), V(TOWER.e + sw, TOWER.h + 0.5, -TOWER.n)], 0); } else R.bell.hide();
    if (this.toss) { this.toss.t += dt; const k = clamp01(this.toss.t / 0.35), a = hand(this.toss.a), b = a.clone().lerp(this.toss.b, k); b.y += Math.sin(k * Math.PI) * 1.4; R.toss.set([a, b], 0.3 * (1 - k)); if (this.toss.t > 0.9) this.toss = null; } else R.toss.hide(); void me; void ladderOf;
  }
  liftTop(f: number) { return f === 3 ? V(TOWER.e, TOWER.h + 13.0, -TOWER.n) : V(LIFTS[f - 1].e, LIFTS[f - 1].top + 4.62, -LIFTS[f - 1].n); }

  /** Forget everything that belonged to the last run. */
  reset(phys: Phys) { this.phys = phys; this.wake = 0; this.gate = 0; this.bellLift = 0; this.hintR = -1; this.giant.reset(); this.prev.set(1e9, 0, 0); this.eyes.length = 0; this.toss = null; this.swing = 0; this.finale = 0; this.cages.forEach((c) => { c.k = 0; }); this.fires.forEach((f) => { f.on = 0; }); this.ice.k = this.ice.hole = 0; this.rocks.clear(); this.storm.s = -999; this.storm.near = this.storm.inside = 0; uni.uWave.value.w = 0; }
  event(e: GameEvent, w: World) {
    this.giant.event(e, w, this.P); this.carry.event(e, w, this.P);
    const S = w.S, por = (id: number) => this.porters[S.players[id]?.porter ?? 0], P = this.P, at = { x: e.x ?? w.cart.x, y: e.y ?? w.cart.y, z: e.z ?? w.cart.z };
    const all = (f: (p: Porter, id: number) => void) => S.players.forEach((q) => q.on && f(this.porters[q.porter], q.id)), dust = (x: number, y: number, z: number) => this.dust(this.surface(x, y, z));
    switch (e.k) {
      case 'shove': por(e.p).play('shove'); break;
      case 'shoved': case 'bonk': por(e.p).play('stagger'); P.burst(K.Star, at, 10, 2.4, 1.6, [0.16, 0.02], 0.6, 0xfff3c0); por(e.p).face(3, 0.6); break;
      case 'tickle': por(e.p).face(4, 1.2); break;
      case 'handopen': case 'unseen': all((p) => p.face(4, 1.6)); break;
      case 'glare': case 'quake': case 'twitch': case 'belldrop': case 'eye': all((p) => p.face(e.k === 'eye' ? 5 : 3, 1.4)); break;
      case 'loaded': all((p) => p.play('cheer')); break;
      case 'kneel': por(e.p).play('wedge'); break;
      case 'hup': por(e.p).play('heave'); break;
      case 'surge': for (const x of [-0.86, 0.86]) P.burst(K.Puff, cartPoint(w.cart, x, 0.1, 1.3), 3 + e.v, 1.6, 0.9, [0.14, 0.55 + e.v * 0.06], 0.7, dust(at.x, at.y - 1, at.z), { a: 0.7 }); if (e.v > 2) P.burst(K.Star, cartPoint(w.cart, 0, 1.3, 1.4), 3 + e.v * 2, 2.2, 2.2, [0.14, 0.02], 0.7, [0xffd27a, 0xffeeb8], {}, 0.8); break;
      case 'bolts': this.rocks.start(e.a, false, true); break;
      case 'aboard': case 'clapperheld': por(e.p).face(4, 1.4); break;
      case 'stood': all((p) => p.face(4, 1.6)); P.burst(K.Star, at, 12, 2.4, 2, [0.14, 0.02], 0.8, 0xfff3c0, {}, 1); break;
      case 'deflect': case 'rollhit': P.burst(K.Leaf, at, 12, 4, 4, [0.12, 0.08], 0.9, 0xa59a84, { g: 11 }); P.burst(K.Puff, at, 8, 2.4, 1.4, [0.3, 1.2], 0.9, 0xc9bda5, { a: 0.7 }); break;
      case 'wheelfixed': P.burst(K.Star, at, 14, 2, 2.4, [0.14, 0.02], 0.8, 0xffd27a); all((p) => p.face(4, 1.2)); break;
      case 'caught': case 'shooed': por(e.p).play('cheer'); P.burst(K.Star, at, 10, 2, 2, [0.14, 0.02], 0.8, 0xffd27a); P.burst(K.Feather, at, 16, 2.4, 2.4, [0.10, 0.10], 2.4, [0x33405f, 0x4f86ad, 0xf3eee2], { g: 1.2, drag: 1.6 }); break;
      case 'stolen': case 'hop': P.burst(K.Feather, at, 6, 1.6, 1.6, [0.10, 0.10], 2.2, [0x33405f, 0x4f86ad], { g: 1.2, drag: 1.6 }); if (e.k === 'stolen') all((p) => p.face(5, 1.5)); break;
      case 'lost': all((p) => p.face(5, 60)); break;
      case 'wedge': P.burst(K.Puff, cartPoint(w.cart, 0.86, 0.1, 1.6), 5, 1, 0.8, [0.1, 0.4], 0.7, dust(at.x, at.y, at.z), { a: 0.7 }); break;
      case 'throw': por(e.p).play('throw'); this.toss = { a: e.p, b: V(e.x, e.y + 1.6, e.z), t: 0 }; break;
      case 'take': por(e.p).play('take'); break;
      case 'shout': por(e.p).play('shout', e.i); break;
      case 'scrap': por(e.p).play('cheer'); P.burst(K.Star, at, 14, 2.4, 2.6, [0.16, 0.02], 0.9, [0xffd27a, 0xffeeb8], { g: 3 }); break;
      case 'liftdone': case 'gate': case 'hung': all((p) => p.play('cheer')); break;
      case 'camp': if (e.v) all((p) => p.play('cheer')); P.burst(K.Spark, { x: e.x, y: e.y + 0.6, z: e.z }, 26, 1.6, 4, [0.06, 0.01], 1.5, 0xffa040, { g: 0.6 }); break;
      case 'waystone': P.burst(K.Star, { x: e.x, y: e.y + 0.9, z: e.z }, 12, 1.3, 1.8, [0.13, 0.02], 1.1, 0x8fe8ff, { g: -0.4 }); break;
      case 'buy': P.burst(K.Star, { x: w.cart.x, y: w.cart.y + 1.5, z: w.cart.z }, 18, 2.4, 2.4, [0.16, 0.02], 1, 0xffd27a, {}, 1.4); break;
      case 'land': { const n = Math.min(8, 2 + e.v * 1.5); P.burst(K.Puff, { x: e.x, y: e.y + 0.05, z: e.z }, n, 1.6, 0.5, [0.1, 0.42], 0.6, dust(e.x, e.y, e.z), { a: 0.7 }); break; }
      case 'thump': case 'yelp': P.burst(K.Puff, { x: e.x, y: e.y + 0.2, z: e.z }, 6, 1.8, 1.2, [0.14, 0.5], 0.7, dust(e.x, e.y, e.z), { a: 0.7 }); break;
      case 'splash': P.burst(K.Flake, at, 26 * (e.v ?? 1), 2.5 + (e.v ?? 1), 5 + (e.v ?? 1), [0.10, 0.05], 0.9, 0xe8f8ff, { g: 11 }, 0.8); P.burst(K.Puff, at, 8, 2, 2, [0.3, 1.1], 0.8, 0xe3f5fc, { a: 0.7 }); break;
      case 'impact': {
        const v = e.v; this.cart.hit(v, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.5); if (v > 1.4) for (let i = 0; i < Math.min(3, Math.floor(v)); i++) P.add(K.Ring, at, [0, 0, 0], [0.7, 3 + v * 2.2 + i * 1.6], 0.7 + i * 0.16 + v * 0.05, 0xfff4da, { a: Math.min(0.7, 0.18 + v * 0.10) * (1 - i * 0.25), drag: 0 });
        if (v > 1.8) { const s = this.surface(w.cart.x, w.cart.y + 0.1, w.cart.z); P.burst(K.Puff, { x: w.cart.x, y: w.cart.y + 0.2, z: w.cart.z }, Math.min(16, 4 + v * 2), 2.4, 1.4, [0.2, 0.9], 0.9, this.dust(s), { a: 0.75 }, 1.4); if (v > 3) P.burst(K.Spark, at, 14, 4, 3, [0.05, 0.01], 0.5, 0xffc060, { g: 9 }, 0.8); } break; }
      case 'noise': if (e.v < 9) P.add(K.Ring, at, [0, 0, 0], [0.3, 1.4], 0.6, 0xfff4da, { a: 0.2, drag: 0 }); break;
      case 'warn': case 'react': this.zoneFx(e.k === 'react', e.i, w); break;
      case 'birds': this.birds.startle(at.x, at.y, at.z); P.burst(K.Feather, { x: at.x, y: at.y + 1.5, z: at.z }, 12, 2.5, 2.5, [0.09, 0.09], 2.6, 0xf4f1e6, { g: 1.4, drag: 1.6 }, 2); break;
      case 'rocks': this.rocks.start(e.a, e.i === 3); break;
      case 'bite': P.burst(K.Leaf, { x: at.x, y: at.y + 1, z: at.z }, 8, 2.4, 2.4, [0.09, 0.07], 0.9, PORTERS[S.players[e.p]?.porter ?? 0].hex, { g: 6 }); break;
      case 'wolfscare': P.burst(K.Star, { x: at.x, y: at.y + 1.5, z: at.z }, 6, 1.5, 1.8, [0.14, 0.02], 0.6, 0xffe68a); P.burst(K.Puff, at, 7, 2, 0.8, [0.15, 0.5], 0.7, 0xb59a68, { a: 0.7 }); break;
      case 'buried': P.burst(K.Puff, { x: at.x, y: at.y + 1, z: at.z }, 30, 6, 4, [0.8, 3], 2, 0xf4f8ff, { a: 0.9 }, 3); break;
      case 'icebreak': this.ice.open(at.x, at.z); P.burst(K.Flake, at, 40, 4, 6, [0.12, 0.05], 1.1, 0xe8f8ff, { g: 11 }, 2); P.burst(K.Leaf, at, 16, 4, 5, [0.22, 0.12], 1.2, 0xcfeaf6, { g: 10 }, 2); break;
      case 'break': P.burst(K.Leaf, { x: at.x, y: at.y + 1.8, z: at.z }, 26, 3.6, 4.5, [0.16, 0.12], 1.8, [0xc98a3a, 0xe0a950], { g: 9 }, 0.6); P.burst(K.Spark, { x: at.x, y: at.y + 1.8, z: at.z }, 20, 4, 4, [0.07, 0.01], 1, 0xff9040, { g: 6 }); break;
      case 'righted': case 'linedrop': P.burst(K.Puff, at, 12, 2.4, 1, [0.2, 0.8], 0.9, dust(at.x, at.y, at.z), { a: 0.7 }, 1.3); break;
      case 'locked': P.burst(K.Star, { x: at.x, y: at.y + 0.2, z: at.z }, 34, 1.5, 3, [0.16, 0.02], 1.8, 0x8fe8ff, { g: -0.3 }, 2.6); all((p) => p.play('cheer')); break;
      case 'ringpull': por(e.p).play('ring'); this.swing = Math.max(this.swing, 0.35); break;
      case 'miss': this.swing = 1; break;
      case 'finalring': all((p) => p.play('ring')); this.swing = 1; this.finale = 1; break;
      case 'results': if (!S.lost) all((p) => p.play('cheer')); break;
      case 'spawn': P.burst(K.Puff, { x: e.x, y: e.y + 0.7, z: e.z }, 9, 1.4, 1.2, [0.2, 0.7], 0.7, 0xf4efe2, { a: 0.7 }); break;
    }
  }
  finale = 0;
  /** The mountain answers. */
  private zoneFx(big: boolean, z: number, w: World) {
    const c = w.cart, P = this.P, near = (r0: number, r1: number) => { const a = Math.random() * TAU, r = lerp(r0, r1, Math.random()), x = c.x + Math.cos(a) * r, zz = c.z + Math.sin(a) * r; return V(x, this.t.height(x, zz), zz); };
    if (z === 0) { if (big) { const trees = this.props.oaks.filter((o) => hypot(o.x - c.x, o.z - c.z) < 60).sort((a, b) => hypot(a.x - c.x, a.z - c.z) - hypot(b.x - c.x, b.z - c.z)); const t = trees[0] ?? { x: c.x + 12, y: c.y, z: c.z - 8, s: 1 }; this.birds.burst({ x: t.x, y: t.y + 5, z: t.z }); for (const q of trees.slice(0, 3)) P.burst(K.Leaf, { x: q.x, y: q.y + 5.5, z: q.z }, 18, 3, 2, [0.13, 0.12], 3, [0x6fa83f, 0x8fbf4a], { g: 1.2, drag: 1.4 }, 3); } this.birds.startle(c.x, c.y, c.z, big ? 60 : 0); }
    else if (z === 1) { for (let i = 0; i < (big ? 3 : 5); i++) { const b = this.props.bushes.concat(this.props.ferns).filter((q) => { const d = hypot(q.x - c.x, q.z - c.z); return d > 7 && d < 22; }), q = b.length ? b[(Math.random() * b.length) | 0] : near(9, 18); this.eyes.push({ p: V(q.x, this.t.height(q.x, q.z) + 0.75, q.z), t: 4 + Math.random() * 2 }); } }
    else if (z === 2) { for (let i = 0; i < 18; i++) { const p = near(3, 9); P.add(K.Leaf, { x: p.x, y: Math.max(p.y, c.y) + 3 + Math.random() * 5, z: p.z }, [0, -1, 0], [0.09, 0.09], 1.5, 0xb3a78f, { g: 12, drag: 0.1 }); } }
    else if (z === 3) { for (let i = 0; i < 26; i++) { const p = near(1, 9); P.add(K.Puff, { x: p.x, y: c.y + 5 + Math.random() * 3, z: p.z }, [0, -1.6, 0], [0.12, 0.5], 2.6, 0x7d8a95, { a: 0.6, g: 0.4, drag: 0.4 }); } }
    else if (z === 4) for (let i = 0; i < 24; i++) { const p = near(5, 26); P.add(K.Puff, { x: p.x, y: p.y + 0.6 + Math.random() * 2, z: p.z }, [0.8, -0.6, 1.4], [0.3, 1.5], 2.4, 0xf2f6ff, { a: 0.8 }); }
  }
}

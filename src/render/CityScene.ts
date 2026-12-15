import * as THREE from 'three';
import { MeshBuilder, hex } from './MeshBuilder';
import { toon } from './Materials';
import { FX_LAYER } from './PixelRenderer';
import { makeGroundTile, makeWallTexture, makeShingleTexture, makeFlatRoofTexture, makeShoreTexture, makeGlowTexture, SignAtlas } from './Textures';
import { Rng, fbm } from '@/core/math';
import { Kit, type MatKey } from './city/Kit';
import { buildStructure } from './city/Buildings';
import { propGeo, type PropGeo } from './city/Props';
import { buildBoat } from './city/Boats';
import { GroundBuilder, buildFence, buildWires } from './city/Ground';
import { MASK_RES, MASK_CELL, HALF, districtAt, type CityData, type DistrictId, type GroundKind, type Prop, type PropKind } from '@/world/CityData';

export interface EnvState {
  night: number; // 0 day .. 1 night
  wet: number;
  time: number; // seconds since start
  sunColor: THREE.Color;
  skyColor: THREE.Color;
  fogColor: THREE.Color;
  fogNear: number;
  fogFar: number;
  cloud: number;
  wind: THREE.Vector2;
}

const WATER_VERT = /* glsl */ `
  varying vec3 vWorld;
  varying float vViewZ;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    vec4 mv = viewMatrix * w;
    vViewZ = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const WATER_FRAG = /* glsl */ `
  uniform sampler2D tShore;
  uniform float uTime;
  uniform float uHalf;
  uniform vec3 uDeep;
  uniform vec3 uShallow;
  uniform vec3 uFoam;
  uniform vec3 uSky;
  uniform float uNight;
  uniform float uRain;
  uniform vec3 uFogColor;
  uniform float uFogNear;
  uniform float uFogFar;
  varying vec3 vWorld;
  varying float vViewZ;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

  void main() {
    vec2 uv = (vWorld.xz + uHalf) / (uHalf * 2.0);
    float d = (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) ? 1.0 : texture2D(tShore, vec2(uv.x, uv.y)).r;
    // Stepped time: water animates at 8 fps like hand-drawn sprite water.
    float t = floor(uTime * 8.0) / 8.0;
    vec2 cell = floor(vWorld.xz * 1.0);
    float depthT = smoothstep(0.0, 0.55, d);
    vec3 col = mix(uShallow, uDeep, floor(depthT * 4.0) / 4.0);
    // Foam bands rolling towards the shore.
    float wave = sin(d * 90.0 - t * 2.2 + hash(floor(vWorld.xz / 9.0)) * 0.8);
    float foam = step(0.94, wave) * step(d, 0.16) + step(d, 0.025);
    col = mix(col, uFoam, clamp(foam, 0.0, 1.0) * 0.85);
    // Glints: sparse, stepped, world-locked.
    float g = hash(cell + floor(t * 1.5));
    float glint = step(0.996 - uRain * 0.01, g) * (1.0 - uNight * 0.7);
    col += glint * vec3(0.9, 0.9, 0.85);
    // Rain ripples.
    col += step(0.985, hash(cell * 1.7 + floor(uTime * 12.0))) * uRain * 0.25;
    col = mix(col, col * uSky * 1.4, 0.25);
    float fog = smoothstep(uFogNear, uFogFar, vViewZ);
    gl_FragColor = vec4(mix(col, uFogColor, fog), 1.0);
  }
`;

/** Static geometry is merged per material in square chunks so off-screen parts are culled. */
const CHUNK = 160;
const PROP_CHUNK = 448;

/** Ground tint per district: makes each zone read differently at a glance. */
const DISTRICT_TINT: Record<DistrictId, [number, number, number]> = {
  valley: [1.16, 1.08, 0.66],
  northgate: [1.1, 1.0, 0.74],
  airfield: [1.08, 1.04, 0.78],
  palmcrest: [0.86, 1.1, 0.84],
  route9: [1.14, 1.02, 0.72],
  oldtown: [0.96, 1.02, 0.94],
  harbor: [0.88, 0.94, 0.88],
  beach: [1.16, 1.08, 0.78],
  flats: [1.24, 1.04, 0.64],
  point: [0.86, 0.96, 0.9],
  keys: [0.8, 1.12, 0.88],
  westreach: [1.04, 1.06, 0.82],
  aurelia: [1.02, 1.08, 0.8],
  cinder: [1.12, 1.0, 0.7],
  mosswood: [0.78, 1.1, 0.78],
  fortbell: [1.1, 1.04, 0.76],
  coquina: [0.92, 1.12, 0.86],
  gilded: [0.84, 1.14, 0.84],
  pelican: [1.0, 1.0, 0.86],
};

/** Half the side of the square of clouds kept around the camera. */
const CLOUD_R = 960;

const NO_SHADOW = new Set<PropKind>(['grassTuft', 'flowers', 'towel', 'runwayLight']);

interface Mover {
  update(time: number, env: EnvState): void;
}

interface Chunk {
  kit: Kit;
  chain: MeshBuilder;
}

export class CityScene {
  readonly group = new THREE.Group();
  private movers: Mover[] = [];
  private nightMaterials: { mat: THREE.MeshToonMaterial | THREE.MeshBasicMaterial; day: number; night: number }[] = [];
  private glowMaterials: THREE.MeshBasicMaterial[] = [];
  private wetMaterials: { mat: THREE.MeshToonMaterial; base: THREE.Color }[] = [];
  private waterMat!: THREE.ShaderMaterial;
  private wheel!: THREE.Group;
  private wheelLights!: THREE.InstancedMesh;
  private gondolas: THREE.Object3D[] = [];
  private beacon!: THREE.Mesh;
  private clouds!: THREE.InstancedMesh;
  /** Where the camera looks (clouds follow it around the bigger world). */
  readonly focus = new THREE.Vector3();
  private cloudData: { x: number; z: number; s: number }[] = [];
  private atlas = new SignAtlas();
  private mats = new Map<string, THREE.Material>();
  /** Instance slots of each prop (by index in city.props), for knocking them down. */
  private propSlots: { mesh: THREE.InstancedMesh; i: number; m: THREE.Matrix4; fx: boolean }[][] = [];
  private tintMats = new Map<number, THREE.Material>();
  /** Fences, rebuilt per chunk when a segment is broken. */
  private fenceChunks = new Map<string, { fences: number[]; meshes: THREE.Mesh[] }>();
  private fenceOf: string[] = [];
  private brokenFence = new Map<number, Set<number>>();
  private chainMat!: THREE.Material;

  constructor(readonly city: CityData) {
    this.buildGround();
    this.buildWater();
    this.buildStatics();
    this.buildProps();
    this.buildWires();
    this.buildLighthouse();
    this.buildFerrisWheel();
    this.buildBoats();
    this.buildClouds();
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && !o.layers.isEnabled(FX_LAYER)) {
        o.receiveShadow = true;
        o.castShadow = o.userData.castShadow !== false;
      }
    });
  }

  // ------------------------------------------------------------ helpers
  private add(geo: THREE.BufferGeometry, mat: THREE.Material, castShadow = true): THREE.Mesh {
    const m = new THREE.Mesh(geo, mat);
    m.userData.castShadow = castShadow;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    this.group.add(m);
    return m;
  }

  private glowMat(color: number, opacity = 1): THREE.MeshBasicMaterial {
    const m = new THREE.MeshBasicMaterial({ map: GLOW, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    this.glowMaterials.push(m);
    return m;
  }

  private surfaceMat(k: GroundKind): THREE.MeshToonMaterial {
    const key = `g:${k}`;
    let m = this.mats.get(key) as THREE.MeshToonMaterial | undefined;
    if (!m) {
      m = toon({ map: makeGroundTile(k), vertexColors: true });
      this.wetMaterials.push({ mat: m, base: new THREE.Color(1, 1, 1) });
      this.mats.set(key, m);
    }
    return m;
  }

  private kitMat(k: MatKey): THREE.Material {
    const key = `k:${k}`;
    let m = this.mats.get(key);
    if (m) return m;
    switch (k) {
      case 'stucco':
      case 'siding':
      case 'brick':
      case 'metal':
      case 'wood':
      case 'stone':
        m = toon({ map: makeWallTexture(k), vertexColors: true });
        break;
      case 'shingle':
        m = toon({ map: makeShingleTexture(), vertexColors: true });
        break;
      case 'flatroof':
        m = toon({ map: makeFlatRoofTexture(), vertexColors: true });
        break;
      case 'lit': {
        const t = toon({ vertexColors: true, emissive: new THREE.Color(0xffc470), emissiveIntensity: 0 });
        this.nightMaterials.push({ mat: t, day: 0, night: 0.95 });
        m = t;
        break;
      }
      case 'sign': {
        const tex = this.atlas.texture();
        const t = toon({ map: tex, emissive: new THREE.Color(0xffffff), emissiveMap: tex, emissiveIntensity: 0 });
        this.nightMaterials.push({ mat: t, day: 0, night: 0.75 });
        m = t;
        break;
      }
      case 'neon': {
        const b = new THREE.MeshBasicMaterial({ vertexColors: true });
        this.nightMaterials.push({ mat: b, day: 0.85, night: 1.35 });
        m = b;
        break;
      }
      default:
        m = toon({ vertexColors: true });
    }
    this.mats.set(key, m);
    return m;
  }

  // ------------------------------------------------------------- ground
  private buildGround(): void {
    const L = new GroundBuilder(this.city).build();
    // The land is the bottom layer: push it back in depth so nothing above it can fight with it.
    const landMat = toon({ map: makeGroundTile('grass'), vertexColors: true, polygonOffset: true, polygonOffsetFactor: 0.5, polygonOffsetUnits: 2 });
    applyLandTint(landMat, makeLandTint(this.city));
    this.wetMaterials.push({ mat: landMat, base: new THREE.Color(1, 1, 1) });
    this.add(L.land.build(), landMat, false).name = 'land';
    for (const [k, mb] of L.surf) if (!mb.empty) this.add(mb.build(), this.surfaceMat(k), false).name = `ground:${k}`;
    const paint = toon({ vertexColors: true });
    this.wetMaterials.push({ mat: paint, base: new THREE.Color(1, 1, 1) });
    this.add(L.paint.build(), paint, false);
    if (!L.solid.empty) this.add(L.solid.build(), toon({ vertexColors: true }));
    if (!L.wood.empty) this.add(L.wood.build(), this.kitMat('wood'));
    if (!L.pool.empty) this.add(L.pool.build(), new THREE.MeshBasicMaterial({ vertexColors: true }), false);
  }

  private buildWater(): void {
    this.waterMat = new THREE.ShaderMaterial({
      vertexShader: WATER_VERT,
      fragmentShader: WATER_FRAG,
      uniforms: {
        tShore: { value: makeShoreTexture(this.city) },
        uTime: { value: 0 },
        uHalf: { value: HALF },
        uDeep: { value: new THREE.Color(0x1b4f7a) },
        uShallow: { value: new THREE.Color(0x3fb4b0) },
        uFoam: { value: new THREE.Color(0xeaf6f2) },
        uSky: { value: new THREE.Color(1, 1, 1) },
        uNight: { value: 0 },
        uRain: { value: 0 },
        uFogColor: { value: new THREE.Color() },
        uFogNear: { value: 400 },
        uFogFar: { value: 900 },
      },
    });
    // Well past the edge of the world, so the horizon is always sea.
    const geo = new THREE.PlaneGeometry(HALF * 2 + 9000, HALF * 2 + 9000);
    geo.rotateX(-Math.PI / 2);
    const water = new THREE.Mesh(geo, this.waterMat);
    water.position.y = -1.1;
    water.userData.castShadow = false;
    this.group.add(water);
  }

  // ----------------------------------------- structures, fences, boats
  private buildStatics(): void {
    const chunks = new Map<string, Chunk>();
    const chunkAt = (x: number, z: number): Chunk => {
      const key = `${Math.floor((x + HALF) / CHUNK)},${Math.floor((z + HALF) / CHUNK)}`;
      let c = chunks.get(key);
      if (!c) chunks.set(key, (c = { kit: new Kit(), chain: new MeshBuilder() }));
      return c;
    };
    const M = new THREE.Matrix4();
    for (const s of this.city.structures) {
      const tmp = new Kit();
      buildStructure(s, tmp, this.atlas);
      tmp.sinkBase();
      M.makeRotationY(s.rot).setPosition(s.x, s.y ?? 0, s.z);
      tmp.merge(chunkAt(s.x, s.z).kit, M);
    }
    for (const b of this.city.boats) {
      const tmp = new Kit();
      buildBoat(b, tmp);
      M.makeRotationY(b.rot).setPosition(b.x, 0, b.z);
      tmp.merge(chunkAt(b.x, b.z).kit, M);
    }
    // All atlas entries exist now: the sign material can take its texture.
    const chainMat = new THREE.MeshBasicMaterial({ map: CHAIN, color: 0xb8c0c8, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide, vertexColors: true });
    this.chainMat = chainMat;
    this.city.fences.forEach((f, i) => {
      if (f.pts.length < 2) return;
      const key = `${Math.floor((f.pts[0].x + HALF) / CHUNK)},${Math.floor((f.pts[0].z + HALF) / CHUNK)}`;
      let c = this.fenceChunks.get(key);
      if (!c) this.fenceChunks.set(key, (c = { fences: [], meshes: [] }));
      c.fences.push(i);
      this.fenceOf[i] = key;
    });
    for (const key of this.fenceChunks.keys()) this.buildFenceChunk(key);
    for (const c of chunks.values()) {
      for (const [k, mb] of c.kit.entries()) {
        if (mb.empty) continue;
        const mesh = this.add(mb.build(), this.kitMat(k), k !== 'sign' && k !== 'neon');
        if (k === 'neon') mesh.userData.castShadow = false;
      }
      if (!c.chain.empty) this.add(c.chain.build(), chainMat, false);
    }
  }

  private buildFenceChunk(key: string): void {
    const c = this.fenceChunks.get(key)!;
    for (const m of c.meshes) {
      this.group.remove(m);
      m.geometry.dispose();
    }
    c.meshes = [];
    const solid = new MeshBuilder();
    const chain = new MeshBuilder();
    for (const i of c.fences) {
      const broken = this.brokenFence.get(i);
      buildFence(this.city.fences[i], solid, chain, broken ? (k) => broken.has(k) : undefined);
    }
    if (!solid.empty) c.meshes.push(this.add(solid.build(), this.kitMat('plain')));
    if (!chain.empty) c.meshes.push(this.add(chain.build(), this.chainMat, false));
    for (const m of c.meshes) {
      m.receiveShadow = true;
      m.castShadow = m.userData.castShadow !== false;
    }
  }

  /** Shows or hides one segment of a fence (knocked down by a car or a blast). */
  setFenceBroken(fence: number, seg: number, broken: boolean): void {
    let set = this.brokenFence.get(fence);
    if (!set) this.brokenFence.set(fence, (set = new Set()));
    if (broken === set.has(seg)) return;
    if (broken) set.add(seg);
    else set.delete(seg);
    const key = this.fenceOf[fence];
    if (key) this.buildFenceChunk(key);
  }

  /** Hides (knocked over) or restores a prop's instances. */
  setPropHidden(index: number, hidden: boolean): void {
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const s of this.propSlots[index] ?? []) {
      s.mesh.setMatrixAt(s.i, hidden ? zero : s.m);
      s.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** A loose copy of a prop (same geometry and colours) to animate as it falls. */
  propCopy(index: number): THREE.Group | null {
    const slots = this.propSlots[index];
    if (!slots) return null;
    const g = new THREE.Group();
    const p = this.city.props[index];
    for (const s of slots) {
      if (s.fx) continue;
      let mat = s.mesh.material as THREE.Material;
      if (s.mesh.instanceColor) {
        const hexc = p.c ?? 0xffffff;
        let m = this.tintMats.get(hexc);
        if (!m) {
          m = toon({ vertexColors: true, color: hexc });
          this.tintMats.set(hexc, m);
        }
        mat = m;
      }
      const mesh = new THREE.Mesh(s.mesh.geometry, mat);
      mesh.castShadow = true;
      g.add(mesh);
    }
    g.position.set(p.x, p.y ?? 0, p.z);
    g.rotation.y = p.r;
    g.scale.setScalar(p.s);
    return g;
  }

  // --------------------------------------------------------------- props
  private buildProps(): void {
    const groups = new Map<string, { p: Prop; idx: number }[]>();
    this.city.props.forEach((p, idx) => {
      const key = `${p.k}|${Math.floor((p.x + HALF) / PROP_CHUNK)},${Math.floor((p.z + HALF) / PROP_CHUNK)}`;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = []));
      g.push({ p, idx });
    });
    const geos = new Map<PropKind, { g: PropGeo; base?: THREE.BufferGeometry; tint?: THREE.BufferGeometry; lamp?: THREE.BufferGeometry; pool?: THREE.BufferGeometry }>();
    const getGeo = (k: PropKind) => {
      let e = geos.get(k);
      if (!e) {
        const g = propGeo(k);
        // Reach down through the layered ground wherever the prop stands.
        for (const part of [g.base, g.tint, g.lamp]) part?.sinkBase(0, -0.18);
        let pool: THREE.BufferGeometry | undefined;
        if (g.glow) {
          pool = new THREE.PlaneGeometry(g.glow * 2, g.glow * 2);
          pool.rotateX(-Math.PI / 2);
          pool.translate(g.glowAt?.[0] ?? 0, 0.3, g.glowAt?.[1] ?? 0);
        }
        e = { g, base: g.base?.build(), tint: g.tint?.build(), lamp: g.lamp?.build(), pool };
        geos.set(k, e);
      }
      return e;
    };
    const baseMat = toon({ vertexColors: true });
    const tintMat = toon({ vertexColors: true });
    const lampMat = new THREE.MeshBasicMaterial({ vertexColors: true });
    this.nightMaterials.push({ mat: lampMat, day: 0.8, night: 1.6 });
    const poolMat = this.glowMat(0xffc777, 0);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    const col = new THREE.Color();
    for (const [key, items] of groups) {
      const k = key.split('|')[0] as PropKind;
      const e = getGeo(k);
      const mk = (geo: THREE.BufferGeometry, mat: THREE.Material, tinted: boolean, fx = false) => {
        const mesh = new THREE.InstancedMesh(geo, mat, items.length);
        items.forEach(({ p, idx }, i) => {
          q.setFromAxisAngle(up, p.r);
          pos.set(p.x, p.y ?? 0, p.z);
          scl.setScalar(p.s);
          m.compose(pos, q, scl);
          mesh.setMatrixAt(i, m);
          (this.propSlots[idx] ??= []).push({ mesh, i, m: m.clone(), fx });
          if (tinted) mesh.setColorAt(i, col.setHex(p.c ?? 0xffffff));
        });
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
        mesh.userData.castShadow = !fx && !NO_SHADOW.has(k);
        if (fx) mesh.layers.set(FX_LAYER);
        this.group.add(mesh);
      };
      if (e.base) mk(e.base, baseMat, false);
      if (e.tint) mk(e.tint, tintMat, true);
      if (e.lamp) mk(e.lamp, lampMat, false);
      if (e.pool) mk(e.pool, poolMat, false, true);
    }
  }

  private buildWires(): void {
    const g = buildWires(this.city.powerLines);
    // FX layer: thin, never outlined, slightly see-through.
    const lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x24242c, transparent: true, opacity: 0.55, depthWrite: false }));
    lines.layers.set(FX_LAYER);
    this.group.add(lines);
  }

  // ---------------------------------------------------------- landmarks
  private buildLighthouse(): void {
    const { lighthouse } = this.city.landmarks;
    const y = lighthouse.h + 1.9;
    const beamGeo = new THREE.PlaneGeometry(90, 10);
    beamGeo.translate(45, 0, 0);
    beamGeo.rotateX(-Math.PI / 2);
    const beamMat = this.glowMat(0xfff2c0, 0);
    beamMat.map = makeBeamTexture();
    this.beacon = new THREE.Mesh(beamGeo, beamMat);
    this.beacon.position.set(lighthouse.x, y, lighthouse.z);
    this.beacon.layers.set(FX_LAYER);
    this.group.add(this.beacon);
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff2c0 });
    this.nightMaterials.push({ mat: lampMat, day: 0.8, night: 4 });
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 2.4, 10), lampMat);
    lamp.position.set(lighthouse.x, y, lighthouse.z);
    lamp.userData.castShadow = false;
    this.group.add(lamp);
  }

  private buildFerrisWheel(): void {
    const { wheel } = this.city.landmarks;
    const root = new THREE.Group();
    root.position.set(wheel.x, 1.4 + wheel.r + 3, wheel.z);
    root.rotation.y = wheel.rot;
    const frame = new MeshBuilder();
    const white = hex(0xf4f1ea);
    const supports = new MeshBuilder();
    for (const s of [-1, 1])
      for (const lean of [-1, 1]) {
        const mm = new THREE.Matrix4().makeTranslation(lean * (wheel.r * 0.28), -(wheel.r + 3) / 2, s * 2.2).multiply(new THREE.Matrix4().makeRotationZ(lean * 0.28));
        const leg = new MeshBuilder();
        leg.box(-0.35, -(wheel.r + 3) / 2, -0.35, 0.35, (wheel.r + 3) / 2, 0.35, { color: white, bottom: true });
        supports.merge(leg, mm);
      }
    supports.box(-0.5, -0.5, -2.6, 0.5, 0.5, 2.6, { color: hex(0x888888) });
    root.add(new THREE.Mesh(supports.build(), toon({ vertexColors: true })));
    const N = 16;
    for (let k = 0; k < N; k++) {
      const a = (k / N) * Math.PI * 2;
      const a2 = ((k + 1) / N) * Math.PI * 2;
      for (const s of [-1.4, 1.4]) {
        const p0 = new THREE.Vector3(Math.cos(a) * wheel.r, Math.sin(a) * wheel.r, s);
        const p1 = new THREE.Vector3(Math.cos(a2) * wheel.r, Math.sin(a2) * wheel.r, s);
        const seg = new MeshBuilder();
        const len = p0.distanceTo(p1);
        seg.box(-len / 2, -0.25, -0.2, len / 2, 0.25, 0.2, { color: white, bottom: true });
        const mid = p0.clone().add(p1).multiplyScalar(0.5);
        frame.merge(seg, new THREE.Matrix4().makeTranslation(mid.x, mid.y, mid.z).multiply(new THREE.Matrix4().makeRotationZ((a + a2) / 2 + Math.PI / 2)));
        const spoke = new MeshBuilder();
        spoke.box(0, -0.1, -0.1, wheel.r, 0.1, 0.1, { color: hex(0xdcd6ca), bottom: true });
        frame.merge(spoke, new THREE.Matrix4().makeTranslation(0, 0, s).multiply(new THREE.Matrix4().makeRotationZ(a)));
      }
    }
    this.wheel = new THREE.Group();
    this.wheel.add(new THREE.Mesh(frame.build(), toon({ vertexColors: true })));
    const bulb = new THREE.BoxGeometry(0.6, 0.6, 0.6);
    const lights: { x: number; y: number; z: number }[] = [];
    for (let k = 0; k < N * 2; k++) {
      const a = (k / (N * 2)) * Math.PI * 2;
      for (const s of [-1.7, 1.7]) lights.push({ x: Math.cos(a) * wheel.r, y: Math.sin(a) * wheel.r, z: s });
    }
    this.wheelLights = new THREE.InstancedMesh(bulb, new THREE.MeshBasicMaterial({ color: 0xffffff }), lights.length);
    const mm = new THREE.Matrix4();
    lights.forEach((l, i) => {
      this.wheelLights.setMatrixAt(i, mm.makeTranslation(l.x, l.y, l.z));
      this.wheelLights.setColorAt(i, new THREE.Color(1, 1, 1));
    });
    this.wheel.add(this.wheelLights);
    root.add(this.wheel);
    const gGeo = new MeshBuilder();
    gGeo.box(-1, -2.2, -1, 1, -0.6, 1, { color: [1, 1, 1], bottom: true });
    gGeo.box(-1.15, -0.6, -1.15, 1.15, -0.3, 1.15, { color: hex(0xf4f1ea), bottom: true });
    gGeo.box(-0.08, -0.3, -0.08, 0.08, 0.2, 0.08, { color: hex(0x888888) });
    const gBuilt = gGeo.build();
    const gColors = [0xff3e6c, 0x2ee6c9, 0xffd24a, 0x5ab8ff, 0xb18cff, 0xff8a3d];
    for (let k = 0; k < 8; k++) {
      const g = new THREE.Mesh(gBuilt, toon({ vertexColors: true, color: gColors[k % gColors.length] }));
      g.userData.angle = (k / 8) * Math.PI * 2;
      this.gondolas.push(g);
      root.add(g);
    }
    this.group.add(root);
  }

  private buildBoats(): void {
    const boat = new MeshBuilder();
    boat.box(-4, -0.6, -1.4, 3, 0.8, 1.4, { color: hex(0xf4f1ea) });
    boat.quad({ x: 3, y: -0.6, z: 1.4 }, { x: 5.5, y: 0.8, z: 0 }, { x: 3, y: 0.8, z: 1.4 }, { x: 3, y: 0.8, z: 1.4 }, { x: 0.5, y: 0, z: 1 }, [0, 0, 0, 0, 0, 0, 0, 0], hex(0xf4f1ea));
    boat.quad({ x: 3, y: 0.8, z: -1.4 }, { x: 5.5, y: 0.8, z: 0 }, { x: 3, y: -0.6, z: -1.4 }, { x: 3, y: -0.6, z: -1.4 }, { x: 0.5, y: 0, z: -1 }, [0, 0, 0, 0, 0, 0, 0, 0], hex(0xf4f1ea));
    boat.floor(3, -1.4, 5.5, 1.4, 0.8, [0, 0, 1, 1], hex(0xe0dccf));
    boat.box(-2, 0.8, -1, 1, 2.2, 1, { color: hex(0x2f6fb5), topColor: hex(0xf4f1ea) });
    boat.box(-4, 0.55, -1.45, 3, 0.75, 1.45, { color: hex(0x2f6fb5), top: false });
    const n = Math.max(1, this.city.boatPaths.length);
    const mesh = new THREE.InstancedMesh(boat.build(), toon({ vertexColors: true }), n);
    mesh.count = this.city.boatPaths.length;
    this.group.add(mesh);
    const wake = new THREE.PlaneGeometry(14, 4);
    wake.rotateX(-Math.PI / 2);
    wake.translate(-10, 0.1, 0);
    const wakes = new THREE.InstancedMesh(wake, new THREE.MeshBasicMaterial({ map: makeWakeTexture(), transparent: true, depthWrite: false }), n);
    wakes.count = this.city.boatPaths.length;
    wakes.layers.set(FX_LAYER);
    this.group.add(wakes);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);
    const pos = new THREE.Vector3();
    const update = (time: number) => {
      this.city.boatPaths.forEach((p, i) => {
        const a = time * p.speed + i * 1.7;
        pos.set(p.cx + Math.cos(a) * p.rx, -0.6 + Math.sin(time * 1.3 + i) * 0.08, p.cz + Math.sin(a) * p.rz);
        const dx = -Math.sin(a) * p.rx;
        const dz = Math.cos(a) * p.rz;
        q.setFromAxisAngle(up, Math.atan2(-dz, dx));
        m.compose(pos, q, one);
        mesh.setMatrixAt(i, m);
        wakes.setMatrixAt(i, m);
      });
      mesh.instanceMatrix.needsUpdate = true;
      wakes.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      wakes.computeBoundingSphere();
    };
    update(0);
    this.movers.push({ update });
  }

  private buildClouds(): void {
    const blob = new MeshBuilder();
    const rng = new Rng(31);
    for (let k = 0; k < 6; k++) {
      const x = rng.range(-14, 14);
      const z = rng.range(-10, 10);
      const s = rng.range(6, 12);
      blob.box(x - s, -2, z - s * 0.7, x + s, 2, z + s * 0.7, { bottom: true });
    }
    // Shadow casters only: never drawn to colour.
    const mat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    const count = 40;
    this.clouds = new THREE.InstancedMesh(blob.build(), mat, count);
    this.clouds.castShadow = true;
    this.clouds.userData.castShadow = true;
    this.clouds.layers.set(FX_LAYER);
    this.clouds.frustumCulled = false;
    for (let i = 0; i < count; i++) this.cloudData.push({ x: rng.range(-CLOUD_R, CLOUD_R), z: rng.range(-CLOUD_R, CLOUD_R), s: rng.range(0.8, 1.8) });
    this.group.add(this.clouds);
  }

  // -------------------------------------------------------------- update
  update(dt: number, env: EnvState): void {
    const t = env.time;
    for (const mv of this.movers) mv.update(t, env);

    const n = env.night;
    for (const nm of this.nightMaterials) {
      const v = nm.day + (nm.night - nm.day) * n;
      if ((nm.mat as THREE.MeshToonMaterial).isMeshToonMaterial) (nm.mat as THREE.MeshToonMaterial).emissiveIntensity = v;
      else (nm.mat as THREE.MeshBasicMaterial).color.setScalar(v);
    }
    for (const g of this.glowMaterials) g.opacity = Math.min(1, n * 1.2) * 0.32;

    for (const w of this.wetMaterials) w.mat.color.copy(w.base).multiplyScalar(1 - env.wet * 0.28).lerp(WET_TINT, env.wet * 0.1);

    const wu = this.waterMat.uniforms;
    wu.uTime.value = t;
    wu.uNight.value = n;
    wu.uRain.value = env.wet;
    (wu.uSky.value as THREE.Color).copy(env.skyColor);
    (wu.uFogColor.value as THREE.Color).copy(env.fogColor);
    wu.uFogNear.value = env.fogNear;
    wu.uFogFar.value = env.fogFar;

    // Ferris wheel.
    const ang = t * 0.06;
    this.wheel.rotation.z = ang;
    const r = this.city.landmarks.wheel.r;
    for (const g of this.gondolas) {
      const a = g.userData.angle + ang;
      g.position.set(Math.cos(a) * r, Math.sin(a) * r, 0);
    }
    const c = new THREE.Color();
    const total = this.wheelLights.count;
    const chase = Math.floor(t * 6);
    for (let i = 0; i < total; i++) {
      const k = Math.floor(i / 2);
      c.setHSL(((k + chase) % 12) / 12, 0.9, 0.6).multiplyScalar(0.8 + n * 1.3);
      this.wheelLights.setColorAt(i, c);
    }
    if (this.wheelLights.instanceColor) this.wheelLights.instanceColor.needsUpdate = true;

    // Lighthouse beam.
    this.beacon.rotation.y = -t * 0.8;
    (this.beacon.material as THREE.MeshBasicMaterial).opacity = n * 0.6;

    // Clouds drift with the wind; count follows cloud cover.
    const m = new THREE.Matrix4();
    const visible = Math.round(this.cloudData.length * env.cloud);
    this.clouds.count = visible;
    for (let i = 0; i < visible; i++) {
      const cd = this.cloudData[i];
      cd.x += env.wind.x * dt;
      cd.z += env.wind.y * dt;
      // A field of clouds that wraps around wherever the camera is.
      const f = this.focus;
      if (cd.x > f.x + CLOUD_R) cd.x -= CLOUD_R * 2;
      if (cd.x < f.x - CLOUD_R) cd.x += CLOUD_R * 2;
      if (cd.z > f.z + CLOUD_R) cd.z -= CLOUD_R * 2;
      if (cd.z < f.z - CLOUD_R) cd.z += CLOUD_R * 2;
      m.makeScale(cd.s, 1, cd.s).setPosition(cd.x, 95, cd.z);
      this.clouds.setMatrixAt(i, m);
    }
    this.clouds.instanceMatrix.needsUpdate = true;
  }
}

const WET_TINT = new THREE.Color(0.8, 0.85, 1);
const GLOW = makeGlowTexture(4);
const CHAIN = makeChainTexture();

/**
 * Low-res world-space tint for the base grass: district colour plus broad
 * noise patches, blurred so zones blend over ~30 m.
 */
function makeLandTint(city: CityData): THREE.DataTexture {
  const R = MASK_RES;
  const rgb = new Float32Array(R * R * 3);
  for (let j = 0; j < R; j++)
    for (let i = 0; i < R; i++) {
      const x = -HALF + (i + 0.5) * MASK_CELL;
      const z = -HALF + (j + 0.5) * MASK_CELL;
      const k = (j * R + i) * 3;
      // Open sea: nothing to tint (and most of the world is sea).
      if (city.shore[j * R + i] > 40) {
        rgb[k] = rgb[k + 1] = rgb[k + 2] = 1;
        continue;
      }
      const t = DISTRICT_TINT[districtAt(x, z)];
      const n = fbm(x / 70, z / 70, 3, 5);
      const patch = Math.round((n - 0.5) * 3) * 0.035;
      rgb[k] = t[0] * (1 + patch);
      rgb[k + 1] = t[1] * (1 + patch * 0.6);
      rgb[k + 2] = t[2] * (1 + patch);
      // Slightly sun-bleached grass right behind the shore.
      const sd = -city.shore[j * R + i];
      if (sd >= 0 && sd < 10) {
        const f = (1 - sd / 10) * 0.12;
        rgb[k] += f;
        rgb[k + 1] += f * 0.8;
      }
    }
  // Separable box blur (radius 4 cells = 16 m), twice.
  const tmp = new Float32Array(rgb.length);
  const rad = 4;
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j < R; j++)
      for (let c = 0; c < 3; c++) {
        let acc = 0;
        for (let i = -rad; i <= rad; i++) acc += rgb[(j * R + Math.max(0, Math.min(R - 1, i))) * 3 + c];
        for (let i = 0; i < R; i++) {
          tmp[(j * R + i) * 3 + c] = acc / (rad * 2 + 1);
          acc += rgb[(j * R + Math.min(R - 1, i + rad + 1)) * 3 + c] - rgb[(j * R + Math.max(0, i - rad)) * 3 + c];
        }
      }
    for (let i = 0; i < R; i++)
      for (let c = 0; c < 3; c++) {
        let acc = 0;
        for (let j = -rad; j <= rad; j++) acc += tmp[(Math.max(0, Math.min(R - 1, j)) * R + i) * 3 + c];
        for (let j = 0; j < R; j++) {
          rgb[(j * R + i) * 3 + c] = acc / (rad * 2 + 1);
          acc += tmp[(Math.min(R - 1, j + rad + 1) * R + i) * 3 + c] - tmp[(Math.max(0, j - rad) * R + i) * 3 + c];
        }
      }
  }
  const data = new Uint8Array(R * R * 4);
  for (let k = 0; k < R * R; k++) {
    for (let c = 0; c < 3; c++) data[k * 4 + c] = Math.max(0, Math.min(255, Math.round(rgb[k * 3 + c] * 127.5)));
    data[k * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(data, R, R, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

function applyLandTint(mat: THREE.MeshToonMaterial, tex: THREE.Texture): void {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    sh.uniforms.tLandTint = { value: tex };
    sh.uniforms.uLandHalf = { value: HALF };
    sh.vertexShader = sh.vertexShader
      .replace('void main() {', 'uniform float uLandHalf;\nvarying vec2 vLandUv;\nvoid main() {')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLandUv = ((modelMatrix * vec4(transformed, 1.0)).xz + uLandHalf) / (2.0 * uLandHalf);');
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', 'uniform sampler2D tLandTint;\nvarying vec2 vLandUv;\nvoid main() {')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= texture2D(tLandTint, vLandUv).rgb * 2.0;');
  };
  mat.customProgramCacheKey = () => 'landTint';
}

function makeBeamTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 8;
  const ctx = c.getContext('2d')!;
  for (let x = 0; x < 32; x++)
    for (let y = 0; y < 8; y++) {
      const a = (1 - x / 32) * (1 - Math.abs(y - 3.5) / 4);
      ctx.fillStyle = `rgba(255,255,255,${(Math.ceil(a * 4) / 4) * 0.8})`;
      ctx.fillRect(x, y, 1, 1);
    }
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  return t;
}

function makeWakeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 8;
  const ctx = c.getContext('2d')!;
  for (let x = 0; x < 32; x++) {
    const spread = 1 + (x / 32) * 3;
    const a = x / 32;
    ctx.fillStyle = `rgba(240,250,250,${(Math.ceil(a * 3) / 3) * 0.75})`;
    ctx.fillRect(x, 4 - spread, 1, 1);
    ctx.fillRect(x, 3 + spread, 1, 1);
    if (x > 24) ctx.fillRect(x, 3, 1, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  return t;
}

/** Diamond mesh for chain-link fences (UV 1 = 2 m). */
function makeChainTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 8;
  c.height = 8;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < 8; i++) {
    ctx.fillRect(i, i, 1, 1);
    ctx.fillRect(7 - i, i, 1, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

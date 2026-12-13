import * as THREE from 'three';
import { MeshBuilder, hex, type RGB } from './MeshBuilder';
import { toon } from './Materials';
import { FX_LAYER } from './PixelRenderer';
import {
  makeFacade,
  makeRoofTexture,
  makeRoadTexture,
  makeAsphaltTexture,
  makeCrosswalkTexture,
  makeSidewalkTexture,
  makeGroundTexture,
  makeShoreTexture,
  makeGlowTexture,
  makeBillboardTexture,
  makeSignTexture,
  CELL_W,
  FLOOR_H,
  FACADE_CELLS,
  worldToGroundUV,
} from './Textures';
import { Rng } from '@/core/math';
import { MASK_RES, MASK_CELL, HALF, ROAD_W, SIDEWALK, type CityData, type FacadeStyle, type Building } from '@/world/CityData';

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

interface Mover {
  mesh: THREE.InstancedMesh;
  update(time: number, env: EnvState): void;
}

export class CityScene {
  readonly group = new THREE.Group();
  private movers: Mover[] = [];
  private nightMaterials: { mat: THREE.MeshToonMaterial | THREE.MeshBasicMaterial; day: number; night: number }[] = [];
  private glowMaterials: THREE.MeshBasicMaterial[] = [];
  private waterMat!: THREE.ShaderMaterial;
  private wetMaterials: { mat: THREE.MeshToonMaterial; base: THREE.Color }[] = [];
  private wheel!: THREE.Group;
  private wheelLights!: THREE.InstancedMesh;
  private gondolas: THREE.Object3D[] = [];
  private beacon!: THREE.Mesh;
  private beaconLamp!: THREE.MeshBasicMaterial;
  private clouds!: THREE.InstancedMesh;
  private cloudData: { x: number; z: number; s: number }[] = [];
  private blinkers!: THREE.MeshBasicMaterial;
  readonly carPositions: THREE.Vector3[] = [];

  constructor(readonly city: CityData) {
    this.buildTerrain();
    this.buildWater();
    this.buildRoads();
    this.buildBuildings();
    this.buildVegetation();
    this.buildStreetlights();
    this.buildLandmarks();
    this.buildTraffic();
    this.buildBoats();
    this.buildClouds();
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && !o.layers.isEnabled(FX_LAYER)) {
        o.receiveShadow = true;
        if (o.userData.castShadow !== false) o.castShadow = true;
      }
    });
  }

  private add(geo: THREE.BufferGeometry, mat: THREE.Material, castShadow = true): THREE.Mesh {
    const m = new THREE.Mesh(geo, mat);
    m.userData.castShadow = castShadow;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    this.group.add(m);
    return m;
  }

  private glowMat(color: number, opacity = 1): THREE.MeshBasicMaterial {
    const m = new THREE.MeshBasicMaterial({
      map: GLOW,
      color,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    this.glowMaterials.push(m);
    return m;
  }

  // ------------------------------------------------------------------ terrain
  private buildTerrain(): void {
    const { land } = this.city;
    const top = new MeshBuilder();
    const cliff = new MeshBuilder();
    const sand: RGB = hex(0xd9c08a);
    const rock: RGB = hex(0x7d756b);
    for (let j = 0; j < MASK_RES; j++) {
      let i = 0;
      while (i < MASK_RES) {
        if (!land[j * MASK_RES + i]) {
          i++;
          continue;
        }
        const start = i;
        while (i < MASK_RES && land[j * MASK_RES + i]) i++;
        const x0 = -HALF + start * MASK_CELL;
        const x1 = -HALF + i * MASK_CELL;
        const z0 = -HALF + j * MASK_CELL;
        const z1 = z0 + MASK_CELL;
        const [u0, v1] = worldToGroundUV(x0, z0);
        const [u1, v0] = worldToGroundUV(x1, z1);
        top.floor(x0, z0, x1, z1, 0, [u0, v0, u1, v1]);
      }
    }
    // Coast walls where land meets water.
    for (let j = 0; j < MASK_RES; j++)
      for (let i = 0; i < MASK_RES; i++) {
        if (!land[j * MASK_RES + i]) continue;
        const x0 = -HALF + i * MASK_CELL;
        const z0 = -HALF + j * MASK_CELL;
        const x1 = x0 + MASK_CELL;
        const z1 = z0 + MASK_CELL;
        const c = this.city.ground[j * MASK_RES + i] === 'sand' ? sand : rock;
        const water = (a: number, b: number) => a < 0 || b < 0 || a >= MASK_RES || b >= MASK_RES || !land[b * MASK_RES + a];
        const y0 = -3;
        if (water(i, j + 1)) cliff.quad({ x: x0, y: y0, z: z1 }, { x: x1, y: y0, z: z1 }, { x: x1, y: 0, z: z1 }, { x: x0, y: 0, z: z1 }, { x: 0, y: 0, z: 1 }, [0, 0, 0, 0, 0, 0, 0, 0], c);
        if (water(i, j - 1)) cliff.quad({ x: x1, y: y0, z: z0 }, { x: x0, y: y0, z: z0 }, { x: x0, y: 0, z: z0 }, { x: x1, y: 0, z: z0 }, { x: 0, y: 0, z: -1 }, [0, 0, 0, 0, 0, 0, 0, 0], c);
        if (water(i + 1, j)) cliff.quad({ x: x1, y: y0, z: z1 }, { x: x1, y: y0, z: z0 }, { x: x1, y: 0, z: z0 }, { x: x1, y: 0, z: z1 }, { x: 1, y: 0, z: 0 }, [0, 0, 0, 0, 0, 0, 0, 0], c);
        if (water(i - 1, j)) cliff.quad({ x: x0, y: y0, z: z0 }, { x: x0, y: y0, z: z1 }, { x: x0, y: 0, z: z1 }, { x: x0, y: 0, z: z0 }, { x: -1, y: 0, z: 0 }, [0, 0, 0, 0, 0, 0, 0, 0], c);
      }
    const groundMat = toon({ map: makeGroundTexture(this.city) });
    this.wetMaterials.push({ mat: groundMat, base: new THREE.Color(1, 1, 1) });
    this.add(top.build(), groundMat, false);
    this.add(cliff.build(), toon({ vertexColors: true }), false);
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
    const geo = new THREE.PlaneGeometry(4000, 4000);
    geo.rotateX(-Math.PI / 2);
    const water = new THREE.Mesh(geo, this.waterMat);
    water.position.y = -1.1;
    water.userData.castShadow = false;
    this.group.add(water);
  }

  // -------------------------------------------------------------------- roads
  private buildRoads(): void {
    const roads = new MeshBuilder();
    const inter = new MeshBuilder();
    const xwalk = new MeshBuilder();
    const walk = new MeshBuilder();
    const y = 0.04;
    const H = ROAD_W / 2;
    for (const r of this.city.roads) {
      if (r.axis === 'x') {
        const len = r.x1 - r.x0;
        // u across the road (z), v along (x): build quad manually with rotated UVs.
        roads.quad({ x: r.x0 + 2.5, y, z: r.z0 + H }, { x: r.x1 - 2.5, y, z: r.z0 + H }, { x: r.x1 - 2.5, y, z: r.z0 - H }, { x: r.x0 + 2.5, y, z: r.z0 - H }, { x: 0, y: 1, z: 0 }, [0, 0, 0, (len - 5) / 10, 1, (len - 5) / 10, 1, 0]);
        xwalk.quad({ x: r.x0, y, z: r.z0 + H }, { x: r.x0 + 2.5, y, z: r.z0 + H }, { x: r.x0 + 2.5, y, z: r.z0 - H }, { x: r.x0, y, z: r.z0 - H }, { x: 0, y: 1, z: 0 }, [0, 0, 0, 1, 1, 1, 1, 0]);
        xwalk.quad({ x: r.x1 - 2.5, y, z: r.z0 + H }, { x: r.x1, y, z: r.z0 + H }, { x: r.x1, y, z: r.z0 - H }, { x: r.x1 - 2.5, y, z: r.z0 - H }, { x: 0, y: 1, z: 0 }, [0, 0, 0, 1, 1, 1, 1, 0]);
      } else {
        const len = r.z1 - r.z0;
        roads.quad({ x: r.x0 - H, y, z: r.z1 - 2.5 }, { x: r.x0 + H, y, z: r.z1 - 2.5 }, { x: r.x0 + H, y, z: r.z0 + 2.5 }, { x: r.x0 - H, y, z: r.z0 + 2.5 }, { x: 0, y: 1, z: 0 }, [0, 0, 1, 0, 1, (len - 5) / 10, 0, (len - 5) / 10]);
        xwalk.quad({ x: r.x0 - H, y, z: r.z1 }, { x: r.x0 + H, y, z: r.z1 }, { x: r.x0 + H, y, z: r.z1 - 2.5 }, { x: r.x0 - H, y, z: r.z1 - 2.5 }, { x: 0, y: 1, z: 0 }, [0, 0, 1, 0, 1, 1, 0, 1]);
        xwalk.quad({ x: r.x0 - H, y, z: r.z0 + 2.5 }, { x: r.x0 + H, y, z: r.z0 + 2.5 }, { x: r.x0 + H, y, z: r.z0 }, { x: r.x0 - H, y, z: r.z0 }, { x: 0, y: 1, z: 0 }, [0, 0, 1, 0, 1, 1, 0, 1]);
      }
    }
    for (const p of this.city.intersections) inter.floor(p.x - H, p.z - H, p.x + H, p.z + H, y, [0, 0, 1, 1]);

    // Raised sidewalks around every non-beach block.
    const ch = 0.22;
    const opts = { uvMode: 'world' as const, uvScale: [0.25, 0.25] as [number, number] };
    for (const b of this.city.blocks) {
      if (b.kind === 'beach') continue;
      walk.box(b.x0, 0, b.z0, b.x1, ch, b.z0 + SIDEWALK, opts);
      walk.box(b.x0, 0, b.z1 - SIDEWALK, b.x1, ch, b.z1, opts);
      walk.box(b.x0, 0, b.z0 + SIDEWALK, b.x0 + SIDEWALK, ch, b.z1 - SIDEWALK, opts);
      walk.box(b.x1 - SIDEWALK, 0, b.z0 + SIDEWALK, b.x1, ch, b.z1 - SIDEWALK, opts);
    }
    const roadMat = toon({ map: makeRoadTexture() });
    const asphaltMat = toon({ map: makeAsphaltTexture() });
    const xMat = toon({ map: makeCrosswalkTexture() });
    const walkMat = toon({ map: makeSidewalkTexture() });
    for (const m of [roadMat, asphaltMat, xMat, walkMat]) this.wetMaterials.push({ mat: m, base: new THREE.Color(1, 1, 1) });
    this.add(roads.build(), roadMat, false);
    this.add(inter.build(), asphaltMat, false);
    this.add(xwalk.build(), xMat, false);
    this.add(walk.build(), walkMat, false);
  }

  // ---------------------------------------------------------------- buildings
  private buildBuildings(): void {
    const styles: FacadeStyle[] = ['glass', 'concrete', 'stucco', 'brick', 'metal'];
    const facades = new Map<FacadeStyle, MeshBuilder>(styles.map((s) => [s, new MeshBuilder()]));
    const roofs = new MeshBuilder();
    const props = new MeshBuilder();
    const neon = new MeshBuilder();
    const billboards = new Map<string, MeshBuilder>();
    const signs: { b: Building; mesh: THREE.Mesh }[] = [];
    const rng = new Rng(4242);
    const su = 1 / (CELL_W * FACADE_CELLS);
    const sv = 1 / (FLOOR_H * FACADE_CELLS);

    for (const b of this.city.buildings) {
      const fb = facades.get(b.style)!;
      const off: [number, number] = [rng.int(0, 7) / 8, rng.int(0, 7) / 8];
      const tint = b.tint;
      const x0 = b.x - b.w / 2;
      const x1 = b.x + b.w / 2;
      const z0 = b.z - b.d / 2;
      const z1 = b.z + b.d / 2;
      fb.box(x0, 0, z0, x1, b.h, z1, { uvMode: 'facade', uvScale: [su, sv], uvOffset: off, color: tint, top: false });
      const roofTint: RGB = [tint[0] * 0.8, tint[1] * 0.8, tint[2] * 0.8];
      let topY = b.h;
      let tw = b.w;
      let td = b.d;
      roofs.floor(x0, z0, x1, z1, b.h, [x0 / 8, -z1 / 8, x1 / 8, -z0 / 8], roofTint);
      // Parapet.
      const pc: RGB = [tint[0] * 0.9, tint[1] * 0.9, tint[2] * 0.9];
      if (b.h > 6) {
        const t = 0.35;
        props.box(x0, b.h, z0, x1, b.h + 0.6, z0 + t, { color: pc });
        props.box(x0, b.h, z1 - t, x1, b.h + 0.6, z1, { color: pc });
        props.box(x0, b.h, z0 + t, x0 + t, b.h + 0.6, z1 - t, { color: pc });
        props.box(x1 - t, b.h, z0 + t, x1, b.h + 0.6, z1 - t, { color: pc });
      }
      for (const tier of b.tiers) {
        const tx0 = b.x - tier.w / 2;
        const tz0 = b.z - tier.d / 2;
        fb.box(tx0, topY, tz0, tx0 + tier.w, topY + tier.h, tz0 + tier.d, { uvMode: 'facade', uvScale: [su, sv], uvOffset: off, color: tint, top: false });
        topY += tier.h;
        tw = tier.w;
        td = tier.d;
        roofs.floor(tx0, tz0, tx0 + tier.w, tz0 + tier.d, topY, [tx0 / 8, -(tz0 + tier.d) / 8, (tx0 + tier.w) / 8, -tz0 / 8], roofTint);
      }
      // Roof dressing.
      const rx0 = b.x - tw / 2;
      const rz0 = b.z - td / 2;
      if (b.roof === 'pool' && tw > 7 && td > 7) {
        const pw = tw * 0.5;
        const pd = td * 0.4;
        props.box(b.x - pw / 2 - 0.4, topY, b.z - pd / 2 - 0.4, b.x + pw / 2 + 0.4, topY + 0.25, b.z + pd / 2 + 0.4, { color: hex(0xf1ece2) });
        props.floor(b.x - pw / 2, b.z - pd / 2, b.x + pw / 2, b.z + pd / 2, topY + 0.27, [0, 0, 1, 1], hex(0x3fd0e0));
        for (let k = 0; k < 3; k++) props.box(b.x - pw / 2 + k * 1.6, topY, b.z + pd / 2 + 1, b.x - pw / 2 + k * 1.6 + 0.8, topY + 0.35, b.z + pd / 2 + 2.6, { color: hex(rng.pick([0xff6f61, 0xffffff, 0xffd24a])) });
      } else if (b.roof === 'helipad' && tw > 12 && td > 12) {
        const r = Math.min(tw, td) * 0.38;
        props.box(b.x - r, topY, b.z - r, b.x + r, topY + 0.3, b.z + r, { color: hex(0x4a4f5c) });
        const hc = hex(0xf2d24a);
        const y = topY + 0.32;
        props.floor(b.x - r * 0.45, b.z - r * 0.5, b.x - r * 0.3, b.z + r * 0.5, y, [0, 0, 1, 1], hc);
        props.floor(b.x + r * 0.3, b.z - r * 0.5, b.x + r * 0.45, b.z + r * 0.5, y, [0, 0, 1, 1], hc);
        props.floor(b.x - r * 0.3, b.z - r * 0.08, b.x + r * 0.3, b.z + r * 0.08, y, [0, 0, 1, 1], hc);
      } else if (b.roof === 'garden') {
        props.floor(rx0 + 1, rz0 + 1, rx0 + tw - 1, rz0 + td - 1, topY + 0.05, [0, 0, 1, 1], hex(0x5f9e4c));
        for (let k = 0; k < 4; k++) {
          const px = rx0 + rng.range(2, tw - 2);
          const pz = rz0 + rng.range(2, td - 2);
          props.box(px - 0.7, topY, pz - 0.7, px + 0.7, topY + 1.4, pz + 0.7, { color: hex(0x3f7f3a) });
        }
      } else if (tw > 5) {
        const n = rng.int(1, 4);
        for (let k = 0; k < n; k++) {
          const px = rx0 + rng.range(1.5, tw - 2.5);
          const pz = rz0 + rng.range(1.5, td - 2.5);
          if (rng.chance(0.25) && b.h > 14) {
            // Water tower.
            props.prism(px, pz, topY, topY + 2.2, 0.15, 0.15, 4, hex(0x5a4a3a), false);
            props.prism(px, pz, topY + 2.2, topY + 4.4, 1.1, 1.1, 8, hex(0x8b6a4a));
            props.prism(px, pz, topY + 4.4, topY + 5.2, 1.2, 0.01, 8, hex(0x5a4436));
          } else {
            props.box(px, topY, pz, px + rng.range(1, 2.2), topY + rng.range(0.6, 1.4), pz + rng.range(1, 2), { color: hex(0xb7bcc2) });
          }
        }
      }
      if (b.h > 60 && rng.chance(0.7)) {
        // Antenna with a blinking aircraft light.
        const ax = b.x + rng.range(-tw / 4, tw / 4);
        const az = b.z + rng.range(-td / 4, td / 4);
        props.box(ax - 0.15, topY, az - 0.15, ax + 0.15, topY + 8, az + 0.15, { color: hex(0x9aa0a8) });
        neon.box(ax - 0.35, topY + 8, az - 0.35, ax + 0.35, topY + 8.7, az + 0.35, { color: [1, 0.1, 0.1] });
      }
      // Billboard.
      if (b.billboard) {
        const bb = billboards.get(b.billboard) ?? new MeshBuilder();
        billboards.set(b.billboard, bb);
        const w = Math.min(tw * 0.9, 14);
        const h = w * (24 / 64);
        const y0 = topY + 1.2;
        const z = rz0 + td * 0.5;
        props.box(b.x - w * 0.35, topY, z - 0.1, b.x - w * 0.35 + 0.3, y0, z + 0.1, { color: hex(0x55555f) });
        props.box(b.x + w * 0.35 - 0.3, topY, z - 0.1, b.x + w * 0.35, y0, z + 0.1, { color: hex(0x55555f) });
        bb.quad({ x: b.x - w / 2, y: y0, z: z + 0.15 }, { x: b.x + w / 2, y: y0, z: z + 0.15 }, { x: b.x + w / 2, y: y0 + h, z: z + 0.15 }, { x: b.x - w / 2, y: y0 + h, z: z + 0.15 }, { x: 0, y: 0, z: 1 }, [0, 0, 1, 0, 1, 1, 0, 1]);
        bb.quad({ x: b.x + w / 2, y: y0, z: z - 0.15 }, { x: b.x - w / 2, y: y0, z: z - 0.15 }, { x: b.x - w / 2, y: y0 + h, z: z - 0.15 }, { x: b.x + w / 2, y: y0 + h, z: z - 0.15 }, { x: 0, y: 0, z: -1 }, [0, 0, 1, 0, 1, 1, 0, 1]);
      }
      if (b.sign) {
        const vertical = b.h > 16;
        const tex = makeSignTexture(b.sign.text, b.sign.color, vertical);
        const img = tex.image as HTMLCanvasElement;
        const scale = 0.55;
        const w = img.width * scale;
        const h = img.height * scale;
        const geo = new THREE.PlaneGeometry(w, h);
        const mat = new THREE.MeshBasicMaterial({ map: tex, color: 0xffffff });
        this.nightMaterials.push({ mat, day: 1, night: 2.1 });
        const mesh = new THREE.Mesh(geo, mat);
        const y = vertical ? Math.min(b.h - h / 2 - 1, 8 + h / 2) : Math.min(b.h - 1.5, 6);
        if (b.sign.side === 'x') {
          mesh.position.set(x1 + 0.12, y, b.z);
          mesh.rotation.y = Math.PI / 2;
        } else {
          mesh.position.set(b.x, y, z1 + 0.12);
        }
        mesh.userData.castShadow = false;
        signs.push({ b, mesh });
        this.group.add(mesh);
      }
    }

    for (const s of styles) {
      const fb = facades.get(s)!;
      if (fb.empty) continue;
      const tex = makeFacade(s, 100 + styles.indexOf(s));
      const mat = toon({ map: tex.map, emissiveMap: tex.emissive, emissive: 0xffffff, emissiveIntensity: 0, vertexColors: true });
      this.nightMaterials.push({ mat, day: 0, night: s === 'glass' ? 1.12 : 1.05 });
      this.add(fb.build(), mat);
    }
    this.add(roofs.build(), toon({ map: makeRoofTexture(), vertexColors: true }));
    this.add(props.build(), toon({ vertexColors: true }));
    this.blinkers = new THREE.MeshBasicMaterial({ vertexColors: true });
    this.add(neon.build(), this.blinkers, false);
    for (const [text, bb] of billboards) {
      const mat = new THREE.MeshBasicMaterial({ map: makeBillboardTexture(text) });
      this.nightMaterials.push({ mat, day: 0.95, night: 1.25 });
      this.add(bb.build(), mat, false);
    }
  }

  // --------------------------------------------------------------- vegetation
  private buildVegetation(): void {
    // Palm: curved trunk + drooping fronds, vertex coloured.
    const palm = new MeshBuilder();
    const trunk = hex(0x8a6a48);
    const trunkDark = hex(0x6e533a);
    for (let k = 0; k < 6; k++) {
      const y0 = k * 1.4;
      const off = Math.pow(k / 6, 2) * 1.2;
      const off2 = Math.pow((k + 1) / 6, 2) * 1.2;
      palm.quad({ x: off - 0.25, y: y0, z: 0.25 }, { x: off + 0.25, y: y0, z: 0.25 }, { x: off2 + 0.22, y: y0 + 1.4, z: 0.22 }, { x: off2 - 0.22, y: y0 + 1.4, z: 0.22 }, { x: 0, y: 0, z: 1 }, [0, 0, 0, 0, 0, 0, 0, 0], k % 2 ? trunk : trunkDark);
      palm.quad({ x: off + 0.25, y: y0, z: -0.25 }, { x: off - 0.25, y: y0, z: -0.25 }, { x: off2 - 0.22, y: y0 + 1.4, z: -0.22 }, { x: off2 + 0.22, y: y0 + 1.4, z: -0.22 }, { x: 0, y: 0, z: -1 }, [0, 0, 0, 0, 0, 0, 0, 0], k % 2 ? trunk : trunkDark);
      palm.quad({ x: off + 0.25, y: y0, z: 0.25 }, { x: off + 0.25, y: y0, z: -0.25 }, { x: off2 + 0.22, y: y0 + 1.4, z: -0.22 }, { x: off2 + 0.22, y: y0 + 1.4, z: 0.22 }, { x: 1, y: 0, z: 0 }, [0, 0, 0, 0, 0, 0, 0, 0], k % 2 ? trunkDark : trunk);
      palm.quad({ x: off - 0.25, y: y0, z: -0.25 }, { x: off - 0.25, y: y0, z: 0.25 }, { x: off2 - 0.22, y: y0 + 1.4, z: 0.22 }, { x: off2 - 0.22, y: y0 + 1.4, z: -0.22 }, { x: -1, y: 0, z: 0 }, [0, 0, 0, 0, 0, 0, 0, 0], k % 2 ? trunkDark : trunk);
    }
    const crown = new THREE.Vector3(1.2, 8.4, 0);
    const greens = [hex(0x3f9b4a), hex(0x57b356), hex(0x2f7f3e)];
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2 + 0.3;
      const frond = new MeshBuilder();
      // Two segments drooping outward.
      frond.box(0, -0.08, -0.55, 2.2, 0.08, 0.55, { color: greens[k % 3] });
      frond.box(2.0, -0.6, -0.4, 3.8, -0.45, 0.4, { color: greens[(k + 1) % 3] });
      const m = new THREE.Matrix4().makeRotationY(a).premultiply(new THREE.Matrix4().makeTranslation(crown.x, crown.y, crown.z));
      m.multiply(new THREE.Matrix4().makeRotationZ(-0.25));
      palm.merge(frond, m);
    }
    palm.box(crown.x - 0.45, crown.y - 0.6, -0.45, crown.x + 0.45, crown.y + 0.2, 0.45, { color: hex(0x6b4f2f) });
    this.instanced(palm.build(), toon({ vertexColors: true }), this.city.palms, (p, m) => m.compose(new THREE.Vector3(p.x, 0, p.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, p.r, 0)), new THREE.Vector3(p.s, p.s, p.s)));

    const tree = new MeshBuilder();
    tree.prism(0, 0, 0, 2.4, 0.35, 0.28, 5, hex(0x6e533a), false);
    const canopy = new THREE.IcosahedronGeometry(2.4, 0);
    const pos = canopy.getAttribute('position');
    const tm = new MeshBuilder();
    for (let i = 0; i < pos.count; i += 3) {
      const a = new THREE.Vector3().fromBufferAttribute(pos, i);
      const b = new THREE.Vector3().fromBufferAttribute(pos, i + 1);
      const c = new THREE.Vector3().fromBufferAttribute(pos, i + 2);
      const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
      tm.quad(a, b, c, c, n, [0, 0, 0, 0, 0, 0, 0, 0], n.y > 0.3 ? hex(0x5aa84f) : hex(0x3f8a42));
    }
    tree.merge(tm, new THREE.Matrix4().makeTranslation(0, 3.6, 0).multiply(new THREE.Matrix4().makeScale(1, 0.85, 1)));
    this.instanced(tree.build(), toon({ vertexColors: true }), this.city.trees, (p, m) => m.compose(new THREE.Vector3(p.x, 0, p.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, p.r, 0)), new THREE.Vector3(p.s, p.s, p.s)));

    // Park pond + fountain plaza.
    const pond = new MeshBuilder();
    pond.prism(-30, 60, -0.3, 0.06, 13, 13, 12, hex(0x9a8f7e));
    this.add(pond.build(), toon({ vertexColors: true }), false);
    const pondWater = new MeshBuilder();
    pondWater.prism(-30, 60, 0, 0.1, 12, 12, 12, hex(0x3aa7c4));
    this.add(pondWater.build(), toon({ vertexColors: true }), false);
    const fountain = new MeshBuilder();
    fountain.prism(-30, -150, 0, 0.7, 6, 6, 10, hex(0xd8d0c2));
    fountain.prism(-30, -150, 0.7, 0.75, 5.4, 5.4, 10, hex(0x48b8d0));
    fountain.prism(-30, -150, 0.7, 2.4, 0.6, 0.5, 6, hex(0xd8d0c2));
    fountain.prism(-30, -150, 2.4, 2.7, 1.6, 1.6, 8, hex(0xd8d0c2));
    this.add(fountain.build(), toon({ vertexColors: true }));
  }

  private instanced<T>(geo: THREE.BufferGeometry, mat: THREE.Material, items: T[], place: (item: T, m: THREE.Matrix4) => void, layerFx = false): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, items.length));
    const m = new THREE.Matrix4();
    items.forEach((it, i) => {
      place(it, m);
      mesh.setMatrixAt(i, m);
    });
    mesh.count = items.length;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    if (layerFx) {
      mesh.layers.set(FX_LAYER);
      mesh.userData.castShadow = false;
    }
    this.group.add(mesh);
    return mesh;
  }

  // ------------------------------------------------------------- streetlights
  private buildStreetlights(): void {
    const pole = new MeshBuilder();
    pole.box(-0.12, 0, -0.12, 0.12, 5.2, 0.12, { color: hex(0x3a3f4a) });
    pole.box(-0.1, 5.0, -0.1, 0.1, 5.2, 1.6, { color: hex(0x3a3f4a) });
    this.instanced(pole.build(), toon({ vertexColors: true }), this.city.streetlights, (p, m) => m.compose(new THREE.Vector3(p.x, 0, p.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, p.r, 0)), new THREE.Vector3(1, 1, 1)));
    const lampGeo = new THREE.BoxGeometry(0.5, 0.2, 0.7);
    lampGeo.translate(0, 4.95, 1.5);
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xffe2a8 });
    this.nightMaterials.push({ mat: lampMat, day: 0.7, night: 2 });
    this.instanced(lampGeo, lampMat, this.city.streetlights, (p, m) => m.compose(new THREE.Vector3(p.x, 0, p.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, p.r, 0)), new THREE.Vector3(1, 1, 1)));
    const pool = new THREE.PlaneGeometry(9, 9);
    pool.rotateX(-Math.PI / 2);
    pool.translate(0, 0.3, 1.5);
    this.instanced(pool, this.glowMat(0xffc777, 0), this.city.streetlights, (p, m) => m.compose(new THREE.Vector3(p.x, 0, p.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, p.r, 0)), new THREE.Vector3(1, 1, 1)), true);
  }

  // ---------------------------------------------------------------- landmarks
  private buildLandmarks(): void {
    const L = this.city.landmarks;
    const b = new MeshBuilder();
    const wood = hex(0x9b7653);
    const woodDark = hex(0x6e5238);
    const concrete = hex(0xb9b4aa);
    const rng = new Rng(77);

    // Pier.
    const { pier } = L;
    b.box(pier.x0, 1.2, pier.z - pier.w / 2, pier.x1, 1.6, pier.z + pier.w / 2, { color: wood, topColor: hex(0xb08a62) });
    for (let x = pier.x0 + 4; x < pier.x1; x += 8)
      for (const s of [-1, 1]) b.box(x - 0.3, -2, pier.z + s * (pier.w / 2 - 0.6) - 0.3, x + 0.3, 1.2, pier.z + s * (pier.w / 2 - 0.6) + 0.3, { color: woodDark });
    for (const s of [-1, 1]) b.box(pier.x0, 1.6, pier.z + s * (pier.w / 2) - 0.1, pier.x1, 2.4, pier.z + s * (pier.w / 2) + 0.1, { color: hex(0xeae4d8), top: true });
    // Food stalls on the pier.
    for (let k = 0; k < 3; k++) {
      const x = pier.x0 + 14 + k * 14;
      b.box(x - 2, 1.6, pier.z - pier.w / 2 + 1, x + 2, 4.2, pier.z - pier.w / 2 + 4, { color: hex(rng.pick([0xff6f61, 0x48c9b0, 0xffd24a])) });
      b.box(x - 2.4, 4.2, pier.z - pier.w / 2 + 0.6, x + 2.4, 4.6, pier.z - pier.w / 2 + 4.4, { color: hex(0xf6f0e4) });
    }

    // Jetty + lighthouse.
    const { jetty, lighthouse } = L;
    for (let x = jetty.x0; x < jetty.x1; x += 4) {
      const h = rng.range(0.6, 1.6);
      b.box(x, -2, jetty.z - 3 - rng.range(0, 1), x + 4.2, h, jetty.z + 3 + rng.range(0, 1), { color: hex(rng.pick([0x77736c, 0x8a857c, 0x6b6760])) });
    }
    b.prism(lighthouse.x, lighthouse.z, 0.5, 3, 4.2, 4.2, 8, concrete);
    b.prism(lighthouse.x, lighthouse.z, 3, 22, 2.6, 1.8, 8, (i, w) => (w === 'top' ? hex(0xeeeeee) : i % 2 ? hex(0xf2f0ea) : hex(0xd64545)));
    for (let k = 0; k < 4; k++) b.prism(lighthouse.x, lighthouse.z, 3 + k * 4.75, 3 + k * 4.75 + 2.3, 2.62 - k * 0.2, 2.42 - k * 0.2, 8, hex(0xd64545), false);
    b.prism(lighthouse.x, lighthouse.z, 22, 22.5, 2.6, 2.6, 8, hex(0x333a44));
    b.prism(lighthouse.x, lighthouse.z, 25.2, 26.6, 2.2, 0.01, 8, hex(0xd64545));

    // Bridge to Marrow Keys.
    const { bridge } = L;
    b.box(bridge.x0, 3, bridge.z - 6, bridge.x1, 4, bridge.z + 6, { color: concrete, topColor: hex(0x55555f) });
    for (const s of [-1, 1]) b.box(bridge.x0, 4, bridge.z + s * 6 - 0.2, bridge.x1, 5, bridge.z + s * 6 + 0.2, { color: hex(0xe8e2d6) });
    const mid = (bridge.x0 + bridge.x1) / 2;
    for (const px of [bridge.x0 + 12, mid, bridge.x1 - 12]) {
      b.box(px - 1, -2, bridge.z - 4, px + 1, 3, bridge.z + 4, { color: concrete });
    }
    for (const px of [mid - 10, mid + 10]) for (const s of [-1, 1]) b.box(px - 0.6, 4, bridge.z + s * 6.5 - 0.6, px + 0.6, 22, bridge.z + s * 6.5 + 0.6, { color: hex(0xd6d0c4) });
    for (const s of [-1, 1]) b.box(mid - 10.6, 21, bridge.z + s * 6.5 - 0.5, mid + 10.6, 22, bridge.z + s * 6.5 + 0.5, { color: hex(0xd6d0c4) });

    // Ironside quay, cranes and containers.
    const { quay, cranes, containers } = L;
    b.box(quay.x0, -3, quay.z0, quay.x1, 0.3, quay.z1, { color: hex(0x9c9a92) });
    for (const c of cranes) {
      const orange = hex(0xe0662e);
      for (const dx of [-3, 3]) for (const dz of [-4, 4]) b.box(c.x + dx - 0.4, 0.3, c.z + dz - 0.4, c.x + dx + 0.4, 18, c.z + dz + 0.4, { color: orange });
      b.box(c.x - 3.6, 16, c.z - 18, c.x + 3.6, 18.5, c.z + 26, { color: orange });
      b.box(c.x - 2, 18.5, c.z - 6, c.x + 2, 21, c.z - 1, { color: hex(0xf2e6d2) });
      b.box(c.x - 0.8, 10, c.z + 14, c.x + 0.8, 16, c.z + 15.6, { color: hex(0x333333) });
    }
    const cont = new THREE.BoxGeometry(6, 2.6, 2.5);
    cont.translate(0, 1.3, 0);
    const contItems: { x: number; z: number; y: number; color: number }[] = [];
    for (const c of containers) for (let s = 0; s < c.stack; s++) contItems.push({ x: c.x, z: c.z, y: 0.3 + s * 2.6, color: c.color });
    const contMesh = this.instanced(cont, toon({}), contItems, (it, m) => m.makeTranslation(it.x, it.y, it.z));
    contItems.forEach((it, i) => contMesh.setColorAt(i, new THREE.Color(it.color)));

    // Marina boats (static).
    for (const m of L.marina) {
      b.box(m.x - 3, -1, m.z - 1.1, m.x + 3, 0.2, m.z + 1.1, { color: hex(0xf4f1ea) });
      b.box(m.x - 1, 0.2, m.z - 0.8, m.x + 1, 1.2, m.z + 0.8, { color: hex(0x5a8fb8) });
      b.box(m.x - 0.06, 0.2, m.z - 0.06, m.x + 0.06, 6, m.z + 0.06, { color: hex(0xdddddd) });
    }
    b.box(L.marina[0].x - 12, -1, L.marina[0].z - 4, L.marina[0].x - 9, 0.4, L.marina[L.marina.length - 1].z + 4, { color: wood });

    // Beach umbrellas and lifeguard tower near the pier.
    for (let k = 0; k < 26; k++) {
      const z = pier.z + rng.range(-120, 140);
      let x = pier.x0 + 6;
      while (x > 60 && this.isWaterish(x, z)) x -= 2;
      x -= rng.range(2, 12);
      if (Math.abs(z - pier.z) < 10 || this.city.shore[this.cellIdx(x, z)] > -2) continue;
      const col = hex(rng.pick([0xff3e6c, 0x2ee6c9, 0xffd24a, 0xffffff, 0x5ab8ff]));
      b.box(x - 0.06, 0, z - 0.06, x + 0.06, 2.4, z + 0.06, { color: hex(0xdddddd) });
      b.prism(x, z, 2.2, 2.9, 1.7, 0.05, 6, col);
      b.box(x + 0.6, 0.02, z - 0.5, x + 2.4, 0.08, z + 0.5, { color: col });
    }
    this.add(b.build(), toon({ vertexColors: true }));

    // Ferris wheel.
    this.buildFerrisWheel();

    // Lighthouse beam (FX) and lamp.
    const beamGeo = new THREE.PlaneGeometry(70, 9);
    beamGeo.translate(35, 0, 0);
    beamGeo.rotateX(-Math.PI / 2);
    const beamMat = this.glowMat(0xfff2c0, 0);
    beamMat.map = makeBeamTexture();
    this.beacon = new THREE.Mesh(beamGeo, beamMat);
    this.beacon.position.set(lighthouse.x, 23.5, lighthouse.z);
    this.beacon.layers.set(FX_LAYER);
    this.group.add(this.beacon);
    this.beaconLamp = new THREE.MeshBasicMaterial({ color: 0xfff2c0 });
    this.nightMaterials.push({ mat: this.beaconLamp, day: 0.8, night: 4 });
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 2.6, 8), this.beaconLamp);
    lamp.position.set(lighthouse.x, 23.8, lighthouse.z);
    this.group.add(lamp);
  }

  private cellIdx(x: number, z: number): number {
    const i = Math.max(0, Math.min(MASK_RES - 1, Math.floor((x + HALF) / MASK_CELL)));
    const j = Math.max(0, Math.min(MASK_RES - 1, Math.floor((z + HALF) / MASK_CELL)));
    return j * MASK_RES + i;
  }
  private isWaterish(x: number, z: number): boolean {
    return this.city.land[this.cellIdx(x, z)] === 0;
  }

  private buildFerrisWheel(): void {
    const { wheel, pier } = this.city.landmarks;
    const root = new THREE.Group();
    root.position.set(wheel.x, 1.6 + wheel.r + 3, wheel.z);
    const frame = new MeshBuilder();
    const white = hex(0xf4f1ea);
    // Supports (A-frame) — static.
    const supports = new MeshBuilder();
    for (const s of [-1, 1])
      for (const lean of [-1, 1]) {
        const m = new THREE.Matrix4().makeTranslation(lean * (wheel.r * 0.28), -(wheel.r + 3) / 2, s * 2.2).multiply(new THREE.Matrix4().makeRotationZ(lean * 0.28));
        const leg = new MeshBuilder();
        leg.box(-0.35, -(wheel.r + 3) / 2, -0.35, 0.35, (wheel.r + 3) / 2, 0.35, { color: white, bottom: true });
        supports.merge(leg, m);
      }
    supports.box(-0.5, -0.5, -2.6, 0.5, 0.5, 2.6, { color: hex(0x888888) });
    const sMesh = new THREE.Mesh(supports.build(), toon({ vertexColors: true }));
    root.add(sMesh);

    const N = 16;
    for (let k = 0; k < N; k++) {
      const a = (k / N) * Math.PI * 2;
      const a2 = ((k + 1) / N) * Math.PI * 2;
      for (const s of [-1.4, 1.4]) {
        // Rim segment.
        const p0 = new THREE.Vector3(Math.cos(a) * wheel.r, Math.sin(a) * wheel.r, s);
        const p1 = new THREE.Vector3(Math.cos(a2) * wheel.r, Math.sin(a2) * wheel.r, s);
        const seg = new MeshBuilder();
        const len = p0.distanceTo(p1);
        seg.box(-len / 2, -0.25, -0.2, len / 2, 0.25, 0.2, { color: white, bottom: true });
        const mid = p0.clone().add(p1).multiplyScalar(0.5);
        frame.merge(seg, new THREE.Matrix4().makeTranslation(mid.x, mid.y, mid.z).multiply(new THREE.Matrix4().makeRotationZ((a + a2) / 2 + Math.PI / 2)));
        // Spoke.
        const spoke = new MeshBuilder();
        spoke.box(0, -0.1, -0.1, wheel.r, 0.1, 0.1, { color: hex(0xdcd6ca), bottom: true });
        frame.merge(spoke, new THREE.Matrix4().makeTranslation(0, 0, s).multiply(new THREE.Matrix4().makeRotationZ(a)));
      }
    }
    this.wheel = new THREE.Group();
    this.wheel.add(new THREE.Mesh(frame.build(), toon({ vertexColors: true })));
    // Rim lights (instanced, coloured per bulb).
    const bulb = new THREE.BoxGeometry(0.6, 0.6, 0.6);
    const lights: { x: number; y: number; z: number }[] = [];
    for (let k = 0; k < N * 2; k++) {
      const a = (k / (N * 2)) * Math.PI * 2;
      for (const s of [-1.7, 1.7]) lights.push({ x: Math.cos(a) * wheel.r, y: Math.sin(a) * wheel.r, z: s });
    }
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.wheelLights = new THREE.InstancedMesh(bulb, bulbMat, lights.length);
    const m = new THREE.Matrix4();
    lights.forEach((l, i) => {
      this.wheelLights.setMatrixAt(i, m.makeTranslation(l.x, l.y, l.z));
      this.wheelLights.setColorAt(i, new THREE.Color(1, 1, 1));
    });
    this.wheel.add(this.wheelLights);
    root.add(this.wheel);
    // Gondolas stay upright: positioned each frame.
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
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.userData.castShadow = true;
    });
    this.group.add(root);
    void pier;
  }

  // ------------------------------------------------------------------ traffic
  private buildTraffic(): void {
    const car = new MeshBuilder();
    const glass: RGB = hex(0x1f2a3a);
    const tire: RGB = hex(0x15151a);
    car.box(-2.1, 0.35, -0.95, 2.1, 1.15, 0.95, { color: [1, 1, 1] });
    car.box(-1.1, 1.15, -0.85, 1.0, 1.85, 0.85, { color: glass, topColor: [0.92, 0.92, 0.92] });
    for (const x of [-1.35, 1.35]) for (const z of [-0.98, 0.98]) car.box(x - 0.4, 0, z - 0.12, x + 0.4, 0.75, z + 0.12, { color: tire });
    car.box(2.1, 0.6, -0.8, 2.15, 0.9, -0.4, { color: hex(0xfff3c4) });
    car.box(2.1, 0.6, 0.4, 2.15, 0.9, 0.8, { color: hex(0xfff3c4) });
    car.box(-2.15, 0.6, -0.8, -2.1, 0.9, -0.4, { color: hex(0xc83030) });
    car.box(-2.15, 0.6, 0.4, -2.1, 0.9, 0.8, { color: hex(0xc83030) });
    const geo = car.build();
    const rng = new Rng(9);
    const colors = [0xe8e4dc, 0x1f1f24, 0xc8322f, 0x2f6fb5, 0xf2c14a, 0x3f9b62, 0x9aa3ad, 0xff7a3d, 0x5b3fa0, 0x2ec4a8];
    const cars: { loop: number; offset: number; speed: number; color: number }[] = [];
    this.city.carLoops.forEach((loop, li) => {
      const n = Math.max(1, Math.floor(loop.length / 110));
      for (let k = 0; k < n; k++) cars.push({ loop: li, offset: (k / n) * loop.length + rng.range(0, 20), speed: rng.range(9, 15), color: rng.pick(colors) });
    });
    const mesh = new THREE.InstancedMesh(geo, toon({ vertexColors: true }), cars.length);
    cars.forEach((c, i) => mesh.setColorAt(i, new THREE.Color(c.color)));
    mesh.castShadow = true;
    this.group.add(mesh);
    const head = new THREE.PlaneGeometry(7, 4);
    head.rotateX(-Math.PI / 2);
    head.translate(5.2, 0.25, 0);
    const heads = new THREE.InstancedMesh(head, this.glowMat(0xfff0c8, 0), cars.length);
    heads.layers.set(FX_LAYER);
    this.group.add(heads);
    for (let i = 0; i < cars.length; i++) this.carPositions.push(new THREE.Vector3());

    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const pos = new THREE.Vector3();
    const one = new THREE.Vector3(1, 1, 1);
    const update = (time: number) => {
      cars.forEach((c, i) => {
        const loop = this.city.carLoops[c.loop];
        let d = (c.offset + time * c.speed) % loop.length;
        let k = 0;
        for (; k < loop.points.length; k++) {
          const p = loop.points[k];
          const nx = loop.points[(k + 1) % loop.points.length];
          const len = Math.hypot(nx.x - p.x, nx.z - p.z);
          if (d <= len) {
            const t = d / len;
            pos.set(p.x + (nx.x - p.x) * t, 0, p.z + (nx.z - p.z) * t);
            q.setFromAxisAngle(up, Math.atan2(-(nx.z - p.z), nx.x - p.x));
            break;
          }
          d -= len;
        }
        this.carPositions[i].copy(pos);
        m.compose(pos, q, one);
        mesh.setMatrixAt(i, m);
        heads.setMatrixAt(i, m);
      });
      mesh.instanceMatrix.needsUpdate = true;
      heads.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      heads.computeBoundingSphere();
    };
    update(0);
    this.movers.push({ mesh, update });
  }

  private buildBoats(): void {
    const boat = new MeshBuilder();
    boat.box(-4, -0.6, -1.4, 3, 0.8, 1.4, { color: hex(0xf4f1ea) });
    boat.quad({ x: 3, y: -0.6, z: 1.4 }, { x: 5.5, y: 0.8, z: 0 }, { x: 3, y: 0.8, z: 1.4 }, { x: 3, y: 0.8, z: 1.4 }, { x: 0.5, y: 0, z: 1 }, [0, 0, 0, 0, 0, 0, 0, 0], hex(0xf4f1ea));
    boat.quad({ x: 3, y: 0.8, z: -1.4 }, { x: 5.5, y: 0.8, z: 0 }, { x: 3, y: -0.6, z: -1.4 }, { x: 3, y: -0.6, z: -1.4 }, { x: 0.5, y: 0, z: -1 }, [0, 0, 0, 0, 0, 0, 0, 0], hex(0xf4f1ea));
    boat.floor(3, -1.4, 5.5, 1.4, 0.8, [0, 0, 1, 1], hex(0xe0dccf));
    boat.box(-2, 0.8, -1, 1, 2.2, 1, { color: hex(0x2f6fb5), topColor: hex(0xf4f1ea) });
    boat.box(-4, 0.55, -1.45, 3, 0.75, 1.45, { color: hex(0x2f6fb5), top: false });
    const mesh = new THREE.InstancedMesh(boat.build(), toon({ vertexColors: true }), this.city.boatPaths.length);
    this.group.add(mesh);
    const wake = new THREE.PlaneGeometry(14, 4);
    wake.rotateX(-Math.PI / 2);
    wake.translate(-10, 0.1, 0);
    const wakes = new THREE.InstancedMesh(wake, new THREE.MeshBasicMaterial({ map: makeWakeTexture(), transparent: true, depthWrite: false }), this.city.boatPaths.length);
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
    this.movers.push({ mesh, update });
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
    for (let i = 0; i < count; i++) this.cloudData.push({ x: rng.range(-HALF, HALF), z: rng.range(-HALF, HALF), s: rng.range(0.8, 1.8) });
    this.group.add(this.clouds);
  }

  // ------------------------------------------------------------------- update
  update(dt: number, env: EnvState): void {
    const t = env.time;
    for (const mv of this.movers) mv.update(t, env);

    // Night lighting.
    const n = env.night;
    for (const nm of this.nightMaterials) {
      const v = nm.day + (nm.night - nm.day) * n;
      if ((nm.mat as THREE.MeshToonMaterial).isMeshToonMaterial) (nm.mat as THREE.MeshToonMaterial).emissiveIntensity = v;
      else (nm.mat as THREE.MeshBasicMaterial).color.setScalar(v);
    }
    for (const g of this.glowMaterials) g.opacity = Math.min(1, n * 1.2) * 0.32;
    // Blinking aircraft lights.
    this.blinkers.color.setScalar(Math.floor(t * 1.2) % 2 === 0 ? 2.5 : 0.15);

    // Wet streets darken and cool down.
    for (const w of this.wetMaterials) w.mat.color.copy(w.base).multiplyScalar(1 - env.wet * 0.28).lerp(new THREE.Color(0.8, 0.85, 1), env.wet * 0.1);

    // Water.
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
      const hue = ((k + chase) % 12) / 12;
      c.setHSL(hue, 0.9, 0.6).multiplyScalar(0.8 + n * 1.3);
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
      if (cd.x > HALF + 60) cd.x -= HALF * 2 + 120;
      if (cd.x < -HALF - 60) cd.x += HALF * 2 + 120;
      if (cd.z > HALF + 60) cd.z -= HALF * 2 + 120;
      if (cd.z < -HALF - 60) cd.z += HALF * 2 + 120;
      m.makeScale(cd.s, 1, cd.s).setPosition(cd.x, 95, cd.z);
      this.clouds.setMatrixAt(i, m);
    }
    this.clouds.instanceMatrix.needsUpdate = true;
  }
}

const GLOW = makeGlowTexture(4);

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

import { Rng, fbm, clamp, lerp } from '@/core/math';
import {
  type P2,
  type OBB,
  SpatialGrid,
  obbBox,
  obbOverlap,
  obbCorners,
  toWorld,
  vertexFrames,
  pointInPolygon,
  dist,
  sampleAt,
  pathLength,
  yawFacing,
} from './geom';
import { WORLD_SIZE, HALF, CITY_HALF, DISTRICT_LIST, MAIN_COAST, KEYS_COAST, NODES, WAYS, ROAD_SPECS, type CoastPoint, type CoastKind, type DistrictId, type Way } from './layout';
import { ISLANDS } from './islands';
import { buildArchipelago } from './archipelago';
import type {
  CityData,
  CoastRing,
  RoadSeg,
  Junction,
  Pad,
  Mark,
  Structure,
  Prop,
  PropKind,
  ParkKind,
  ParkSpot,
  Fence,
  Deck,
  StaticBoat,
  Pool,
  Reserve,
  GroundKind,
  Landmarks,
  BoatKind,
} from './types';

export const MASK_CELL = 4;
export const MASK_RES = WORLD_SIZE / MASK_CELL;
const toCell = (v: number): number => clamp(Math.floor((v + HALF) / MASK_CELL), 0, MASK_RES - 1);
export const cellCenter = (i: number): number => -HALF + (i + 0.5) * MASK_CELL;

export function districtAt(x: number, z: number): DistrictId {
  for (const d of DISTRICT_LIST) if (pointInPolygon(x, z, d.poly)) return d.id;
  let best = DISTRICT_LIST[0];
  let bd = Infinity;
  for (const d of DISTRICT_LIST) {
    const dd = Math.hypot(d.label.x - x, d.label.z - z);
    if (dd < bd) {
      bd = dd;
      best = d;
    }
  }
  return best.id;
}

// --------------------------------------------------------------- palettes

const HOUSE_WALLS = [0xf2e6d0, 0xe8d3b0, 0xd5e6ee, 0xf0d6d2, 0xdde8cc, 0xf6f1e6, 0xebc9a6, 0xc9d9e8, 0xf3e3a6, 0xd9e6dc];
const HOUSE_ROOFS = [0x8a4b3c, 0x5a5f6b, 0x6b4a3a, 0x3f5a73, 0x9a5a3a, 0x4f6b4a, 0xb56a4a, 0x4a4a52, 0x7a6a5a];
const SHOP_WALLS = [0xe8e0d0, 0xd9cbb0, 0xf0ede4, 0xc96f5a, 0x7aa0b8, 0xe0b060, 0xb7d4c4, 0xe3a48c, 0xa9b8c9, 0xd6c3e0];
const BRICK = [0xa65a46, 0xb86d52, 0x8f4f40, 0xc27a5a];
const TRIMS = [0xf6f2ea, 0xffffff, 0xe9e2d0, 0x2f3540];
const ACCENTS = [0xd94848, 0x2f8f6f, 0x2f6fb5, 0xe0a030, 0x7a4fb0, 0xe06a8a, 0x3aa0a0];
const CROPS = [0x7fae4a, 0xd8c05a, 0x9b7a4e, 0x9fca5a, 0x6f9a3f, 0xc9a54a, 0x8fb85a];

interface SignChoice {
  text: string;
  bg: number;
  fg: number;
}
const sc = (text: string, bg: number, fg: number): SignChoice => ({ text, bg, fg });
const TOWN_SHOPS: SignChoice[] = [
  sc('BAKERY', 0xf6e3c0, 0x8a4b3c), sc('BOOKS', 0x2f4a6b, 0xf6f2ea), sc('RECORDS', 0x1f1f24, 0xff3e6c), sc('HARDWARE', 0xd94848, 0xffffff),
  sc('FLOWERS', 0xf0d6d2, 0x2f8f6f), sc('BARBER', 0xf6f2ea, 0x2f6fb5), sc('PHARMACY', 0x2f8f6f, 0xffffff), sc('DELI', 0xf3e3a6, 0x7a2f2f),
  sc('GROCERY', 0x3f9b62, 0xffffff), sc('PET SHOP', 0x5ab8ff, 0xffffff), sc('TOYS', 0xffd24a, 0xd94848), sc('ARCADE', 0x1a1033, 0x2ee6c9),
  sc('TATTOO', 0x1f1f24, 0xffb347), sc('BANK', 0x173a6b, 0xe9f4ff), sc('POST OFFICE', 0x2f6fb5, 0xffffff), sc('CLINIC', 0xffffff, 0xd94848),
  sc('GYM', 0x2f3540, 0xffd24a), sc('VIDEO', 0x7a4fb0, 0xffffff), sc('JEWELRY', 0x1f1f24, 0xf3e3a6), sc('SHOES', 0xe3a48c, 0x2f3540),
];
const FOOD: SignChoice[] = [
  sc('PIZZA', 0xd94848, 0xffffff), sc('TACOS', 0xffb347, 0x2b1240), sc('DONUTS', 0xf0a0c0, 0x5a2a3a), sc('ICE CREAM', 0xd5e6ee, 0xe06a8a),
  sc('CAFE', 0x6b4a3a, 0xf6e3c0), sc('SUSHI', 0x1f1f24, 0xf6f2ea), sc('BBQ', 0x7a2f2f, 0xffd24a), sc('BURGERS', 0xffd24a, 0xd94848),
  sc('NOODLES', 0xd94848, 0xffd24a), sc('GRILL', 0x2f3540, 0xffb347),
];
const BARS: SignChoice[] = [sc('BAR', 0x1a1033, 0xff3e6c), sc('PUB', 0x2f4a3a, 0xffd24a), sc('LOUNGE', 0x1a1033, 0xb18cff), sc('TAVERN', 0x5a3a2a, 0xf3e3a6), sc('CLUB', 0x111118, 0x2ee6c9), sc('SALOON', 0x6b4a3a, 0xffb347)];
const FLATS_SHOPS: SignChoice[] = [
  sc('THRIFT', 0x9b7a4e, 0xffffff), sc('PAWN', 0xffd24a, 0x1f1f24), sc('LAUNDRY', 0x5ab8ff, 0xffffff), sc('LIQUOR', 0xd94848, 0xffffff),
  sc('SUN MART', 0xffb347, 0xffffff), sc('SHRIMP', 0xff7a5a, 0xffffff), sc('SHELLS', 0xf3e3a6, 0x3aa0a0), sc('CHECKS CASHED', 0x2f8f6f, 0xffffff),
  sc('TIRES', 0x2f3540, 0xffd24a), sc('BAIT', 0x3aa0a0, 0xffffff),
];
const HARBOR_SHOPS: SignChoice[] = [
  sc('BAIT', 0x3aa0a0, 0xffffff), sc('TACKLE', 0x2f6fb5, 0xffffff), sc('OYSTERS', 0xf6f2ea, 0x2f4a6b), sc('SEAFOOD', 0x2f4a6b, 0xffb347),
  sc('SHRIMP', 0xff7a5a, 0xffffff), sc('MARINE SUPPLY', 0xd94848, 0xffffff), sc('ICE', 0x5ab8ff, 0xffffff), sc('NETS', 0x6b4a3a, 0xf3e3a6),
];
const BEACH_SHOPS: SignChoice[] = [
  sc('SURF', 0x2ec4a8, 0xffffff), sc('SWIMWEAR', 0xe06a8a, 0xffffff), sc('SHELLS', 0xf3e3a6, 0x3aa0a0), sc('ICE CREAM', 0xd5e6ee, 0xe06a8a),
  sc('SOUVENIRS', 0xffd24a, 0x2f6fb5), sc('TACOS', 0xffb347, 0x2b1240), sc('RENTALS', 0x2f6fb5, 0xffffff), sc('SUNGLASSES', 0x1f1f24, 0xffd24a),
];
const HIGHWAY: SignChoice[] = [sc('AUTO PARTS', 0xd94848, 0xffffff), sc('TIRES', 0x2f3540, 0xffd24a), sc('FURNITURE', 0x6b4a3a, 0xf6f2ea), sc('STORAGE', 0xe0a030, 0x1f1f24), sc('GUNS & AMMO', 0x2f4a3a, 0xf3e3a6), sc('FIREWORKS', 0xd94848, 0xffd24a), sc('RV SALES', 0x2f6fb5, 0xffffff)];
const HOTEL_NAMES = ['SEABREEZE', 'CORAL', 'SANDS', 'PELICAN', 'TROPICANA', 'SUNSET', 'BAYVIEW', 'PALMS', 'MARLIN', 'HIBISCUS'];
const GAS_BRANDS: SignChoice[] = [sc('GAS', 0xd94848, 0xffffff), sc('FUEL', 0x2f6fb5, 0xffffff), sc('GAS', 0x3f9b62, 0xffffff), sc('FUEL', 0xffb347, 0x1f1f24)];

// ------------------------------------------------------------------ coast

function buildRing(src: CoastPoint[], seed: number): CoastRing {
  const AMP: Record<CoastKind, number> = { rock: 9, bank: 6, beach: 3, quay: 0 };
  const n = src.length;
  const vAmp = src.map((p, i) => (p[2] === 'quay' || src[(i - 1 + n) % n][2] === 'quay' ? 0 : AMP[p[2]]));
  const pts: P2[] = [];
  const kind: CoastKind[] = [];
  const depth: number[] = [];
  const amp: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = src[i];
    const b = src[(i + 1) % n];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const k = Math.max(1, Math.ceil(len / 7));
    const da = a[2] === 'beach' ? (a[3] ?? 30) : 0;
    const db = b[2] === 'beach' ? (b[3] ?? 30) : da * 0.2;
    for (let s = 0; s < k; s++) {
      const t = s / k;
      pts.push({ x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t });
      kind.push(a[2]);
      depth.push(a[2] === 'beach' ? lerp(da, db, t) : 0);
      const base = lerp(vAmp[i], vAmp[(i + 1) % n], t);
      amp.push(a[2] === 'quay' ? 0 : base + (AMP[a[2]] - base) * Math.sin(Math.PI * t));
    }
  }
  const fr = vertexFrames(pts, true);
  const out = pts.map((p, i) => {
    const d = ((fbm(p.x * 0.012, p.z * 0.012, 3, seed) - 0.5) * 2 + (fbm(p.x * 0.06, p.z * 0.06, 2, seed + 5) - 0.5) * 0.6) * amp[i];
    return { x: p.x + fr[i].nx * d, z: p.z + fr[i].nz * d };
  });
  // Make sure the right-hand normal points inland.
  const f2 = vertexFrames(out, true);
  let inside = 0;
  for (let i = 0; i < out.length; i += 7) if (pointInPolygon(out[i].x + f2[i].nx * 3, out[i].z + f2[i].nz * 3, out)) inside++;
  if (inside < Math.ceil(out.length / 7) / 2) {
    out.reverse();
    kind.reverse();
    depth.reverse();
  }
  return { pts: out, kind, depth };
}

function rasterize(rings: CoastRing[]): Uint8Array {
  const land = new Uint8Array(MASK_RES * MASK_RES);
  for (let j = 0; j < MASK_RES; j++) {
    const z = cellCenter(j);
    const xs: number[] = [];
    for (const r of rings)
      for (let i = 0; i < r.pts.length; i++) {
        const p = r.pts[i];
        const q = r.pts[(i + 1) % r.pts.length];
        if (p.z > z !== q.z > z) xs.push(p.x + ((z - p.z) * (q.x - p.x)) / (q.z - p.z));
      }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil((xs[k] + HALF) / MASK_CELL - 0.5));
      const i1 = Math.min(MASK_RES - 1, Math.floor((xs[k + 1] + HALF) / MASK_CELL - 0.5));
      for (let i = i0; i <= i1; i++) land[j * MASK_RES + i] = 1;
    }
  }
  return land;
}

function shoreField(land: Uint8Array): Float32Array {
  const INF = 1e6;
  const dist = (target: number) => {
    const d = new Float32Array(MASK_RES * MASK_RES);
    for (let k = 0; k < d.length; k++) d[k] = land[k] === target ? 0 : INF;
    const D = Math.SQRT2;
    for (let j = 0; j < MASK_RES; j++)
      for (let i = 0; i < MASK_RES; i++) {
        const k = j * MASK_RES + i;
        if (i > 0) d[k] = Math.min(d[k], d[k - 1] + 1);
        if (j > 0) d[k] = Math.min(d[k], d[k - MASK_RES] + 1);
        if (i > 0 && j > 0) d[k] = Math.min(d[k], d[k - MASK_RES - 1] + D);
        if (i < MASK_RES - 1 && j > 0) d[k] = Math.min(d[k], d[k - MASK_RES + 1] + D);
      }
    for (let j = MASK_RES - 1; j >= 0; j--)
      for (let i = MASK_RES - 1; i >= 0; i--) {
        const k = j * MASK_RES + i;
        if (i < MASK_RES - 1) d[k] = Math.min(d[k], d[k + 1] + 1);
        if (j < MASK_RES - 1) d[k] = Math.min(d[k], d[k + MASK_RES] + 1);
        if (i < MASK_RES - 1 && j < MASK_RES - 1) d[k] = Math.min(d[k], d[k + MASK_RES + 1] + D);
        if (i > 0 && j < MASK_RES - 1) d[k] = Math.min(d[k], d[k + MASK_RES - 1] + D);
      }
    return d;
  };
  const toWater = dist(0);
  const toLand = dist(1);
  const shore = new Float32Array(MASK_RES * MASK_RES);
  for (let k = 0; k < shore.length; k++) shore[k] = land[k] ? -toWater[k] * MASK_CELL : toLand[k] * MASK_CELL;
  return shore;
}

// ------------------------------------------------------------------ roads

function smoothWithMarkers(ctrl: P2[], step: number): { pts: P2[]; idx: number[] } {
  const n = ctrl.length;
  const get = (i: number) => ctrl[Math.max(0, Math.min(n - 1, i))];
  const pts: P2[] = [];
  const idx: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    idx.push(pts.length);
    const p0 = get(i - 1);
    const p1 = get(i);
    const p2 = get(i + 1);
    const p3 = get(i + 2);
    const k = Math.max(1, Math.ceil(dist(p1, p2) / step));
    for (let s = 0; s < k; s++) {
      const t = s / k;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      pts.push({ x: f(p0.x, p1.x, p2.x, p3.x), z: f(p0.z, p1.z, p2.z, p3.z) });
    }
  }
  idx.push(pts.length);
  pts.push({ ...ctrl[n - 1] });
  return { pts, idx };
}

interface Frame {
  x: number;
  z: number;
  rot: number;
}

/** Generates the whole of Solmera Bay deterministically from the hand-made layout. */
export function generateCity(seed = 1987): CityData {
  return new Generator(seed).run();
}

export class Generator {
  rng: Rng;
  coasts: CoastRing[] = [];
  land!: Uint8Array;
  shore!: Float32Array;
  roads: RoadSeg[] = [];
  junctions: Junction[] = [];
  pads: Pad[] = [];
  marks: Mark[] = [];
  structures: Structure[] = [];
  props: Prop[] = [];
  spots: ParkSpot[] = [];
  fences: Fence[] = [];
  powerLines: P2[][] = [];
  decks: Deck[] = [];
  boats: StaticBoat[] = [];
  pools: Pool[] = [];
  reserves: Reserve[] = [];
  occ = new SpatialGrid<OBB>(24, HALF + 400);
  lm: Partial<Landmarks> = {};

  constructor(readonly seed: number) {
    this.rng = new Rng(seed);
  }

  run(): CityData {
    // The main island first, exactly as it has always been generated (saves
    // point into it by index); the archipelago is added afterwards.
    const islands = ISLANDS.map((d, i) => buildRing(d.coast, 20 + i));
    this.coasts = [buildRing(MAIN_COAST, 3), buildRing(KEYS_COAST, 9)];
    this.land = rasterize([...this.coasts, ...islands]);
    this.shore = shoreField(this.land);
    this.buildRoads();
    this.sites();
    this.fields();
    this.lots();
    this.streetFurniture();
    this.beaches();
    this.wilds();
    buildArchipelago(this, islands);
    const L = this.lm as Landmarks;
    return {
      seed: this.seed,
      land: this.land,
      shore: this.shore,
      coasts: this.coasts,
      roads: this.roads,
      junctions: this.junctions,
      pads: this.pads,
      marks: this.marks,
      structures: this.structures,
      props: this.props,
      parking: this.spots,
      fences: this.fences,
      powerLines: this.powerLines,
      decks: this.decks,
      boats: this.boats,
      pools: this.pools,
      reserves: this.reserves,
      boatPaths: [
        { cx: 790, cz: -260, rx: 50, rz: 150, speed: 0.035 },
        { cx: 160, cz: 740, rx: 210, rz: 26, speed: 0.025 },
        { cx: 100, cz: -860, rx: 260, rz: 20, speed: 0.02 },
        { cx: -860, cz: 40, rx: 18, rz: 220, speed: 0.025 },
        { cx: -480, cz: 610, rx: 140, rz: 30, speed: 0.03 },
        { cx: 820, cz: 120, rx: 40, rz: 80, speed: 0.04 },
      ],
      landmarks: L,
      spawn: { x: L.busStop.x, z: L.busStop.z - 4 },
    };
  }

  // ---------------------------------------------------------------- queries
  isLand(x: number, z: number): boolean {
    if (x < -HALF || x >= HALF || z < -HALF || z >= HALF) return false;
    return this.land[toCell(z) * MASK_RES + toCell(x)] === 1;
  }
  shoreAt(x: number, z: number): number {
    if (x < -HALF || x >= HALF || z < -HALF || z >= HALF) return 999;
    return this.shore[toCell(z) * MASK_RES + toCell(x)];
  }
  /** True when the whole rectangle is at least `inland` metres from the water. */
  onLand(o: OBB, inland = 4): boolean {
    for (const c of [...obbCorners(o), { x: o.x, z: o.z }]) if (this.shoreAt(c.x, c.z) > -inland) return false;
    return true;
  }
  free(o: OBB, pad = 0): boolean {
    const b = obbBox(o);
    const set = this.occ.query({ x0: b.x0 - pad, z0: b.z0 - pad, x1: b.x1 + pad, z1: b.z1 + pad });
    for (const other of set) if (obbOverlap(o, other, pad)) return false;
    return true;
  }
  reserve(o: OBB): void {
    this.occ.insert(o, obbBox(o));
  }
  at(f: Frame, u: number, v: number): P2 {
    return toWorld(f, u, v);
  }
  sub(f: Frame, u: number, v: number, rot = 0): Frame {
    const p = toWorld(f, u, v);
    return { x: p.x, z: p.z, rot: f.rot + rot };
  }

  // ----------------------------------------------------------------- adders
  S(f: Frame, u: number, v: number, s: Partial<Structure> & { kind: Structure['kind']; w: number; d: number; h: number }, reserve = true): Structure {
    const p = toWorld(f, u, v);
    const r = this.rng;
    const st: Structure = {
      floors: 1,
      roof: 'flat',
      wall: 0xe8e0d0,
      roofColor: 0x8a4b3c,
      trim: 0xf6f2ea,
      accent: r.pick(ACCENTS),
      district: districtAt(p.x, p.z),
      seed: r.int(0, 1e9),
      solid: true,
      enterable: true,
      variant: r.int(0, 3),
      ...s,
      x: p.x,
      z: p.z,
      rot: f.rot + (s.rot ?? 0),
    };
    this.structures.push(st);
    if (reserve) this.reserve({ x: st.x, z: st.z, hw: st.w / 2, hd: st.d / 2, rot: st.rot });
    return st;
  }
  pad(kind: GroundKind, f: Frame, u: number, v: number, w: number, d: number, layer: number, opts: { rot?: number; tint?: number; uvRot?: number; reserve?: boolean } = {}): void {
    const p = toWorld(f, u, v);
    const o: OBB = { x: p.x, z: p.z, hw: w / 2, hd: d / 2, rot: f.rot + (opts.rot ?? 0) };
    this.pads.push({ kind, poly: obbCorners(o), layer, tint: opts.tint, uvRot: opts.uvRot });
    if (opts.reserve) this.reserve(o);
  }
  disc(kind: GroundKind, x: number, z: number, r: number, layer: number, tint?: number): void {
    const poly: P2[] = [];
    const n = Math.max(10, Math.round(r * 1.2));
    for (let i = 0; i < n; i++) poly.push({ x: x + Math.cos((-i / n) * Math.PI * 2) * r, z: z + Math.sin((-i / n) * Math.PI * 2) * r });
    this.pads.push({ kind, poly, layer, tint });
  }
  P(k: PropKind, f: Frame, u: number, v: number, r = 0, s = 1, c?: number, y?: number): void {
    const p = toWorld(f, u, v);
    this.props.push({ k, x: p.x, z: p.z, r: f.rot + r, s, c, y });
  }
  Pw(k: PropKind, x: number, z: number, r = 0, s = 1, c?: number): void {
    this.props.push({ k, x, z, r, s, c });
  }
  mark(f: Frame, u: number, v: number, w: number, d: number, color = 0xf2efe6, rot = 0): void {
    const p = toWorld(f, u, v);
    this.marks.push({ x: p.x, z: p.z, rot: f.rot + rot, w, d, color });
  }
  fenceRect(f: Frame, u: number, v: number, w: number, d: number, kind: Fence['kind'], gaps: ('front' | 'back' | 'left' | 'right')[] = [], color?: number): void {
    const c = (a: number, b: number) => toWorld(f, u + a, v + b);
    const hw = w / 2;
    const hd = d / 2;
    const sides: Record<string, P2[]> = {
      back: [c(-hw, -hd), c(hw, -hd)],
      right: [c(hw, -hd), c(hw, hd)],
      front: [c(hw, hd), c(-hw, hd)],
      left: [c(-hw, hd), c(-hw, -hd)],
    };
    for (const [k, pts] of Object.entries(sides)) if (!gaps.includes(k as 'front')) this.fences.push({ pts, kind, color });
  }
  /**
   * A parking space. Vehicles are spawned on these at run time (and residents
   * park their own cars on them), so empty spaces are recorded too.
   * `r` is the frame-relative yaw of the car's long axis (local x).
   */
  car(f: Frame, u: number, v: number, r: number, kind: ParkKind = 'lot', filled = true, home = -1, flip = true): void {
    const p = toWorld(f, u, v);
    let yaw = f.rot + r + Math.PI / 2;
    if (flip && this.rng.chance(0.5)) yaw += Math.PI;
    this.spots.push({ x: p.x, z: p.z, yaw, kind, filled, home });
  }
  /** Asphalt lot with painted stalls. Rows run along local x; cars nose towards the aisle. */
  parking(f: Frame, u: number, v: number, w: number, d: number, fill = 0.55, layer = 3): void {
    const lot = this.sub(f, u, v);
    this.pad('asphalt', lot, 0, 0, w, d, layer);
    const SW = 2.8;
    const SD = 5.4;
    const rows: { v: number; dir: number }[] = [];
    if (d >= 13) {
      rows.push({ v: -d / 2 + SD / 2 + 0.3, dir: 1 });
      rows.push({ v: d / 2 - SD / 2 - 0.3, dir: -1 });
    } else rows.push({ v: -d / 2 + SD / 2 + 0.3, dir: 1 });
    if (d >= 34) {
      rows.push({ v: -SD / 2 - 0.1, dir: -1 });
      rows.push({ v: SD / 2 + 0.1, dir: 1 });
    }
    const n = Math.floor((w - 2) / SW);
    const u0 = -(n * SW) / 2;
    for (const row of rows) {
      for (let k = 0; k <= n; k++) this.mark(lot, u0 + k * SW, row.v, 0.14, SD - 0.4);
      for (let k = 0; k < n; k++) this.car(lot, u0 + (k + 0.5) * SW, row.v + this.rng.range(-0.15, 0.15), row.dir > 0 ? -Math.PI / 2 : Math.PI / 2, 'lot', this.rng.chance(fill), -1, false);
    }
    if (w > 40) for (let k = -1; k <= 1; k += 2) this.P('lampPost', lot, (k * w) / 4, 0, 0, 1);
  }

  // ------------------------------------------------------------------ roads
  buildRoads(ways: Way[] = WAYS, nodes: Record<string, [number, number]> = NODES): void {
    let id = this.roads.length;
    const first = this.roads.length;
    const firstJ = this.junctions.length;
    const degree = new Map<string, { half: number; walk: number; n: number }>();
    const bump = (node: string | null, half: number, walk: number) => {
      if (!node) return;
      const d = degree.get(node) ?? { half: 0, walk: 0, n: 0 };
      d.half = Math.max(d.half, half);
      d.walk = Math.max(d.walk, walk);
      d.n++;
      degree.set(node, d);
    };
    // Roads already built count towards their end nodes (a new way may join an old one).
    for (const r of this.roads) {
      bump(r.a, r.half, r.sidewalk);
      bump(r.b, r.half, r.sidewalk);
    }
    for (const w of ways) {
      const spec = ROAD_SPECS[w.type];
      const ctrl = w.pts.map((p) => (typeof p === 'string' ? { x: nodes[p][0], z: nodes[p][1] } : { x: p[0], z: p[1] }));
      const { pts, idx } = smoothWithMarkers(ctrl, 5);
      const cuts: number[] = [0];
      w.pts.forEach((p, i) => {
        if (typeof p === 'string' && i > 0 && i < w.pts.length - 1) cuts.push(i);
      });
      cuts.push(w.pts.length - 1);
      const walk = w.sidewalks ? spec.sidewalk : 0;
      for (let c = 0; c < cuts.length - 1; c++) {
        const c0 = cuts[c];
        const c1 = cuts[c + 1];
        const seg = pts.slice(idx[c0], idx[c1] + 1);
        if (seg.length < 2) continue;
        const a = typeof w.pts[c0] === 'string' ? (w.pts[c0] as string) : null;
        const b = typeof w.pts[c1] === 'string' ? (w.pts[c1] as string) : null;
        this.roads.push({ id: id++, name: w.name, type: w.type, pts: seg, half: spec.half, sidewalk: walk, a, b, bridge: seg.map((p) => !this.isLand(p.x, p.z)) });
        bump(a, spec.half, walk);
        bump(b, spec.half, walk);
      }
      if (w.culDeSac) {
        const end = pts[pts.length - 1];
        this.junctions.push({ id: `cul${id}`, x: end.x, z: end.z, r: 10.5, walk, island: 2.5 });
        this.roads[this.roads.length - 1].b = `cul${id}`;
      }
    }
    for (const [node, d] of degree) {
      if (d.n < 2 || this.junctions.some((j) => j.id === node)) continue;
      const [x, z] = nodes[node];
      const round = node === 'H6';
      this.junctions.push({ id: node, x, z, r: round ? 22 : d.half + 1.5, walk: round ? 3.5 : d.walk, island: round ? 9 : 0 });
    }
    // Reserve the road corridors so nothing gets built on them.
    const fresh = this.roads.slice(first);
    for (const r of fresh) {
      for (let i = 0; i < r.pts.length - 1; i++) {
        const a = r.pts[i];
        const b = r.pts[i + 1];
        const len = dist(a, b);
        if (len < 0.01) continue;
        this.reserve({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, hw: len / 2 + 0.5, hd: r.half + r.sidewalk + 0.2, rot: Math.atan2(-(b.z - a.z), b.x - a.x) });
      }
    }
    for (const j of this.junctions.slice(firstJ)) this.reserve({ x: j.x, z: j.z, hw: j.r + j.walk, hd: j.r + j.walk, rot: 0 });
    // Bridges: decks for collision, piles are drawn by the renderer.
    for (const r of fresh)
      for (let i = 0; i < r.pts.length - 1; i++) {
        if (!r.bridge[i] && !r.bridge[i + 1]) continue;
        const a = r.pts[i];
        const b = r.pts[i + 1];
        this.decks.push({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, rot: Math.atan2(-(b.z - a.z), b.x - a.x), w: dist(a, b) + 1, d: (r.half + r.sidewalk) * 2 + 1, y: 0, kind: 'concrete', rails: false });
      }
  }

  roadFrame(r: RoadSeg, d: number, side: number, off: number): Frame {
    const s = sampleAt(r.pts, d);
    const nx = -s.tz * side;
    const nz = s.tx * side;
    return { x: s.x + nx * off, z: s.z + nz * off, rot: yawFacing(-nx, -nz) };
  }

  // ------------------------------------------------------------------ sites
  sites(): void {
    this.reserveSites();
    this.airfield();
    this.townCentre();
    this.mall();
    this.gasStations();
    this.truckStop();
    this.motel();
    this.school();
    this.pier();
    this.harbor();
    this.lighthouse();
    this.marina();
    this.farms();
    this.cove();
    this.mansionOnPoint();
  }

  reserveSites(): void {
    const mk = (name: string, x0: number, z0: number, x1: number, z1: number, sign: string) => {
      const poly = [
        { x: x0, z: z0 },
        { x: x1, z: z0 },
        { x: x1, z: z1 },
        { x: x0, z: z1 },
      ];
      this.reserves.push({ name, poly });
      this.reserve({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, hw: (x1 - x0) / 2, hd: (z1 - z0) / 2, rot: 0 });
      this.pads.push({ kind: 'dirt', poly, layer: 1, tint: 0xd8cfb8 });
      this.fences.push({ pts: [...poly, poly[0]], kind: 'chain' });
      const f: Frame = { x: (x0 + x1) / 2, z: z1 + 1, rot: 0 };
      // Billboards along the fence announce what is coming.
      for (const u of [-(x1 - x0) / 3, (x1 - x0) / 3]) this.S(f, u, 3, { kind: 'billboard', w: 12, d: 1, h: 4, solid: true, enterable: false, sign: { text: sign, bg: 0xf6f2ea, fg: 0x2f4a6b } }, false);
      const rng = this.rng;
      for (let k = 0; k < 14; k++) this.Pw(rng.chance(0.5) ? 'cone' : 'barrel', rng.range(x0 + 10, x1 - 10), rng.range(z0 + 10, z1 - 10), rng.range(0, 6), 1, 0xff7a3d);
      this.S({ x: x0 + 30, z: z1 - 20, rot: 0 }, 0, 0, { kind: 'trailer', w: 3.2, d: 10, h: 3, wall: 0xf6f2ea, roofColor: 0xd6d0c4, accent: 0xe0a030, sign: { text: 'SITE OFFICE', bg: 0xe0a030, fg: 0x1f1f24 } });
    };
    mk('Northgate Business Park (future site)', -790, -760, -330, -575, 'FUTURE SITE: NORTHGATE BUSINESS PARK');
    mk('St. Agnes Medical Center (future site)', 200, -398, 368, -262, 'FUTURE SITE: ST AGNES HOSPITAL');
  }

  airfield(): void {
    const zR = -706;
    const x0 = -170;
    const x1 = 440;
    const f: Frame = { x: (x0 + x1) / 2, z: zR, rot: 0 };
    const len = x1 - x0;
    this.lm.runway = { x0, x1, z: zR, w: 24 };
    this.pads.push({ kind: 'lawn', poly: obbCorners({ x: f.x, z: zR + 34, hw: len / 2 + 40, hd: 70, rot: 0 }), layer: 1, tint: 0xe4ecc0 });
    this.pad('asphalt', f, 0, 0, len, 24, 3, { reserve: true });
    // Markings: threshold bars, centre dashes, aiming blocks, edge lines.
    for (const end of [-1, 1]) {
      const ue = (end * len) / 2;
      for (let k = -4; k <= 4; k++) if (k !== 0) this.mark(f, ue - end * 8, k * 2.2, 14, 1.1);
      this.mark(f, ue - end * 70, -5, 18, 2.6);
      this.mark(f, ue - end * 70, 5, 18, 2.6);
      for (let k = -2; k <= 2; k++) this.mark(f, ue - end * 3, k * 4.2, 1.2, 1.2, 0xf2c14a);
    }
    for (let u = -len / 2 + 30; u < len / 2 - 30; u += 30) this.mark(f, u, 0, 14, 0.7);
    this.mark(f, 0, -11.2, len - 4, 0.4);
    this.mark(f, 0, 11.2, len - 4, 0.4);
    for (let u = -len / 2 + 4; u <= len / 2 - 4; u += 30)
      for (const v of [-13.5, 13.5]) this.P('runwayLight', f, u, v, 0, 1);
    // Taxiway and connectors.
    const tz = zR + 46;
    const tf: Frame = { x: f.x, z: tz, rot: 0 };
    this.pad('asphalt', tf, 0, 0, len - 20, 12, 3, { reserve: true });
    for (let u = -len / 2 + 14; u < len / 2 - 14; u += 8) this.mark(tf, u, 0, 4, 0.3, 0xf2c14a);
    for (const u of [-len / 2 + 16, 0, len / 2 - 16]) {
      this.pad('asphalt', f, u, 23, 14, 34, 3);
      this.mark(f, u, 23, 0.3, 30, 0xf2c14a);
    }
    // Apron, hangars, tower, terminal.
    const af: Frame = { x: 330, z: tz + 36, rot: 0 };
    this.pad('concrete', af, 0, 0, 200, 50, 3, { reserve: true });
    for (let u = -80; u <= 80; u += 32) {
      this.mark(af, u, -6, 0.4, 16, 0xf2c14a);
      this.mark(af, u, 2, 8, 0.4, 0xf2c14a);
    }
    const hf: Frame = { x: 330, z: tz + 74, rot: Math.PI };
    for (let k = -2; k <= 1; k++) this.S(hf, k * 38 + 19, 0, { kind: 'hangar', w: 30, d: 24, h: 9, roof: 'gable', wall: k % 2 ? 0xc9d4dc : 0xb8c4cc, roofColor: 0x7a8794, accent: 0xd94848, sign: k === 0 ? { text: 'CUTTER FIELD', bg: 0x2f6fb5, fg: 0xffffff } : undefined });
    this.S({ x: 190, z: tz + 44, rot: Math.PI }, 0, 0, { kind: 'tower', w: 7, d: 7, h: 18, wall: 0xe8e0d0, roofColor: 0x3a3f4a, accent: 0x5ab8ff });
    this.S({ x: 190, z: tz + 78, rot: 0 }, 0, 0, { kind: 'terminal', w: 34, d: 16, h: 5, wall: 0xf0ede4, roofColor: 0x6b7a88, accent: 0x2f6fb5, sign: { text: 'TERMINAL', bg: 0x2f6fb5, fg: 0xffffff } });
    this.parking({ x: 120, z: tz + 82, rot: 0 }, 0, 0, 60, 30, 0.35);
    for (let k = 0; k < 3; k++) this.S({ x: 452, z: tz + 22 + k * 9, rot: 0 }, 0, 0, { kind: 'tank', w: 6, d: 6, h: 5, wall: 0xf0ede4, enterable: false });
    this.P('windsock', f, len / 2 - 40, -26, 0, 1);
    this.P('windsock', f, -len / 2 + 40, 26, 0, 1);
    // Perimeter fence with a gate on Airport Road.
    this.fences.push({ pts: [{ x: x0 - 40, z: -550 }, { x: 150, z: -553 }], kind: 'chain' });
    this.fences.push({ pts: [{ x: 230, z: -553 }, { x: 450, z: -553 }, { x: 470, z: -620 }], kind: 'chain' });
  }

  townCentre(): void {
    // Town hall faces Main Street; the plaza opens to Second Street behind it.
    const th: Frame = { x: 94, z: 2, rot: Math.PI };
    this.S(th, 0, 0, { kind: 'civic', w: 36, d: 20, h: 9, floors: 2, roof: 'hip', wall: 0xf0e6d2, roofColor: 0x5a6b7a, trim: 0xffffff, accent: 0x2f6fb5, sign: { text: 'TOWN HALL', bg: 0xf0e6d2, fg: 0x2f4a6b } });
    this.lm.townHall = { x: 94, z: 2 };
    const pz: Frame = { x: 92, z: 52, rot: 0 };
    this.pad('plaza', pz, 0, 0, 74, 52, 2, { reserve: true });
    this.S(pz, 0, 0, { kind: 'fountain', w: 9, d: 9, h: 2.2, solid: true, enterable: false }, false);
    this.S(pz, -24, 10, { kind: 'bandstand', w: 9, d: 9, h: 4, roof: 'hip', wall: 0xffffff, roofColor: 0xd94848, solid: false, enterable: false }, false);
    for (const [u, v] of [[-30, -20], [30, -20], [-30, 20], [30, 20], [0, -20], [0, 20], [18, 8], [-12, -8]]) this.P('tree', pz, u, v, this.rng.range(0, 6), this.rng.range(0.9, 1.2));
    for (let k = -3; k <= 3; k++) if (k) this.P('bench', pz, k * 9, 14, Math.PI, 1);
    for (const [u, v] of [[-36, -25], [36, -25], [-36, 25], [36, 25]]) this.P('lampPost', pz, u, v);
    this.P('statue', pz, 22, -8, 0, 1);
    this.P('flagpole', th, 0, 13, 0, 1);
    // Church on Church Street.
    const ch: Frame = { x: -58, z: 30, rot: -Math.PI / 2 };
    this.S(ch, 0, 0, { kind: 'church', w: 14, d: 28, h: 8, roof: 'gable', wall: 0xf6f1e6, roofColor: 0x5a5f6b, trim: 0xffffff, accent: 0x8a4b3c });
    this.pad('lawn', ch, 0, 0, 30, 44, 2, { reserve: true });
    this.fenceRect(ch, 0, 0, 30, 44, 'picket', ['front']);
    for (let k = 0; k < 6; k++) this.P('treeTall', ch, this.rng.chance(0.5) ? -12 : 12, this.rng.range(-18, 18), 0, this.rng.range(0.9, 1.1));
    // Fire and police stations.
    const fire: Frame = { x: 200, z: 128, rot: Math.PI };
    this.S(fire, 0, 0, { kind: 'fire', w: 24, d: 18, h: 8, floors: 2, wall: 0xc96f5a, roofColor: 0x6b6b70, accent: 0xd94848, sign: { text: 'FIRE STATION 1', bg: 0xd94848, fg: 0xffffff } });
    this.pad('concrete', fire, 0, 11, 24, 6, 3);
    const pol: Frame = { x: 352, z: 74, rot: 0 };
    this.S(pol, 0, 0, { kind: 'police', w: 28, d: 16, h: 7.5, floors: 2, wall: 0xd9d9d4, roofColor: 0x5a5f6b, accent: 0x2f4a6b, sign: { text: 'POLICE', bg: 0x173a6b, fg: 0xffffff } });
    this.parking(pol, -22, -2, 16, 28, 0.7);
    for (let k = 0; k < 3; k++) this.car(pol, -22 + this.rng.range(-1, 1), -10 + k * 8, Math.PI / 2, 'police', true, -1, false);
  }

  mall(): void {
    const f: Frame = { x: -362, z: 104, rot: Math.PI / 2 };
    this.S(f, 0, 0, { kind: 'mall', w: 120, d: 62, h: 11, wall: 0xe8e0d0, roofColor: 0xb0aaa0, accent: 0xff3e6c, sign: { text: 'BAYSIDE MALL', bg: 0xff3e6c, fg: 0xffffff } });
    this.lm.mall = { x: f.x, z: f.z };
    this.parking(f, 0, 63, 124, 60, 0.45);
    for (let k = -2; k <= 2; k++) this.P('treeFlower', f, k * 30, 33.5, 0, 0.9);
    this.S(f, 60, 92, { kind: 'sign', w: 3, d: 1, h: 9, solid: true, enterable: false, sign: { text: 'MALL', bg: 0xff3e6c, fg: 0xffffff, at: 'pole' } }, false);
    this.pad('concrete', f, 0, 32.5, 124, 3, 3);
  }

  gasStation(f: Frame, brand: SignChoice): void {
    this.pad('concrete', f, 0, 0, 46, 40, 3, { reserve: true });
    this.S(f, -12, -13, { kind: 'store', w: 18, d: 11, h: 4.2, wall: 0xf0ede4, roofColor: 0x8a8f96, accent: brand.bg, sign: { text: 'MART', bg: brand.bg, fg: brand.fg } });
    this.S(f, 4, 6, { kind: 'canopy', w: 26, d: 13, h: 5.4, wall: 0xf6f2ea, accent: brand.bg, solid: false, enterable: false, sign: { text: brand.text, bg: brand.bg, fg: brand.fg } }, false);
    for (const u of [-4, 12])
      for (const v of [3, 9]) {
        this.P('pump', f, u, v, 0, 1, brand.bg);
        this.car(f, u + (this.rng.chance(0.5) ? 3 : -3), v, 0, 'fuel', this.rng.chance(0.35));
      }
    this.S(f, 20, 18, { kind: 'sign', w: 2.6, d: 0.8, h: 8, solid: true, enterable: false, sign: { text: `${brand.text} 2.99`, bg: brand.bg, fg: brand.fg, at: 'pole' } }, false);
    this.P('vending', f, -2, -8, 0, 1, 0xd94848);
    this.P('bin', f, -6, -7, 0, 1);
    this.P('dumpster', f, -22, -18, 0, 1);
    this.P('phone', f, 2, -8, 0, 1);
  }

  gasStations(): void {
    this.gasStation({ x: -190, z: -340, rot: -Math.PI / 2 }, GAS_BRANDS[0]);
    this.gasStation({ x: -296, z: -120, rot: Math.PI / 2 }, GAS_BRANDS[1]);
    this.gasStation({ x: -78, z: 296, rot: Math.PI * 0.85 }, GAS_BRANDS[2]);
    this.gasStation({ x: -500, z: -320, rot: Math.PI }, GAS_BRANDS[3]);
  }

  truckStop(): void {
    const f: Frame = { x: -300, z: -440, rot: Math.PI / 2 };
    this.pad('concrete', f, 0, 0, 90, 70, 3, { reserve: true });
    this.S(f, -26, -24, { kind: 'diner', w: 26, d: 14, h: 5, wall: 0xd5e6ee, roofColor: 0x9aa3ad, accent: 0xd94848, sign: { text: 'TRUCK STOP DINER', bg: 0xd94848, fg: 0xffffff } });
    this.S(f, 16, 2, { kind: 'canopy', w: 36, d: 16, h: 6.5, wall: 0xf6f2ea, accent: 0x2f6fb5, solid: false, enterable: false, sign: { text: 'DIESEL', bg: 0x2f6fb5, fg: 0xffffff } }, false);
    for (const u of [4, 16, 28]) this.P('pump', f, u, 2, 0, 1, 0x2f6fb5);
    for (let k = 0; k < 4; k++) this.S(f, -36 + k * 9, 20, { kind: 'trailer', w: 3, d: 16, h: 4, wall: this.rng.pick([0xf6f2ea, 0xd94848, 0x2f6fb5, 0xd6d0c4]), roofColor: 0xd6d0c4, enterable: false, variant: 9 });
    this.S(f, 40, 30, { kind: 'sign', w: 3, d: 1, h: 11, solid: true, enterable: false, sign: { text: 'EAT FUEL', bg: 0xffd24a, fg: 0xd94848, at: 'pole' } }, false);
    this.parking(f, -26, -2, 30, 14, 0.6);
  }

  motel(): void {
    const f: Frame = { x: 58, z: 342, rot: 0 };
    this.S(f, 0, -8, { kind: 'motel', w: 46, d: 11, h: 6.4, floors: 2, wall: 0xf3e3a6, roofColor: 0x2ec4a8, accent: 0x2ec4a8, sign: { text: 'ZEST MOTEL', bg: 0x2ec4a8, fg: 0xffffff } });
    this.S(f, -29, 5, { kind: 'motel', w: 10, d: 18, h: 3.4, wall: 0xf3e3a6, roofColor: 0x2ec4a8, accent: 0xff3e6c, variant: 1, sign: { text: 'OFFICE', bg: 0xff3e6c, fg: 0xffffff } });
    this.parking(f, 4, 10, 40, 14, 0.4);
    this.S(f, 26, 18, { kind: 'sign', w: 3, d: 1, h: 9, solid: true, enterable: false, sign: { text: 'ZEST VACANCY', bg: 0xff3e6c, fg: 0xffffff, at: 'pole' } }, false);
    this.pools.push({ x: f.x + 28, z: f.z - 6, rot: 0, w: 7, d: 10 });
    this.pad('concrete', f, 28, -6, 11, 14, 3, { reserve: true });
    this.P('palm', f, 33, -12, 0, 1);
    this.P('palm', f, 23, 2, 1, 0.9);
    this.lm.motel = { x: f.x, z: f.z + 4 };
  }

  school(): void {
    const f: Frame = { x: 330, z: -78, rot: 0 };
    this.S(f, 0, 0, { kind: 'school', w: 64, d: 22, h: 7.5, floors: 2, wall: 0xc27a5a, roofColor: 0x6b6b70, trim: 0xf6f2ea, accent: 0x2f6fb5, sign: { text: 'BAYVIEW SCHOOL', bg: 0x2f6fb5, fg: 0xffffff } });
    this.lm.school = { x: f.x, z: f.z };
    this.pad('concrete', f, 0, 14, 70, 6, 3);
    this.P('flagpole', f, 0, 16, 0, 1);
    for (const u of [-28, -14, 14, 28]) this.P('tree', f, u, 18, 0, 1);
    this.parking(f, 46, 6, 26, 34, 0.5);
    // Sports: track + field and a court.
    const tf: Frame = { x: 330, z: -146, rot: 0 };
    this.pad('track', tf, 0, 0, 96, 56, 2, { reserve: true });
    this.pad('lawn', tf, 0, 0, 80, 40, 3, { tint: 0x9fd07a });
    this.mark(tf, 0, 0, 0.3, 40);
    for (const s of [-1, 1]) this.P('goal', tf, s * 37, 0, s > 0 ? Math.PI : 0, 1);
    const cf: Frame = { x: 400, z: -96, rot: 0 };
    this.pad('court', cf, 0, 0, 16, 28, 3, { reserve: true });
    this.mark(cf, 0, 0, 15, 0.2);
    for (const s of [-1, 1]) this.P('hoop', cf, 0, s * 13.2, s > 0 ? Math.PI : 0, 1);
    this.P('swing', f, -44, -2, 0, 1);
    this.fenceRect(tf, 0, 0, 100, 60, 'chain', ['front']);
  }

  pier(): void {
    const x = 262;
    const z0 = 452;
    const z1 = 690;
    this.lm.pier = { x, z0, z1, w: 14 };
    const deckY = 1.4;
    this.decks.push({ x, z: (z0 + z1) / 2, rot: 0, w: 14, d: z1 - z0, y: deckY, kind: 'wood', rails: true });
    this.decks.push({ x, z: z1 - 22, rot: 0, w: 44, d: 44, y: deckY, kind: 'wood', rails: true });
    this.reserve({ x, z: (z0 + z1) / 2 - 20, hw: 9, hd: (z1 - z0) / 2 + 20, rot: 0 });
    this.lm.wheel = { x: x + 8, z: z1 - 22, r: 16, rot: Math.PI / 2 };
    const f: Frame = { x, z: z1, rot: 0 };
    for (let k = 0; k < 4; k++) this.S(f, -5, -70 - k * 30, { kind: 'kiosk', w: 4, d: 4, h: 3, wall: this.rng.pick([0xff6f61, 0x48c9b0, 0xffd24a, 0x5ab8ff]), roofColor: 0xf6f0e4, solid: true, variant: k, y: deckY, sign: { text: this.rng.pick(['FRIES', 'CORN DOGS', 'LEMONADE', 'CANDY', 'BAIT']), bg: 0xffffff, fg: 0xd94848 } }, false);
    for (let k = 0; k < 7; k++) this.P('bench', f, 5.6, -40 - k * 22, -Math.PI / 2, 1, undefined, deckY);
    for (let k = 0; k < 8; k++) this.P('lampPost', f, k % 2 ? 6.2 : -6.2, -16 - k * 26, 0, 1, undefined, deckY);
    // Promenade plaza at the pier's foot + bus stop + Marisol's taco truck spot.
    const pf: Frame = { x, z: 428, rot: 0 };
    this.pad('plaza', pf, 0, 0, 40, 24, 3, { reserve: true });
    this.S(pf, 0, -6, { kind: 'sign', w: 14, d: 1, h: 6, solid: false, enterable: false, sign: { text: 'SUNSET PIER', bg: 0xff3e6c, fg: 0xffffff, at: 'roof' } }, false);
    for (const u of [-16, 16]) this.P('palm', pf, u, -4, 0, 1.1);
    this.lm.busStop = { x: x - 26, z: 418, rot: 0 };
    this.P('busStop', { x: x - 26, z: 417.5, rot: Math.PI }, 0, 0, 0, 1);
    this.lm.tacoTruck = { x: x + 16, z: 432, rot: 0 };
  }

  harbor(): void {
    const DOCKS = [-160, -104, -48, 8];
    this.lm.harbor = { x: 520, z: -80 };
    // Quay apron between Harbor Road and the water.
    this.pads.push({ kind: 'concrete', poly: [{ x: 462, z: -200 }, { x: 503, z: -200 }, { x: 503, z: 36 }, { x: 462, z: 36 }], layer: 2 });
    const mf: Frame = { x: 484, z: -128, rot: -Math.PI / 2 };
    this.S(mf, 0, 0, { kind: 'market', w: 40, d: 20, h: 6, roof: 'gable', wall: 0x7aa0b8, roofColor: 0xb0b8c0, accent: 0xffb347, sign: { text: 'FISH MARKET', bg: 0xffb347, fg: 0x1f1f24 } });
    this.S({ x: 484, z: -20, rot: -Math.PI / 2 }, 0, 0, { kind: 'warehouse', w: 30, d: 18, h: 7, roof: 'gable', wall: 0xb86d52, roofColor: 0x6b6b70, accent: 0x2f4a6b, sign: { text: 'COLD STORAGE', bg: 0x2f4a6b, fg: 0xffffff } });
    this.S({ x: 486, z: -76, rot: -Math.PI / 2 }, 0, 0, { kind: 'shack', w: 10, d: 8, h: 3.4, roof: 'shed', wall: 0x3aa0a0, roofColor: 0x6b6b70, sign: { text: 'BAIT', bg: 0xffffff, fg: 0x3aa0a0 } });
    const rng = this.rng;
    for (let k = 0; k < 40; k++) {
      const x = rng.range(466, 498);
      const z = rng.range(-196, 32);
      if (Math.abs(z + 128) < 24 || Math.abs(z + 20) < 18 || Math.abs(z + 76) < 8) continue;
      // Keep the landward ends of the docks clear.
      if (x > 488 && DOCKS.some((dz) => Math.abs(z - dz) < 5)) continue;
      this.Pw(rng.pick<PropKind>(['crate', 'crate', 'barrel', 'pallet', 'buoy']), x, z, rng.range(0, 6), 1, rng.pick([0xd94848, 0xffb347, 0x2f6fb5, 0x3f9b62]));
    }
    for (let z = -190; z < 30; z += 16) this.Pw('bollard', 501, z, 0, 1);
    // Wooden finger docks with moored boats.
    const kinds: BoatKind[] = ['trawler', 'skiff', 'trawler', 'sail', 'skiff', 'tug', 'trawler', 'cruiser'];
    let bi = 0;
    for (const z of DOCKS) {
      const len = 86;
      // Start the dock 9 m inland so it overlaps walkable ground on the quay.
      const inland = 9;
      this.decks.push({ x: 503 - inland + (len + inland) / 2, z, rot: 0, w: len + inland, d: 5, y: 1.1, kind: 'wood', rails: false });
      for (let u = 14; u < len - 6; u += 24)
        for (const s of [-1, 1]) {
          if (!rng.chance(0.75)) continue;
          const kind = kinds[bi++ % kinds.length];
          const L = kind === 'trawler' ? rng.range(17, 22) : kind === 'tug' ? 20 : kind === 'sail' ? rng.range(10, 13) : kind === 'cruiser' ? rng.range(12, 15) : rng.range(6, 8);
          const beam = L * 0.3;
          this.boats.push({ kind, x: 503 + u, z: z + s * (2.5 + beam / 2 + 0.6), rot: rng.chance(0.5) ? 0 : Math.PI, color: rng.pick([0xf4f1ea, 0x2f6fb5, 0xd94848, 0x3f9b62, 0xffb347, 0x2a3a4a]), len: L });
        }
    }
    // A ferry tied up along the north quay.
    this.boats.push({ kind: 'ferry', x: 562, z: -188, rot: 0, color: 0xf4f1ea, len: 38 });
  }

  lighthouse(): void {
    const f: Frame = { x: 744, z: 316, rot: -Math.PI * 0.75 };
    this.S(f, 0, 0, { kind: 'lighthouse', w: 7, d: 7, h: 26, wall: 0xf6f2ea, accent: 0xd64545, roofColor: 0x333a44 });
    this.lm.lighthouse = { x: f.x, z: f.z, h: 26 };
    this.S(f, -2, 15, { kind: 'cottage', w: 9, d: 7, h: 3.2, roof: 'gable', wall: 0xf6f1e6, roofColor: 0xd64545, rot: Math.PI });
    this.fenceRect(f, -1, 8, 24, 32, 'picket', ['front']);
    for (let k = 0; k < 22; k++) {
      const a = this.rng.range(0, Math.PI * 2);
      const r = this.rng.range(14, 40);
      const x = f.x + Math.cos(a) * r;
      const z = f.z + Math.sin(a) * r;
      if (this.isLand(x, z)) this.Pw('rock', x, z, this.rng.range(0, 6), this.rng.range(0.6, 1.8));
    }
  }

  marina(): void {
    const rng = this.rng;
    this.lm.marina = { x: 626, z: 674 };
    this.S({ x: 664, z: 664, rot: -Math.PI * 0.8 }, 0, 0, { kind: 'restaurant', w: 18, d: 12, h: 4.5, wall: 0xf6f2ea, roofColor: 0x2f4a6b, accent: 0x2ee6c9, sign: { text: 'YACHT CLUB', bg: 0x2f4a6b, fg: 0xffffff } });
    for (let k = 0; k < 4; k++) {
      const len = 48;
      const z = 628 + k * 22;
      const x0 = 640 + k * 9;
      this.decks.push({ x: x0 - len / 2, z, rot: 0, w: len, d: 4, y: 1, kind: 'wood', rails: false });
      for (let u = 8; u < len; u += 13)
        for (const s of [-1, 1]) {
          if (!rng.chance(0.7)) continue;
          const kind: BoatKind = rng.pick(['yacht', 'sail', 'cruiser', 'yacht']);
          const L = kind === 'yacht' ? rng.range(18, 26) : kind === 'sail' ? rng.range(11, 14) : rng.range(12, 16);
          this.boats.push({ kind, x: x0 - u, z: z + s * (2 + L * 0.15 + 0.5), rot: Math.PI, color: rng.pick([0xf4f1ea, 0xf4f1ea, 0x1f2a3a, 0x2f6fb5]), len: L });
        }
    }
    this.keysClub();
  }

  /** Country club in the middle of the Keys loop: clubhouse, pool, courts and a putting green. */
  keysClub(): void {
    const rng = this.rng;
    const f: Frame = { x: 748, z: 628, rot: -Math.PI * 0.15 };
    this.pad('lawn', f, 0, 0, 54, 40, 2, { reserve: true, tint: 0xc8f0a0 });
    this.S(f, -10, -10, { kind: 'restaurant', w: 20, d: 12, h: 5, wall: 0xf6f2ea, roofColor: 0x2f6b4a, accent: 0x2ee6c9, sign: { text: 'KEYS CLUB', bg: 0x2f6b4a, fg: 0xffffff } });
    this.pad('plaza', f, -10, 2, 24, 8, 3);
    this.pools.push({ ...toWorld(f, -10, 3), rot: f.rot, w: 11, d: 4.5 });
    for (let k = 0; k < 5; k++) this.P('lounger', f, -18 + k * 4, 7.5, 0, 1, rng.pick([0xffffff, 0x2ee6c9]));
    this.pad('court', f, 15, -6, 11, 22, 3, { reserve: true });
    this.mark(f, 15, -6, 10.4, 0.12, 0xffffff);
    this.fenceRect(f, 15, -6, 13, 24, 'chain', []);
    // Putting green with a bunker and a flag.
    const g = toWorld(f, 13, 13);
    this.disc('lawn', g.x, g.z, 6.5, 3, 0xa8e078);
    const b = toWorld(f, 4, 15);
    this.disc('sand', b.x, b.z, 2.6, 3);
    this.P('flagpole', f, 14, 12, 0, 0.35, 0xff3e6c);
    this.P('cart', f, 3, -12, 0.3, 1, 0xffffff);
    this.P('cart', f, 5.5, -12, 0.3, 1, 0xffffff);
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2;
      this.P(k % 3 ? 'palm' : 'palmShort', f, Math.cos(a) * 25, Math.sin(a) * 18, rng.range(0, 6), rng.range(0.9, 1.2));
    }
  }


  farmstead(f: Frame, size: number): void {
    const rng = this.rng;
    this.pad('dirt', f, 0, 0, size, size * 0.8, 2, { reserve: true, tint: 0xc8b48a });
    this.S(f, -size * 0.22, size * 0.18, { kind: 'farmhouse', w: 13, d: 10, h: 6, floors: 2, roof: 'gable', wall: rng.pick([0xf6f1e6, 0xf3e3a6, 0xd5e6ee]), roofColor: rng.pick(HOUSE_ROOFS) });
    this.S(f, size * 0.18, -size * 0.12, { kind: 'barn', w: 18, d: 26, h: 6, roof: 'gambrel', wall: 0xb03a2e, roofColor: 0x5a5f6b, trim: 0xffffff, rot: Math.PI / 2 });
    this.S(f, size * 0.18 + 17, -size * 0.12 - 9, { kind: 'silo', w: 6, d: 6, h: 16, wall: 0xc9d0d6, roofColor: 0x9aa3ad, enterable: false });
    this.S(f, size * 0.18 + 16.5, -size * 0.12 + 1, { kind: 'silo', w: 5, d: 5, h: 13, wall: 0xc9d0d6, roofColor: 0x9aa3ad, enterable: false });
    this.S(f, -size * 0.3, -size * 0.25, { kind: 'shed', w: 8, d: 6, h: 3, roof: 'shed', wall: 0x8a6a4a, roofColor: 0x6b6b70 });
    this.S(f, -size * 0.05, -size * 0.32, { kind: 'windmill', w: 3, d: 3, h: 12, solid: true, enterable: false }, false);
    this.P('tractor', f, 0, 0, rng.range(0, 6), 1, rng.pick([0x3f9b62, 0xd94848]));
    for (let k = 0; k < 8; k++) this.P('hay', f, rng.range(-size * 0.4, size * 0.4), rng.range(size * 0.25, size * 0.38), rng.range(0, 3), 1);
    for (let k = 0; k < 6; k++) this.P('tree', f, rng.range(-size * 0.45, -size * 0.3), rng.range(-size * 0.35, size * 0.35), rng.range(0, 6), rng.range(1, 1.4));
    this.P('trough', f, size * 0.05, size * 0.05, 0, 1);
    this.lm.farm ??= { x: f.x, z: f.z };
  }

  farms(): void {
    this.farmstead({ x: -560, z: -400, rot: 0.08 }, 70);
    this.farmstead({ x: -690, z: -190, rot: -0.12 }, 60);
    this.farmstead({ x: -650, z: -430, rot: 0.2 }, 54);
    // Orchard.
    const of: Frame = { x: -470, z: -180, rot: 0.12 };
    this.pad('dirt', of, 0, 0, 90, 60, 1, { reserve: true, tint: 0xa8b878 });
    for (let u = -40; u <= 40; u += 8) for (let v = -24; v <= 24; v += 8) this.P('treeFruit', of, u, v, this.rng.range(0, 6), this.rng.range(0.85, 1.05));
    this.fenceRect(of, 0, 0, 92, 62, 'farm', ['front']);
    // Farm stand by Valley Road.
    this.S({ x: -470, z: -272, rot: 0 }, 0, 0, { kind: 'kiosk', w: 8, d: 4, h: 3, roof: 'shed', wall: 0x9b7653, roofColor: 0xd94848, sign: { text: 'FRESH PRODUCE', bg: 0xf3e3a6, fg: 0x3f9b62 } });
  }

  fields(): void {
    const rng = new Rng(this.seed + 11);
    for (let x = -780; x < -340; x += 92)
      for (let z = -490; z < -70; z += 84) {
        const w = rng.range(70, 100);
        const d = rng.range(56, 80);
        const rot = rng.range(-0.12, 0.12);
        const o: OBB = { x: x + 46 + rng.range(-8, 8), z: z + 42 + rng.range(-8, 8), hw: w / 2, hd: d / 2, rot };
        if (!this.onLand(o, 18) || !this.free(o, 3)) continue;
        const f: Frame = { x: o.x, z: o.z, rot };
        const pasture = rng.chance(0.28);
        if (pasture) {
          this.pad('grass', f, 0, 0, w, d, 1, { tint: 0xa8d080, reserve: true });
          this.fenceRect(f, 0, 0, w, d, 'farm');
          for (let k = 0; k < rng.int(4, 9); k++) this.P('cow', f, rng.range(-w / 2 + 4, w / 2 - 4), rng.range(-d / 2 + 4, d / 2 - 4), rng.range(0, 6), 1, rng.pick([0xffffff, 0x6b4a3a, 0x1f1f24]));
          this.P('trough', f, w / 2 - 6, 0, 0, 1);
        } else {
          const crop = rng.pick(CROPS);
          this.pad('field', f, 0, 0, w, d, 1, { tint: crop, uvRot: rot, reserve: true });
          if (crop === 0xd8c05a || crop === 0xc9a54a) for (let k = 0; k < rng.int(3, 8); k++) this.P('hay', f, rng.range(-w / 2 + 4, w / 2 - 4), rng.range(-d / 2 + 4, d / 2 - 4), rng.range(0, 3), 1);
          if (rng.chance(0.3)) this.P('scarecrow', f, rng.range(-w / 4, w / 4), rng.range(-d / 4, d / 4), 0, 1);
          if (rng.chance(0.4)) this.fenceRect(f, 0, 0, w + 2, d + 2, 'farm', ['front']);
        }
      }
  }

  cove(): void {
    // Shell Cove: shrimpers tied up along little docks.
    const rng = this.rng;
    for (const [x, len] of [
      [-340, 34],
      [-384, 40],
      [-420, 30],
    ] as [number, number][]) {
      const z0 = 424;
      this.decks.push({ x, z: z0 + len / 2, rot: 0, w: 4, d: len, y: 1, kind: 'wood', rails: false });
      for (const s of [-1, 1])
        if (rng.chance(0.8)) {
          const kind: BoatKind = rng.chance(0.5) ? 'trawler' : 'skiff';
          const L = kind === 'trawler' ? rng.range(14, 18) : rng.range(6, 8);
          this.boats.push({ kind, x: x + s * (2 + L * 0.16 + 0.6), z: z0 + len / 2 + 2, rot: Math.PI / 2 * (rng.chance(0.5) ? 1 : -1), color: rng.pick([0xf4f1ea, 0x3aa0a0, 0xd94848, 0xffb347]), len: L });
        }
    }
    this.pads.push({ kind: 'concrete', poly: [{ x: -440, z: 404 }, { x: -312, z: 404 }, { x: -312, z: 426 }, { x: -440, z: 426 }], layer: 2 });
    this.reserve({ x: -376, z: 415, hw: 64, hd: 11, rot: 0 });
    this.S({ x: -404, z: 408, rot: Math.PI }, 0, 0, { kind: 'shack', w: 12, d: 8, h: 3.4, roof: 'shed', wall: 0xff7a5a, roofColor: 0x6b6b70, sign: { text: 'SHRIMP', bg: 0xffffff, fg: 0xff7a5a } }, false);
    for (let k = 0; k < 14; k++) this.Pw(rng.pick<PropKind>(['crate', 'barrel', 'buoy', 'pallet']), rng.range(-436, -316), rng.range(410, 424), rng.range(0, 6), 1, rng.pick([0xd94848, 0xffb347, 0x2f6fb5]));
  }

  mansionOnPoint(): void {
    this.mansion({ x: 572, z: 232, rot: Math.PI / 2 - 0.3 }, 66, 62);
    this.lm.mansion = { x: 572, z: 232 };
  }

  // ------------------------------------------------------------------- lots
  lots(roads: RoadSeg[] = this.roads): void {
    const order = [...roads].sort((a, b) => ROAD_SPECS[b.type].half - ROAD_SPECS[a.type].half);
    for (const r of order) {
      if (r.type === 'dirt') continue;
      const L = pathLength(r.pts);
      for (const side of [-1, 1]) {
        let d = 8;
        while (d < L - 8) {
          const mid = sampleAt(r.pts, d);
          const district = districtAt(mid.x, mid.z);
          const plan = this.planLot(district, r, side, d);
          if (!plan) {
            d += 6;
            continue;
          }
          const off = r.half + r.sidewalk + plan.setback + plan.D / 2 + 0.7;
          const f = this.roadFrame(r, Math.min(L - 1, d + plan.w / 2), side, off);
          const o: OBB = { x: f.x, z: f.z, hw: plan.w / 2, hd: plan.D / 2, rot: f.rot };
          const beachSide = district === 'beach' && this.shoreAt(f.x, f.z) > -100;
          const okLand = beachSide ? this.onLand(o, 70) : this.onLand(o, plan.inland ?? 8);
          if (okLand && districtAt(f.x, f.z) === district && this.free(o, 0.4)) {
            this.reserve(o);
            plan.build(f, plan.w, plan.D, plan.setback + r.sidewalk + 0.7);
            d += plan.w + plan.gap;
          } else d += 5;
        }
      }
    }
  }

  /** A repeatable dice roll that doesn't disturb the main random stream (so old layouts stay put). */
  private hashChance(d: number, side: number, p: number): boolean {
    const x = Math.sin(Math.floor(d) * 12.9898 + side * 78.233 + this.roads.length * 3.1) * 43758.5453;
    return x - Math.floor(x) < p;
  }

  planLot(
    district: DistrictId,
    r: RoadSeg,
    side: number,
    d: number,
  ): { w: number; D: number; setback: number; gap: number; inland?: number; build: (f: Frame, w: number, D: number, toRoad: number) => void } | null {
    const rng = this.rng;
    const big = r.type === 'avenue' || r.type === 'highway';
    switch (district) {
      case 'palmcrest':
        if (big && rng.chance(0.15)) return { w: rng.range(16, 22), D: 22, setback: 2, gap: 2, build: (f, w, D, t) => this.lotShop(f, w, D, t, rng.chance(0.5) ? FOOD : TOWN_SHOPS, 1) };
        return { w: rng.range(22, 28), D: rng.range(30, 36), setback: 1, gap: 0, build: (f, w, D, t) => this.lotHouse(f, w, D, t) };
      case 'oldtown': {
        if (big && this.hashChance(d, side, 0.09)) return { w: 30, D: 28, setback: 2, gap: 4, build: (f, w, D) => this.lotGarage(f, w, D, true) };
        if (big || rng.chance(0.55)) {
          const pick = rng.next();
          const list = pick < 0.5 ? TOWN_SHOPS : pick < 0.8 ? FOOD : BARS;
          return { w: rng.range(11, 19), D: rng.range(20, 26), setback: 0, gap: rng.chance(0.75) ? 0.3 : 4, build: (f, w, D, t) => this.lotShop(f, w, D, t, list, rng.int(1, 3)) };
        }
        return { w: rng.range(18, 22), D: 28, setback: 1, gap: 0, build: (f, w, D, t) => this.lotHouse(f, w, D, t) };
      }
      case 'route9': {
        const p = rng.next();
        if (p < 0.22) return { w: rng.range(50, 66), D: 52, setback: 2, gap: 6, build: (f, w, D) => this.lotStrip(f, w, D, rng.chance(0.5) ? HIGHWAY : FLATS_SHOPS) };
        if (p < 0.4) return { w: 34, D: 36, setback: 2, gap: 6, build: (f, w, D) => this.lotDiner(f, w, D) };
        if (p < 0.55) return { w: 56, D: 42, setback: 2, gap: 8, build: (f, w, D) => this.lotMotel(f, w, D) };
        if (p < 0.8) return { w: rng.range(36, 48), D: rng.range(38, 46), setback: 3, gap: 6, build: (f, w, D) => this.lotWarehouse(f, w, D) };
        if (p < 0.9) return { w: 30, D: 30, setback: 2, gap: 6, build: (f, w, D) => this.lotGarage(f, w, D) };
        return { w: 16, D: 6, setback: 6, gap: 60, build: (f) => this.billboard(f) };
      }
      case 'beach': {
        if (r.type === 'highway') return null;
        const pt = sampleAt(r.pts, d);
        const nx = -pt.tz * side;
        const nz = pt.tx * side;
        const towardSea = this.shoreAt(pt.x + nx * 30, pt.z + nz * 30) > this.shoreAt(pt.x, pt.z);
        if (towardSea) {
          const p = rng.next();
          if (p < 0.55) return { w: rng.range(40, 56), D: 18, setback: 0, gap: 0, inland: 70, build: (f, w, D) => this.parking(f, 0, 0, w, D, 0.6) };
          if (p < 0.85) return { w: 22, D: 18, setback: 0, gap: 2, inland: 70, build: (f, w, D) => this.lotBeachBar(f, w, D) };
          return { w: 14, D: 14, setback: 2, gap: 4, inland: 70, build: (f) => this.S(f, 0, 0, { kind: 'restroom', w: 9, d: 6, h: 3, wall: 0xf6f2ea, roofColor: 0x3aa0a0, sign: { text: 'RESTROOMS', bg: 0x3aa0a0, fg: 0xffffff } }) };
        }
        const p = rng.next();
        if (p < 0.45) return { w: rng.range(46, 62), D: rng.range(44, 52), setback: 2, gap: 4, build: (f, w, D) => this.lotHotel(f, w, D) };
        if (p < 0.65) return { w: 52, D: 40, setback: 2, gap: 4, build: (f, w, D) => this.lotMotel(f, w, D) };
        return { w: rng.range(14, 20), D: 22, setback: 0, gap: 0.5, build: (f, w, D, t) => this.lotShop(f, w, D, t, rng.chance(0.4) ? BARS : rng.chance(0.5) ? BEACH_SHOPS : FOOD, rng.int(1, 2)) };
      }
      case 'harbor':
        if (rng.chance(0.45)) return { w: rng.range(30, 40), D: rng.range(30, 40), setback: 2, gap: 3, build: (f, w, D) => this.lotWarehouse(f, w, D) };
        return { w: rng.range(12, 18), D: 20, setback: 0, gap: 1, build: (f, w, D, t) => this.lotShop(f, w, D, t, rng.chance(0.3) ? BARS : HARBOR_SHOPS, rng.int(1, 2)) };
      case 'flats': {
        if (this.hashChance(d, side, 0.07)) return { w: 30, D: 28, setback: 2, gap: 4, build: (f, w, D) => this.lotGarage(f, w, D, true) };
        const p = rng.next();
        if (p < 0.5) return { w: rng.range(14, 17), D: 28, setback: 1, gap: 0, build: (f, w, D) => this.lotTrailer(f, w, D) };
        if (p < 0.72) return { w: rng.range(18, 22), D: 26, setback: 1, gap: 0, build: (f, w, D, t) => this.lotHouse(f, w, D, t, true) };
        if (p < 0.9) return { w: rng.range(14, 20), D: 22, setback: 2, gap: 1, build: (f, w, D, t) => this.lotShop(f, w, D, t, FLATS_SHOPS, 1) };
        return { w: 48, D: 46, setback: 2, gap: 4, build: (f, w, D) => this.lotStrip(f, w, D, FLATS_SHOPS) };
      }
      case 'valley':
        if (rng.chance(0.25)) return { w: rng.range(30, 40), D: 36, setback: 4, gap: 40, build: (f, w, D, t) => this.lotHouse(f, w, D, t, true) };
        return null;
      case 'keys':
        return { w: rng.range(44, 54), D: rng.range(40, 48), setback: 2, gap: 2, inland: 5, build: (f, w, D) => this.mansion(f, w, D) };
      case 'point':
        return { w: rng.range(26, 32), D: 34, setback: 2, gap: 6, build: (f, w, D, t) => this.lotHouse(f, w, D, t) };
      case 'aurelia': {
        // A harbour town: shops and bars down by the water and on the avenue, houses up the hill.
        const pt = sampleAt(r.pts, d);
        if (pt.z > 200 && !big) return { w: rng.range(20, 26), D: rng.range(28, 34), setback: 1, gap: 0, build: (f, w, D, t) => this.lotHouse(f, w, D, t) };
        const p = rng.next();
        if (p < 0.55) return { w: rng.range(12, 18), D: rng.range(20, 24), setback: 0, gap: rng.chance(0.7) ? 0.3 : 3, build: (f, w, D, t) => this.lotShop(f, w, D, t, rng.chance(0.4) ? FOOD : rng.chance(0.5) ? HARBOR_SHOPS : TOWN_SHOPS, rng.int(1, 3)) };
        if (p < 0.7) return { w: rng.range(14, 18), D: 22, setback: 0, gap: 1, build: (f, w, D, t) => this.lotShop(f, w, D, t, BARS, rng.int(1, 2)) };
        if (p < 0.82) return { w: rng.range(46, 56), D: rng.range(40, 46), setback: 2, gap: 4, build: (f, w, D) => this.lotHotel(f, w, D) };
        return { w: rng.range(18, 24), D: 28, setback: 1, gap: 0, build: (f, w, D, t) => this.lotHouse(f, w, D, t) };
      }
      default:
        return null;
    }
  }

  /** Nothing grows inside a home garage or on its apron (cars have to get in and out). */
  private clearApron(gb: OBB, from: number): void {
    const c = Math.cos(gb.rot);
    const n = Math.sin(gb.rot);
    for (let i = this.props.length - 1; i >= from; i--) {
      const pr = this.props[i];
      const dx = pr.x - gb.x;
      const dz = pr.z - gb.z;
      const lz = dx * n + dz * c;
      if (Math.abs(dx * c - dz * n) < gb.hw + 1.5 && lz > -gb.hd - 1.5 && lz < gb.hd + 9) this.props.splice(i, 1);
    }
  }

  lotHouse(f: Frame, w: number, D: number, toRoad: number, modest = false): void {
    const rng = this.rng;
    const dist = districtAt(f.x, f.z);
    this.pad(modest ? 'grass' : 'lawn', f, 0, 0, w, D, 2, { tint: modest ? 0xd8d0a0 : undefined });
    const hw = rng.range(9, Math.min(modest ? 11 : 14, w - 7));
    const hd = rng.range(8, modest ? 10 : 12);
    const floors = !modest && rng.chance(0.4) ? 2 : 1;
    const front = rng.range(6.5, 9);
    const v = D / 2 - front - hd / 2;
    const g = rng.chance(0.5) ? 1 : -1;
    const hu = -g * rng.range(1, 2.5);
    const roof = rng.chance(0.55) ? 'gable' : 'hip';
    this.S(f, hu, v, { kind: modest ? 'bungalow' : 'house', w: hw, d: hd, h: floors * 3.1, floors, roof, wall: rng.pick(HOUSE_WALLS), roofColor: rng.pick(HOUSE_ROOFS), trim: rng.pick(TRIMS.slice(0, 3)), accent: rng.pick(ACCENTS) });
    const houseIdx = this.structures.length - 1;
    // Driveway to the road, garage and car.
    let garageBox: OBB | null = null;
    const propsBefore = this.props.length;
    const du = hu + g * (hw / 2 + 2.2);
    const driveLen = D / 2 - (v - hd / 2) + toRoad;
    if (Math.abs(du) < w / 2 - 1.5) {
      this.pad('concrete', f, du, D / 2 + toRoad - driveLen / 2, 3.6, driveLen, 3);
      if (!modest && rng.chance(0.45) && Math.abs(du + g * 1.4) + 3.2 < w / 2) {
        const gv = v - hd / 2 + 3.6;
        this.S(f, du + g * 0.6, gv, { kind: 'garage', w: 6, d: 7, h: 3, roof: 'flat', wall: 0xf0ede4, roofColor: 0x8a8f96, home: houseIdx, bays: 1 });
        const gp = toWorld(f, du + g * 0.6, gv);
        garageBox = { x: gp.x, z: gp.z, hw: 3, hd: 3.5, rot: f.rot };
        // A car may be shut inside (decided from the house's own seed: the city's random stream is untouched).
        const hs = this.structures[houseIdx];
        this.car(f, du + g * 0.6, gv - 0.2, -Math.PI / 2, 'garage', (hs.seed % 100) < 55, houseIdx, false);
      }
      this.car(f, du, D / 2 - 4.5, Math.PI / 2, 'home', rng.chance(0.6), houseIdx);
      if (modest && rng.chance(0.25)) this.P('boatTrailer', f, du, v, Math.PI / 2, 1, rng.pick([0xf4f1ea, 0x3aa0a0, 0xd94848]));
    }
    this.pad('concrete', f, hu, D / 2 - front / 2, 1.3, front, 3);
    this.P('mailbox', f, du + g * 2.2, D / 2 + toRoad - 0.6, 0, 1, rng.pick([0x2f3540, 0xd94848, 0xffffff]));
    // Planting.
    for (let k = 0; k < rng.int(2, 4); k++) this.P(rng.chance(0.3) ? 'bushFlower' : 'bush', f, hu + rng.range(-hw / 2, hw / 2), v + hd / 2 + 1, rng.range(0, 6), rng.range(0.7, 1), rng.pick([0xe06a8a, 0xffd24a, 0xffffff, 0xd94848]));
    const trees = rng.int(1, 3);
    for (let k = 0; k < trees; k++) {
      const tu = rng.range(-w / 2 + 2, w / 2 - 2);
      const tv = rng.chance(0.5) ? rng.range(D / 2 - front + 1, D / 2 - 1.5) : rng.range(-D / 2 + 2, v - hd / 2 - 2);
      if (Math.abs(tu - du) < 3) continue;
      const kind: PropKind = dist === 'flats' || dist === 'keys' || dist === 'point' ? rng.pick(['palm', 'palmShort', 'tree']) : rng.pick(['tree', 'tree', 'treeFlower', 'palm', 'pine']);
      this.P(kind, f, tu, tv, rng.range(0, 6), rng.range(0.8, 1.15));
    }
    if (garageBox) this.clearApron(garageBox, propsBefore);
    // Back yard.
    const back = v - hd / 2 + D / 2;
    if (back > 9 && !modest && rng.chance(dist === 'palmcrest' ? 0.35 : 0.15)) {
      const pw = Math.min(8, hw - 2);
      const pv = -D / 2 + back / 2;
      this.pad('concrete', f, hu, pv, pw + 3, Math.min(back - 2, 7), 3);
      const p = toWorld(f, hu, pv);
      this.pools.push({ x: p.x, z: p.z, rot: f.rot, w: pw, d: Math.min(back - 4, 4.5) });
      this.P('lounger', f, hu + pw / 2 + 1, pv, 0, 1, rng.pick([0xffffff, 0x5ab8ff, 0xffd24a]));
    } else if (back > 7) {
      const pick = rng.next();
      if (pick < 0.35) this.P('grill', f, hu + rng.range(-3, 3), -D / 2 + back / 2, 0, 1);
      else if (pick < 0.55) this.P('swing', f, hu, -D / 2 + back / 2, 0, 0.8);
      else if (pick < 0.75) this.S(f, -g * (w / 2 - 3), -D / 2 + 3, { kind: 'shed', w: 3, d: 3, h: 2.4, roof: 'shed', wall: rng.pick(HOUSE_WALLS), roofColor: 0x6b6b70, enterable: false });
    }
    // Fences.
    if (!modest && rng.chance(0.35)) {
      this.fences.push({ pts: [toWorld(f, -w / 2 + 0.3, D / 2 - 0.4), toWorld(f, Math.min(hu - 1, du - 2.2), D / 2 - 0.4)], kind: 'picket' });
      if (hu + 1 < du - 2.2 || du + 2.2 < hu - 1) {
        /* path and drive both cut the fence */
      }
      this.fences.push({ pts: [toWorld(f, Math.max(hu + 1, du + 2.2), D / 2 - 0.4), toWorld(f, w / 2 - 0.3, D / 2 - 0.4)], kind: 'picket' });
    }
    if (rng.chance(modest ? 0.4 : 0.6)) this.fenceRect(f, 0, -D / 4 + (v - hd / 2) / 2, w - 0.6, D / 2 - (v - hd / 2), modest ? 'chain' : 'wood', ['front']);
  }

  lotShop(f: Frame, w: number, D: number, toRoad: number, list: SignChoice[], floorsMax: number): void {
    const rng = this.rng;
    const sign = rng.pick(list);
    const floors = rng.int(1, floorsMax);
    const d = rng.range(12, D - 3);
    const kind = list === FOOD ? 'restaurant' : list === BARS ? 'bar' : floors > 1 ? 'townhouse' : 'shop';
    const brick = rng.chance(floors > 1 ? 0.45 : 0.2);
    this.S(f, 0, D / 2 - d / 2, { kind, w: w - 0.3, d, h: floors === 1 ? rng.range(4.2, 5.2) : floors * 3.4 + 0.6, floors, roof: 'flat', wall: brick ? rng.pick(BRICK) : rng.pick(SHOP_WALLS), roofColor: 0xa8a49c, trim: rng.pick(TRIMS), accent: sign.bg, sign: { text: sign.text, bg: sign.bg, fg: sign.fg } });
    this.pad('concrete', f, 0, 0, w, D, 2);
    if (D - d > 4) {
      this.P(rng.chance(0.5) ? 'dumpster' : 'bin', f, rng.range(-w / 2 + 2, w / 2 - 2), -D / 2 + 1.5, 0, 1, rng.pick([0x3f6b4a, 0x2f4a6b]));
      if (rng.chance(0.4)) this.P('crate', f, rng.range(-w / 2 + 2, w / 2 - 2), -D / 2 + 2, rng.range(0, 1), 1);
    }
    // Sidewalk life.
    const sv = D / 2 + toRoad * 0.45;
    if (list === FOOD && toRoad > 2) for (let k = 0; k < Math.floor(w / 5); k++) this.P('cafeTable', f, -w / 2 + 2.5 + k * 5, D / 2 + 1.4, 0, 1, sign.bg);
    else if (rng.chance(0.35) && toRoad > 2) this.P(rng.pick<PropKind>(['bench', 'bin', 'vending', 'phone']), f, rng.range(-w / 3, w / 3), sv, Math.PI, 1, 0xd94848);
  }

  lotStrip(f: Frame, w: number, D: number, list: SignChoice[]): void {
    const rng = this.rng;
    const d = 14;
    const units = Math.max(2, Math.round(w / 15));
    const uw = (w - 2) / units;
    for (let k = 0; k < units; k++) {
      const sign = rng.pick(list);
      this.S(f, -w / 2 + 1 + uw * (k + 0.5), -D / 2 + d / 2 + 1, { kind: 'strip', w: uw, d, h: 5, wall: rng.pick(SHOP_WALLS), roofColor: 0xa8a49c, accent: sign.bg, variant: k, sign: { text: sign.text, bg: sign.bg, fg: sign.fg } });
    }
    this.pad('concrete', f, 0, -D / 2 + d + 2.5, w, 3, 3);
    this.parking(f, 0, (d + 4) / 2, w, D - d - 4, 0.5);
    this.S(f, w / 2 - 2, D / 2 - 1.5, { kind: 'sign', w: 2.6, d: 0.8, h: 8, solid: true, enterable: false, sign: { text: rng.pick(['PLAZA', 'CENTER', 'SHOPS']), bg: 0x2f4a6b, fg: 0xffd24a, at: 'pole' } }, false);
  }

  lotDiner(f: Frame, w: number, D: number): void {
    const rng = this.rng;
    const name = rng.pick(['DINER', 'BURGERS', 'PANCAKES', 'BBQ', 'CHICKEN', 'TACOS']);
    this.S(f, -w / 2 + 11, -D / 2 + 7, { kind: 'diner', w: 20, d: 11, h: 4.6, wall: rng.pick([0xd5e6ee, 0xf0ede4, 0xf3e3a6]), roofColor: 0x9aa3ad, accent: rng.pick(ACCENTS), sign: { text: name, bg: 0xd94848, fg: 0xffffff } });
    this.parking(f, 0, 8, w, D - 16, 0.5);
    this.S(f, w / 2 - 2, D / 2 - 1.5, { kind: 'sign', w: 2.6, d: 0.8, h: 9, solid: true, enterable: false, sign: { text: name, bg: 0xffd24a, fg: 0xd94848, at: 'pole' } }, false);
    this.P('dumpster', f, w / 2 - 3, -D / 2 + 2, 0, 1, 0x3f6b4a);
  }

  lotMotel(f: Frame, w: number, D: number): void {
    const rng = this.rng;
    const name = rng.pick(HOTEL_NAMES);
    const wall = rng.pick([0xf3e3a6, 0xf0d6d2, 0xd5e6ee, 0xf6f1e6]);
    const roof = rng.pick([0x2ec4a8, 0xd94848, 0x2f6fb5, 0x8a4b3c]);
    this.S(f, -5, -D / 2 + 6.5, { kind: 'motel', w: w - 12, d: 11, h: 6.4, floors: 2, wall, roofColor: roof, accent: roof, sign: { text: `${name} MOTEL`, bg: roof, fg: 0xffffff } });
    this.S(f, w / 2 - 5, -D / 2 + 14, { kind: 'motel', w: 9, d: 12, h: 3.4, wall, roofColor: roof, variant: 1, sign: { text: 'OFFICE', bg: 0xffffff, fg: roof } });
    this.parking(f, -4, 6, w - 14, 14, 0.35);
    if (rng.chance(0.6)) {
      const p = toWorld(f, -w / 2 + 6, D / 2 - 6);
      this.pools.push({ x: p.x, z: p.z, rot: f.rot, w: 6, d: 8 });
      this.P('palm', f, -w / 2 + 2, D / 2 - 2, 0, 1);
    }
    this.S(f, w / 2 - 2, D / 2 - 1.5, { kind: 'sign', w: 2.6, d: 0.8, h: 9, solid: true, enterable: false, sign: { text: 'VACANCY', bg: 0xff3e6c, fg: 0xffffff, at: 'pole' } }, false);
  }

  lotHotel(f: Frame, w: number, D: number): void {
    const rng = this.rng;
    const floors = rng.int(3, 6);
    const name = rng.pick(HOTEL_NAMES);
    const hw = w - 8;
    const hd = rng.range(16, 20);
    this.pad('plaza', f, 0, 0, w, D, 2);
    this.S(f, 0, -D / 2 + hd / 2 + 2, { kind: 'hotel', w: hw, d: hd, h: floors * 3.4 + 1, floors, wall: rng.pick([0xf6f1e6, 0xf0d6d2, 0xd5e6ee, 0xf3e3a6, 0xe8d3b0]), roofColor: 0xa8a49c, accent: rng.pick(ACCENTS), sign: { text: `HOTEL ${name}`, bg: 0xffffff, fg: rng.pick([0xff3e6c, 0x2f6fb5, 0x2ec4a8]), at: 'roof' } });
    const fv = -D / 2 + hd + 2;
    this.pad('asphalt', f, 0, (fv + D / 2) / 2, w - 6, D / 2 - fv, 3);
    for (let k = -2; k <= 2; k++) this.P('palm', f, (k * (w - 8)) / 4, D / 2 - 2, rng.range(0, 6), rng.range(1, 1.25));
    if (rng.chance(0.6)) {
      const p = toWorld(f, w / 4, fv + 6);
      this.pools.push({ x: p.x, z: p.z, rot: f.rot, w: 9, d: 5 });
    }
    for (let k = 0; k < 3; k++) this.car(f, (k - 1) * (w / 4), fv + 6, 0);
  }

  lotBeachBar(f: Frame, w: number, D: number): void {
    const rng = this.rng;
    const s = rng.pick([sc('TIKI BAR', 0x6b4a3a, 0xffd24a), sc('BEACH BAR', 0x2ec4a8, 0xffffff), sc('SURF SHOP', 0xff8a3d, 0xffffff), sc('SNACKS', 0xffd24a, 0xd94848), sc('ICE CREAM', 0xd5e6ee, 0xe06a8a), sc('RENTALS', 0x2f6fb5, 0xffffff)]);
    this.pad('plaza', f, 0, 0, w, D, 2);
    this.S(f, 0, -2, { kind: 'kiosk', w: 10, d: 7, h: 3.4, roof: s.text === 'TIKI BAR' ? 'hip' : 'flat', wall: rng.pick([0xf6f2ea, 0x9b7653, 0xf3e3a6]), roofColor: s.text === 'TIKI BAR' ? 0xc9a54a : 0xd6d0c4, accent: s.bg, sign: { text: s.text, bg: s.bg, fg: s.fg } });
    for (let k = 0; k < 4; k++) this.P('cafeTable', f, -w / 2 + 3 + k * 5, D / 2 - 3, 0, 1, s.bg);
    this.P('surfRack', f, w / 2 - 2, -3, Math.PI / 2, 1);
    this.P('palm', f, -w / 2 + 1, -D / 2 + 1, 0, 1);
  }

  lotWarehouse(f: Frame, w: number, D: number): void {
    const rng = this.rng;
    const metal = rng.chance(0.6);
    this.pad('concrete', f, 0, 0, w, D, 2);
    const sign = rng.chance(0.5) ? rng.pick([sc('STORAGE', 0xe0a030, 0x1f1f24), sc('SUPPLY CO', 0x2f4a6b, 0xffffff), sc('LUMBER', 0x6b4a3a, 0xf3e3a6), sc('MOVERS', 0xd94848, 0xffffff), sc('ICE CO', 0x5ab8ff, 0xffffff)]) : undefined;
    this.S(f, 0, -4, { kind: 'warehouse', w: w - 6, d: D - 14, h: rng.range(6.5, 9), roof: rng.chance(0.5) ? 'gable' : 'flat', wall: metal ? rng.pick([0xb8c4cc, 0xc9d0d6, 0xd6d0c4, 0x8fa8a0, 0xc2a888]) : rng.pick(BRICK), roofColor: 0x8a8f96, accent: rng.pick(ACCENTS), sign: sign ? { ...sign } : undefined, variant: metal ? 1 : 0 });
    for (let k = 0; k < rng.int(3, 8); k++) this.P(rng.pick<PropKind>(['crate', 'pallet', 'barrel', 'pallet']), f, rng.range(-w / 2 + 2, w / 2 - 2), D / 2 - rng.range(2, 6), rng.range(0, 3), 1, rng.pick([0xd94848, 0x2f6fb5, 0x3f9b62, 0xffb347]));
    this.car(f, rng.range(-w / 3, w / 3), D / 2 - 4, 0, 'work', rng.chance(0.5));
    this.P('dumpster', f, -w / 2 + 2, D / 2 - 2, 0, 1, 0x2f4a6b);
    if (rng.chance(0.5)) this.fenceRect(f, 0, 0, w, D, 'chain', ['front']);
  }

  lotGarage(f: Frame, w: number, D: number, shop = false): void {
    const rng = this.rng;
    this.pad('concrete', f, 0, 0, w, D, 2);
    const s = shop ? rng.pick([sc('AUTO REPAIR', 0x2f4a6b, 0xffd24a), sc('GARAGE', 0x1f2a3a, 0xffd24a), sc('TUNE SHOP', 0xd94848, 0xffffff), sc('MOTOR WORKS', 0x2b2f36, 0xff9a3a)]) : rng.pick([sc('AUTO REPAIR', 0x2f4a6b, 0xffd24a), sc('CAR WASH', 0x5ab8ff, 0xffffff), sc('BODY SHOP', 0xd94848, 0xffffff), sc('USED CARS', 0xffd24a, 0xd94848)]);
    if (s.text === 'USED CARS') {
      this.S(f, -w / 2 + 6, -D / 2 + 5, { kind: 'shop', w: 9, d: 7, h: 3.4, wall: 0xf0ede4, roofColor: 0xa8a49c, accent: s.bg, sign: s });
      for (let u = -w / 2 + 4; u < w / 2 - 2; u += 3.2) for (const v of [2, 9]) this.car(f, u, v, Math.PI / 2, 'dealer', true, -1, false);
      for (let k = 0; k < 6; k++) this.P('flagpole', f, -w / 2 + k * (w / 5), D / 2 - 0.5, 0, 0.6);
    } else if (s.text === 'CAR WASH') {
      this.S(f, 0, -D / 2 + 8, { kind: 'carwash', w: w - 6, d: 14, h: 5, wall: rng.pick(SHOP_WALLS), roofColor: 0x8a8f96, accent: s.bg, sign: s, variant: 2 });
      for (let k = 0; k < 3; k++) this.car(f, -w / 2 + 5 + k * 9, 6, Math.PI / 2, 'work', rng.chance(0.6));
      for (let k = 0; k < 4; k++) this.P('tire', f, w / 2 - 2, -2 + k * 1.2, 0, 1);
    } else {
      // A proper workshop: bays on the street side, office at one end, tyres out back.
      this.S(f, 0, -D / 2 + 8, { kind: 'workshop', w: w - 4, d: 14, h: 5.6, wall: rng.pick([0xe8e4da, 0xc9ced4, 0xd8d2c4, 0x9aa6b2]), roofColor: 0x8a8f96, trim: 0x2a2d33, accent: s.bg, sign: s, variant: rng.int(0, 1), floors: 1 });
      for (let k = 0; k < 2; k++) this.car(f, -w / 2 + 6 + k * 9, 6.5, Math.PI / 2, 'work', rng.chance(0.6));
      for (let k = 0; k < 4; k++) this.P('tire', f, w / 2 - 2, -2 + k * 1.2, 0, 1);
      this.P('barrel', f, w / 2 - 3.5, 0.5, 0, 1, 0x2f4a6b);
      this.P('dumpster', f, -w / 2 + 1.8, -D / 2 + 2, 0, 1, 0x2f4a6b);
    }
  }

  lotTrailer(f: Frame, w: number, D: number): void {
    const rng = this.rng;
    this.pad(rng.chance(0.5) ? 'gravel' : 'dirt', f, 0, 0, w, D, 2, { tint: 0xd8cfb8 });
    const u = rng.range(-w / 2 + 3.5, -w / 2 + 5);
    this.S(f, u, -1, { kind: 'trailer', w: 4.4, d: rng.range(14, 18), h: 3, roof: rng.chance(0.4) ? 'shed' : 'flat', wall: rng.pick([0xf6f2ea, 0xd5e6ee, 0xf3e3a6, 0xdde8cc, 0xe8d3b0, 0xc9d9e8]), roofColor: 0xd6d0c4, accent: rng.pick(ACCENTS) });
    const pu = u + 6;
    const parked = rng.chance(0.6);
    this.car(f, pu, D / 2 - 4, Math.PI / 2, 'home', parked, this.structures.length - 1);
    if (parked) {
      /* car on the pad */
    } else if (rng.chance(0.5)) this.P('boatTrailer', f, pu, D / 2 - 6, Math.PI / 2, 1, rng.pick([0xf4f1ea, 0x3aa0a0, 0xd94848, 0x2f6fb5]));
    if (rng.chance(0.5)) this.P('grill', f, pu, -2, 0, 1);
    for (let k = 0; k < rng.int(0, 3); k++) this.P(rng.pick<PropKind>(['tire', 'barrel', 'crate', 'bin']), f, rng.range(pu - 2, w / 2 - 1), rng.range(-D / 2 + 2, D / 2 - 6), rng.range(0, 6), 1);
    if (rng.chance(0.4)) this.fenceRect(f, 0, 0, w - 0.5, D - 0.5, 'chain', ['front']);
    if (rng.chance(0.5)) this.P(rng.pick<PropKind>(['palmShort', 'bush', 'tree']), f, w / 2 - 2, -D / 2 + 2, rng.range(0, 6), rng.range(0.8, 1.1));
    this.P('mailbox', f, pu + 2, D / 2 - 0.5, 0, 1, 0x2f3540);
  }

  billboard(f: Frame): void {
    const ads = [sc('KAIJU COLA', 0xd8283c, 0xffffff), sc('BLUEFIN BANK', 0x173a6b, 0xe9f4ff), sc('PALMWAVE FM', 0xff8a3d, 0x2b1240), sc('ZEST MOTEL', 0x2ec4a8, 0xffffff), sc('VANTA PHONE', 0x111118, 0xf6ead7), sc('VISIT SOLMERA', 0xffd24a, 0x1a1033), sc('INJURED? CALL', 0xf6f2ea, 0xd94848)];
    const ad = this.rng.pick(ads);
    this.S(f, 0, 0, { kind: 'billboard', w: 14, d: 1, h: 7, solid: true, enterable: false, sign: ad }, false);
  }

  mansion(f: Frame, w: number, D: number): void {
    const rng = this.rng;
    this.pad('lawn', f, 0, 0, w, D, 2, { tint: 0xb8e090 });
    const mw = Math.min(w - 22, rng.range(26, 34));
    const md = rng.range(15, 19);
    const mv = -D / 2 + md / 2 + 10;
    this.S(f, 0, mv, { kind: 'mansion', w: mw, d: md, h: 7.4, floors: 2, roof: rng.chance(0.6) ? 'hip' : 'flat', wall: rng.pick([0xf6f1e6, 0xf3e3a6, 0xf0d6d2, 0xffffff]), roofColor: rng.pick([0x8a4b3c, 0xb56a4a, 0x3f5a73]), trim: 0xffffff, accent: 0x2f4a6b });
    // Circular drive with a fountain.
    const dv = mv + md / 2 + 8;
    this.disc('concrete', toWorld(f, 0, dv).x, toWorld(f, 0, dv).z, 8, 3);
    this.disc('lawn', toWorld(f, 0, dv).x, toWorld(f, 0, dv).z, 3.6, 3, 0xb8e090);
    this.S(f, 0, dv, { kind: 'fountain', w: 4, d: 4, h: 1.6, solid: true, enterable: false }, false);
    this.pad('concrete', f, 0, (dv + D / 2) / 2 + 2, 4.5, D / 2 - dv, 3);
    const mansion = this.structures.length - 2;
    for (let k = 0; k < 2; k++) this.car(f, (k ? 1 : -1) * 6, dv, 0, 'home', true, this.structures[mansion]?.kind === 'mansion' ? mansion : -1);
    // A three-bay garage beside the house, doors to the drive. Built without drawing from the
    // city's random stream, so the rest of the map stays where it was.
    const ms = this.structures[mansion];
    let garageBox: OBB | null = null;
    if (ms?.kind === 'mansion' && w - mw >= 22) {
      const side = ms.seed % 2 ? 1 : -1;
      const gu = side * (mw / 2 + 6);
      const gd = 7.2;
      const gv = mv + md / 2 - gd / 2;
      const gp = toWorld(f, gu, gv);
      const gs: Structure = { kind: 'garage', x: gp.x, z: gp.z, rot: f.rot, w: 10, d: gd, h: 3.2, floors: 1, roof: 'flat', wall: ms.wall, roofColor: ms.roofColor, trim: 0xffffff, accent: ms.accent, district: ms.district, seed: (ms.seed * 7 + 13) % 1e9, solid: true, enterable: true, variant: 0, home: mansion, bays: 3 };
      this.structures.push(gs);
      garageBox = { x: gp.x, z: gp.z, hw: 5.6, hd: gd / 2 + 0.6, rot: f.rot };
      this.reserve(garageBox);
      // Apron from the doors to the circular drive.
      this.pad('concrete', f, gu, (gv + gd / 2 + dv) / 2, 10, Math.max(2, dv - gv - gd / 2 + 2), 3);
      for (let k = 0; k < 3; k++) this.car(f, gu + (k - 1) * 3.3, gv - 0.2, -Math.PI / 2, 'garage', ((ms.seed >> (k * 3)) % 10) < 6, mansion, false);
    }
    const propsBefore = this.props.length;
    // Pool + pool house behind.
    const pp = toWorld(f, mw / 4, -D / 2 + 5);
    this.pools.push({ x: pp.x, z: pp.z, rot: f.rot, w: 12, d: 5 });
    this.pad('plaza', f, mw / 4, -D / 2 + 5, 16, 8, 3);
    this.S(f, -mw / 2 + 3, -D / 2 + 4, { kind: 'cottage', w: 7, d: 5, h: 3, roof: 'flat', wall: 0xffffff, roofColor: 0xd6d0c4 });
    for (let k = 0; k < 3; k++) this.P('lounger', f, mw / 4 - 5 + k * 3, -D / 2 + 9, 0, 1, 0xffffff);
    // Walls, gate, hedges, palms.
    this.fences.push({ pts: [toWorld(f, -w / 2, D / 2 - 0.5), toWorld(f, -3.5, D / 2 - 0.5)], kind: 'wall', color: 0xf0ede4 });
    this.fences.push({ pts: [toWorld(f, 3.5, D / 2 - 0.5), toWorld(f, w / 2, D / 2 - 0.5)], kind: 'wall', color: 0xf0ede4 });
    this.fenceRect(f, 0, 0, w, D, 'hedge', ['front']);
    for (let k = 0; k < 8; k++) this.P(rng.chance(0.7) ? 'palm' : 'treeFlower', f, rng.chance(0.5) ? rng.range(-w / 2 + 2, -mw / 2 - 2) : rng.range(mw / 2 + 2, w / 2 - 2), rng.range(-D / 2 + 3, D / 2 - 3), rng.range(0, 6), rng.range(1, 1.3));
    if (garageBox) this.clearApron(garageBox, propsBefore);
    if (rng.chance(0.4)) {
      this.pad('court', f, -w / 2 + 11, D / 2 - 18, 11, 22, 3);
      this.mark(f, -w / 2 + 11, D / 2 - 18, 10.5, 0.15);
    }
  }

  // ------------------------------------------------------------ furniture
  streetFurniture(roads: RoadSeg[] = this.roads, salt = 21): void {
    const rng = new Rng(this.seed + salt);
    for (const r of roads) {
      const L = pathLength(r.pts);
      const district = districtAt(r.pts[0].x, r.pts[0].z);
      if (r.sidewalk > 0) {
        for (let d = 10; d < L - 6; d += 26)
          for (const side of [-1, 1]) {
            const dd = d + (side > 0 ? 13 : 0);
            if (dd > L - 6 || r.bridge[Math.min(r.bridge.length - 1, Math.round(dd / 5))]) continue;
            const f = this.roadFrame(r, dd, side, r.half + r.sidewalk - 0.5);
            if (this.nearJunction(f.x, f.z, 3)) continue;
            this.props.push({ k: 'streetlight', x: f.x, z: f.z, r: f.rot, s: 1 });
            const t = this.roadFrame(r, dd + 6.5, side, r.half + r.sidewalk - 1.1);
            if (dd + 6.5 < L - 4 && !this.nearJunction(t.x, t.z, 4)) {
              const tree: PropKind = district === 'beach' || district === 'keys' || district === 'harbor' ? 'palm' : district === 'oldtown' ? 'treeTall' : rng.pick<PropKind>(['tree', 'treeFlower', 'palm']);
              if (rng.chance(0.75)) this.props.push({ k: tree, x: t.x, z: t.z, r: rng.range(0, 6), s: rng.range(0.85, 1.1) });
              else this.props.push({ k: rng.pick<PropKind>(['bench', 'bin', 'hydrant', 'bin']), x: t.x, z: t.z, r: t.rot + Math.PI, s: 1, c: 0xd94848 });
            }
          }
      } else if (r.type === 'highway') {
        for (let d = 20; d < L - 10; d += 55) {
          const f = this.roadFrame(r, d, 1, 0);
          if (this.isLand(f.x, f.z) && !this.nearJunction(f.x, f.z, 12)) this.props.push({ k: 'lampPost', x: f.x, z: f.z, r: f.rot, s: 1.4 });
        }
      }
      // Power lines along rural roads, the Flats and the highway corridor.
      if (r.type === 'rural' || (r.type === 'street' && (district === 'flats' || district === 'valley' || district === 'route9' || district === 'airfield')) || r.type === 'highway') {
        const side = r.id % 2 ? 1 : -1;
        const off = r.half + r.sidewalk + (r.type === 'highway' ? 7 : 2.5);
        let line: P2[] = [];
        for (let d = 6; d < L; d += 36) {
          const f = this.roadFrame(r, d, side, off);
          const ok = this.isLand(f.x, f.z) && this.free({ x: f.x, z: f.z, hw: 0.4, hd: 0.4, rot: 0 }) && !this.nearJunction(f.x, f.z, 6);
          if (ok) {
            line.push({ x: f.x, z: f.z });
            this.props.push({ k: 'pole', x: f.x, z: f.z, r: f.rot + Math.PI / 2, s: 1 });
          } else if (line.length) {
            if (line.length > 1) this.powerLines.push(line);
            line = [];
          }
        }
        if (line.length > 1) this.powerLines.push(line);
      }
      // Stop signs where streets meet bigger roads.
      if (r.type !== 'highway')
        for (const [node, at] of [
          [r.a, 0],
          [r.b, 1],
        ] as [string | null, number][]) {
          if (!node) continue;
          const j = this.junctions.find((jj) => jj.id === node);
          if (!j || j.r <= r.half + 1.6) continue;
          const d = at ? L - j.r - 2 : j.r + 2;
          if (d < 0 || d > L) continue;
          const f = this.roadFrame(r, d, at ? 1 : -1, r.half + Math.max(0.8, r.sidewalk - 0.6));
          this.props.push({ k: 'stopSign', x: f.x, z: f.z, r: f.rot + (at ? 0 : Math.PI), s: 1 });
        }
    }
  }

  nearJunction(x: number, z: number, pad: number): boolean {
    for (const j of this.junctions) if (Math.hypot(j.x - x, j.z - z) < j.r + j.walk + pad) return true;
    return false;
  }

  // ---------------------------------------------------------------- beaches
  beaches(rings: CoastRing[] = this.coasts, salt = 31): void {
    const rng = new Rng(this.seed + salt);
    let towerAcc = 0;
    let volleyAcc = 0;
    for (const ring of rings) {
      const fr = vertexFrames(ring.pts, true);
      for (let i = 0; i < ring.pts.length; i++) {
        const depth = ring.depth[i];
        const p = ring.pts[i];
        const { nx, nz } = fr[i];
        if (ring.kind[i] === 'rock') {
          if (rng.chance(0.5)) this.Pw('rock', p.x + nx * rng.range(-1, 4), p.z + nz * rng.range(-1, 4), rng.range(0, 6), rng.range(0.7, 2.2));
          continue;
        }
        if (ring.kind[i] !== 'beach' || depth < 14) continue;
        const at = (t: number, j = 0) => ({ x: p.x + nx * t + fr[i].tx * j, z: p.z + nz * t + fr[i].tz * j });
        // Umbrellas and towels in the dry middle band.
        for (let k = 0; k < (depth > 40 ? 2 : 1); k++) {
          if (!rng.chance(0.55)) continue;
          const q = at(rng.range(depth * 0.25, depth * 0.7), rng.range(-3, 3));
          if (!this.free({ x: q.x, z: q.z, hw: 1, hd: 1, rot: 0 })) continue;
          const col = rng.pick([0xff3e6c, 0x2ee6c9, 0xffd24a, 0xffffff, 0x5ab8ff, 0xff8a3d]);
          this.Pw('umbrella', q.x, q.z, rng.range(0, 6), 1, col);
          this.Pw('towel', q.x + rng.range(-1.5, 1.5), q.z + rng.range(-1.5, 1.5), rng.range(0, 6), 1, rng.pick([0xff3e6c, 0x2ee6c9, 0xffd24a, 0x5ab8ff, 0xffffff]));
          if (rng.chance(0.3)) this.Pw('lounger', q.x + 2, q.z, rng.range(0, 6), 1, col);
        }
        towerAcc += 7;
        if (depth > 40 && towerAcc > 150) {
          towerAcc = 0;
          const q = at(depth * 0.3);
          if (this.free({ x: q.x, z: q.z, hw: 3, hd: 3, rot: 0 })) this.S({ x: q.x, z: q.z, rot: yawFacing(-nx, -nz) }, 0, 0, { kind: 'lifeguard', w: 3, d: 3, h: 3.4, wall: 0xf6f2ea, roofColor: 0xd94848, accent: 0xd94848, enterable: false });
        }
        volleyAcc += 7;
        if (depth > 50 && volleyAcc > 260) {
          volleyAcc = 0;
          const q = at(depth * 0.55);
          this.Pw('volley', q.x, q.z, Math.atan2(-fr[i].tz, fr[i].tx), 1);
        }
        // Palms along the back of the beach and a promenade on the big strip.
        if (rng.chance(0.3)) {
          const q = at(depth - rng.range(1, 4));
          if (this.free({ x: q.x, z: q.z, hw: 0.5, hd: 0.5, rot: 0 })) this.Pw('palm', q.x, q.z, rng.range(0, 6), rng.range(0.9, 1.3));
        }
        if (depth >= 44) {
          const a = at(depth + 0.2);
          const b = at(depth + 6.2);
          const n = ring.pts[(i + 1) % ring.pts.length];
          const nf = fr[(i + 1) % ring.pts.length];
          const nd = ring.depth[(i + 1) % ring.pts.length];
          if (nd >= 44) {
            const c = { x: n.x + nf.nx * (nd + 6.2), z: n.z + nf.nz * (nd + 6.2) };
            const d = { x: n.x + nf.nx * (nd + 0.2), z: n.z + nf.nz * (nd + 0.2) };
            this.pads.push({ kind: 'plaza', poly: [a, d, c, b], layer: 2 });
            if (i % 4 === 0) this.Pw('lampPost', b.x, b.z, 0, 1);
            if (i % 6 === 3) this.Pw('bench', a.x + nx * 1.5, a.z + nz * 1.5, yawFacing(-nx, -nz), 1);
          }
        }
      }
    }
  }

  // ------------------------------------------------------------------ wilds
  wilds(b = { x0: -CITY_HALF, z0: -CITY_HALF, x1: CITY_HALF, z1: CITY_HALF }, tries = 26000, salt = 41): void {
    const rng = new Rng(this.seed + salt);
    for (let n = 0; n < tries; n++) {
      const x = rng.range(b.x0, b.x1);
      const z = rng.range(b.z0, b.z1);
      const s = this.shoreAt(x, z);
      if (s > -6) continue;
      const district = districtAt(x, z);
      if (district === 'northgate' || district === 'airfield' || district === 'westreach') {
        if (!rng.chance(0.1)) continue;
      }
      const dens = fbm(x * 0.012, z * 0.012, 3, 77);
      const o: OBB = { x, z, hw: 1.2, hd: 1.2, rot: 0 };
      // Grass tufts and wildflowers everywhere that's free.
      if (!this.free(o)) continue;
      if (dens < 0.5) {
        if (rng.chance(0.35)) this.Pw(rng.chance(0.75) ? 'grassTuft' : 'flowers', x, z, rng.range(0, 6), rng.range(0.7, 1.3), rng.pick([0xffffff, 0xffd24a, 0xe06a8a, 0xb18cff]));
        continue;
      }
      let kind: PropKind;
      switch (district) {
        case 'valley':
          kind = rng.pick(['tree', 'tree', 'treeTall', 'pine', 'bush']);
          break;
        case 'flats':
          kind = rng.pick(['palm', 'palmShort', 'bush', 'tree', 'rock']);
          break;
        case 'point':
          kind = rng.pick(['pine', 'pine', 'rock', 'bush']);
          break;
        case 'keys':
        case 'beach':
          kind = rng.pick(['palm', 'palm', 'palmShort', 'bushFlower']);
          break;
        case 'route9':
          kind = rng.pick(['tree', 'pine', 'bush', 'palmShort']);
          break;
        case 'mosswood':
          kind = rng.pick(['pine', 'pine', 'treeTall', 'treeTall', 'tree', 'bush']);
          break;
        case 'cinder':
          kind = rng.pick(['bush', 'rock', 'palmShort', 'rock', 'pine']);
          break;
        case 'coquina':
        case 'gilded':
        case 'fortbell':
          kind = rng.pick(['palm', 'palm', 'palmShort', 'bushFlower', 'rock']);
          break;
        case 'pelican':
          kind = rng.pick(['rock', 'rock', 'bush']);
          break;
        case 'aurelia':
          kind = rng.pick(['palm', 'tree', 'treeFlower', 'bush', 'pine']);
          break;
        default:
          kind = rng.pick(['tree', 'treeFlower', 'bush', 'palm', 'pine']);
      }
      this.Pw(kind, x, z, rng.range(0, 6), rng.range(0.8, 1.35), rng.pick([0xe06a8a, 0xffd24a, 0xffffff]));
      if (kind !== 'bush' && kind !== 'rock') this.reserve({ x, z, hw: 1.6, hd: 1.6, rot: 0 });
    }
  }
}

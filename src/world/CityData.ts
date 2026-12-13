import { Rng, fbm, clamp } from '@/core/math';

/**
 * Procedural PLACEHOLDER layout of Solmera Bay. Pure data (no rendering), so
 * the 3D city, the minimap, the full-screen map and collision all read from the
 * same source of truth. Phase 2 replaces this with the hand-designed map but
 * keeps the same interface.
 */
export const WORLD_SIZE = 768; // world units (≈ metres), centred on the origin
export const HALF = WORLD_SIZE / 2;
export const MASK_CELL = 4;
export const MASK_RES = WORLD_SIZE / MASK_CELL;
export const ROAD_SPACING = 60;
export const ROAD_W = 10;
export const SIDEWALK = 3;
export const ROAD_START = -300;
export const ROAD_COUNT = 10; // lines per axis

export type DistrictId = 'downtown' | 'midtown' | 'neon' | 'harbor' | 'palmcrest' | 'ironside' | 'flats' | 'keys';
export type FacadeStyle = 'glass' | 'concrete' | 'stucco' | 'brick' | 'metal';
export type GroundKind = 'grass' | 'park' | 'sand' | 'plaza' | 'dirt' | 'lawn' | 'concrete';

export interface District {
  id: DistrictId;
  name: string;
  tagline: string;
  color: string;
  label: { x: number; z: number };
}

export const DISTRICTS: Record<DistrictId, District> = {
  downtown: { id: 'downtown', name: 'Downtown', tagline: 'Glass towers, old money', color: '#5ab8ff', label: { x: -40, z: -200 } },
  midtown: { id: 'midtown', name: 'Midtown', tagline: 'Where the city clocks in', color: '#b18cff', label: { x: -40, z: 40 } },
  neon: { id: 'neon', name: 'Neon Mile', tagline: 'Never sleeps, never pays', color: '#ff3e6c', label: { x: 140, z: 40 } },
  harbor: { id: 'harbor', name: 'Old Harbor', tagline: 'Salt, rust and secrets', color: '#ffb347', label: { x: 110, z: -230 } },
  palmcrest: { id: 'palmcrest', name: 'Palmcrest', tagline: 'Gated lawns, open wounds', color: '#6ce07a', label: { x: -250, z: -120 } },
  ironside: { id: 'ironside', name: 'Ironside', tagline: 'The port that built the bay', color: '#c9a27a', label: { x: -220, z: 170 } },
  flats: { id: 'flats', name: 'The Flats', tagline: 'Concrete, heat and hustle', color: '#ffd24a', label: { x: -10, z: 190 } },
  keys: { id: 'keys', name: 'Marrow Keys', tagline: 'Islands for the untouchable', color: '#2ee6c9', label: { x: 300, z: 180 } },
};

export interface Building {
  x: number; // centre
  z: number;
  w: number; // along x
  d: number; // along z
  h: number;
  district: DistrictId;
  style: FacadeStyle;
  tint: [number, number, number];
  tiers: { w: number; d: number; h: number }[]; // stacked setbacks above the base
  roof: 'flat' | 'pool' | 'helipad' | 'garden';
  sign?: { text: string; color: string; side: 'x' | 'z' };
  billboard?: string;
  seed: number;
}

export interface RoadSegment {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  axis: 'x' | 'z';
}

export interface Block {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  district: DistrictId;
  kind: 'built' | 'park' | 'plaza' | 'beach' | 'yard';
}

export interface Prop {
  x: number;
  z: number;
  r: number; // rotation
  s: number; // scale
}

export interface CarLoop {
  points: { x: number; z: number }[];
  length: number;
}

export interface Landmarks {
  pier: { x0: number; x1: number; z: number; w: number };
  wheel: { x: number; z: number; r: number };
  lighthouse: { x: number; z: number };
  jetty: { x0: number; x1: number; z: number };
  bridge: { x0: number; x1: number; z: number };
  cranes: { x: number; z: number }[];
  containers: { x: number; z: number; color: number; stack: number; rot: number }[];
  quay: { x0: number; x1: number; z0: number; z1: number };
  marina: { x: number; z: number }[];
}

export interface CityData {
  seed: number;
  land: Uint8Array; // MASK_RES², 1 = land
  shore: Float32Array; // MASK_RES², distance to the other medium in world units (signed: + on water)
  ground: GroundKind[]; // per mask cell
  roads: RoadSegment[];
  intersections: { x: number; z: number }[];
  blocks: Block[];
  buildings: Building[];
  palms: Prop[];
  trees: Prop[];
  streetlights: Prop[];
  carLoops: CarLoop[];
  boatPaths: { cx: number; cz: number; rx: number; rz: number; speed: number }[];
  landmarks: Landmarks;
  spawn: { x: number; z: number };
}

// ------------------------------------------------------------------ geometry

const toCell = (v: number): number => clamp(Math.floor((v + HALF) / MASK_CELL), 0, MASK_RES - 1);
export const cellCenter = (i: number): number => -HALF + (i + 0.5) * MASK_CELL;

function eastCoast(z: number): number {
  let x = 196 + (fbm(z * 0.012, 3.7, 3, 11) - 0.5) * 60;
  // The Old Harbor inlet bites into the north-east coast.
  if (z > -268 && z < -168) {
    const t = Math.sin(((z + 268) / 100) * Math.PI);
    x -= 52 * Math.pow(t, 0.6);
  }
  return x;
}
const westCoast = (z: number): number => -334 + (fbm(z * 0.015, 9.1, 3, 5) - 0.5) * 40;
const northCoast = (x: number): number => -334 + (fbm(x * 0.015, 1.3, 3, 7) - 0.5) * 36;
const southCoast = (x: number): number => 262 + (fbm(x * 0.013, 4.4, 3, 3) - 0.5) * 44;

const ISLANDS = [
  { x: 300, z: 140, r: 54 },
  { x: 318, z: 232, r: 40 },
  { x: 262, z: 268, r: 22 },
];

export function isLandAnalytic(x: number, z: number): boolean {
  if (x > westCoast(z) && x < eastCoast(z) && z > northCoast(x) && z < southCoast(x)) return true;
  for (const is of ISLANDS) {
    const a = Math.atan2(z - is.z, x - is.x);
    const r = is.r * (0.85 + 0.3 * fbm(Math.cos(a) * 2 + is.x, Math.sin(a) * 2, 2, 21));
    if (Math.hypot(x - is.x, z - is.z) < r) return true;
  }
  return false;
}

export function districtAt(x: number, z: number): DistrictId {
  if (x > 226) return 'keys';
  if (z < -90 && x > 40) return 'harbor';
  if (z < -90 && x >= -150) return 'downtown';
  if (x < -150 && z < 60) return 'palmcrest';
  if (x < -90 && z >= 60) return 'ironside';
  if (x > 60) return 'neon';
  if (z > 120) return 'flats';
  return 'midtown';
}

// ------------------------------------------------------------------ builder

const SIGNS = ['HOTEL', 'MOTEL', 'BAR', 'CASINO', 'CLUB', 'DINER', 'LIVE', 'OPEN', 'INN', 'TACOS', 'SPA', 'BINGO'];
const NEON_COLORS = ['#ff3e6c', '#2ee6c9', '#ffb347', '#b18cff', '#5ab8ff', '#ffd24a'];
const BILLBOARDS = ['KAIJU COLA', 'BLUEFIN BANK', 'PALMWAVE FM', 'ZEST MOTEL', 'VANTA PHONE', 'SOLMERA'];

const PASTELS: [number, number, number][] = [
  [1, 0.86, 0.78],
  [0.84, 0.95, 0.92],
  [1, 0.93, 0.7],
  [0.95, 0.82, 0.92],
  [0.8, 0.9, 1],
  [1, 1, 0.94],
  [0.98, 0.76, 0.66],
];

export function generateCity(seed = 1987): CityData {
  const rng = new Rng(seed);

  // Land mask.
  const land = new Uint8Array(MASK_RES * MASK_RES);
  for (let j = 0; j < MASK_RES; j++)
    for (let i = 0; i < MASK_RES; i++) land[j * MASK_RES + i] = isLandAnalytic(cellCenter(i), cellCenter(j)) ? 1 : 0;

  const isLand = (x: number, z: number): boolean => {
    if (x < -HALF || x >= HALF || z < -HALF || z >= HALF) return false;
    return land[toCell(z) * MASK_RES + toCell(x)] === 1;
  };

  // Signed distance (in world units) to the opposite medium, via two-pass chamfer.
  const shore = new Float32Array(MASK_RES * MASK_RES);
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
  for (let k = 0; k < shore.length; k++) shore[k] = land[k] ? -toWater[k] * MASK_CELL : toLand[k] * MASK_CELL;
  const shoreAt = (x: number, z: number) => shore[toCell(z) * MASK_RES + toCell(x)];

  // Road grid.
  const lines: number[] = [];
  for (let k = 0; k < ROAD_COUNT; k++) lines.push(ROAD_START + k * ROAD_SPACING);
  const nodeOk = (x: number, z: number) => isLand(x, z) && shoreAt(x, z) < -8 && x < 226;
  const roads: RoadSegment[] = [];
  const segOk = new Map<string, boolean>();
  const intersections: { x: number; z: number }[] = [];
  for (const z of lines)
    for (const x of lines) if (nodeOk(x, z)) intersections.push({ x, z });
  // Halcyon Park spans two blocks: no road between them.
  const parkGap = (x0: number, z0: number, x1: number, z1: number) => x0 === -60 && x1 === -60 && z0 === 0 && z1 === 60;
  for (const z of lines)
    for (let a = 0; a < lines.length - 1; a++) {
      const x0 = lines[a];
      const x1 = lines[a + 1];
      const ok = nodeOk(x0, z) && nodeOk(x1, z) && isLand((x0 + x1) / 2, z);
      segOk.set(`x:${x0},${z}`, ok);
      if (ok) roads.push({ x0: x0 + ROAD_W / 2, z0: z, x1: x1 - ROAD_W / 2, z1: z, axis: 'x' });
    }
  for (const x of lines)
    for (let a = 0; a < lines.length - 1; a++) {
      const z0 = lines[a];
      const z1 = lines[a + 1];
      const ok = nodeOk(x, z0) && nodeOk(x, z1) && isLand(x, (z0 + z1) / 2) && !parkGap(x, z0, x, z1);
      segOk.set(`z:${x},${z0}`, ok);
      if (ok) roads.push({ x0: x, z0: z0 + ROAD_W / 2, x1: x, z1: z1 - ROAD_W / 2, axis: 'z' });
    }

  // Ground kinds per mask cell, beaches first.
  const ground: GroundKind[] = new Array(MASK_RES * MASK_RES).fill('grass');
  const blocks: Block[] = [];
  const buildings: Building[] = [];
  const palms: Prop[] = [];
  const trees: Prop[] = [];
  const streetlights: Prop[] = [];
  const paint = (x0: number, z0: number, x1: number, z1: number, kind: GroundKind) => {
    for (let j = toCell(z0); j <= toCell(z1 - 0.01); j++)
      for (let i = toCell(x0); i <= toCell(x1 - 0.01); i++) if (land[j * MASK_RES + i]) ground[j * MASK_RES + i] = kind;
  };

  for (let j = 0; j < MASK_RES; j++)
    for (let i = 0; i < MASK_RES; i++) {
      const k = j * MASK_RES + i;
      if (!land[k]) continue;
      const x = cellCenter(i);
      const z = cellCenter(j);
      const dId = districtAt(x, z);
      const beachy = dId === 'neon' || dId === 'keys' || dId === 'palmcrest' || dId === 'flats' || dId === 'midtown';
      if (-shore[k] <= (beachy ? 18 : 6)) ground[k] = dId === 'ironside' || dId === 'harbor' ? 'concrete' : 'sand';
      else if (dId === 'ironside') ground[k] = 'dirt';
    }

  for (let bj = 0; bj < lines.length - 1; bj++)
    for (let bi = 0; bi < lines.length - 1; bi++) {
      const x0 = lines[bi] + ROAD_W / 2;
      const x1 = lines[bi + 1] - ROAD_W / 2;
      const z0 = lines[bj] + ROAD_W / 2;
      const z1 = lines[bj + 1] - ROAD_W / 2;
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      const corners = [isLand(x0, z0), isLand(x1, z0), isLand(x0, z1), isLand(x1, z1)];
      if (!corners.some(Boolean)) continue;
      const dId = districtAt(cx, cz);
      const allLand = corners.every(Boolean) && shoreAt(cx, cz) < -24;
      let kind: Block['kind'] = allLand ? 'built' : 'beach';
      if (cx === -30 && (cz === 30 || cz === 90)) kind = 'park';
      if (cx === -30 && cz === -150) kind = 'plaza';
      if (dId === 'palmcrest' || dId === 'keys') kind = allLand ? 'yard' : 'beach';
      blocks.push({ x0, z0, x1, z1, district: dId, kind });

      // Sidewalk lights along the block perimeter.
      if (kind !== 'beach') {
        for (let t = x0 + 6; t < x1 - 3; t += 18) {
          streetlights.push({ x: t, z: z0 + 1, r: 0, s: 1 });
          streetlights.push({ x: t + 9, z: z1 - 1, r: Math.PI, s: 1 });
        }
      }

      const ix0 = x0 + SIDEWALK;
      const iz0 = z0 + SIDEWALK;
      const ix1 = x1 - SIDEWALK;
      const iz1 = z1 - SIDEWALK;
      if (kind === 'park') {
        paint(x0, z0, x1, z1, 'park');
        for (let n = 0; n < 34; n++) {
          const x = rng.range(ix0 + 2, ix1 - 2);
          const z = rng.range(iz0 + 2, iz1 - 2);
          if (Math.hypot(x + 30, z - 60) < 16) continue; // pond
          trees.push({ x, z, r: rng.range(0, 6.28), s: rng.range(0.8, 1.4) });
        }
        continue;
      }
      if (kind === 'plaza') {
        paint(x0, z0, x1, z1, 'plaza');
        for (let n = 0; n < 8; n++) palms.push({ x: rng.range(ix0 + 3, ix1 - 3), z: rng.range(iz0 + 3, iz1 - 3), r: rng.range(0, 6.28), s: rng.range(0.9, 1.2) });
        continue;
      }
      if (kind === 'beach') {
        for (let n = 0; n < 7; n++) {
          const x = rng.range(x0, x1);
          const z = rng.range(z0, z1);
          if (isLand(x, z) && shoreAt(x, z) < -3) palms.push({ x, z, r: rng.range(0, 6.28), s: rng.range(0.8, 1.3) });
        }
        continue;
      }

      paint(ix0, iz0, ix1, iz1, dId === 'downtown' ? 'plaza' : kind === 'yard' ? 'lawn' : dId === 'ironside' ? 'dirt' : 'concrete');

      // Subdivide the block into lots.
      const grid: Record<DistrictId, [number, number]> = {
        downtown: [rng.chance(0.5) ? 1 : 2, rng.chance(0.6) ? 1 : 2],
        midtown: [2, 2],
        neon: [2, rng.chance(0.5) ? 1 : 2],
        harbor: [rng.chance(0.5) ? 1 : 2, 1],
        palmcrest: [3, 3],
        ironside: [rng.chance(0.4) ? 1 : 2, rng.chance(0.5) ? 1 : 2],
        flats: [2, 3],
        keys: [2, 2],
      };
      const [nx, nz] = grid[dId];
      const cw = (ix1 - ix0) / nx;
      const cd = (iz1 - iz0) / nz;
      for (let a = 0; a < nx; a++)
        for (let b = 0; b < nz; b++) {
          const lx0 = ix0 + a * cw;
          const lz0 = iz0 + b * cd;
          const small = dId === 'palmcrest' || dId === 'keys';
          const inset = small ? rng.range(2, 3.5) : rng.range(0.6, 2.2);
          const w = cw - inset * 2 - (small ? rng.range(0, 3) : 0);
          const d = cd - inset * 2 - (small ? rng.range(0, 3) : 0);
          const x = lx0 + cw / 2;
          const z = lz0 + cd / 2;
          if (!isLand(x - w / 2, z - d / 2) || !isLand(x + w / 2, z + d / 2) || shoreAt(x, z) > -10) continue;
          buildings.push(makeBuilding(rng, dId, x, z, w, d));
          if (small) {
            // Yard palms around houses.
            for (let n = 0; n < 2; n++) {
              const px = lx0 + rng.range(1, cw - 1);
              const pz = lz0 + (rng.chance(0.5) ? rng.range(0.5, 1.6) : cd - rng.range(0.5, 1.6));
              palms.push({ x: px, z: pz, r: rng.range(0, 6.28), s: rng.range(0.7, 1.05) });
            }
          }
        }
      // Boulevard palms in Neon Mile.
      if (dId === 'neon' || dId === 'midtown') {
        for (let t = x0 + 4; t < x1 - 2; t += 12) palms.push({ x: t, z: z0 + 1.2, r: rng.range(0, 6.28), s: rng.range(0.9, 1.15) });
      }
    }

  // Halcyon Park pond area (lawn) and plaza fountains are drawn by the renderer.

  // ---------------------------------------------------------------- landmarks
  const coastAt = (z: number) => {
    let x = 0;
    while (x < HALF && isLand(x, z)) x += 1;
    return x;
  };
  const pierZ = 34;
  const pierX0 = coastAt(pierZ) - 8;
  const pier = { x0: pierX0, x1: pierX0 + 84, z: pierZ, w: 14 };
  const wheel = { x: pier.x1 - 16, z: pierZ, r: 15 };
  const jettyZ = -214;
  const jx0 = coastAt(jettyZ) - 4;
  const jetty = { x0: jx0, x1: Math.min(jx0 + 92, HALF - 10), z: jettyZ };
  const lighthouse = { x: jetty.x1 - 4, z: jettyZ };
  const bridgeZ = 128;
  let bx1 = coastAt(bridgeZ);
  while (bx1 < HALF && !isLand(bx1, bridgeZ)) bx1 += 1;
  const bridge = { x0: coastAt(bridgeZ) - 6, x1: bx1 + 6, z: bridgeZ };

  // Ironside quay on the south coast.
  const quay = { x0: -300, x1: -110, z0: 0, z1: 0 };
  let qz = 200;
  while (qz < HALF && isLand(-200, qz)) qz += 1;
  quay.z0 = qz - 26;
  quay.z1 = qz + 6;
  const cranes = [-270, -225, -180, -135].map((x) => ({ x, z: qz + 2 }));
  const containers: Landmarks['containers'] = [];
  const cColors = [0xd2493c, 0x2f6fb5, 0xe3a33b, 0x3f9b62, 0x8a5cc2, 0xdedede];
  for (let x = quay.x0 + 8; x < quay.x1 - 8; x += 7)
    for (let z = quay.z0 + 2; z < quay.z0 + 16; z += 3.2) {
      if (!rng.chance(0.72)) continue;
      containers.push({ x, z, color: rng.pick(cColors), stack: rng.int(1, 3), rot: 0 });
    }
  const marina: { x: number; z: number }[] = [];
  for (let n = 0; n < 10; n++) marina.push({ x: coastAt(-190 - n * 5) + 10 + (n % 2) * 9, z: -238 + n * 7 });

  // Clear lots that collide with landmarks.
  const blocked = (b: Building) =>
    (Math.abs(b.z - pierZ) < 12 && b.x > pier.x0 - 20) || (Math.abs(b.z - bridgeZ) < 10 && b.x > bridge.x0 - 14) || (b.z > quay.z0 - 4 && b.x < quay.x1 + 4 && b.x > quay.x0 - 4);
  for (let k = buildings.length - 1; k >= 0; k--) if (blocked(buildings[k])) buildings.splice(k, 1);
  for (let x = quay.x0; x < quay.x1; x += 4) paint(x, quay.z0, x + 4, qz, 'concrete');

  // ---------------------------------------------------------------- traffic
  const carLoops: CarLoop[] = [];
  const hasX = (x0: number, x1: number, z: number) => {
    for (let x = x0; x < x1; x += ROAD_SPACING) if (!segOk.get(`x:${x},${z}`)) return false;
    return true;
  };
  const hasZ = (x: number, z0: number, z1: number) => {
    for (let z = z0; z < z1; z += ROAD_SPACING) if (!segOk.get(`z:${x},${z}`)) return false;
    return true;
  };
  for (let attempt = 0; attempt < 400 && carLoops.length < 26; attempt++) {
    const a = rng.int(0, lines.length - 2);
    const b = rng.int(a + 1, Math.min(lines.length - 1, a + 4));
    const c = rng.int(0, lines.length - 2);
    const d = rng.int(c + 1, Math.min(lines.length - 1, c + 4));
    const [x0, x1, z0, z1] = [lines[a], lines[b], lines[c], lines[d]];
    if (!(hasX(x0, x1, z0) && hasX(x0, x1, z1) && hasZ(x0, z0, z1) && hasZ(x1, z0, z1))) continue;
    // Clockwise on screen; lane offset keeps opposing traffic apart.
    const o = 2.6;
    const pts = rng.chance(0.5)
      ? [
          { x: x0 + o, z: z0 + o },
          { x: x1 - o, z: z0 + o },
          { x: x1 - o, z: z1 - o },
          { x: x0 + o, z: z1 - o },
        ]
      : [
          { x: x0 - o, z: z0 - o },
          { x: x0 - o, z: z1 + o },
          { x: x1 + o, z: z1 + o },
          { x: x1 + o, z: z0 - o },
        ];
    let length = 0;
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k];
      const q = pts[(k + 1) % pts.length];
      length += Math.hypot(q.x - p.x, q.z - p.z);
    }
    carLoops.push({ points: pts, length });
  }

  const boatPaths = [
    { cx: 300, cz: -40, rx: 50, rz: 120, speed: 0.05 },
    { cx: 250, cz: -260, rx: 60, rz: 40, speed: 0.07 },
    { cx: 120, cz: 330, rx: 140, rz: 22, speed: 0.04 },
    { cx: -200, cz: 330, rx: 90, rz: 20, speed: 0.05 },
    { cx: 340, cz: 60, rx: 20, rz: 70, speed: 0.06 },
  ];

  return {
    seed,
    land,
    shore,
    ground,
    roads,
    intersections,
    blocks,
    buildings,
    palms,
    trees,
    streetlights,
    carLoops,
    boatPaths,
    landmarks: { pier, wheel, lighthouse, jetty, bridge, cranes, containers, quay, marina },
    spawn: { x: 122, z: 30 },
  };
}

function makeBuilding(rng: Rng, district: DistrictId, x: number, z: number, w: number, d: number): Building {
  const tiers: Building['tiers'] = [];
  let h = 10;
  let style: FacadeStyle = 'concrete';
  let roof: Building['roof'] = 'flat';
  let tint: [number, number, number] = [1, 1, 1];
  const shade = rng.range(0.85, 1.05);
  let sign: Building['sign'];
  let billboard: string | undefined;
  switch (district) {
    case 'downtown': {
      h = rng.range(42, 118);
      style = rng.chance(0.7) ? 'glass' : 'concrete';
      tint = style === 'glass' ? [shade * 0.9, shade, shade * 1.05] : [shade, shade * 0.97, shade * 0.92];
      const nTiers = rng.int(0, 2);
      let tw = w;
      let td = d;
      for (let k = 0; k < nTiers; k++) {
        tw *= rng.range(0.6, 0.8);
        td *= rng.range(0.6, 0.8);
        tiers.push({ w: tw, d: td, h: rng.range(8, 26) });
      }
      roof = rng.chance(0.35) ? 'helipad' : 'flat';
      if (rng.chance(0.18)) billboard = rng.pick(BILLBOARDS);
      break;
    }
    case 'midtown':
      h = rng.range(14, 40);
      style = rng.chance(0.5) ? 'concrete' : rng.chance(0.5) ? 'brick' : 'stucco';
      tint = style === 'stucco' ? rng.pick(PASTELS) : [shade, shade, shade];
      roof = rng.chance(0.2) ? 'garden' : 'flat';
      if (rng.chance(0.15)) billboard = rng.pick(BILLBOARDS);
      break;
    case 'neon':
      h = rng.range(16, 46);
      style = 'stucco';
      tint = rng.pick(PASTELS);
      roof = rng.chance(0.45) ? 'pool' : 'flat';
      if (rng.chance(0.75)) sign = { text: rng.pick(SIGNS), color: rng.pick(NEON_COLORS), side: rng.chance(0.5) ? 'x' : 'z' };
      if (rng.chance(0.2)) billboard = rng.pick(BILLBOARDS);
      break;
    case 'harbor':
      h = rng.range(8, 16);
      style = 'brick';
      tint = [shade, shade * 0.95, shade * 0.9];
      if (rng.chance(0.15)) sign = { text: rng.pick(['BAR', 'FISH', 'DOCK 9', 'BAIT']), color: rng.pick(NEON_COLORS), side: 'x' };
      break;
    case 'palmcrest':
    case 'keys':
      h = rng.range(4, district === 'keys' ? 10 : 8);
      style = 'stucco';
      tint = rng.pick(PASTELS);
      roof = rng.chance(0.35) ? 'pool' : 'flat';
      if (rng.chance(0.4)) tiers.push({ w: w * rng.range(0.5, 0.7), d: d * rng.range(0.5, 0.7), h: rng.range(3, 4) });
      break;
    case 'ironside':
      h = rng.range(8, 18);
      style = rng.chance(0.6) ? 'metal' : 'brick';
      tint = style === 'metal' ? rng.pick<[number, number, number]>([[0.75, 0.85, 0.95], [0.95, 0.8, 0.7], [0.85, 0.9, 0.85], [0.9, 0.9, 0.9]]) : [shade, shade * 0.9, shade * 0.85];
      break;
    case 'flats':
      h = rng.range(10, 26);
      style = rng.chance(0.6) ? 'concrete' : 'brick';
      tint = style === 'concrete' ? rng.pick(PASTELS).map((c) => c * 0.95) as [number, number, number] : [shade, shade, shade];
      if (rng.chance(0.1)) billboard = rng.pick(BILLBOARDS);
      break;
  }
  return { x, z, w, d, h, district, style, tint, tiers, roof, sign, billboard, seed: rng.int(0, 1e9) };
}

// ------------------------------------------------------------------ queries

export class CityQuery {
  constructor(readonly city: CityData) {}

  isLand(x: number, z: number): boolean {
    if (x < -HALF || x >= HALF || z < -HALF || z >= HALF) return false;
    return this.city.land[toCell(z) * MASK_RES + toCell(x)] === 1;
  }

  district(x: number, z: number): District {
    return DISTRICTS[districtAt(x, z)];
  }

  /** Building whose footprint (expanded by `pad`) contains the point. */
  buildingAt(x: number, z: number, pad = 0): Building | null {
    for (const b of this.city.buildings) {
      if (Math.abs(x - b.x) < b.w / 2 + pad && Math.abs(z - b.z) < b.d / 2 + pad) return b;
    }
    return null;
  }

  /**
   * True when the ray from (ox,oy,oz) along (dx,dy,dz) passes through a
   * building's base box. Used to tell when a tower hides the player.
   */
  rayHitsBuilding(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT = 400): boolean {
    const ix = 1 / (dx || 1e-9);
    const iy = 1 / (dy || 1e-9);
    const iz = 1 / (dz || 1e-9);
    for (const b of this.city.buildings) {
      let t0 = 0;
      let t1 = maxT;
      const ax = (b.x - b.w / 2 - ox) * ix;
      const bx = (b.x + b.w / 2 - ox) * ix;
      t0 = Math.max(t0, Math.min(ax, bx));
      t1 = Math.min(t1, Math.max(ax, bx));
      if (t0 > t1) continue;
      const ay = (0 - oy) * iy;
      const by = (b.h - oy) * iy;
      t0 = Math.max(t0, Math.min(ay, by));
      t1 = Math.min(t1, Math.max(ay, by));
      if (t0 > t1) continue;
      const az = (b.z - b.d / 2 - oz) * iz;
      const bz = (b.z + b.d / 2 - oz) * iz;
      t0 = Math.max(t0, Math.min(az, bz));
      t1 = Math.min(t1, Math.max(az, bz));
      if (t0 <= t1) return true;
    }
    return false;
  }

  /** Pushes a circle (x,z,r) out of buildings and water. Returns the corrected point. */
  resolve(x: number, z: number, r: number, prevX: number, prevZ: number): { x: number; z: number } {
    for (const b of this.city.buildings) {
      const hw = b.w / 2 + r;
      const hd = b.d / 2 + r;
      const dx = x - b.x;
      const dz = z - b.z;
      if (Math.abs(dx) < hw && Math.abs(dz) < hd) {
        const px = hw - Math.abs(dx);
        const pz = hd - Math.abs(dz);
        if (px < pz) x += (dx >= 0 ? 1 : -1) * px;
        else z += (dz >= 0 ? 1 : -1) * pz;
      }
    }
    if (!this.isLand(x, z)) {
      if (this.isLand(x, prevZ)) z = prevZ;
      else if (this.isLand(prevX, z)) x = prevX;
      else {
        x = prevX;
        z = prevZ;
      }
    }
    return { x, z };
  }
}

/**
 * Solmera Bay: the map's single source of truth. Pure data (no rendering), so
 * the 3D world, the minimap, the full-screen map and collision all read from
 * the same layout. The hand-made skeleton lives in `map/layout.ts`, the
 * generator that grows lots, buildings and decoration from it in
 * `map/generate.ts`.
 */
import { DISTRICTS, HALF, type District } from './map/layout';
import { MASK_CELL, MASK_RES, districtAt } from './map/generate';
import { SpatialGrid, toLocal, obbBox, type OBB, type BBox } from './map/geom';
import type { CityData, PropKind, Structure } from './map/types';
import { GARAGE_DOOR_H, GARAGE_WALL, garageBays, garageWalls, garageWorld, isHomeGarage } from './homes/garageGeom';

export { WORLD_SIZE, HALF, DISTRICTS, DISTRICT_LIST, ROAD_SPECS } from './map/layout';
export type { DistrictId, District, RoadType } from './map/layout';
export { MASK_CELL, MASK_RES, districtAt, generateCity, cellCenter } from './map/generate';
export type * from './map/types';

const toCell = (v: number): number => Math.max(0, Math.min(MASK_RES - 1, Math.floor((v + HALF) / MASK_CELL)));

export interface Collider extends OBB {
  h: number;
  /** Height of the collider's base (non-zero for things standing on a deck). */
  y0?: number;
  structure?: Structure;
  /** Index in city.props, for props that can be knocked down. */
  prop?: number;
  /** Fence index and segment. */
  fence?: number;
  seg?: number;
  /** Speed (m/s, for a 1.4 t car) that knocks it over. */
  brk?: number;
  /** Cars hit it, people walk past it. */
  vehicleOnly?: boolean;
  /** Knocked down: ignored until restored. */
  dead?: boolean;
  /** Turned off (e.g. a shop's solid box while its interior is open). */
  off?: boolean;
  /** A home garage's roller door (off while it is open). */
  garageBay?: number;
}

/** Small street furniture: cars hit it, people step round it without noticing. */
const PROP_LIGHT: Partial<Record<PropKind, [number, number, number]>> = {
  bench: [1, 0.35, 1],
  bin: [0.3, 0.3, 1],
  hydrant: [0.2, 0.2, 0.8],
  mailbox: [0.25, 0.25, 1.2],
  picnic: [1, 0.8, 0.8],
  cafeTable: [0.45, 0.45, 0.8],
  umbrella: [0.15, 0.15, 2.2],
  lounger: [0.4, 1, 0.5],
  grill: [0.35, 0.35, 1],
  cart: [0.6, 0.4, 1.1],
  cone: [0.2, 0.2, 0.7],
};

/** Impact speed that knocks each kind of prop over (missing = never). */
export const BREAK_SPEED: Partial<Record<PropKind | 'picket' | 'wood' | 'chain' | 'rail' | 'farm', number>> = {
  cone: 1,
  scarecrow: 2,
  umbrella: 2,
  lounger: 2,
  cafeTable: 2.5,
  bin: 3,
  grill: 3,
  cart: 3,
  crate: 3,
  barrel: 3,
  mailbox: 4,
  hay: 4,
  surfRack: 4,
  picket: 4,
  farm: 4,
  bench: 5,
  picnic: 5,
  stopSign: 5,
  wood: 5,
  rail: 5,
  chain: 6,
  hydrant: 6,
  trough: 6,
  swing: 6,
  windsock: 6,
  phone: 7,
  lampPost: 7,
  streetlight: 8,
  vending: 8,
  flagpole: 8,
  busStop: 9,
  treeFruit: 9,
  palmShort: 12,
  dumpster: 13,
  pole: 14,
};

/** Collision footprints of solid props: [half width, half depth, height]. */
const PROP_SOLID: Partial<Record<PropKind, [number, number, number]>> = {
  tree: [0.4, 0.4, 6],
  treeTall: [0.35, 0.35, 8],
  pine: [0.4, 0.4, 7],
  treeFlower: [0.4, 0.4, 5],
  treeFruit: [0.3, 0.3, 3.5],
  palm: [0.35, 0.35, 8],
  palmShort: [0.35, 0.35, 5],
  streetlight: [0.18, 0.18, 5],
  lampPost: [0.2, 0.2, 5],
  pole: [0.2, 0.2, 8],
  stopSign: [0.1, 0.1, 2.4],
  flagpole: [0.15, 0.15, 8],
  dumpster: [1, 0.7, 1.4],
  busStop: [2, 0.8, 2.6],
  pump: [0.5, 0.35, 1.8],
  vending: [0.5, 0.4, 1.9],
  phone: [0.45, 0.45, 2.2],
  tractor: [1.8, 1, 2.6],
  cow: [1.1, 0.4, 1.5],
  hay: [0.75, 0.75, 1.4],
  boatTrailer: [3.5, 1.2, 1.8],
  rock: [0.9, 0.9, 1.2],
  statue: [1, 1, 4],
  windsock: [0.2, 0.2, 6],
  volley: [4.5, 0.1, 2.4],
  goal: [1, 3.6, 2.4],
  hoop: [0.5, 0.5, 3.4],
  lifeguardChair: [1, 1, 2.6],
  surfRack: [1.4, 0.5, 2],
  crate: [0.6, 0.6, 1.2],
  barrel: [0.4, 0.4, 1],
  scarecrow: [0.3, 0.3, 2],
  trough: [1.2, 0.5, 0.8],
  swing: [1.6, 0.8, 2.4],
};

export class CityQuery {
  private colliders = new SpatialGrid<Collider>(16, HALF + 600);
  private decks = new SpatialGrid<OBB & { y: number; off?: boolean }>(16, HALF + 600);
  private tmp = new Set<Collider>();
  /** Roller door colliders of every home garage, by garage. */
  readonly garageDoors = new Map<Structure, Collider[]>();

  constructor(readonly city: CityData) {
    const add = (c: Collider) => this.colliders.insert(c, obbBox(c));
    for (const s of city.structures) {
      if (!s.solid) continue;
      if (isHomeGarage(s)) {
        // Hollow: walls and pillars, plus one door collider per bay (shut by default).
        for (const p of garageWalls(s)) {
          const w = garageWorld(s, p.x, p.z);
          add({ x: w.x, z: w.z, hw: p.hw, hd: p.hd, rot: s.rot, h: p.h, structure: s });
        }
        const doors: Collider[] = [];
        garageBays(s).forEach((b, i) => {
          const w = garageWorld(s, b.u, s.d / 2 - GARAGE_WALL / 2);
          const c: Collider = { x: w.x, z: w.z, hw: b.w / 2, hd: GARAGE_WALL / 2, rot: s.rot, h: GARAGE_DOOR_H, structure: s, garageBay: i };
          add(c);
          doors.push(c);
        });
        this.garageDoors.set(s, doors);
        continue;
      }
      add({ x: s.x, z: s.z, hw: s.w / 2, hd: s.d / 2, rot: s.rot, h: structureHeight(s), y0: s.y, structure: s });
    }
    city.props.forEach((p, i) => {
      const light = PROP_LIGHT[p.k];
      const c = PROP_SOLID[p.k] ?? light;
      if (!c) return;
      add({ x: p.x, z: p.z, hw: c[0] * p.s, hd: c[1] * p.s, rot: p.r, h: c[2] * p.s, y0: p.y, prop: i, brk: BREAK_SPEED[p.k], vehicleOnly: !!light && !PROP_SOLID[p.k] });
    });
    for (const b of city.boats) add({ x: b.x, z: b.z, hw: b.len / 2, hd: b.len * 0.16, rot: b.rot, h: 3 });
    city.fences.forEach((f, fi) => {
      const brk = BREAK_SPEED[f.kind as 'picket'];
      if (f.kind !== 'wall' && !brk) return;
      const pts = f.closed ? [...f.pts, f.pts[0]] : f.pts;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        if (len < 0.05) continue;
        if (f.kind === 'wall') add({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, hw: len / 2, hd: 0.25, rot: Math.atan2(-(b.z - a.z), b.x - a.x), h: 2 });
        else add({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, hw: len / 2, hd: 0.12, rot: Math.atan2(-(b.z - a.z), b.x - a.x), h: f.h ?? 1.2, fence: fi, seg: i, brk, vehicleOnly: true });
      }
    });
    for (const d of city.decks) {
      const o = { x: d.x, z: d.z, hw: d.w / 2, hd: d.d / 2, rot: d.rot, y: d.y };
      this.decks.insert(o, obbBox(o));
    }
  }

  /** Extra land added at runtime (the rally island and its causeway). */
  private landRects: { x0: number; x1: number; z0: number; z1: number }[] = [];

  addLand(r: { x0: number; x1: number; z0: number; z1: number }): void {
    this.landRects.push(r);
  }

  removeLand(): void {
    this.landRects.length = 0;
  }

  isLand(x: number, z: number): boolean {
    for (const r of this.landRects) if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) return true;
    if (x < -HALF || x >= HALF || z < -HALF || z >= HALF) return false;
    return this.city.land[toCell(z) * MASK_RES + toCell(x)] === 1;
  }

  /** Land, piers, docks and bridges. */
  walkable(x: number, z: number): boolean {
    if (this.isLand(x, z)) return true;
    for (const d of this.decks.query({ x0: x, z0: z, x1: x, z1: z })) {
      if (d.off) continue;
      const l = toLocal(d, x, z);
      if (Math.abs(l.u) <= d.hw && Math.abs(l.v) <= d.hd) return true;
    }
    return false;
  }

  /** Height of the walking surface: deck/pier tops, otherwise the ground (0). */
  groundY(x: number, z: number): number {
    let y = 0;
    for (const d of this.decks.query({ x0: x, z0: z, x1: x, z1: z })) {
      if (d.off) continue;
      const l = toLocal(d, x, z);
      if (Math.abs(l.u) <= d.hw && Math.abs(l.v) <= d.hd) y = Math.max(y, d.y);
    }
    return y;
  }

  district(x: number, z: number): District {
    return DISTRICTS[districtAt(x, z)];
  }

  /** Solid things whose bounds touch the box (shared set: copy if you keep it). */
  collidersNear(x0: number, z0: number, x1: number, z1: number): Set<Collider> {
    return this.near({ x0, z0, x1, z1 });
  }

  /** Decks, piers and bridge slabs whose bounds touch the box. */
  decksNear(x0: number, z0: number, x1: number, z1: number, out: (OBB & { y: number })[] = []): (OBB & { y: number })[] {
    out.length = 0;
    for (const d of this.decks.query({ x0, z0, x1, z1 })) if (!d.off) out.push(d);
    return out;
  }

  private near(b: BBox): Set<Collider> {
    this.tmp.clear();
    this.colliders.query(b, this.tmp);
    for (const c of this.tmp) if (c.dead || c.off) this.tmp.delete(c);
    return this.tmp;
  }

  /** Every collider near a box, knocked-down ones included (for restoring them). */
  allNear(x0: number, z0: number, x1: number, z1: number, out = new Set<Collider>()): Set<Collider> {
    return this.colliders.query({ x0, z0, x1, z1 }, out);
  }

  /** Adds a walking surface at runtime (raised floors indoors). Set `off` to disable it. */
  addDeck(d: OBB & { y: number; off?: boolean }): void {
    this.decks.insert(d, obbBox(d));
  }

  /** Adds a collider at runtime (interior walls). */
  addCollider(c: Collider): void {
    this.colliders.insert(c, obbBox(c));
  }

  /** Solid thing whose footprint (expanded by `pad`) contains the point. */
  buildingAt(x: number, z: number, pad = 0): Collider | null {
    for (const c of this.near({ x0: x - pad, z0: z - pad, x1: x + pad, z1: z + pad })) {
      if (c.vehicleOnly) continue;
      const l = toLocal(c, x, z);
      if (Math.abs(l.u) < c.hw + pad && Math.abs(l.v) < c.hd + pad) return c;
    }
    return null;
  }

  /**
   * True when the ray from (ox,oy,oz) along (dx,dy,dz) passes through a
   * building's volume. Used to tell when something actually hides the player.
   */
  rayHitsBuilding(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT = 120): boolean {
    const ex = ox + dx * maxT;
    const ez = oz + dz * maxT;
    for (const c of this.near({ x0: Math.min(ox, ex), z0: Math.min(oz, ez), x1: Math.max(ox, ex), z1: Math.max(oz, ez) })) {
      if (c.h < 2.4) continue;
      // Into the collider's local frame.
      const o = toLocal(c, ox, oz);
      const cr = Math.cos(c.rot);
      const sr = Math.sin(c.rot);
      const du = dx * cr - dz * sr;
      const dv = dx * sr + dz * cr;
      let t0 = 0;
      let t1 = maxT;
      const slab = (p: number, d: number, lo: number, hi: number) => {
        if (Math.abs(d) < 1e-9) {
          if (p < lo || p > hi) t1 = -1;
          return;
        }
        const a = (lo - p) / d;
        const b = (hi - p) / d;
        t0 = Math.max(t0, Math.min(a, b));
        t1 = Math.min(t1, Math.max(a, b));
      };
      slab(o.u, du, -c.hw, c.hw);
      slab(o.v, dv, -c.hd, c.hd);
      slab(oy, dy, c.y0 ?? 0, (c.y0 ?? 0) + c.h);
      if (t0 <= t1) return true;
    }
    return false;
  }

  /** Pushes a circle (x,z,r) out of solid things and keeps it on walkable ground. */
  resolve(x: number, z: number, r: number, prevX: number, prevZ: number): { x: number; z: number } {
    for (let pass = 0; pass < 2; pass++)
      for (const c of this.near({ x0: x - r - 1, z0: z - r - 1, x1: x + r + 1, z1: z + r + 1 })) {
        if (c.vehicleOnly) continue;
        const l = toLocal(c, x, z);
        const cu = Math.max(-c.hw, Math.min(c.hw, l.u));
        const cv = Math.max(-c.hd, Math.min(c.hd, l.v));
        let du = l.u - cu;
        let dv = l.v - cv;
        const d2 = du * du + dv * dv;
        if (d2 >= r * r) continue;
        let nu: number;
        let nv: number;
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          nu = l.u + (du / d) * (r - d);
          nv = l.v + (dv / d) * (r - d);
        } else {
          // Centre inside the box: leave by the nearest face.
          const px = c.hw - Math.abs(l.u);
          const pz = c.hd - Math.abs(l.v);
          du = l.u >= 0 ? 1 : -1;
          dv = l.v >= 0 ? 1 : -1;
          if (px < pz) {
            nu = du * (c.hw + r);
            nv = l.v;
          } else {
            nu = l.u;
            nv = dv * (c.hd + r);
          }
        }
        const cr = Math.cos(c.rot);
        const sr = Math.sin(c.rot);
        x = c.x + nu * cr + nv * sr;
        z = c.z - nu * sr + nv * cr;
      }
    if (!this.walkable(x, z)) {
      if (this.walkable(x, prevZ)) z = prevZ;
      else if (this.walkable(prevX, z)) x = prevX;
      else {
        x = prevX;
        z = prevZ;
      }
    }
    return { x, z };
  }
}

/** Height to the top of the roof, for occlusion tests. */
export function structureHeight(s: Structure): number {
  const pitch = s.roof === 'gable' || s.roof === 'hip' || s.roof === 'gambrel' ? Math.min(s.w, s.d) * 0.36 : s.roof === 'shed' ? 1 : 0.6;
  return s.h + pitch;
}

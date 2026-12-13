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
}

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
  private decks = new SpatialGrid<OBB & { y: number }>(16, HALF + 600);
  private tmp = new Set<Collider>();

  constructor(readonly city: CityData) {
    const add = (c: Collider) => this.colliders.insert(c, obbBox(c));
    for (const s of city.structures) {
      if (!s.solid) continue;
      add({ x: s.x, z: s.z, hw: s.w / 2, hd: s.d / 2, rot: s.rot, h: structureHeight(s), y0: s.y, structure: s });
    }
    for (const p of city.props) {
      const c = PROP_SOLID[p.k];
      if (!c) continue;
      add({ x: p.x, z: p.z, hw: c[0] * p.s, hd: c[1] * p.s, rot: p.r, h: c[2] * p.s, y0: p.y });
    }
    for (const b of city.boats) add({ x: b.x, z: b.z, hw: b.len / 2, hd: b.len * 0.16, rot: b.rot, h: 3 });
    for (const f of city.fences) {
      if (f.kind !== 'wall') continue;
      for (let i = 0; i < f.pts.length - 1; i++) {
        const a = f.pts[i];
        const b = f.pts[i + 1];
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        add({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, hw: len / 2, hd: 0.25, rot: Math.atan2(-(b.z - a.z), b.x - a.x), h: 2 });
      }
    }
    for (const d of city.decks) {
      const o = { x: d.x, z: d.z, hw: d.w / 2, hd: d.d / 2, rot: d.rot, y: d.y };
      this.decks.insert(o, obbBox(o));
    }
  }

  isLand(x: number, z: number): boolean {
    if (x < -HALF || x >= HALF || z < -HALF || z >= HALF) return false;
    return this.city.land[toCell(z) * MASK_RES + toCell(x)] === 1;
  }

  /** Land, piers, docks and bridges. */
  walkable(x: number, z: number): boolean {
    if (this.isLand(x, z)) return true;
    for (const d of this.decks.query({ x0: x, z0: z, x1: x, z1: z })) {
      const l = toLocal(d, x, z);
      if (Math.abs(l.u) <= d.hw && Math.abs(l.v) <= d.hd) return true;
    }
    return false;
  }

  /** Height of the walking surface: deck/pier tops, otherwise the ground (0). */
  groundY(x: number, z: number): number {
    let y = 0;
    for (const d of this.decks.query({ x0: x, z0: z, x1: x, z1: z })) {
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
    for (const d of this.decks.query({ x0, z0, x1, z1 })) out.push(d);
    return out;
  }

  private near(b: BBox): Set<Collider> {
    this.tmp.clear();
    return this.colliders.query(b, this.tmp);
  }

  /** Solid thing whose footprint (expanded by `pad`) contains the point. */
  buildingAt(x: number, z: number, pad = 0): Collider | null {
    for (const c of this.near({ x0: x - pad, z0: z - pad, x1: x + pad, z1: z + pad })) {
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

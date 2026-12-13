import * as THREE from 'three';
import { MeshBuilder, hex, type RGB } from '../MeshBuilder';
import { GROUND_TILE_M } from '../Textures';
import { sampleAt, vertexFrames, pathLength, dist, pointInPolygon, type P2 } from '@/world/map/geom';
import type { CityData, GroundKind, RoadSeg, Deck, Pool, Fence, Junction } from '@/world/CityData';
import { MASK_CELL, MASK_RES, HALF } from '@/world/CityData';

type V3 = { x: number; y: number; z: number };
const UP: V3 = { x: 0, y: 1, z: 0 };
const WHITE: RGB = [1, 1, 1];

/** Sutherland–Hodgman clip of a polygon against an axis-aligned rectangle. */
function clipRect(poly: P2[], x0: number, z0: number, x1: number, z1: number): P2[] {
  let out = poly;
  const planes: [(p: P2) => number, (a: P2, b: P2) => P2][] = [
    [(p) => p.x - x0, (a, b) => ({ x: x0, z: a.z + ((b.z - a.z) * (x0 - a.x)) / (b.x - a.x) })],
    [(p) => x1 - p.x, (a, b) => ({ x: x1, z: a.z + ((b.z - a.z) * (x1 - a.x)) / (b.x - a.x) })],
    [(p) => p.z - z0, (a, b) => ({ x: a.x + ((b.x - a.x) * (z0 - a.z)) / (b.z - a.z), z: z0 })],
    [(p) => z1 - p.z, (a, b) => ({ x: a.x + ((b.x - a.x) * (z1 - a.z)) / (b.z - a.z), z: z1 })],
  ];
  for (const [inside, cut] of planes) {
    const src = out;
    out = [];
    for (let i = 0; i < src.length; i++) {
      const a = src[i];
      const b = src[(i + 1) % src.length];
      const ia = inside(a) >= 0;
      const ib = inside(b) >= 0;
      if (ia) out.push(a);
      if (ia !== ib) out.push(cut(a, b));
    }
    if (out.length < 3) return [];
  }
  return out;
}

/** Quad that is guaranteed to face `n` whatever order the corners come in. */
export function qf(mb: MeshBuilder, a: V3, b: V3, c: V3, d: V3, n: V3, uvs: number[], color: RGB = WHITE): void {
  const ux = b.x - a.x;
  const uy = b.y - a.y;
  const uz = b.z - a.z;
  const vx = c.x - a.x;
  const vy = c.y - a.y;
  const vz = c.z - a.z;
  const cx = uy * vz - uz * vy;
  const cy = uz * vx - ux * vz;
  const cz = ux * vy - uy * vx;
  if (cx * n.x + cy * n.y + cz * n.z >= 0) mb.quad(a, b, c, d, n, uvs, color);
  else mb.quad(d, c, b, a, n, [uvs[6], uvs[7], uvs[4], uvs[5], uvs[2], uvs[3], uvs[0], uvs[1]], color);
}

/** Flat polygon (fan or earcut) at height y with planar world UVs scaled by 1/tile. */
function flatPoly(mb: MeshBuilder, poly: P2[], y: number, tile: number, color: RGB = WHITE, rot = 0): void {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const uv = (p: P2): [number, number] => [(p.x * c - p.z * s) / tile, -(p.x * s + p.z * c) / tile];
  const tris = poly.length === 4 || poly.length === 3 ? [[0, 1, 2], ...(poly.length === 4 ? [[0, 2, 3]] : [])] : THREE.ShapeUtils.triangulateShape(poly.map((p) => new THREE.Vector2(p.x, p.z)), []);
  for (const [i, j, k] of tris) {
    const A = poly[i];
    const B = poly[j];
    const C = poly[k];
    const [au, av] = uv(A);
    const [bu, bv] = uv(B);
    const [cu, cv] = uv(C);
    qf(mb, { x: A.x, y, z: A.z }, { x: B.x, y, z: B.z }, { x: C.x, y, z: C.z }, { x: C.x, y, z: C.z }, UP, [au, av, bu, bv, cu, cv, cu, cv], color);
  }
}

function disc(mb: MeshBuilder, x: number, z: number, r: number, y: number, tile: number, color: RGB = WHITE, sides = 24): void {
  const pts: P2[] = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    pts.push({ x: x + Math.cos(a) * r, z: z + Math.sin(a) * r });
  }
  for (let i = 0; i < sides; i++) {
    const A = pts[i];
    const B = pts[(i + 1) % sides];
    qf(mb, { x, y, z }, { x: A.x, y, z: A.z }, { x: B.x, y, z: B.z }, { x: B.x, y, z: B.z }, UP, [x / tile, -z / tile, A.x / tile, -A.z / tile, B.x / tile, -B.z / tile, B.x / tile, -B.z / tile], color);
  }
}

function ring(mb: MeshBuilder, x: number, z: number, r0: number, r1: number, y: number, color: RGB, sides = 28): void {
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    const P = (a: number, r: number): V3 => ({ x: x + Math.cos(a) * r, y, z: z + Math.sin(a) * r });
    qf(mb, P(a0, r0), P(a1, r0), P(a1, r1), P(a0, r1), UP, [0, 0, 0, 0, 0, 0, 0, 0], color);
  }
}

/** Ribbon along a polyline between lateral offsets o0..o1 (right normal positive). */
function ribbon(mb: MeshBuilder, pts: P2[], o0: number, o1: number, y: number, tile: number, color: RGB = WHITE, from = 0, to = Infinity): void {
  const fr = vertexFrames(pts);
  let d = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = dist(a, b);
    const d0 = d;
    d += len;
    if (d < from || d0 > to) continue;
    const fa = fr[i];
    const fb = fr[i + 1];
    const A0 = { x: a.x + fa.nx * o0, y, z: a.z + fa.nz * o0 };
    const A1 = { x: a.x + fa.nx * o1, y, z: a.z + fa.nz * o1 };
    const B0 = { x: b.x + fb.nx * o0, y, z: b.z + fb.nz * o0 };
    const B1 = { x: b.x + fb.nx * o1, y, z: b.z + fb.nz * o1 };
    qf(mb, A0, B0, B1, A1, UP, [A0.x / tile, -A0.z / tile, B0.x / tile, -B0.z / tile, B1.x / tile, -B1.z / tile, A1.x / tile, -A1.z / tile], color);
  }
}

/** Rectangle on the ground from arc length d0 to d1 at lateral offset `off` (width w). */
function stripeAt(mb: MeshBuilder, pts: P2[], d0: number, d1: number, off: number, w: number, y: number, color: RGB): void {
  const s0 = sampleAt(pts, d0);
  const s1 = sampleAt(pts, d1);
  const n0x = -s0.tz;
  const n0z = s0.tx;
  const n1x = -s1.tz;
  const n1z = s1.tx;
  qf(
    mb,
    { x: s0.x + n0x * (off - w / 2), y, z: s0.z + n0z * (off - w / 2) },
    { x: s1.x + n1x * (off - w / 2), y, z: s1.z + n1z * (off - w / 2) },
    { x: s1.x + n1x * (off + w / 2), y, z: s1.z + n1z * (off + w / 2) },
    { x: s0.x + n0x * (off + w / 2), y, z: s0.z + n0z * (off + w / 2) },
    UP,
    [0, 0, 0, 0, 0, 0, 0, 0],
    color,
  );
}

function line(mb: MeshBuilder, pts: P2[], from: number, to: number, off: number, w: number, y: number, color: RGB, dash = 0, gap = 0): void {
  if (to - from < 0.5) return;
  if (!dash) {
    // Follow the polyline closely by splitting at every vertex inside the span.
    let d = 0;
    const cuts = [from];
    for (let i = 0; i < pts.length - 1; i++) {
      d += dist(pts[i], pts[i + 1]);
      if (d > from && d < to) cuts.push(d);
    }
    cuts.push(to);
    for (let i = 0; i < cuts.length - 1; i++) stripeAt(mb, pts, cuts[i], cuts[i + 1], off, w, y, color);
    return;
  }
  for (let d = from + gap / 2; d + dash <= to; d += dash + gap) stripeAt(mb, pts, d, d + dash, off, w, y, color);
}

/**
 * Inland normals averaged over a window and depths smoothed, so wide beaches
 * keep a clean inner edge even where the waterline is jagged.
 */
export function beachFrames(pts: P2[], depth: number[], window = 6): { nx: number; nz: number; d: number }[] {
  const fr = vertexFrames(pts, true);
  const n = pts.length;
  return pts.map((_, i) => {
    let nx = 0;
    let nz = 0;
    let d = 0;
    let wsum = 0;
    for (let k = -window; k <= window; k++) {
      const j = (i + k + n) % n;
      const w = window + 1 - Math.abs(k);
      nx += fr[j].nx * w;
      nz += fr[j].nz * w;
      d += depth[j] * w;
      wsum += w;
    }
    const l = Math.hypot(nx, nz) || 1;
    // Never widen a beach where the data says there is none.
    return { nx: nx / l, nz: nz / l, d: depth[i] > 0 ? Math.max(depth[i] * 0.5, d / wsum) : 0 };
  });
}

export interface GroundLayers {
  /** Base land surface (grass), tinted per district by a world-space map. */
  land: MeshBuilder;
  /** Surfaces keyed by ground texture. */
  surf: Map<GroundKind, MeshBuilder>;
  /** Vertex-coloured: coast walls, kerbs, road paint, parking marks. */
  paint: MeshBuilder;
  /** Vertex-coloured solids drawn with outlines (piles, rails, quay walls). */
  solid: MeshBuilder;
  wood: MeshBuilder;
  pool: MeshBuilder;
}

// Heights of the flat layers. Each sits 2 cm above the one below: tighter
// stacks z-fight on some GPUs. The bare land is lowest, roads end up ~6 cm up.
export const GROUND_STEP = 0.02;
const slotY = (slot: number) => -0.16 + slot * GROUND_STEP;
export const Y_LAND = slotY(0);
const Y_SAND = slotY(1);
/** Pads use slots 2..9: two per layer (1..4), the upper one for pads over a same-layer pad. */
const padY = (layer: number, sub: number) => slotY(Math.min(9, Math.max(2, layer * 2 + sub)));
const Y_WALK = slotY(10);
const Y_ROAD = slotY(11);
const Y_PAINT = slotY(12);
const Y_MARK = slotY(13);

const C_YELLOW = hex(0xf2c14a);
const C_WHITE = hex(0xf2f0e8);
const C_KERB = hex(0xb4b0a6);
const C_MEDIAN = hex(0x6a9a52);

export class GroundBuilder {
  readonly L: GroundLayers = { land: new MeshBuilder(), surf: new Map(), paint: new MeshBuilder(), solid: new MeshBuilder(), wood: new MeshBuilder(), pool: new MeshBuilder() };

  constructor(private city: CityData) {}

  private s(k: GroundKind): MeshBuilder {
    let m = this.L.surf.get(k);
    if (!m) this.L.surf.set(k, (m = new MeshBuilder()));
    return m;
  }

  private isLand(x: number, z: number): boolean {
    const i = Math.floor((x + HALF) / MASK_CELL);
    const j = Math.floor((z + HALF) / MASK_CELL);
    if (i < 0 || j < 0 || i >= MASK_RES || j >= MASK_RES) return false;
    return this.city.land[j * MASK_RES + i] === 1;
  }

  build(): GroundLayers {
    this.land();
    this.coasts();
    this.pads();
    this.roads();
    this.marks();
    this.decks();
    this.pools();
    return this.L;
  }

  // ------------------------------------------------------------------ land
  /**
   * Land surface cut into 48 m tiles: giant sliver triangles lose depth
   * precision and make the thin layers above them flicker.
   */
  private land(): void {
    const T = 48;
    const tile = GROUND_TILE_M.grass;
    for (const ring of this.city.coasts) {
      const xs = ring.pts.map((p) => p.x);
      const zs = ring.pts.map((p) => p.z);
      const x0 = Math.floor(Math.min(...xs) / T) * T;
      const z0 = Math.floor(Math.min(...zs) / T) * T;
      const x1 = Math.max(...xs);
      const z1 = Math.max(...zs);
      // Which tiles the coastline passes through.
      const edge = new Set<string>();
      for (let i = 0; i < ring.pts.length; i++) {
        const a = ring.pts[i];
        const b = ring.pts[(i + 1) % ring.pts.length];
        const n = Math.ceil(dist(a, b) / 4) + 1;
        for (let k = 0; k <= n; k++) {
          const x = a.x + ((b.x - a.x) * k) / n;
          const z = a.z + ((b.z - a.z) * k) / n;
          edge.add(`${Math.floor(x / T)},${Math.floor(z / T)}`);
        }
      }
      for (let tz = z0; tz < z1; tz += T)
        for (let tx = x0; tx < x1; tx += T) {
          const key = `${Math.floor(tx / T)},${Math.floor(tz / T)}`;
          if (!edge.has(key)) {
            if (pointInPolygon(tx + T / 2, tz + T / 2, ring.pts)) flatPoly(this.L.land, [{ x: tx, z: tz }, { x: tx + T, z: tz }, { x: tx + T, z: tz + T }, { x: tx, z: tz + T }], Y_LAND, tile);
            continue;
          }
          const clipped = clipRect(ring.pts, tx, tz, tx + T, tz + T);
          if (clipped.length >= 3) flatPoly(this.L.land, clipped, Y_LAND, tile);
        }
    }
  }

  /** Beaches (wet band + dry sand), coast skirts by kind. */
  private coasts(): void {
    const sand = this.s('sand');
    const rockC = hex(0x8a8276);
    const rockD = hex(0x6b655d);
    const quayC = hex(0xb9b4aa);
    const quayD = hex(0x6f6c66);
    const bankC = hex(0x8a7a5a);
    const wet: RGB = [0.8, 0.76, 0.7];
    const T = GROUND_TILE_M.sand;
    for (const ring of this.city.coasts) {
      const pts = ring.pts;
      const n = pts.length;
      const fr = vertexFrames(pts, true);
      const bf = beachFrames(pts, ring.depth);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const a = pts[i];
        const b = pts[j];
        const fa = fr[i];
        const fb = fr[j];
        const kind = ring.kind[i];
        const kindB = ring.kind[j];
        const da = bf[i].d;
        const db = bf[j].d;
        const ba = bf[i];
        const bb = bf[j];
        // Inland normal is (nx,nz); outward = -(nx,nz).
        const P = (p: P2, f: { nx: number; nz: number }, inland: number, y: number): V3 => ({ x: p.x + f.nx * inland, y, z: p.z + f.nz * inland });
        const uvq = (q: V3[]) => q.flatMap((v) => [v.x / T, -v.z / T]);
        const outN: V3 = { x: -(fa.nx + fb.nx) / 2, y: 0.4, z: -(fa.nz + fb.nz) / 2 };
        if (da > 0 || db > 0) {
          const wa = Math.min(3.5, da);
          const wb = Math.min(3.5, db);
          let q = [P(a, ba, 0, Y_SAND), P(b, bb, 0, Y_SAND), P(b, bb, wb, Y_SAND), P(a, ba, wa, Y_SAND)];
          qf(sand, q[0], q[1], q[2], q[3], UP, uvq(q), wet);
          q = [P(a, ba, wa, Y_SAND), P(b, bb, wb, Y_SAND), P(b, bb, db, Y_SAND), P(a, ba, da, Y_SAND)];
          qf(sand, q[0], q[1], q[2], q[3], UP, uvq(q), WHITE);
        }
        if (kind === 'beach' || kindB === 'beach') {
          const q = [P(a, fa, 0, Y_SAND), P(b, fb, 0, Y_SAND), P(b, fb, -9, -2.4), P(a, fa, -9, -2.4)];
          qf(sand, q[0], q[1], q[2], q[3], outN, uvq(q), [0.7, 0.66, 0.6]);
        } else if (kind === 'quay') {
          const m = this.L.solid;
          qf(m, P(a, fa, 0, 0.3), P(b, fb, 0, 0.3), P(b, fb, 0, -0.9), P(a, fa, 0, -0.9), outN, [0, 0, 0, 0, 0, 0, 0, 0], quayC);
          qf(m, P(a, fa, 0, -0.9), P(b, fb, 0, -0.9), P(b, fb, 0, -3), P(a, fa, 0, -3), outN, [0, 0, 0, 0, 0, 0, 0, 0], quayD);
          qf(m, P(a, fa, 0, 0.3), P(b, fb, 0, 0.3), P(b, fb, 0.9, 0.3), P(a, fa, 0.9, 0.3), UP, [0, 0, 0, 0, 0, 0, 0, 0], hex(0xd6d1c6));
          qf(m, P(a, fa, 0.9, 0.3), P(b, fb, 0.9, 0.3), P(b, fb, 0.9, Y_LAND), P(a, fa, 0.9, Y_LAND), { x: -outN.x, y: 0, z: -outN.z }, [0, 0, 0, 0, 0, 0, 0, 0], quayC);
        } else if (kind === 'rock') {
          const m = this.L.solid;
          const jag = (p: P2) => Math.sin(p.x * 0.7 + p.z * 1.3) * 0.8 + Math.sin(p.x * 0.23 - p.z * 0.4) * 0.9;
          const ja = jag(a);
          const jb = jag(b);
          qf(m, P(a, fa, 0, 0.25), P(b, fb, 0, 0.25), P(b, fb, -1.4 - jb, -1.2), P(a, fa, -1.4 - ja, -1.2), outN, [0, 0, 0, 0, 0, 0, 0, 0], (i & 3) === 0 ? rockD : rockC);
          qf(m, P(a, fa, -1.4 - ja, -1.2), P(b, fb, -1.4 - jb, -1.2), P(b, fb, -3.5, -3.4), P(a, fa, -3.5, -3.4), outN, [0, 0, 0, 0, 0, 0, 0, 0], rockD);
          qf(m, P(a, fa, 1.6 + ja * 0.5, Y_SAND), P(b, fb, 1.6 + jb * 0.5, Y_SAND), P(b, fb, 0, 0.25), P(a, fa, 0, 0.25), UP, [0, 0, 0, 0, 0, 0, 0, 0], hex(0x9a9284));
        } else {
          const m = this.L.solid;
          qf(m, P(a, fa, 0, Y_LAND), P(b, fb, 0, Y_LAND), P(b, fb, -4, -2), P(a, fa, -4, -2), outN, [0, 0, 0, 0, 0, 0, 0, 0], bankC);
        }
      }
    }
  }

  private pads(): void {
    const pads = this.city.pads;
    const boxes = pads.map((p) => {
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      for (const q of p.poly) {
        x0 = Math.min(x0, q.x);
        z0 = Math.min(z0, q.z);
        x1 = Math.max(x1, q.x);
        z1 = Math.max(z1, q.z);
      }
      return { x0, z0, x1, z1 };
    });
    // A pad drawn over an earlier, different pad of the same layer goes one slot up.
    const sub = pads.map(() => 0);
    for (let j = 0; j < pads.length; j++)
      for (let i = 0; i < j; i++) {
        const a = pads[i];
        const b = pads[j];
        if (a.layer !== b.layer || (a.kind === b.kind && a.tint === b.tint)) continue;
        const A = boxes[i];
        const B = boxes[j];
        if (A.x1 <= B.x0 || B.x1 <= A.x0 || A.z1 <= B.z0 || B.z1 <= A.z0) continue;
        if (b.poly.some((p) => pointInPolygon(p.x, p.z, a.poly)) || a.poly.some((p) => pointInPolygon(p.x, p.z, b.poly))) {
          sub[j] = 1;
          break;
        }
      }
    pads.forEach((p, i) => {
      if (p.kind === 'water') return;
      const tint = p.tint !== undefined ? hex(p.tint) : WHITE;
      flatPoly(this.s(p.kind), p.poly, padY(p.layer, sub[i]), GROUND_TILE_M[p.kind], tint, p.uvRot ?? 0);
    });
  }

  // ------------------------------------------------------------------ roads
  private jr(id: string | null): number {
    if (!id) return 0;
    const j = this.city.junctions.find((k) => k.id === id);
    return j ? j.r + 0.6 : 0;
  }

  private roads(): void {
    const asphalt = this.s('asphalt');
    const walk = this.s('concrete');
    const dirt = this.s('dirt');
    const gravel = this.s('gravel');
    const P = this.L.paint;
    const TA = GROUND_TILE_M.asphalt;
    for (const r of this.city.roads) {
      const L = pathLength(r.pts);
      const from = this.jr(r.a);
      const to = L - this.jr(r.b);
      const h = r.half;
      if (r.type === 'dirt') {
        ribbon(dirt, r.pts, -h, h, Y_ROAD, GROUND_TILE_M.dirt, hex(0xe6dcc6));
        continue;
      }
      if (r.sidewalk > 0) ribbon(walk, r.pts, -h - r.sidewalk, h + r.sidewalk, Y_WALK, GROUND_TILE_M.concrete);
      else ribbon(gravel, r.pts, -h - 1.2, h + 1.2, Y_WALK - 0.004, GROUND_TILE_M.gravel, hex(0xd8d0c0));
      ribbon(asphalt, r.pts, -h, h, Y_ROAD, TA);
      if (r.sidewalk > 0) for (const s of [-1, 1]) line(P, r.pts, 0, L, s * (h + 0.15), 0.3, Y_PAINT, C_KERB);
      switch (r.type) {
        case 'highway':
          line(P, r.pts, from, to, 0, 2.6, Y_PAINT, C_MEDIAN);
          for (const s of [-1, 1]) {
            line(P, r.pts, from, to, s * 1.5, 0.18, Y_MARK, C_YELLOW);
            line(P, r.pts, from, to, s * 5.2, 0.16, Y_MARK, C_WHITE, 3, 6);
            line(P, r.pts, from, to, s * 9.0, 0.18, Y_MARK, C_WHITE);
          }
          break;
        case 'avenue':
          for (const s of [-1, 1]) {
            line(P, r.pts, from, to, s * 0.16, 0.14, Y_MARK, C_YELLOW);
            line(P, r.pts, from, to, s * 4.4, 0.14, Y_MARK, C_WHITE);
            // Parking bays along the kerb.
            for (let d = from + 3; d + 6 < to; d += 6.2) stripeAt(P, r.pts, d, d + 0.14, s * 5.45, 2.1, Y_MARK, C_WHITE);
          }
          break;
        case 'street':
          line(P, r.pts, from, to, 0, 0.14, Y_MARK, C_YELLOW, 2.2, 3.4);
          break;
        case 'rural':
          line(P, r.pts, from, to, 0, 0.14, Y_MARK, C_YELLOW, 2.6, 4.4);
          for (const s of [-1, 1]) line(P, r.pts, from, to, s * (h - 0.35), 0.14, Y_MARK, C_WHITE);
          break;
      }
      // Zebra crossings where streets with pavements meet a junction.
      if (r.sidewalk > 0 && r.type !== 'highway') {
        const zebra = (d0: number) => {
          for (let o = -h + 0.9; o <= h - 0.9; o += 1.2) stripeAt(P, r.pts, d0, d0 + 2.6, o, 0.6, Y_MARK, C_WHITE);
        };
        if (r.a && from > 0) zebra(from + 0.4);
        if (r.b && to < L) zebra(to - 3);
      }
    }
    for (const j of this.city.junctions) this.junction(j);
  }

  private junction(j: Junction): void {
    if (j.walk > 0) disc(this.s('concrete'), j.x, j.z, j.r + j.walk, Y_WALK - 0.002, GROUND_TILE_M.concrete, WHITE, 28);
    disc(this.s('asphalt'), j.x, j.z, j.r, Y_ROAD + 0.001, GROUND_TILE_M.asphalt, WHITE, 28);
    if (j.island > 0) {
      disc(this.s('lawn'), j.x, j.z, j.island, Y_MARK + GROUND_STEP, GROUND_TILE_M.lawn, hex(0xc8f0a0), 24);
      ring(this.L.paint, j.x, j.z, j.island, j.island + 0.5, Y_MARK + GROUND_STEP, C_KERB, 24);
      if (j.r > 15) ring(this.L.paint, j.x, j.z, j.island + 4.2, j.island + 4.35, Y_MARK, C_WHITE, 32);
    }
  }

  private marks(): void {
    const P = this.L.paint;
    for (const m of this.city.marks) {
      const c = Math.cos(m.rot);
      const s = Math.sin(m.rot);
      const at = (u: number, v: number): V3 => ({ x: m.x + u * c + v * s, y: Y_MARK, z: m.z - u * s + v * c });
      qf(P, at(-m.w / 2, -m.d / 2), at(m.w / 2, -m.d / 2), at(m.w / 2, m.d / 2), at(-m.w / 2, m.d / 2), UP, [0, 0, 0, 0, 0, 0, 0, 0], hex(m.color));
    }
  }

  // ------------------------------------------------------------- decks/piers
  private decks(): void {
    for (const d of this.city.decks) this.deck(d);
  }

  private deck(d: Deck): void {
    const m = new MeshBuilder();
    const wood = new MeshBuilder();
    const hw = d.w / 2;
    const hd = d.d / 2;
    if (d.kind === 'concrete') {
      // Road bridge: girders, piers and parapets under/around the road surface.
      const gc = hex(0xa9a49a);
      m.box(-hw, -1.0, -hd, hw, Y_LAND, hd, { color: gc, topColor: hex(0xbdb8ae), bottom: true });
      for (const s of [-1, 1]) {
        m.box(-hw, 0, s * hd - 0.3, hw, 0.85, s * hd + 0.3, { color: hex(0xd8d3c8) });
        m.box(-hw, 0.85, s * hd - 0.35, hw, 0.95, s * hd + 0.35, { color: hex(0x9aa3ad) });
      }
      for (let x = -hw + 2; x <= hw - 2; x += 12) m.box(x - 0.8, -4, -hd + 1.5, x + 0.8, -1, hd - 1.5, { color: hex(0x8f8a80) });
    } else if (d.kind === 'rock') {
      m.box(-hw, -3, -hd, hw, d.y, hd, { color: hex(0x8a8276), topColor: hex(0x9a9284) });
    } else {
      wood.box(-hw, d.y - 0.18, -hd, hw, d.y, hd, { color: hex(0x9b7653), topColor: hex(0xc49a6a), uvMode: 'world', uvScale: [1 / 8, 1 / 8] });
      m.box(-hw, d.y - 0.45, -hd - 0.02, hw, d.y - 0.18, -hd + 0.2, { color: hex(0x6e5238) });
      m.box(-hw, d.y - 0.45, hd - 0.2, hw, d.y - 0.18, hd + 0.02, { color: hex(0x6e5238) });
      const pile = hex(0x5e4630);
      const sx = Math.max(1, Math.round(d.w / 4));
      const sz = Math.max(1, Math.round(d.d / 6));
      for (let i = 0; i <= sx; i++)
        for (let k = 0; k <= sz; k++) {
          const x = -hw + 0.3 + (i * (d.w - 0.6)) / sx;
          const z = -hd + 0.3 + (k * (d.d - 0.6)) / sz;
          if (this.isLand(...this.world(d, x, z))) continue;
          m.prism(x, z, -3.5, d.y - 0.2, 0.2, 0.2, 6, pile, false);
        }
      if (d.rails) {
        const rc = hex(0xf0ece2);
        const along = d.w >= d.d;
        const len = along ? d.w : d.d;
        for (const s of [-1, 1]) {
          const off = (along ? hd : hw) - 0.12;
          for (let u = -len / 2 + 0.1; u <= len / 2; u += 2.4) {
            if (along) m.box(u - 0.07, d.y, s * off - 0.07, u + 0.07, d.y + 1.05, s * off + 0.07, { color: rc });
            else m.box(s * off - 0.07, d.y, u - 0.07, s * off + 0.07, d.y + 1.05, u + 0.07, { color: rc });
          }
          if (along) m.box(-len / 2, d.y + 0.95, s * off - 0.08, len / 2, d.y + 1.1, s * off + 0.08, { color: rc });
          else m.box(s * off - 0.08, d.y + 0.95, -len / 2, s * off + 0.08, d.y + 1.1, len / 2, { color: rc });
        }
      }
      // Steps down to the land at either end of the long axis.
      if (d.y > 0.4) {
        const along = d.w >= d.d;
        const half = along ? hw : hd;
        const across = along ? hd : hw;
        for (const s of [-1, 1]) {
          const [ex, ez] = this.world(d, along ? s * (half + 1) : 0, along ? 0 : s * (half + 1));
          if (!this.isLand(ex, ez)) continue;
          const steps = Math.ceil(d.y / 0.3);
          const sw = Math.min(across, 3);
          for (let k = 0; k < steps; k++) {
            const t0 = half + (steps - k - 1) * 0.35;
            const t1 = t0 + 0.35;
            const y1 = ((k + 1) / steps) * d.y;
            if (along) wood.box(s > 0 ? t0 : -t1, 0, -sw, s > 0 ? t1 : -t0, y1, sw, { color: hex(0x9b7653), topColor: hex(0xc49a6a), uvMode: 'world', uvScale: [1 / 8, 1 / 8] });
            else wood.box(-sw, 0, s > 0 ? t0 : -t1, sw, y1, s > 0 ? t1 : -t0, { color: hex(0x9b7653), topColor: hex(0xc49a6a), uvMode: 'world', uvScale: [1 / 8, 1 / 8] });
          }
        }
      }
    }
    const M = new THREE.Matrix4().makeRotationY(d.rot).setPosition(d.x, 0, d.z);
    if (!m.empty) this.L.solid.merge(m, M);
    if (!wood.empty) this.L.wood.merge(wood, M);
  }

  private world(o: { x: number; z: number; rot: number }, u: number, v: number): [number, number] {
    const c = Math.cos(o.rot);
    const s = Math.sin(o.rot);
    return [o.x + u * c + v * s, o.z - u * s + v * c];
  }

  private pools(): void {
    for (const p of this.city.pools) this.pool(p);
  }

  private pool(p: Pool): void {
    const m = new MeshBuilder();
    const w = new MeshBuilder();
    const hw = p.w / 2;
    const hd = p.d / 2;
    const cope = hex(0xeeeae0);
    const t = 0.45;
    m.box(-hw - t, 0, -hd - t, hw + t, 0.16, -hd, { color: cope });
    m.box(-hw - t, 0, hd, hw + t, 0.16, hd + t, { color: cope });
    m.box(-hw - t, 0, -hd, -hw, 0.16, hd, { color: cope });
    m.box(hw, 0, -hd, hw + t, 0.16, hd, { color: cope });
    w.floor(-hw, -hd, hw, hd, 0.1, [0, 0, 1, 1], hex(0x58c8e0));
    w.floor(-hw + 0.3, -hd + 0.3, -hw + 0.6, hd - 0.3, 0.102, [0, 0, 1, 1], hex(0x7ad8ea));
    m.sinkBase();
    const M = new THREE.Matrix4().makeRotationY(p.rot).setPosition(p.x, 0, p.z);
    this.L.solid.merge(m, M);
    this.L.pool.merge(w, M);
  }
}

// ------------------------------------------------------------------ fences
/** Appends a fence to `solid` (opaque parts) and `chain` (see-through mesh). */
export function buildFence(f: Fence, solid: MeshBuilder, chain: MeshBuilder, skip?: (seg: number) => boolean): void {
  const pts = f.closed ? [...f.pts, f.pts[0]] : f.pts;
  const col = f.color !== undefined ? hex(f.color) : null;
  for (let i = 0; i < pts.length - 1; i++) {
    if (skip?.(i)) continue;
    const a = pts[i];
    const b = pts[i + 1];
    const len = dist(a, b);
    if (len < 0.05) continue;
    const rot = Math.atan2(-(b.z - a.z), b.x - a.x);
    const cx = (a.x + b.x) / 2;
    const cz = (a.z + b.z) / 2;
    const seg = new MeshBuilder();
    const ch = new MeshBuilder();
    const L = len / 2;
    const posts = (every: number, w: number, h: number, c: RGB) => {
      const n = Math.max(1, Math.round(len / every));
      for (let k = 0; k <= n; k++) {
        const x = -L + (k * len) / n;
        seg.box(x - w / 2, 0, -w / 2, x + w / 2, h, w / 2, { color: c });
      }
    };
    switch (f.kind) {
      case 'picket': {
        const c = col ?? hex(0xf4f1ea);
        const h = f.h ?? 1.0;
        posts(2.4, 0.12, h + 0.08, c);
        seg.box(-L, 0.1, -0.03, L, h - 0.1, 0.03, { color: hex(0xe6e2d8) });
        seg.box(-L, h - 0.3, -0.05, L, h - 0.2, 0.05, { color: c });
        break;
      }
      case 'wood': {
        const c = col ?? hex(0x9b7653);
        const h = f.h ?? 1.8;
        posts(2.4, 0.14, h + 0.05, hex(0x7a5a3e));
        seg.box(-L, 0.05, -0.04, L, h, 0.04, { color: c });
        break;
      }
      case 'chain': {
        const h = f.h ?? 2.2;
        posts(3, 0.08, h, hex(0x8a929c));
        seg.box(-L, h - 0.06, -0.04, L, h, 0.04, { color: hex(0x8a929c) });
        ch.quad({ x: -L, y: 0, z: 0 }, { x: L, y: 0, z: 0 }, { x: L, y: h - 0.06, z: 0 }, { x: -L, y: h - 0.06, z: 0 }, { x: 0, y: 0, z: 1 }, [0, 0, len / 2, 0, len / 2, h / 2, 0, h / 2], hex(0xb8c0c8));
        break;
      }
      case 'wall': {
        const c = col ?? hex(0xe6dfd0);
        const h = f.h ?? 1.6;
        seg.box(-L, 0, -0.15, L, h, 0.15, { color: c, bottom: false });
        seg.box(-L - 0.05, h, -0.2, L + 0.05, h + 0.1, 0.2, { color: [c[0] * 0.85, c[1] * 0.85, c[2] * 0.85] });
        break;
      }
      case 'hedge': {
        const h = f.h ?? 1.3;
        seg.box(-L, 0, -0.45, L, h, 0.45, { color: hex(0x3f8a42), topColor: hex(0x5aa84f) });
        break;
      }
      case 'rail': {
        posts(2, 0.12, 0.8, hex(0x8a929c));
        seg.box(-L, 0.5, -0.08, L, 0.75, 0.08, { color: hex(0xc8ccd0) });
        break;
      }
      case 'farm': {
        const h = f.h ?? 1.3;
        posts(3, 0.16, h, hex(0x7a5a3e));
        for (const y of [0.45, 0.85, 1.2]) if (y < h) seg.box(-L, y - 0.06, -0.05, L, y + 0.06, 0.05, { color: hex(0xa88560) });
        break;
      }
      case 'stone': {
        const h = f.h ?? 0.75;
        seg.box(-L, 0, -0.3, L, h, 0.3, { color: col ?? hex(0x9a9284), topColor: hex(0xaaa294) });
        break;
      }
    }
    seg.sinkBase();
    const M = new THREE.Matrix4().makeRotationY(rot).setPosition(cx, 0, cz);
    solid.merge(seg, M);
    if (!ch.empty) chain.merge(ch, M);
  }
}

/** Catenary wires between consecutive power poles (pixel-thin lines). */
export function buildWires(lines: P2[][]): THREE.BufferGeometry {
  const pos: number[] = [];
  const top = 8.1;
  for (const ln of lines)
    for (let i = 0; i < ln.length - 1; i++) {
      const a = ln[i];
      const b = ln[i + 1];
      const len = dist(a, b);
      if (len > 80) continue;
      const tx = (b.x - a.x) / len;
      const tz = (b.z - a.z) / len;
      for (const off of [-1, 1, 0]) {
        const nx = -tz * off;
        const nz = tx * off;
        const y0 = off === 0 ? 7.0 : top;
        const steps = 6;
        for (let k = 0; k < steps; k++) {
          const t0 = k / steps;
          const t1 = (k + 1) / steps;
          const sag = (t: number) => 4 * t * (1 - t) * Math.min(1.2, len * 0.025);
          pos.push(a.x + (b.x - a.x) * t0 + nx, y0 - sag(t0), a.z + (b.z - a.z) * t0 + nz);
          pos.push(a.x + (b.x - a.x) * t1 + nx, y0 - sag(t1), a.z + (b.z - a.z) * t1 + nz);
        }
      }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeBoundingSphere();
  return g;
}

export type { RoadSeg };

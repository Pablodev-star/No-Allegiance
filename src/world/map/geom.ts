/** Small 2D geometry toolkit (XZ plane) shared by the map generator, collision and renderers. */

export interface P2 {
  x: number;
  z: number;
}

export const p2 = (x: number, z: number): P2 => ({ x, z });
export const dist = (a: P2, b: P2): number => Math.hypot(b.x - a.x, b.z - a.z);

/** Catmull-Rom smoothing; `step` is the target spacing between output points (metres). */
export function smoothPath(pts: P2[], step = 6, closed = false): P2[] {
  if (pts.length < 3) return resample(pts, step);
  const n = pts.length;
  const get = (i: number): P2 => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  const out: P2[] = [];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = get(i - 1);
    const p1 = get(i);
    const p2_ = get(i + 1);
    const p3 = get(i + 2);
    const len = dist(p1, p2_);
    const k = Math.max(1, Math.ceil(len / step));
    for (let s = 0; s < k; s++) {
      const t = s / k;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0.x, p1.x, p2_.x, p3.x), z: f(p0.z, p1.z, p2_.z, p3.z) });
    }
  }
  if (!closed) out.push({ ...pts[n - 1] });
  return out;
}

/** Evenly re-spaced copy of a polyline (keeps both ends). */
export function resample(pts: P2[], step: number): P2[] {
  if (pts.length < 2) return pts.map((p) => ({ ...p }));
  const out: P2[] = [{ ...pts[0] }];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = dist(a, b);
    const k = Math.max(1, Math.round(len / step));
    for (let s = 1; s <= k; s++) out.push({ x: a.x + ((b.x - a.x) * s) / k, z: a.z + ((b.z - a.z) * s) / k });
  }
  return out;
}

export function pathLength(pts: P2[]): number {
  let l = 0;
  for (let i = 0; i < pts.length - 1; i++) l += dist(pts[i], pts[i + 1]);
  return l;
}

/** Point and unit tangent at arc length `d` along an open polyline. */
export function sampleAt(pts: P2[], d: number): { x: number; z: number; tx: number; tz: number } {
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = dist(a, b);
    if (d <= len || i === pts.length - 2) {
      const t = len > 0 ? Math.min(1, Math.max(0, d / len)) : 0;
      const tx = len > 0 ? (b.x - a.x) / len : 1;
      const tz = len > 0 ? (b.z - a.z) / len : 0;
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, tx, tz };
    }
    d -= len;
  }
  return { x: pts[0].x, z: pts[0].z, tx: 1, tz: 0 };
}

/** Per-vertex unit normals (left of travel direction = (-tz, tx) rotated: we use (tz, -tx) as "right"). */
export function vertexFrames(pts: P2[], closed = false): { tx: number; tz: number; nx: number; nz: number }[] {
  const n = pts.length;
  const out: { tx: number; tz: number; nx: number; nz: number }[] = [];
  for (let i = 0; i < n; i++) {
    const prev = closed ? pts[(i - 1 + n) % n] : pts[Math.max(0, i - 1)];
    const next = closed ? pts[(i + 1) % n] : pts[Math.min(n - 1, i + 1)];
    let tx = next.x - prev.x;
    let tz = next.z - prev.z;
    const l = Math.hypot(tx, tz) || 1;
    tx /= l;
    tz /= l;
    // Right-hand normal when looking along +t from above with x east / z south.
    out.push({ tx, tz, nx: -tz, nz: tx });
  }
  return out;
}

export function offsetPath(pts: P2[], off: number, closed = false): P2[] {
  const fr = vertexFrames(pts, closed);
  return pts.map((p, i) => ({ x: p.x + fr[i].nx * off, z: p.z + fr[i].nz * off }));
}

export function distToSegment(px: number, pz: number, a: P2, b: P2): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((px - a.x) * dx + (pz - a.z) * dz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (a.x + dx * t), pz - (a.z + dz * t));
}

export function pointInPolygon(x: number, z: number, poly: P2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

export function polygonArea(poly: P2[]): number {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += (poly[j].x + poly[i].x) * (poly[j].z - poly[i].z);
  return a / 2;
}

export interface BBox {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export function bbox(pts: P2[]): BBox {
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x);
    z0 = Math.min(z0, p.z);
    x1 = Math.max(x1, p.x);
    z1 = Math.max(z1, p.z);
  }
  return { x0, z0, x1, z1 };
}

/** Oriented rectangle: centre, half extents along its local x/z, and yaw (rotation about +y). */
export interface OBB {
  x: number;
  z: number;
  hw: number;
  hd: number;
  rot: number;
}

/** Corners of an OBB in world space. Local +x maps to (cos r, -sin r), local +z to (sin r, cos r) (three.js Y rotation). */
export function obbCorners(o: OBB): P2[] {
  const c = Math.cos(o.rot);
  const s = Math.sin(o.rot);
  const ax = { x: c, z: -s };
  const az = { x: s, z: c };
  const out: P2[] = [];
  for (const [u, v] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ])
    out.push({ x: o.x + ax.x * u * o.hw + az.x * v * o.hd, z: o.z + ax.z * u * o.hw + az.z * v * o.hd });
  return out;
}

/** World point -> OBB local coordinates. */
export function toLocal(o: OBB, x: number, z: number): { u: number; v: number } {
  const c = Math.cos(o.rot);
  const s = Math.sin(o.rot);
  const dx = x - o.x;
  const dz = z - o.z;
  return { u: dx * c - dz * s, v: dx * s + dz * c };
}

/** Local OBB coordinates -> world point. */
export function toWorld(o: { x: number; z: number; rot: number }, u: number, v: number): P2 {
  const c = Math.cos(o.rot);
  const s = Math.sin(o.rot);
  return { x: o.x + u * c + v * s, z: o.z - u * s + v * c };
}

export function obbContains(o: OBB, x: number, z: number, pad = 0): boolean {
  const l = toLocal(o, x, z);
  return Math.abs(l.u) <= o.hw + pad && Math.abs(l.v) <= o.hd + pad;
}

/** Separating-axis overlap test between two OBBs (with optional padding). */
export function obbOverlap(a: OBB, b: OBB, pad = 0): boolean {
  const ca = obbCorners({ ...a, hw: a.hw + pad, hd: a.hd + pad });
  const cb = obbCorners(b);
  const axes = [a.rot, b.rot].flatMap((r) => [
    { x: Math.cos(r), z: -Math.sin(r) },
    { x: Math.sin(r), z: Math.cos(r) },
  ]);
  for (const ax of axes) {
    let amin = Infinity;
    let amax = -Infinity;
    let bmin = Infinity;
    let bmax = -Infinity;
    for (const p of ca) {
      const d = p.x * ax.x + p.z * ax.z;
      amin = Math.min(amin, d);
      amax = Math.max(amax, d);
    }
    for (const p of cb) {
      const d = p.x * ax.x + p.z * ax.z;
      bmin = Math.min(bmin, d);
      bmax = Math.max(bmax, d);
    }
    if (amax < bmin || bmax < amin) return false;
  }
  return true;
}

/** Yaw that makes a structure's local +z (its front) face along world direction (dx, dz). */
export const yawFacing = (dx: number, dz: number): number => Math.atan2(dx, dz);

/** Uniform spatial hash for anything with a bounding box. */
export class SpatialGrid<T> {
  private cells = new Map<number, T[]>();
  constructor(
    private cell: number,
    private half: number,
  ) {}
  private key(i: number, j: number): number {
    return j * 4096 + i;
  }
  private idx(v: number): number {
    return Math.floor((v + this.half) / this.cell);
  }
  insert(item: T, b: BBox): void {
    for (let j = this.idx(b.z0); j <= this.idx(b.z1); j++)
      for (let i = this.idx(b.x0); i <= this.idx(b.x1); i++) {
        const k = this.key(i, j);
        let list = this.cells.get(k);
        if (!list) this.cells.set(k, (list = []));
        list.push(item);
      }
  }
  query(b: BBox, out: Set<T> = new Set()): Set<T> {
    for (let j = this.idx(b.z0); j <= this.idx(b.z1); j++)
      for (let i = this.idx(b.x0); i <= this.idx(b.x1); i++) {
        const list = this.cells.get(this.key(i, j));
        if (list) for (const it of list) out.add(it);
      }
    return out;
  }
}

export const obbBox = (o: OBB): BBox => bbox(obbCorners(o));

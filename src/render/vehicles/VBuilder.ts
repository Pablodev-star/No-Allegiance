import * as THREE from 'three';

export type RGB = [number, number, number];
export interface V3 {
  x: number;
  y: number;
  z: number;
}

export const rgb = (h: number): RGB => {
  const c = new THREE.Color(h);
  return [c.r, c.g, c.b];
};
export const shade = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

/** Light-kind slots read by the vehicle shader (0 = not a light). */
export const LK = { none: 0, head: 1, tail: 2, brake: 3, indL: 4, indR: 5, reverse: 6, sirenR: 7, sirenB: 8, beacon: 9, cab: 10 } as const;
export const LIGHT_SLOTS = 11;

/**
 * Flat-shaded vertex-coloured mesh builder for vehicles. Besides colour it
 * records a paint key per vertex (0 fixed, 1 primary, 2 secondary paint) and a
 * light slot, so one geometry can be repainted and lit per vehicle.
 */
export class VBuilder {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  pk: number[] = [];
  lk: number[] = [];
  idx: number[] = [];

  get count(): number {
    return this.pos.length / 3;
  }

  private vert(p: V3, n: V3, c: RGB, pk: number, lk: number): number {
    const i = this.pos.length / 3;
    this.pos.push(p.x, p.y, p.z);
    this.nor.push(n.x, n.y, n.z);
    this.col.push(c[0], c[1], c[2]);
    this.pk.push(pk);
    this.lk.push(lk);
    return i;
  }

  /** Polygon (convex, ordered) with a flat normal. `ref` is a point inside the solid: faces turn away from it. */
  poly(pts: V3[], color: RGB | RGB[], pk = 0, lk = 0, ref?: V3): void {
    if (pts.length < 3) return;
    const n = new THREE.Vector3();
    // Newell's method: robust for slightly non-planar quads.
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      n.x += (a.y - b.y) * (a.z + b.z);
      n.y += (a.z - b.z) * (a.x + b.x);
      n.z += (a.x - b.x) * (a.y + b.y);
    }
    if (n.lengthSq() < 1e-12) return;
    n.normalize();
    let order = pts;
    let cols = Array.isArray(color[0]) ? (color as RGB[]) : null;
    if (ref) {
      let cx = 0;
      let cy = 0;
      let cz = 0;
      for (const p of pts) {
        cx += p.x;
        cy += p.y;
        cz += p.z;
      }
      cx /= pts.length;
      cy /= pts.length;
      cz /= pts.length;
      if ((cx - ref.x) * n.x + (cy - ref.y) * n.y + (cz - ref.z) * n.z < 0) {
        order = [...pts].reverse();
        if (cols) cols = [...cols].reverse();
        n.negate();
      }
    }
    const base = this.count;
    order.forEach((p, i) => this.vert(p, n, cols ? cols[i] : (color as RGB), pk, lk));
    for (let i = 1; i < order.length - 1; i++) this.idx.push(base, base + i, base + i + 1);
  }

  quad(a: V3, b: V3, c: V3, d: V3, color: RGB | RGB[], pk = 0, lk = 0, ref?: V3): void {
    this.poly([a, b, c, d], color, pk, lk, ref);
  }

  /** Axis-aligned box. Faces listed in `skip` are left open. */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: RGB, pk = 0, lk = 0, skip = ''): void {
    const ref = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2 };
    const P = (x: number, y: number, z: number) => ({ x, y, z });
    if (!skip.includes('t')) this.quad(P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1), color, pk, lk, ref);
    if (!skip.includes('b')) this.quad(P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1), shade(color, 0.6), pk, lk, ref);
    if (!skip.includes('f')) this.quad(P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1), color, pk, lk, ref);
    if (!skip.includes('k')) this.quad(P(x0, y0, z0), P(x1, y0, z0), P(x1, y1, z0), P(x0, y1, z0), color, pk, lk, ref);
    if (!skip.includes('l')) this.quad(P(x1, y0, z0), P(x1, y0, z1), P(x1, y1, z1), P(x1, y1, z0), color, pk, lk, ref);
    if (!skip.includes('r')) this.quad(P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0), color, pk, lk, ref);
  }

  /** Box mirrored on both sides of x = 0. */
  boxM(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: RGB, pk = 0, lk = 0): void {
    this.box(x0, y0, z0, x1, y1, z1, color, pk, lk);
    this.box(-x1, y0, z0, -x0, y1, z1, color, pk, lk);
  }

  /** Cylinder along an axis through (cx,cy,cz). */
  cyl(axis: 'x' | 'y' | 'z', cx: number, cy: number, cz: number, r: number, len: number, segs: number, color: RGB, caps = true, capColor?: RGB, pk = 0, lk = 0): void {
    const at = (a: number, t: number): V3 => {
      const u = Math.cos(a) * r;
      const v = Math.sin(a) * r;
      if (axis === 'x') return { x: cx + t, y: cy + u, z: cz + v };
      if (axis === 'y') return { x: cx + u, y: cy + t, z: cz + v };
      return { x: cx + u, y: cy + v, z: cz + t };
    };
    const ref = { x: cx, y: cy, z: cz };
    const h = len / 2;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2;
      const a1 = ((i + 1) / segs) * Math.PI * 2;
      this.quad(at(a0, -h), at(a1, -h), at(a1, h), at(a0, h), color, pk, lk, ref);
    }
    if (caps) {
      for (const t of [-h, h]) {
        const ring: V3[] = [];
        for (let i = 0; i < segs; i++) ring.push(at((i / segs) * Math.PI * 2, t));
        this.poly(ring, capColor ?? color, pk, lk, ref);
      }
    }
  }

  merge(o: VBuilder, m?: THREE.Matrix4): void {
    const base = this.count;
    if (!m) {
      this.pos.push(...o.pos);
      this.nor.push(...o.nor);
    } else {
      const v = new THREE.Vector3();
      const n = new THREE.Vector3();
      const nm = new THREE.Matrix3().getNormalMatrix(m);
      for (let i = 0; i < o.pos.length; i += 3) {
        v.set(o.pos[i], o.pos[i + 1], o.pos[i + 2]).applyMatrix4(m);
        n.set(o.nor[i], o.nor[i + 1], o.nor[i + 2]).applyMatrix3(nm).normalize();
        this.pos.push(v.x, v.y, v.z);
        this.nor.push(n.x, n.y, n.z);
      }
    }
    this.col.push(...o.col);
    this.pk.push(...o.pk);
    this.lk.push(...o.lk);
    for (const i of o.idx) this.idx.push(base + i);
  }

  translate(dx: number, dy: number, dz: number): void {
    for (let i = 0; i < this.pos.length; i += 3) {
      this.pos[i] += dx;
      this.pos[i + 1] += dy;
      this.pos[i + 2] += dz;
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('pk', new THREE.Float32BufferAttribute(this.pk, 1));
    g.setAttribute('lk', new THREE.Float32BufferAttribute(this.lk, 1));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

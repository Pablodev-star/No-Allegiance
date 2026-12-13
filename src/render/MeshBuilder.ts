import * as THREE from 'three';

export type RGB = [number, number, number];

/**
 * Accumulates quads/boxes into a single BufferGeometry so the whole city is a
 * handful of draw calls. UVs are generated in world units so textures stay
 * at a constant texel density (crucial for consistent pixel art).
 */
export class MeshBuilder {
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];
  private col: number[] = [];
  private idx: number[] = [];

  get empty(): boolean {
    return this.pos.length === 0;
  }

  /** Quad from four corners (counter-clockwise when seen from the front). */
  quad(a: THREE.Vector3Like, b: THREE.Vector3Like, c: THREE.Vector3Like, d: THREE.Vector3Like, n: THREE.Vector3Like, uvs: number[], color: RGB = [1, 1, 1]): void {
    const base = this.pos.length / 3;
    for (const p of [a, b, c, d]) {
      this.pos.push(p.x, p.y, p.z);
      this.nor.push(n.x, n.y, n.z);
      this.col.push(color[0], color[1], color[2]);
    }
    this.uv.push(...uvs);
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** Horizontal quad facing up. */
  floor(x0: number, z0: number, x1: number, z1: number, y: number, uv: [number, number, number, number] = [0, 0, 1, 1], color: RGB = [1, 1, 1]): void {
    const [u0, v0, u1, v1] = uv;
    this.quad({ x: x0, y, z: z1 }, { x: x1, y, z: z1 }, { x: x1, y, z: z0 }, { x: x0, y, z: z0 }, { x: 0, y: 1, z: 0 }, [u0, v0, u1, v0, u1, v1, u0, v1], color);
  }

  /**
   * Axis-aligned box. `uvMode`:
   *  - 'facade': walls use (along-wall / cellW, height / floorH) for window grids
   *  - 'world': every face uses planar world coordinates scaled by `uvScale`
   *  - 'none': zero UVs (vertex-coloured props)
   */
  box(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    opts: {
      color?: RGB;
      topColor?: RGB;
      uvMode?: 'facade' | 'world' | 'none';
      uvScale?: [number, number];
      uvOffset?: [number, number];
      top?: boolean;
      bottom?: boolean;
      sides?: boolean;
    } = {},
  ): void {
    const color = opts.color ?? [1, 1, 1];
    const topColor = opts.topColor ?? color;
    const mode = opts.uvMode ?? 'none';
    const [su, sv] = opts.uvScale ?? [1, 1];
    const [ou, ov] = opts.uvOffset ?? [0, 0];
    const wallUV = (a0: number, a1: number): number[] =>
      mode === 'none' ? [0, 0, 0, 0, 0, 0, 0, 0] : [a0 * su + ou, y0 * sv + ov, a1 * su + ou, y0 * sv + ov, a1 * su + ou, y1 * sv + ov, a0 * su + ou, y1 * sv + ov];
    if (opts.sides !== false) {
      // +z (south)
      this.quad({ x: x0, y: y0, z: z1 }, { x: x1, y: y0, z: z1 }, { x: x1, y: y1, z: z1 }, { x: x0, y: y1, z: z1 }, { x: 0, y: 0, z: 1 }, wallUV(x0, x1), color);
      // -z (north)
      this.quad({ x: x1, y: y0, z: z0 }, { x: x0, y: y0, z: z0 }, { x: x0, y: y1, z: z0 }, { x: x1, y: y1, z: z0 }, { x: 0, y: 0, z: -1 }, wallUV(-x1, -x0), color);
      // +x (east)
      this.quad({ x: x1, y: y0, z: z1 }, { x: x1, y: y0, z: z0 }, { x: x1, y: y1, z: z0 }, { x: x1, y: y1, z: z1 }, { x: 1, y: 0, z: 0 }, wallUV(-z1, -z0), color);
      // -x (west)
      this.quad({ x: x0, y: y0, z: z0 }, { x: x0, y: y0, z: z1 }, { x: x0, y: y1, z: z1 }, { x: x0, y: y1, z: z0 }, { x: -1, y: 0, z: 0 }, wallUV(z0, z1), color);
    }
    if (opts.top !== false) {
      const uv = mode === 'none' ? [0, 0, 1, 1] : [x0 * su, -z1 * su, x1 * su, -z0 * su];
      this.floor(x0, z0, x1, z1, y1, uv as [number, number, number, number], topColor);
    }
    if (opts.bottom) {
      this.quad({ x: x0, y: y0, z: z0 }, { x: x1, y: y0, z: z0 }, { x: x1, y: y0, z: z1 }, { x: x0, y: y0, z: z1 }, { x: 0, y: -1, z: 0 }, [0, 0, 0, 0, 0, 0, 0, 0], color);
    }
  }

  /** Box rotated about Y around its own centre (for props that must not be axis-aligned). */
  rotatedBox(cx: number, cy: number, cz: number, w: number, h: number, d: number, rotY: number, color: RGB): void {
    const tmp = new MeshBuilder();
    tmp.box(-w / 2, -h / 2, -d / 2, w / 2, h / 2, d / 2, { color, bottom: true });
    const m = new THREE.Matrix4().makeRotationY(rotY).setPosition(cx, cy, cz);
    this.merge(tmp, m);
  }

  /** Appends another builder transformed by `m`. */
  merge(other: MeshBuilder, m: THREE.Matrix4): void {
    const base = this.pos.length / 3;
    const v = new THREE.Vector3();
    const n = new THREE.Vector3();
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    for (let i = 0; i < other.pos.length; i += 3) {
      v.set(other.pos[i], other.pos[i + 1], other.pos[i + 2]).applyMatrix4(m);
      n.set(other.nor[i], other.nor[i + 1], other.nor[i + 2]).applyMatrix3(nm).normalize();
      this.pos.push(v.x, v.y, v.z);
      this.nor.push(n.x, n.y, n.z);
    }
    this.col.push(...other.col);
    this.uv.push(...other.uv);
    for (const i of other.idx) this.idx.push(base + i);
  }

  /** Low-poly prism (n sides) around Y, used for trunks, lighthouse, chimneys. */
  prism(cx: number, cz: number, y0: number, y1: number, r0: number, r1: number, sides: number, color: RGB | ((i: number, y: 'bottom' | 'top') => RGB), cap = true): void {
    const colAt = (i: number, w: 'bottom' | 'top') => (typeof color === 'function' ? color(i, w) : color);
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      const am = (a0 + a1) / 2;
      const n = { x: Math.cos(am), y: 0, z: Math.sin(am) };
      this.quad(
        { x: cx + Math.cos(a1) * r0, y: y0, z: cz + Math.sin(a1) * r0 },
        { x: cx + Math.cos(a0) * r0, y: y0, z: cz + Math.sin(a0) * r0 },
        { x: cx + Math.cos(a0) * r1, y: y1, z: cz + Math.sin(a0) * r1 },
        { x: cx + Math.cos(a1) * r1, y: y1, z: cz + Math.sin(a1) * r1 },
        n,
        [0, 0, 0, 0, 0, 0, 0, 0],
        colAt(i, 'bottom'),
      );
      if (cap && r1 > 0) {
        const base = this.pos.length / 3;
        const c = colAt(i, 'top');
        for (const p of [
          [cx, y1, cz],
          [cx + Math.cos(a1) * r1, y1, cz + Math.sin(a1) * r1],
          [cx + Math.cos(a0) * r1, y1, cz + Math.sin(a0) * r1],
        ]) {
          this.pos.push(p[0], p[1], p[2]);
          this.nor.push(0, 1, 0);
          this.col.push(c[0], c[1], c[2]);
          this.uv.push(0, 0);
        }
        this.idx.push(base, base + 1, base + 2);
      }
    }
  }

  /** Moves every vertex sitting at height `at` down to `to` (bases reach below the layered ground). */
  sinkBase(at = 0, to = -0.25): void {
    for (let i = 1; i < this.pos.length; i += 3) if (Math.abs(this.pos[i] - at) < 1e-6) this.pos[i] = to;
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

export const hex = (h: number): RGB => {
  const c = new THREE.Color(h);
  return [c.r, c.g, c.b];
};

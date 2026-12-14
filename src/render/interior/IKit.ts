import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Height the shell is cut down to while you're inside. */
export const ROOM_CUT_Y = 1.15;

/** A solid piece of furniture or a wall, in the building's local frame. */
export interface LocalBox {
  x: number;
  z: number;
  hw: number;
  hd: number;
  h: number;
  /** Blocks line of sight like a wall. */
  wall?: boolean;
  /** Rotation about y (local), for angled furniture. */
  rot?: number;
}

/** Vertex-coloured box soup merged into one geometry. */
export class Boxes {
  private geos: THREE.BufferGeometry[] = [];
  private col = new THREE.Color();

  private paint(g: THREE.BufferGeometry, color: number): void {
    this.col.setHex(color);
    const n = g.getAttribute('position').count;
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      c[i * 3] = this.col.r;
      c[i * 3 + 1] = this.col.g;
      c[i * 3 + 2] = this.col.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    if (g.index) {
      const ng = g.toNonIndexed();
      g.dispose();
      this.geos.push(ng);
    } else this.geos.push(g);
  }

  /** Box centred on (x, z), standing on y0. */
  box(x: number, y0: number, z: number, w: number, h: number, d: number, color: number, rotY = 0): void {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(0, h / 2, 0);
    if (rotY) g.rotateY(rotY);
    g.translate(x, y0, z);
    this.paint(g, color);
  }

  /** Upright cylinder (or cone with r0 ≠ r1) standing on y0. */
  cyl(x: number, y0: number, z: number, r0: number, r1: number, h: number, color: number, seg = 8): void {
    const g = new THREE.CylinderGeometry(r1, r0, h, seg);
    g.translate(x, y0 + h / 2, z);
    this.paint(g, color);
  }

  /** Cylinder lying along x (or z with `alongZ`). */
  rod(x: number, y: number, z: number, r: number, len: number, color: number, alongZ = false, seg = 6): void {
    const g = new THREE.CylinderGeometry(r, r, len, seg);
    g.rotateZ(Math.PI / 2);
    if (alongZ) g.rotateY(Math.PI / 2);
    g.translate(x, y, z);
    this.paint(g, color);
  }

  sphere(x: number, y: number, z: number, r: number, color: number, sy = 1): void {
    const g = new THREE.IcosahedronGeometry(r, 0);
    g.scale(1, sy, 1);
    g.translate(x, y, z);
    this.paint(g, color);
  }

  get empty(): boolean {
    return this.geos.length === 0;
  }

  build(): THREE.BufferGeometry {
    const g = this.geos.length ? mergeGeometries(this.geos, false)! : new THREE.BufferGeometry();
    for (const x of this.geos) x.dispose();
    this.geos = [];
    return g;
  }
}

export function plaque(text: string, bg: string, fg: string, w = 64, hgt = 24, font = 13): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = hgt;
  const g = c.getContext('2d')!;
  g.fillStyle = '#1a1a20';
  g.fillRect(0, 0, w, hgt);
  g.fillStyle = bg;
  g.fillRect(2, 2, w - 4, hgt - 4);
  g.fillStyle = fg;
  g.font = `bold ${font}px monospace`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, hgt / 2 + 1, w - 6);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface WallDef {
  x: number;
  z: number;
  w: number;
  d: number;
  /** Outward normal (outer walls). Partitions use 0, 0 and stay low. */
  nx: number;
  nz: number;
  /** Raised base (lintels over doors). */
  y0?: number;
  color: number;
  /** Partitions: fixed height. */
  h?: number;
  /** Floor height the wall stands on (raised floors). */
  base?: number;
}

export interface Wall {
  mesh: THREE.Mesh;
  nx: number;
  nz: number;
  low: number;
  high: number;
}

/**
 * Outer walls are their own meshes: the ones the camera looks towards rise to
 * full height (hiding what's next door), the near ones stay low so you can see
 * in. Partitions between rooms are merged and stay at `partH`.
 */
export function buildWalls(defs: WallDef[], mat: THREE.Material, fullH: number, group: THREE.Group, partH = ROOM_CUT_Y): { walls: Wall[]; geos: THREE.BufferGeometry[] } {
  const walls: Wall[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const parts = new Boxes();
  for (const w of defs) {
    if (!w.nx && !w.nz) {
      parts.box(w.x, (w.base ?? 0) + (w.y0 ?? 0), w.z, w.w, w.h ?? partH, w.d, w.color);
      continue;
    }
    const wb = new Boxes();
    wb.box(0, 0, 0, w.w, 1, w.d, w.color);
    const g = wb.build();
    geos.push(g);
    const m = new THREE.Mesh(g, mat);
    m.position.set(w.x, (w.base ?? 0) + (w.y0 ?? 0), w.z);
    m.receiveShadow = true;
    group.add(m);
    const low = w.y0 ? 0 : ROOM_CUT_Y;
    const high = fullH - (w.y0 ?? 0) - 0.02;
    walls.push({ mesh: m, nx: w.nx, nz: w.nz, low, high });
    m.scale.y = low || 0.001;
    m.visible = low > 0;
  }
  if (!parts.empty) {
    const g = parts.build();
    geos.push(g);
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    m.castShadow = true;
    group.add(m);
  }
  return { walls, geos };
}

/** Raises the outer walls the view looks towards (fx/fz: view direction, local). */
export function raiseWalls(walls: Wall[], fx: number, fz: number): void {
  for (const w of walls) {
    const far = w.nx * fx + w.nz * fz > 0.2;
    const h = far ? w.high : w.low;
    w.mesh.visible = h > 0.01;
    w.mesh.scale.y = Math.max(0.001, h);
  }
}

/** Splits a wall line into pieces around door gaps (centres along the line, widths). */
export function gapped(a: number, b: number, gaps: { c: number; w: number }[]): [number, number][] {
  const out: [number, number][] = [];
  let s = a;
  for (const g of [...gaps].sort((p, q) => p.c - q.c)) {
    const g0 = Math.max(a, g.c - g.w / 2);
    const g1 = Math.min(b, g.c + g.w / 2);
    if (g0 - s > 0.05) out.push([s, g0]);
    s = Math.max(s, g1);
  }
  if (b - s > 0.05) out.push([s, b]);
  return out;
}

import * as THREE from 'three';
import { MeshBuilder, type RGB } from '../MeshBuilder';

/** Material slots every structure can draw into. */
export type MatKey = 'stucco' | 'siding' | 'brick' | 'metal' | 'wood' | 'stone' | 'shingle' | 'flatroof' | 'glass' | 'lit' | 'plain' | 'sign' | 'neon';

export type Face = 'front' | 'back' | 'left' | 'right';

export interface BoxRef {
  cx: number;
  cz: number;
  hw: number;
  hd: number;
}

const FACES: Record<Face, { n: [number, number]; r: [number, number] }> = {
  front: { n: [0, 1], r: [1, 0] },
  back: { n: [0, -1], r: [-1, 0] },
  right: { n: [1, 0], r: [0, -1] },
  left: { n: [-1, 0], r: [0, 1] },
};

export const faceLength = (f: Face, b: BoxRef): number => (f === 'front' || f === 'back' ? b.hw * 2 : b.hd * 2);

const UV = 1 / 8; // 4 texels per metre on 32 px textures

/**
 * A bag of MeshBuilders keyed by material, with helpers for walls, wall
 * features and roofs. Structures are built in local space (front = +z) and
 * then merged into chunk kits with their world transform.
 */
export class Kit {
  private b = new Map<MatKey, MeshBuilder>();

  g(k: MatKey): MeshBuilder {
    let m = this.b.get(k);
    if (!m) this.b.set(k, (m = new MeshBuilder()));
    return m;
  }

  entries(): IterableIterator<[MatKey, MeshBuilder]> {
    return this.b.entries();
  }

  sinkBase(at = 0, to = -0.25): void {
    for (const mb of this.b.values()) mb.sinkBase(at, to);
  }

  merge(into: Kit, m: THREE.Matrix4): void {
    for (const [k, mb] of this.b) if (!mb.empty) into.g(k).merge(mb, m);
  }

  box(k: MatKey, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: RGB, opts: { top?: boolean; bottom?: boolean; topColor?: RGB } = {}): void {
    this.g(k).box(x0, y0, z0, x1, y1, z1, { color, topColor: opts.topColor, uvMode: 'world', uvScale: [UV, UV], top: opts.top, bottom: opts.bottom });
  }

  /** Centred box helper: centre (cx,cz), half sizes, vertical span. */
  cbox(k: MatKey, cx: number, cz: number, hw: number, hd: number, y0: number, y1: number, color: RGB, opts: { top?: boolean; bottom?: boolean; topColor?: RGB } = {}): void {
    this.box(k, cx - hw, y0, cz - hd, cx + hw, y1, cz + hd, color, opts);
  }

  /** Flat rectangle lying on a wall face, `out` metres in front of it. u = centre along the face (left→right seen from outside). */
  panel(k: MatKey, face: Face, b: BoxRef, u: number, y0: number, w: number, h: number, color: RGB, out = 0.04, uvs?: number[]): void {
    const F = FACES[face];
    const ox = b.cx + F.n[0] * ((face === 'left' || face === 'right' ? b.hw : 0) + out) + F.r[0] * u;
    const oz = b.cz + F.n[1] * ((face === 'front' || face === 'back' ? b.hd : 0) + out) + F.r[1] * u;
    const rx = F.r[0] * (w / 2);
    const rz = F.r[1] * (w / 2);
    this.g(k).quad(
      { x: ox - rx, y: y0, z: oz - rz },
      { x: ox + rx, y: y0, z: oz + rz },
      { x: ox + rx, y: y0 + h, z: oz + rz },
      { x: ox - rx, y: y0 + h, z: oz - rz },
      { x: F.n[0], y: 0, z: F.n[1] },
      uvs ?? [0, 0, w * UV, 0, w * UV, h * UV, 0, h * UV],
      color,
    );
  }

  /** Box sticking out of a wall face by `depth` (sills, pilasters, awnings' frames, porches). */
  faceBox(k: MatKey, face: Face, b: BoxRef, u: number, y0: number, w: number, h: number, depth: number, color: RGB, inset = 0): void {
    const F = FACES[face];
    const px = b.cx + F.r[0] * u + F.n[0] * ((face === 'left' || face === 'right' ? b.hw : 0) - inset);
    const pz = b.cz + F.r[1] * u + F.n[1] * ((face === 'front' || face === 'back' ? b.hd : 0) - inset);
    const ax = Math.abs(F.r[0]) * (w / 2);
    const az = Math.abs(F.r[1]) * (w / 2);
    const ex = F.n[0] * (depth + inset);
    const ez = F.n[1] * (depth + inset);
    this.box(k, Math.min(px - ax, px - ax + ex), y0, Math.min(pz - az, pz - az + ez), Math.max(px + ax, px + ax + ex), y0 + h, Math.max(pz + az, pz + az + ez), color, { bottom: true });
  }

  /** Window with trim frame and sill. */
  window(face: Face, b: BoxRef, u: number, y0: number, w: number, h: number, trim: RGB, lit: boolean, glass: RGB = GLASS): void {
    this.panel('plain', face, b, u, y0 - 0.12, w + 0.24, h + 0.24, trim, 0.03);
    this.panel(lit ? 'lit' : 'glass', face, b, u, y0, w, h, glass, 0.05);
    if (w > 0.9) this.panel('plain', face, b, u, y0 + h / 2 - 0.04, w, 0.08, trim, 0.06);
    this.faceBox('plain', face, b, u, y0 - 0.18, w + 0.3, 0.1, 0.14, trim);
  }

  door(face: Face, b: BoxRef, u: number, w: number, h: number, color: RGB, trim: RGB, glassTop = false): void {
    this.panel('plain', face, b, u, 0, w + 0.3, h + 0.15, trim, 0.03);
    this.panel('plain', face, b, u, 0, w, h, color, 0.05);
    if (glassTop) this.panel('glass', face, b, u, h * 0.55, w * 0.6, h * 0.32, GLASS, 0.06);
    this.panel('plain', face, b, u + w * 0.32, h * 0.45, 0.08, 0.08, [0.85, 0.75, 0.4], 0.07);
  }

  /** Rows of windows along a face; `skip(u, floor)` leaves room for doors. */
  windowRows(face: Face, b: BoxRef, floors: number, floorH: number, opts: { w?: number; h?: number; spacing?: number; margin?: number; sill?: number; trim: RGB; litChance: number; rand: () => number; skip?: (u: number, floor: number) => boolean; base?: number }): void {
    const len = faceLength(face, b);
    const w = opts.w ?? 1.2;
    const h = opts.h ?? 1.4;
    const spacing = opts.spacing ?? 3.2;
    const margin = opts.margin ?? 1;
    const n = Math.floor((len - margin * 2 + spacing - w) / spacing);
    if (n <= 0) return;
    const start = -((n - 1) * spacing) / 2;
    for (let f = 0; f < floors; f++)
      for (let i = 0; i < n; i++) {
        const u = start + i * spacing;
        if (opts.skip?.(u, f)) continue;
        this.window(face, b, u, (opts.base ?? 0) + f * floorH + (opts.sill ?? 0.95), w, h, opts.trim, opts.rand() < opts.litChance);
      }
  }

  awning(face: Face, b: BoxRef, u: number, w: number, y: number, depth: number, color: RGB, stripe: RGB | null): void {
    const F = FACES[face];
    const baseOut = face === 'left' || face === 'right' ? b.hw : b.hd;
    const at = (uu: number, out: number, yy: number) => ({ x: b.cx + F.r[0] * uu + F.n[0] * (baseOut + out), y: yy, z: b.cz + F.r[1] * uu + F.n[1] * (baseOut + out) });
    const drop = depth * 0.5;
    const n = { x: F.n[0] * 0.45, y: 0.9, z: F.n[1] * 0.45 };
    const strips = stripe ? Math.max(2, Math.round(w / 0.8)) : 1;
    for (let i = 0; i < strips; i++) {
      const u0 = u - w / 2 + (w * i) / strips;
      const u1 = u - w / 2 + (w * (i + 1)) / strips;
      const c = stripe && i % 2 ? stripe : color;
      this.g('plain').quad(at(u0, depth, y - drop), at(u1, depth, y - drop), at(u1, 0.02, y), at(u0, 0.02, y), n, [0, 0, 0, 0, 0, 0, 0, 0], c);
      this.g('plain').quad(at(u0, depth, y - drop - 0.35), at(u1, depth, y - drop - 0.35), at(u1, depth, y - drop), at(u0, depth, y - drop), { x: F.n[0], y: 0, z: F.n[1] }, [0, 0, 0, 0, 0, 0, 0, 0], c);
    }
  }

  /** Sign board from the atlas, on a face. */
  sign(face: Face, b: BoxRef, u: number, y0: number, h: number, rect: { u0: number; v0: number; u1: number; v1: number; aspect: number }, maxW: number, out = 0.1, backing: RGB | null = [0.15, 0.14, 0.18]): number {
    let w = h * rect.aspect;
    if (w > maxW) {
      h *= maxW / w;
      w = maxW;
    }
    if (backing) this.faceBox('plain', face, b, u, y0 - 0.05, w + 0.1, h + 0.1, out, backing);
    this.panel('sign', face, b, u, y0, w, h, [1, 1, 1], out + 0.02, [rect.u0, rect.v0, rect.u1, rect.v0, rect.u1, rect.v1, rect.u0, rect.v1]);
    return w;
  }

  // ------------------------------------------------------------------ roofs

  private mapper(cx: number, cz: number, alongX: boolean) {
    const P = (x: number, y: number, z: number) => (alongX ? { x: cx + x, y, z: cz + z } : { x: cx + z, y, z: cz - x });
    const N = (x: number, y: number, z: number) => {
      const l = Math.hypot(x, y, z) || 1;
      return alongX ? { x: x / l, y: y / l, z: z / l } : { x: z / l, y: y / l, z: -x / l };
    };
    return { P, N };
  }

  /** Pitched roof with the ridge along the longer side; gable ends in `wallKey`. */
  gable(b: BoxRef, y: number, rise: number, oh: number, roof: RGB, wall: RGB, wallKey: MatKey, alongX = b.hw >= b.hd): void {
    const { P, N } = this.mapper(b.cx, b.cz, alongX);
    const A = alongX ? b.hw : b.hd;
    const B = alongX ? b.hd : b.hw;
    const ye = y - (oh * rise) / B;
    const yr = y + rise;
    const sl = Math.hypot(B + oh, rise + (oh * rise) / B) * UV;
    const L = (A + oh) * 2 * UV;
    const r = this.g('shingle');
    r.quad(P(-(A + oh), ye, B + oh), P(A + oh, ye, B + oh), P(A + oh, yr, 0), P(-(A + oh), yr, 0), N(0, B, rise), [0, 0, L, 0, L, sl, 0, sl], roof);
    r.quad(P(A + oh, ye, -(B + oh)), P(-(A + oh), ye, -(B + oh)), P(-(A + oh), yr, 0), P(A + oh, yr, 0), N(0, B, -rise), [0, 0, L, 0, L, sl, 0, sl], roof);
    const w = this.g(wallKey);
    const gu = B * 2 * UV;
    w.quad(P(A, y, B), P(A, y, -B), P(A, yr, 0), P(A, yr, 0), N(1, 0, 0), [0, y * UV, gu, y * UV, gu / 2, yr * UV, gu / 2, yr * UV], wall);
    w.quad(P(-A, y, -B), P(-A, y, B), P(-A, yr, 0), P(-A, yr, 0), N(-1, 0, 0), [0, y * UV, gu, y * UV, gu / 2, yr * UV, gu / 2, yr * UV], wall);
    // Ridge cap.
    const cap = darken(roof, 0.75);
    const c = this.g('plain');
    c.quad(P(-(A + oh), yr + 0.06, 0.25), P(A + oh, yr + 0.06, 0.25), P(A + oh, yr + 0.12, 0), P(-(A + oh), yr + 0.12, 0), N(0, 1, 1), [0, 0, 0, 0, 0, 0, 0, 0], cap);
    c.quad(P(A + oh, yr + 0.06, -0.25), P(-(A + oh), yr + 0.06, -0.25), P(-(A + oh), yr + 0.12, 0), P(A + oh, yr + 0.12, 0), N(0, 1, -1), [0, 0, 0, 0, 0, 0, 0, 0], cap);
  }

  hip(b: BoxRef, y: number, rise: number, oh: number, roof: RGB): void {
    const alongX = b.hw >= b.hd;
    const { P, N } = this.mapper(b.cx, b.cz, alongX);
    const A = alongX ? b.hw : b.hd;
    const B = alongX ? b.hd : b.hw;
    const R = A - B;
    const ye = y - (oh * rise) / B;
    const yr = y + rise;
    const sl = Math.hypot(B + oh, rise) * UV;
    const L = (A + oh) * 2 * UV;
    const r = this.g('shingle');
    r.quad(P(-(A + oh), ye, B + oh), P(A + oh, ye, B + oh), P(R, yr, 0), P(-R, yr, 0), N(0, B, rise), [0, 0, L, 0, L / 2 + R * UV, sl, L / 2 - R * UV, sl], roof);
    r.quad(P(A + oh, ye, -(B + oh)), P(-(A + oh), ye, -(B + oh)), P(-R, yr, 0), P(R, yr, 0), N(0, B, -rise), [0, 0, L, 0, L / 2 + R * UV, sl, L / 2 - R * UV, sl], roof);
    const s = (B + oh) * 2 * UV;
    r.quad(P(A + oh, ye, B + oh), P(A + oh, ye, -(B + oh)), P(R, yr, 0), P(R, yr, 0), N(rise, B, 0), [0, 0, s, 0, s / 2, sl, s / 2, sl], roof);
    r.quad(P(-(A + oh), ye, -(B + oh)), P(-(A + oh), ye, B + oh), P(-R, yr, 0), P(-R, yr, 0), N(-rise, B, 0), [0, 0, s, 0, s / 2, sl, s / 2, sl], roof);
  }

  gambrel(b: BoxRef, y: number, rise: number, oh: number, roof: RGB, wall: RGB, wallKey: MatKey): void {
    const alongX = b.hw >= b.hd;
    const { P, N } = this.mapper(b.cx, b.cz, alongX);
    const A = alongX ? b.hw : b.hd;
    const B = alongX ? b.hd : b.hw;
    const kb = B * 0.58;
    const yk = y + rise * 0.62;
    const yr = y + rise;
    const L = (A + oh) * 2 * UV;
    const r = this.g('shingle');
    for (const s of [1, -1]) {
      const a0 = s > 0 ? -(A + oh) : A + oh;
      const a1 = -a0;
      r.quad(P(a0, y - 0.3, s * (B + oh * 0.6)), P(a1, y - 0.3, s * (B + oh * 0.6)), P(a1, yk, s * kb), P(a0, yk, s * kb), N(0, B - kb, s * (yk - y) * 0.6), [0, 0, L, 0, L, 1, 0, 1], roof);
      r.quad(P(a0, yk, s * kb), P(a1, yk, s * kb), P(a1, yr, 0), P(a0, yr, 0), N(0, kb, s * (yr - yk)), [0, 0, L, 0, L, 1, 0, 1], roof);
    }
    const w = this.g(wallKey);
    for (const s of [1, -1]) {
      const a = s * A;
      const nb = (v: number) => s * v;
      w.quad(P(a, y, nb(B)), P(a, y, nb(-B)), P(a, yk, nb(-kb)), P(a, yk, nb(kb)), N(s, 0, 0), [0, 0, 1, 0, 1, 1, 0, 1], wall);
      w.quad(P(a, yk, nb(kb)), P(a, yk, nb(-kb)), P(a, yr, 0), P(a, yr, 0), N(s, 0, 0), [0, 0, 1, 0, 1, 1, 0, 1], wall);
    }
  }

  /** Single slope, high at the back. */
  shed(b: BoxRef, y: number, rise: number, oh: number, roof: RGB, wall: RGB, wallKey: MatKey): void {
    const { P, N } = this.mapper(b.cx, b.cz, true);
    const A = b.hw;
    const B = b.hd;
    const L = (A + oh) * 2 * UV;
    const sl = Math.hypot(2 * B, rise) * UV;
    this.g('shingle').quad(P(-(A + oh), y - 0.1, B + oh), P(A + oh, y - 0.1, B + oh), P(A + oh, y + rise + 0.1, -(B + oh)), P(-(A + oh), y + rise + 0.1, -(B + oh)), N(0, 2 * B, rise), [0, 0, L, 0, L, sl, 0, sl], roof);
    const w = this.g(wallKey);
    w.quad(P(A, y, B), P(A, y, -B), P(A, y + rise, -B), P(A, y + rise, -B), N(1, 0, 0), [0, 0, 1, 0, 1, 1, 1, 1], wall);
    w.quad(P(-A, y, -B), P(-A, y, B), P(-A, y + rise, -B), P(-A, y + rise, -B), N(-1, 0, 0), [0, 0, 1, 0, 1, 1, 1, 1], wall);
    this.box(wallKey, b.cx - A, y, b.cz - B - 0.001, b.cx + A, y + rise, b.cz - B + 0.2, wall, { top: false });
  }

  /** Flat roof membrane plus a parapet. */
  flat(b: BoxRef, y: number, roof: RGB, parapet: RGB | null, ph = 0.6): void {
    this.g('flatroof').floor(b.cx - b.hw, b.cz - b.hd, b.cx + b.hw, b.cz + b.hd, y, [(b.cx - b.hw) * UV, -(b.cz + b.hd) * UV, (b.cx + b.hw) * UV, -(b.cz - b.hd) * UV], roof);
    if (!parapet) return;
    const t = 0.3;
    const { cx, cz, hw, hd } = b;
    this.box('plain', cx - hw, y, cz - hd, cx + hw, y + ph, cz - hd + t, parapet);
    this.box('plain', cx - hw, y, cz + hd - t, cx + hw, y + ph, cz + hd, parapet);
    this.box('plain', cx - hw, y, cz - hd + t, cx - hw + t, y + ph, cz + hd - t, parapet);
    this.box('plain', cx + hw - t, y, cz - hd + t, cx + hw, y + ph, cz + hd - t, parapet);
  }
}

export const GLASS: RGB = [0.2, 0.28, 0.38];
export const darken = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];
export const lighten = (c: RGB, k: number): RGB => [c[0] + (1 - c[0]) * k, c[1] + (1 - c[1]) * k, c[2] + (1 - c[2]) * k];

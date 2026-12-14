import * as THREE from 'three';
import { VBuilder, rgb, shade, LK, type RGB, type V3 } from '@/render/vehicles/VBuilder';
import type { AircraftSpec, AirDoor, GearLeg } from '@/world/air/aircraft';

/**
 * Procedural low-poly aircraft. Local frame as for cars: +z is the nose, +x
 * the left wing, y up, wheels on y = 0 with the gear down. Everything that
 * moves is a separate part with its own pivot: doors, gear legs and wheels,
 * propellers and rotors, ailerons, flaps, elevators and the rudder.
 */

export interface PartGeo {
  geo: THREE.BufferGeometry;
  pivot: V3;
}
export interface DoorPart extends PartGeo {
  door: AirDoor;
}
export interface GearPart extends PartGeo {
  leg: GearLeg;
  /** Wheels, in the leg's frame (axle at the origin of each). */
  wheel: THREE.BufferGeometry;
  axles: V3[];
}
export type SurfaceKind = 'aileronL' | 'aileronR' | 'flapL' | 'flapR' | 'elevator' | 'rudder';
export interface SurfacePart extends PartGeo {
  kind: SurfaceKind;
}
export interface SpinPart extends PartGeo {
  /** Spin axis. */
  axis: 'x' | 'y' | 'z';
  /** Disc radius for the motion blur. */
  r: number;
}

export interface AirModel {
  body: THREE.BufferGeometry;
  doors: DoorPart[];
  gear: GearPart[];
  surfaces: SurfacePart[];
  /** Propellers and rotors. */
  spinners: SpinPart[];
  /** Jet exhausts (afterburner / heat haze). */
  exhausts: { x: number; y: number; z: number; r: number }[];
  /** Underslung searchlight (police helicopter). */
  spot: V3 | null;
}

const GLASS: RGB = rgb(0x1a2a3c);
const GLASS_HI: RGB = rgb(0x5a7f9e);
const METAL: RGB = rgb(0xb4bac2);
const DARK: RGB = rgb(0x2a2b31);
const TIRE: RGB = rgb(0x18181c);
const WHITE: RGB = rgb(0xf2f0ea);
const BELLY: RGB = rgb(0xc9ced4);
const INTERIOR: RGB = rgb(0x3a3b42);
const NAV_L: RGB = rgb(0xff3030);
const NAV_R: RGB = rgb(0x30ff60);
const STROBE: RGB = rgb(0xffffff);
const BEACON: RGB = rgb(0xff2a2a);

interface Station {
  z: number;
  /** Half width, half height, centre height. */
  w: number;
  h: number;
  y: number;
}

type Paint = { c: RGB; pk: number; lk?: number };

const SEGS = 12;
const E = 0.82;

function ringPoint(s: Station, a: number): V3 {
  const c = Math.cos(a);
  const n = Math.sin(a);
  return { x: s.w * Math.sign(c) * Math.abs(c) ** E, y: s.y + s.h * Math.sign(n) * Math.abs(n) ** E, z: s.z };
}

/** Lofted body through stations. `paint(zMid, angle)` colours each panel. */
function loft(bd: VBuilder, st: Station[], paint: (z: number, a: number) => Paint, caps = true): void {
  for (let i = 0; i < st.length - 1; i++) {
    const s0 = st[i];
    const s1 = st[i + 1];
    const zm = (s0.z + s1.z) / 2;
    const ref = { x: 0, y: (s0.y + s1.y) / 2, z: zm };
    for (let k = 0; k < SEGS; k++) {
      const a0 = (k / SEGS) * Math.PI * 2;
      const a1 = ((k + 1) / SEGS) * Math.PI * 2;
      const p = paint(zm, (a0 + a1) / 2);
      bd.quad(ringPoint(s0, a0), ringPoint(s1, a0), ringPoint(s1, a1), ringPoint(s0, a1), p.c, p.pk, p.lk ?? 0, ref);
    }
  }
  if (!caps) return;
  for (const s of [st[0], st[st.length - 1]]) {
    if (s.w < 0.02 && s.h < 0.02) continue;
    const ring: V3[] = [];
    for (let k = 0; k < SEGS; k++) ring.push(ringPoint(s, (k / SEGS) * Math.PI * 2));
    const p = paint(s.z, -Math.PI / 2);
    bd.poly(ring, p.c, p.pk, 0, { x: 0, y: s.y, z: s.z === st[0].z ? s.z + 1 : s.z - 1 });
  }
}

/** Interpolated station at z. */
function stationAt(stations: Station[], z: number): Station {
  const st = [...stations].sort((a, b) => a.z - b.z);
  if (z <= st[0].z) return st[0];
  for (let i = 0; i < st.length - 1; i++) {
    const a = st[i];
    const b = st[i + 1];
    if (z <= b.z) {
      const t = (z - a.z) / Math.max(1e-6, b.z - a.z);
      return { z, w: a.w + (b.w - a.w) * t, h: a.h + (b.h - a.h) * t, y: a.y + (b.y - a.y) * t };
    }
  }
  return st[st.length - 1];
}

/** Half width of the hull at (z, y). */
function hullX(st: Station[], z: number, y: number): number {
  const s = stationAt(st, z);
  const v = Math.min(1, Math.abs((y - s.y) / Math.max(0.01, s.h)));
  return s.w * Math.pow(Math.max(0, 1 - v ** (2 / E)), E / 2);
}

/** A row of cabin windows on both sides. */
function windowRow(bd: VBuilder, st: Station[], z0: number, z1: number, y: number, n: number, ww: number, wh: number, sides: (1 | -1)[] = [1, -1], skip?: (z: number) => boolean): void {
  for (let i = 0; i < n; i++) {
    const z = n === 1 ? (z0 + z1) / 2 : z0 + ((z1 - z0) * i) / (n - 1);
    if (skip?.(z)) continue;
    const x = hullX(st, z, y) + 0.012;
    for (const side of sides) {
      const xx = side * x;
      bd.box(Math.min(xx, xx + side * 0.02), y - wh / 2, z - ww / 2, Math.max(xx, xx + side * 0.02), y + wh / 2, z + ww / 2, GLASS, 0, LK.cab);
    }
  }
}

interface WingOpts {
  /** Root and tip span positions (|x|), root/tip leading edge z, chords, heights and thickness. */
  x0: number;
  x1: number;
  le0: number;
  le1: number;
  c0: number;
  c1: number;
  y0: number;
  y1: number;
  t: number;
  color: RGB;
  pk: number;
  /** Span fraction where a hinged trailing-edge surface starts / ends, and its chord share. */
  aileron?: [number, number, number];
  flap?: [number, number, number];
}

/**
 * One side of a wing (side = +1 left, -1 right) with a cambered top. Returns
 * the hinged surfaces as separate builders (already mirrored), hinge on y/z.
 */
function wing(bd: VBuilder, o: WingOpts, side: 1 | -1, out?: { ail?: VBuilder; ailPivot?: V3; flap?: VBuilder; flapPivot?: V3 }): void {
  const prof = (le: number, c: number, y: number, t: number, cut = 1) => {
    // Chord stations: leading edge, thickest point, trailing edge (or the hinge line).
    const f = [0, 0.3, cut];
    const top = [0, t, t * 0.15 + (1 - cut) * t * 0.5];
    const bot = [0, -t * 0.3, -t * 0.05];
    return f.map((k, i) => ({ top: { z: le - c * k, y: y + top[i] }, bot: { z: le - c * k, y: y + bot[i] } }));
  };
  const seg = (s0: number, s1: number, cut0: number, cut1: number, target: VBuilder) => {
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    const xA = lerp(o.x0, o.x1, s0) * side;
    const xB = lerp(o.x0, o.x1, s1) * side;
    const pa = prof(lerp(o.le0, o.le1, s0), lerp(o.c0, o.c1, s0), lerp(o.y0, o.y1, s0), o.t * lerp(1, 0.55, s0), cut0);
    const pb = prof(lerp(o.le0, o.le1, s1), lerp(o.c0, o.c1, s1), lerp(o.y0, o.y1, s1), o.t * lerp(1, 0.55, s1), cut1);
    const ref = { x: (xA + xB) / 2, y: (pa[1].top.y + pa[1].bot.y) / 2, z: (pa[1].top.z + pb[1].top.z) / 2 };
    for (let i = 0; i < pa.length - 1; i++) {
      target.quad({ x: xA, ...pa[i].top }, { x: xB, ...pb[i].top }, { x: xB, ...pb[i + 1].top }, { x: xA, ...pa[i + 1].top }, o.color, o.pk, 0, ref);
      target.quad({ x: xA, ...pa[i].bot }, { x: xB, ...pb[i].bot }, { x: xB, ...pb[i + 1].bot }, { x: xA, ...pa[i + 1].bot }, shade(o.color, 0.82), o.pk, 0, ref);
    }
    const L = pa.length - 1;
    // Trailing edge (or hinge line) face.
    target.quad({ x: xA, ...pa[L].top }, { x: xB, ...pb[L].top }, { x: xB, ...pb[L].bot }, { x: xA, ...pa[L].bot }, shade(o.color, 0.7), o.pk, 0, ref);
    // Caps.
    for (const [x, p] of [
      [xA, pa],
      [xB, pb],
    ] as const) {
      const pts: V3[] = [...p.map((q) => ({ x, ...q.top })), ...[...p].reverse().map((q) => ({ x, ...q.bot }))];
      target.poly(pts, shade(o.color, 0.9), o.pk, 0, { x: x - side * (x === xA ? -1 : 1), y: ref.y, z: ref.z });
    }
  };
  const cuts: { a: number; b: number; cut: number; kind: 'ail' | 'flap' }[] = [];
  if (o.flap) cuts.push({ a: o.flap[0], b: o.flap[1], cut: 1 - o.flap[2], kind: 'flap' });
  if (o.aileron) cuts.push({ a: o.aileron[0], b: o.aileron[1], cut: 1 - o.aileron[2], kind: 'ail' });
  cuts.sort((p, q) => p.a - q.a);
  let at = 0;
  for (const c of cuts) {
    if (c.a > at) seg(at, c.a, 1, 1, bd);
    seg(c.a, c.b, c.cut, c.cut, bd);
    // The hinged surface behind the hinge line.
    if (out) {
      const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
      const sb = new VBuilder();
      const mk = (s: number) => {
        const le = lerp(o.le0, o.le1, s);
        const ch = lerp(o.c0, o.c1, s);
        const y = lerp(o.y0, o.y1, s);
        const t = o.t * lerp(1, 0.55, s) * 0.35;
        return { x: lerp(o.x0, o.x1, s) * side, z0: le - ch * c.cut - 0.01, z1: le - ch, y, t };
      };
      const A = mk(c.a);
      const B = mk(c.b);
      const ref = { x: (A.x + B.x) / 2, y: A.y, z: (A.z0 + A.z1) / 2 };
      const col = shade(o.color, 0.92);
      sb.quad({ x: A.x, y: A.y + A.t, z: A.z0 }, { x: B.x, y: B.y + B.t, z: B.z0 }, { x: B.x, y: B.y + 0.01, z: B.z1 }, { x: A.x, y: A.y + 0.01, z: A.z1 }, col, o.pk, 0, ref);
      sb.quad({ x: A.x, y: A.y - A.t * 0.4, z: A.z0 }, { x: B.x, y: B.y - B.t * 0.4, z: B.z0 }, { x: B.x, y: B.y - 0.01, z: B.z1 }, { x: A.x, y: A.y - 0.01, z: A.z1 }, shade(col, 0.8), o.pk, 0, ref);
      sb.quad({ x: A.x, y: A.y + A.t, z: A.z0 }, { x: B.x, y: B.y + B.t, z: B.z0 }, { x: B.x, y: B.y - B.t * 0.4, z: B.z0 }, { x: A.x, y: A.y - A.t * 0.4, z: A.z0 }, DARK, 0, 0, ref);
      for (const P of [A, B]) sb.poly([{ x: P.x, y: P.y + P.t, z: P.z0 }, { x: P.x, y: P.y + 0.01, z: P.z1 }, { x: P.x, y: P.y - P.t * 0.4, z: P.z0 }], col, o.pk, 0, { x: ref.x + (P === A ? 1 : -1) * side, y: ref.y, z: ref.z });
      const pivot = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2, z: (A.z0 + B.z0) / 2 };
      sb.translate(-pivot.x, -pivot.y, -pivot.z);
      if (c.kind === 'ail') {
        out.ail = sb;
        out.ailPivot = pivot;
      } else {
        out.flap = sb;
        out.flapPivot = pivot;
      }
    } else seg(c.a, c.b, 1, 1, bd);
    at = c.b;
  }
  if (at < 1) seg(at, 1, 1, 1, bd);
}

/** A vertical fin on the centreline: root/tip leading edge z, chords, heights. */
function fin(bd: VBuilder, le0: number, le1: number, c0: number, c1: number, y0: number, y1: number, t: number, color: RGB, pk: number, rudder = 0.3): { geo: VBuilder; pivot: V3 } {
  const cut = 1 - rudder;
  const P = (le: number, c: number, y: number, k: number, side: number) => ({ x: side * t * (k < 0.5 ? 1 : 0.4), y, z: le - c * k });
  const ref = { x: 0, y: (y0 + y1) / 2, z: (le0 + le1) / 2 - c0 / 2 };
  for (const side of [1, -1]) {
    bd.quad(P(le0, c0, y0, 0, 0), P(le1, c1, y1, 0, 0), P(le1, c1, y1, 0.3, side), P(le0, c0, y0, 0.3, side), color, pk, 0, ref);
    bd.quad(P(le0, c0, y0, 0.3, side), P(le1, c1, y1, 0.3, side), P(le1, c1, y1, cut, side), P(le0, c0, y0, cut, side), color, pk, 0, ref);
  }
  bd.quad(P(le0, c0, y0, cut, 1), P(le1, c1, y1, cut, 1), P(le1, c1, y1, cut, -1), P(le0, c0, y0, cut, -1), shade(color, 0.7), pk, 0, ref);
  bd.poly([P(le1, c1, y1, 0, 0), P(le1, c1, y1, 0.3, 1), P(le1, c1, y1, cut, 1), P(le1, c1, y1, cut, -1), P(le1, c1, y1, 0.3, -1)], shade(color, 1.05), pk, 0, { x: 0, y: y1 - 1, z: le1 });
  const r = new VBuilder();
  const z0a = le0 - c0 * cut;
  const z0b = le1 - c1 * cut;
  const rt = t * 0.35;
  const rref = { x: 0, y: (y0 + y1) / 2, z: (z0a + z0b) / 2 - 0.2 };
  for (const side of [1, -1]) r.quad({ x: side * rt, y: y0, z: z0a }, { x: side * rt, y: y1, z: z0b }, { x: 0, y: y1, z: le1 - c1 }, { x: 0, y: y0, z: le0 - c0 }, shade(color, 0.95), pk, 0, rref);
  r.quad({ x: rt, y: y1, z: z0b }, { x: -rt, y: y1, z: z0b }, { x: 0, y: y1, z: le1 - c1 }, { x: 0, y: y1, z: le1 - c1 }, color, pk, 0, rref);
  const pivot = { x: 0, y: (y0 + y1) / 2, z: (z0a + z0b) / 2 };
  r.translate(-pivot.x, -pivot.y, -pivot.z);
  return { geo: r, pivot };
}

/** Propeller: hub, spinner and blades, spinning about z. */
function propeller(blades: number, r: number, color: RGB): VBuilder {
  const p = new VBuilder();
  p.cyl('z', 0, 0, 0, r * 0.13, r * 0.3, 8, color, true);
  // Spinner cone.
  for (let k = 0; k < 8; k++) {
    const a0 = (k / 8) * Math.PI * 2;
    const a1 = ((k + 1) / 8) * Math.PI * 2;
    p.poly([{ x: Math.cos(a0) * r * 0.13, y: Math.sin(a0) * r * 0.13, z: r * 0.15 }, { x: Math.cos(a1) * r * 0.13, y: Math.sin(a1) * r * 0.13, z: r * 0.15 }, { x: 0, y: 0, z: r * 0.42 }], color, 0, 0, { x: 0, y: 0, z: 0 });
  }
  for (let b = 0; b < blades; b++) {
    const a = (b / blades) * Math.PI * 2;
    const g = new VBuilder();
    g.box(-0.05, r * 0.12, -0.03, 0.05, r, 0.03, DARK);
    g.box(-0.052, r * 0.88, -0.032, 0.052, r, 0.032, rgb(0xf2c14a));
    p.merge(g, new THREE.Matrix4().makeRotationZ(a).multiply(new THREE.Matrix4().makeRotationY(0.35)));
  }
  return p;
}

/** Jet engine pod (intake at +z) with a pylon up to `pylonY`. */
function jetPod(bd: VBuilder, x: number, y: number, z: number, r: number, len: number, color: RGB, pk: number, pylonY: number | null): void {
  const st: Station[] = [
    { z: z - len / 2 - r * 0.25, w: r * 0.45, h: r * 0.45, y },
    { z: z - len / 2, w: r * 0.78, h: r * 0.78, y },
    { z: z - len * 0.1, w: r * 1.0, h: r * 1.0, y },
    { z: z + len / 2 - r * 0.15, w: r * 1.02, h: r * 1.02, y },
    { z: z + len / 2, w: r * 0.92, h: r * 0.92, y },
  ];
  const g = new VBuilder();
  loft(g, st.map((s) => ({ ...s, w: s.w, z: s.z })), (zm) => ({ c: zm > z + len / 2 - r * 0.2 ? METAL : color, pk: zm > z + len / 2 - r * 0.2 ? 0 : pk }), false);
  // Intake: dark disc with a fan hub.
  const ring: V3[] = [];
  for (let k = 0; k < SEGS; k++) ring.push(ringPoint({ z: z + len / 2 - 0.05, w: r * 0.86, h: r * 0.86, y: 0 }, (k / SEGS) * Math.PI * 2));
  g.poly(ring, rgb(0x15161a), 0, 0, { x: 0, y: 0, z: z });
  g.cyl('z', 0, 0, z + len / 2 - 0.1, r * 0.22, 0.12, 8, METAL);
  // Exhaust cone.
  g.cyl('z', 0, 0, z - len / 2 - r * 0.25, r * 0.3, 0.2, 8, rgb(0x3a3a40));
  g.translate(x, 0, 0);
  bd.merge(g);
  if (pylonY !== null) {
    const top = Math.max(pylonY, y + r);
    bd.box(x - 0.08, y + r * 0.7, z - len * 0.25, x + 0.08, top, z + len * 0.3, color, pk);
  }
}

/** A gear leg: strut from the pivot down to the axle, wheels separate. */
function gearLeg(leg: GearLeg, fairing: boolean, color: RGB, pk: number): GearPart {
  const g = new VBuilder();
  const top = leg.r + leg.len;
  // Strut and oleo.
  g.cyl('y', 0, top - leg.len * 0.35, 0, Math.max(0.05, leg.r * 0.16), leg.len * 0.7, 6, METAL);
  g.cyl('y', 0, leg.r + leg.len * 0.25, 0, Math.max(0.035, leg.r * 0.11), leg.len * 0.5, 6, rgb(0xdfe3e8));
  const span = leg.wheels > 1 ? leg.r * 1.1 : 0;
  const axles: V3[] = [];
  for (let i = 0; i < leg.wheels; i++) axles.push({ x: leg.wheels > 1 ? (i ? -span : span) : 0, y: leg.r, z: 0 });
  if (leg.wheels > 1) g.box(-span, leg.r - 0.04, -0.06, span, leg.r + 0.04, 0.06, METAL);
  else g.box(-0.04, leg.r, -0.05, leg.r * 0.45 + 0.04, leg.r + 0.12, 0.05, METAL);
  if (fairing) {
    // Wheel spat (fixed gear on light planes).
    const w = leg.r * 0.62;
    g.box(-w, leg.r * 0.55, -leg.r * 1.4, w, leg.r * 2.15, leg.r * 1.2, color, pk);
    g.box(-w * 0.8, leg.r * 0.8, leg.r * 1.2, w * 0.8, leg.r * 1.9, leg.r * 1.55, color, pk);
  }
  g.translate(0, -top, 0);
  const wheel = new VBuilder();
  const ww = Math.max(0.12, leg.r * 0.55);
  wheel.cyl('x', 0, 0, 0, leg.r, ww, 10, TIRE, true, rgb(0x2a2a2e));
  wheel.cyl('x', 0, 0, 0, leg.r * 0.55, ww + 0.02, 8, METAL, true);
  return {
    geo: g.build(),
    pivot: { x: leg.x, y: top, z: leg.z },
    leg,
    wheel: wheel.build(),
    axles: axles.map((a) => ({ x: a.x, y: a.y - top, z: a.z })),
  };
}

/**
 * Door panel and the dark doorway it covers. The panel is built at its pivot:
 * the hinge edge (hinge), the sill (stair), the back edge (canopy) or the
 * centre of the opening (plug, slide).
 */
function doorPart(bd: VBuilder, st: Station[], d: AirDoor, color: RGB, pk: number): DoorPart {
  const zc = (d.z0 + d.z1) / 2;
  const yc = (d.y0 + d.y1) / 2;
  const xs = (y: number, z: number) => d.side * hullX(st, z, y);
  // Doorway on the hull.
  const g = new VBuilder();
  const out = (x: number, k: number) => x + d.side * k;
  const ref = { x: 0, y: yc, z: zc };
  bd.quad({ x: out(xs(d.y0, d.z1), 0.006), y: d.y0, z: d.z1 }, { x: out(xs(d.y0, d.z0), 0.006), y: d.y0, z: d.z0 }, { x: out(xs(d.y1, d.z0), 0.006), y: d.y1, z: d.z0 }, { x: out(xs(d.y1, d.z1), 0.006), y: d.y1, z: d.z1 }, INTERIOR, 0, LK.cab, ref);
  // Panel: outer skin (paint), inner trim, a window when it's tall enough.
  const t = 0.05;
  const corner = (y: number, z: number, k: number) => ({ x: out(xs(y, z), k), y, z });
  const A = corner(d.y0, d.z1, 0.02);
  const B = corner(d.y0, d.z0, 0.02);
  const C = corner(d.y1, d.z0, 0.02);
  const D = corner(d.y1, d.z1, 0.02);
  const inner = (p: V3) => ({ x: p.x - d.side * t, y: p.y, z: p.z });
  g.quad(A, B, C, D, color, pk, 0, ref);
  g.quad(inner(D), inner(C), inner(B), inner(A), INTERIOR, 0, 0, { x: d.side * 9, y: yc, z: zc });
  for (const [p, q] of [
    [A, B],
    [B, C],
    [C, D],
    [D, A],
  ] as const)
    g.quad(p, q, inner(q), inner(p), shade(color, 0.75), pk, 0, ref);
  if (d.y1 - d.y0 > 1.1 && d.kind !== 'stair') {
    const wy = d.y0 + (d.y1 - d.y0) * 0.72;
    const wz = (d.z0 + d.z1) / 2;
    const wx = out(xs(wy, wz), 0.035);
    const ww = Math.min(0.5, (d.z0 - d.z1) * 0.3);
    g.box(Math.min(wx, wx + d.side * 0.015), wy - 0.18, wz - ww, Math.max(wx, wx + d.side * 0.015), wy + 0.18, wz + ww, GLASS, 0, LK.cab);
  }
  if (d.kind === 'stair') {
    // Steps on the inside of the airstair (they face up once it's folded down).
    const n = Math.max(3, Math.round((d.y1 - d.y0) / 0.28));
    for (let i = 1; i < n; i++) {
      const y = d.y0 + ((d.y1 - d.y0) * i) / n;
      const x = inner(corner(y, zc, 0.02)).x;
      g.box(Math.min(x, x - d.side * 0.18), y - 0.03, d.z1 + 0.06, Math.max(x, x - d.side * 0.18), y + 0.02, d.z0 - 0.06, rgb(0x4a4b52));
    }
    // Handrail rope.
    const x = inner(corner(d.y1, d.z0, 0.02)).x;
    g.box(Math.min(x, x - d.side * 0.04), d.y0, d.z0 - 0.08, Math.max(x, x - d.side * 0.04), d.y1, d.z0 - 0.04, METAL);
  }
  let pivot: V3;
  if (d.kind === 'hinge') pivot = { x: xs(yc, d.z0), y: 0, z: d.z0 };
  else if (d.kind === 'stair') pivot = { x: xs(d.y0, zc), y: d.y0, z: 0 };
  else if (d.kind === 'canopy') pivot = { x: 0, y: d.y1, z: d.z1 };
  else pivot = { x: xs(yc, zc), y: yc, z: zc };
  g.translate(-pivot.x, -pivot.y, -pivot.z);
  return { geo: g.build(), pivot, door: d };
}

/** Wingtip nav lights and strobes: red on the left, green on the right. */
function navLights(bd: VBuilder, x: number, y: number, z: number): void {
  bd.box(x - 0.06, y - 0.06, z - 0.12, x + 0.06, y + 0.06, z + 0.06, NAV_L, 0, LK.tail);
  bd.box(-x - 0.06, y - 0.06, z - 0.12, -x + 0.06, y + 0.06, z + 0.06, NAV_R, 0, LK.tail);
  bd.box(x - 0.05, y - 0.04, z - 0.28, x + 0.05, y + 0.04, z - 0.16, STROBE, 0, LK.indL);
  bd.box(-x - 0.05, y - 0.04, z - 0.28, -x + 0.05, y + 0.04, z - 0.16, STROBE, 0, LK.indL);
}

function beacon(bd: VBuilder, y: number, z: number, under: number): void {
  bd.box(-0.07, y, z - 0.07, 0.07, y + 0.1, z + 0.07, BEACON, 0, LK.beacon);
  bd.box(-0.07, under - 0.1, z - 0.07, 0.07, under, z + 0.07, BEACON, 0, LK.beacon);
}

/** Paints: livery on top, cheatline, light belly, glazing in the windscreen box. */
function livery(glass: { z0: number; z1: number; up: number } | null, stripe: [number, number] = [-0.12, 0.05], belly = true): (z: number, a: number) => Paint {
  return (z, a) => {
    const s = Math.sin(a);
    if (glass && z < glass.z1 && z > glass.z0 && s > glass.up && Math.abs(Math.cos(a)) < 0.92) return { c: s > 0.85 ? GLASS_HI : GLASS, pk: 0, lk: LK.cab };
    if (s > stripe[0] && s < stripe[1]) return { c: WHITE, pk: 2 };
    if (s < stripe[0] && belly) return { c: BELLY, pk: 0 };
    return { c: WHITE, pk: 1 };
  };
}

// ------------------------------------------------------------------ builds

function build(spec: AircraftSpec): AirModel {
  const bd = new VBuilder();
  const m: AirModel = { body: null!, doors: [], gear: [], surfaces: [], spinners: [], exhausts: [], spot: null };
  let st: Station[] = [];
  const P1 = WHITE;
  const surf = (kind: SurfaceKind, b: VBuilder | undefined, p: V3 | undefined) => b && p && m.surfaces.push({ kind, geo: b.build(), pivot: p });
  const wings = (o: WingOpts) => {
    const L: { ail?: VBuilder; ailPivot?: V3; flap?: VBuilder; flapPivot?: V3 } = {};
    const R: typeof L = {};
    wing(bd, o, 1, L);
    wing(bd, o, -1, R);
    surf('aileronL', L.ail, L.ailPivot);
    surf('aileronR', R.ail, R.ailPivot);
    surf('flapL', L.flap, L.flapPivot);
    surf('flapR', R.flap, R.flapPivot);
  };
  const tailplane = (o: WingOpts) => {
    const L: { ail?: VBuilder; ailPivot?: V3 } = {};
    const R: typeof L = {};
    wing(bd, o, 1, L);
    wing(bd, o, -1, R);
    // Both elevator halves move together: one part.
    if (L.ail && R.ail && L.ailPivot && R.ailPivot) {
      const e = new VBuilder();
      e.merge(L.ail, new THREE.Matrix4().makeTranslation(L.ailPivot.x, 0, 0));
      e.merge(R.ail, new THREE.Matrix4().makeTranslation(R.ailPivot.x, 0, 0));
      m.surfaces.push({ kind: 'elevator', geo: e.build(), pivot: { x: 0, y: L.ailPivot.y, z: L.ailPivot.z } });
    }
  };
  const rudder = (le0: number, le1: number, c0: number, c1: number, y0: number, y1: number, t: number, share = 0.3) => {
    const r = fin(bd, le0, le1, c0, c1, y0, y1, t, P1, 1, share);
    m.surfaces.push({ kind: 'rudder', geo: r.geo.build(), pivot: r.pivot });
  };
  const fixedGear = spec.cls === 'biplane';

  switch (spec.cls) {
    case 'biplane': {
      st = [
        { z: 3.15, w: 0.42, h: 0.42, y: 1.55 },
        { z: 2.9, w: 0.5, h: 0.5, y: 1.55 },
        { z: 1.9, w: 0.5, h: 0.56, y: 1.6 },
        { z: 0.3, w: 0.46, h: 0.5, y: 1.62 },
        { z: -1.2, w: 0.34, h: 0.38, y: 1.6 },
        { z: -3.2, w: 0.1, h: 0.14, y: 1.7 },
        { z: -3.6, w: 0.02, h: 0.04, y: 1.72 },
      ];
      loft(bd, st, (z, a) => (Math.sin(a) > -0.1 && Math.sin(a) < 0.15 ? { c: WHITE, pk: 2 } : { c: WHITE, pk: z > 2.6 ? 2 : 1 }));
      // Engine cowl louvres and exhaust stubs.
      for (const side of [1, -1]) for (let k = 0; k < 3; k++) bd.box(side * 0.5, 1.35 + k * 0.14, 2.3, side * 0.55, 1.4 + k * 0.14, 2.75, DARK);
      for (const side of [1, -1]) bd.cyl('z', side * 0.48, 1.25, 2.0, 0.05, 0.5, 6, rgb(0x5a4a3a));
      // Open cockpit: dark hole, leather rim, little windscreen.
      bd.box(-0.36, 2.0, -0.35, 0.36, 2.06, 0.6, INTERIOR);
      bd.box(-0.4, 2.02, 0.6, 0.4, 2.1, 0.68, rgb(0x5a3a22));
      bd.box(-0.4, 2.02, -0.45, 0.4, 2.1, -0.35, rgb(0x5a3a22));
      bd.box(-0.28, 2.05, 0.7, 0.28, 2.35, 0.74, GLASS_HI, 0, LK.cab);
      // Two wings with struts and wires.
      wings({ x0: 0.45, x1: 4.5, le0: 1.4, le1: 1.35, c0: 1.3, c1: 1.15, y0: 1.18, y1: 1.32, t: 0.12, color: P1, pk: 1, aileron: [0.55, 0.95, 0.28] });
      wing(bd, { x0: 0, x1: 4.5, le0: 1.75, le1: 1.7, c0: 1.3, c1: 1.15, y0: 2.75, y1: 2.85, t: 0.12, color: P1, pk: 1 }, 1);
      wing(bd, { x0: 0, x1: 4.5, le0: 1.75, le1: 1.7, c0: 1.3, c1: 1.15, y0: 2.75, y1: 2.85, t: 0.12, color: P1, pk: 1 }, -1);
      for (const side of [1, -1]) {
        for (const z of [1.3, 0.45]) bd.box(side * 3.4 - 0.04, 1.3, z - 0.04, side * 3.4 + 0.04, 2.8, z + 0.04, rgb(0x8a6a4a));
        for (const z of [1.5, 0.7]) bd.box(side * 0.35 - 0.03, 2.05, z - 0.03, side * 0.35 + 0.03, 2.78, z + 0.03, rgb(0x8a6a4a));
        // Bracing wires.
        bd.quad({ x: side * 0.5, y: 1.3, z: 0.9 }, { x: side * 3.4, y: 2.8, z: 0.9 }, { x: side * 3.4, y: 2.79, z: 0.88 }, { x: side * 0.5, y: 1.29, z: 0.88 }, METAL);
      }
      tailplane({ x0: 0.1, x1: 1.65, le0: -2.55, le1: -2.75, c0: 0.85, c1: 0.55, y0: 1.65, y1: 1.65, t: 0.06, color: P1, pk: 1, aileron: [0, 1, 0.42] });
      rudder(-2.6, -3.2, 0.95, 0.55, 1.7, 2.75, 0.06, 0.45);
      navLights(bd, 4.5, 2.85, 1.0);
      m.spinners.push({ geo: propeller(2, 1.15, rgb(0x6a4a2a)).build(), pivot: { x: 0, y: 1.55, z: 3.2 }, axis: 'z', r: 1.15 });
      break;
    }
    case 'light': {
      st = [
        { z: 3.75, w: 0.18, h: 0.2, y: 1.0 },
        { z: 3.5, w: 0.48, h: 0.4, y: 1.02 },
        { z: 2.5, w: 0.58, h: 0.48, y: 1.12 },
        { z: 1.45, w: 0.62, h: 0.62, y: 1.32 },
        { z: 0.2, w: 0.62, h: 0.66, y: 1.4 },
        { z: -1.0, w: 0.5, h: 0.52, y: 1.42 },
        { z: -3.2, w: 0.14, h: 0.22, y: 1.55 },
        { z: -3.7, w: 0.05, h: 0.1, y: 1.6 },
      ];
      loft(bd, st, livery({ z0: 0.0, z1: 1.55, up: 0.35 }, [-0.25, -0.05]));
      windowRow(bd, st, -0.25, -0.75, 1.62, 2, 0.42, 0.34);
      wings({ x0: 0.55, x1: 5.4, le0: 1.0, le1: 0.75, c0: 1.65, c1: 1.15, y0: 0.82, y1: 1.05, t: 0.18, color: P1, pk: 1, aileron: [0.62, 0.97, 0.28], flap: [0.05, 0.6, 0.25] });
      tailplane({ x0: 0.1, x1: 1.75, le0: -2.75, le1: -2.9, c0: 0.9, c1: 0.6, y0: 1.5, y1: 1.52, t: 0.07, color: P1, pk: 1, aileron: [0, 1, 0.45] });
      rudder(-2.55, -3.45, 1.25, 0.65, 1.6, 2.4, 0.07);
      navLights(bd, 5.4, 1.07, 0.6);
      beacon(bd, 2.43, -3.1, 0.9);
      // Landing light in the cowl.
      bd.box(-0.12, 0.95, 3.6, 0.12, 1.08, 3.66, STROBE, 0, LK.head);
      m.spinners.push({ geo: propeller(2, 0.95, rgb(0x2a2a30)).build(), pivot: { x: 0, y: 1.0, z: 3.78 }, axis: 'z', r: 0.95 });
      break;
    }
    case 'seaplane': {
      st = [
        { z: 4.5, w: 0.25, h: 0.25, y: 1.95 },
        { z: 4.2, w: 0.6, h: 0.55, y: 1.95 },
        { z: 3.0, w: 0.68, h: 0.62, y: 2.02 },
        { z: 2.2, w: 0.72, h: 0.72, y: 2.25 },
        { z: 0.0, w: 0.72, h: 0.72, y: 2.3 },
        { z: -2.0, w: 0.5, h: 0.5, y: 2.42 },
        { z: -4.4, w: 0.14, h: 0.2, y: 2.7 },
        { z: -4.75, w: 0.05, h: 0.1, y: 2.75 },
      ];
      loft(bd, st, livery({ z0: 2.2, z1: 2.9, up: 0.3 }, [-0.3, -0.05]));
      windowRow(bd, st, 1.2, -0.9, 2.42, 3, 0.48, 0.4);
      // High wing on the roof, struts down to the body.
      wings({ x0: 0.0, x1: 7.3, le0: 2.65, le1: 2.5, c0: 1.75, c1: 1.5, y0: 3.08, y1: 3.15, t: 0.2, color: P1, pk: 1, aileron: [0.6, 0.97, 0.28], flap: [0.08, 0.58, 0.28] });
      for (const side of [1, -1]) {
        bd.quad({ x: side * 0.7, y: 1.8, z: 2.1 }, { x: side * 3.4, y: 3.05, z: 2.1 }, { x: side * 3.4, y: 3.05, z: 1.95 }, { x: side * 0.7, y: 1.8, z: 1.95 }, METAL, 0, 0, { x: 0, y: 3, z: 2 });
      }
      // Floats with struts.
      for (const side of [1, -1]) {
        const fx = side * 1.25;
        const fl: Station[] = [
          { z: 4.6, w: 0.05, h: 0.05, y: 0.45 },
          { z: 3.8, w: 0.32, h: 0.28, y: 0.42 },
          { z: 0.5, w: 0.38, h: 0.32, y: 0.38 },
          { z: -1.0, w: 0.3, h: 0.24, y: 0.42 },
          { z: -3.2, w: 0.05, h: 0.06, y: 0.6 },
        ];
        const g = new VBuilder();
        loft(g, fl, (_z, a) => (Math.sin(a) > 0 ? { c: WHITE, pk: 2 } : { c: rgb(0x2b2f36), pk: 0 }));
        g.translate(fx, 0, 0);
        bd.merge(g);
        for (const z of [2.5, 0.0]) bd.box(fx - 0.05, 0.7, z - 0.05, side * 0.6 + 0.05 * side, 1.7, z + 0.05, METAL);
      }
      tailplane({ x0: 0.1, x1: 2.4, le0: -3.5, le1: -3.75, c0: 1.0, c1: 0.7, y0: 2.6, y1: 2.6, t: 0.08, color: P1, pk: 1, aileron: [0, 1, 0.4] });
      rudder(-3.3, -4.5, 1.5, 0.8, 2.7, 3.9, 0.08);
      navLights(bd, 7.3, 3.17, 2.0);
      beacon(bd, 3.32, -0.4, 1.55);
      m.spinners.push({ geo: propeller(3, 1.2, rgb(0x2a2a30)).build(), pivot: { x: 0, y: 1.95, z: 4.55 }, axis: 'z', r: 1.2 });
      break;
    }
    case 'bizjet': {
      st = [
        { z: 8.2, w: 0.05, h: 0.05, y: 1.95 },
        { z: 7.6, w: 0.5, h: 0.45, y: 1.9 },
        { z: 6.6, w: 0.9, h: 0.85, y: 1.95 },
        { z: 5.4, w: 1.05, h: 1.05, y: 1.95 },
        { z: -2.6, w: 1.05, h: 1.05, y: 1.98 },
        { z: -5.2, w: 0.7, h: 0.75, y: 2.25 },
        { z: -7.6, w: 0.25, h: 0.35, y: 2.6 },
        { z: -8.2, w: 0.08, h: 0.12, y: 2.7 },
      ];
      loft(bd, st, livery({ z0: 6.4, z1: 7.4, up: 0.15 }, [-0.18, 0.02]));
      windowRow(bd, st, 3.4, -2.0, 2.15, 6, 0.32, 0.34, [1, -1], (z) => z > 3.9);
      wings({ x0: 0.9, x1: 7.8, le0: 1.4, le1: -1.6, c0: 3.0, c1: 1.15, y0: 1.15, y1: 1.6, t: 0.26, color: P1, pk: 1, aileron: [0.62, 0.92, 0.25], flap: [0.04, 0.6, 0.25] });
      // Winglets.
      for (const side of [1, -1]) bd.box(side * 7.75 - 0.06, 1.6, -2.7, side * 7.85 + 0.06, 2.6, -1.6, P1, 1);
      // T-tail.
      rudder(-5.0, -7.5, 2.4, 1.4, 2.9, 4.55, 0.1);
      tailplane({ x0: 0.1, x1: 3.0, le0: -6.6, le1: -7.6, c0: 1.5, c1: 0.9, y0: 4.55, y1: 4.6, t: 0.1, color: P1, pk: 1, aileron: [0, 1, 0.4] });
      for (const j of spec.jets) {
        jetPod(bd, j.x, j.y, j.z, j.r, j.len, P1, 1, null);
        bd.box(Math.min(j.x, Math.sign(j.x) * 0.9), j.y - 0.15, j.z - 0.4, Math.max(j.x, Math.sign(j.x) * 0.9), j.y + 0.15, j.z + 0.6, P1, 1);
        m.exhausts.push({ x: j.x, y: j.y, z: j.z - j.len / 2 - 0.3, r: j.r * 0.6 });
      }
      navLights(bd, 7.8, 2.6, -2.2);
      beacon(bd, 3.0, -1.0, 0.92);
      bd.box(-0.15, 0.55, 5.3, 0.15, 0.7, 5.45, STROBE, 0, LK.head);
      break;
    }
    case 'airliner': {
      const R = 1.98;
      st = [
        { z: 18.8, w: 0.1, h: 0.1, y: 3.0 },
        { z: 18.2, w: 0.95, h: 0.9, y: 3.05 },
        { z: 16.8, w: 1.7, h: 1.7, y: 3.6 },
        { z: 14.8, w: R, h: R, y: 3.95 },
        { z: -10.5, w: R, h: R, y: 3.95 },
        { z: -15.0, w: 1.3, h: 1.35, y: 4.55 },
        { z: -18.3, w: 0.35, h: 0.55, y: 5.2 },
        { z: -18.8, w: 0.12, h: 0.2, y: 5.3 },
      ];
      loft(bd, st, livery({ z0: 16.5, z1: 17.7, up: 0.2 }, [-0.18, 0.05]));
      windowRow(bd, st, 13.0, -12.0, 4.55, 30, 0.24, 0.32, [1, -1], (z) => Math.abs(z - 14.35) < 0.8 || Math.abs(z + 13.05) < 0.8 || (z < 1.6 && z > 0.4));
      wings({ x0: 1.8, x1: 17.9, le0: 4.6, le1: -5.2, c0: 6.3, c1: 1.6, y0: 2.1, y1: 3.2, t: 0.5, color: BELLY, pk: 0, aileron: [0.72, 0.94, 0.22], flap: [0.06, 0.65, 0.24] });
      for (const side of [1, -1]) bd.box(side * 17.85 - 0.08, 3.2, -5.9, side * 17.95 + 0.08, 5.4, -4.6, P1, 2);
      rudder(-12.2, -17.6, 5.6, 2.6, 5.3, 11.8, 0.22, 0.32);
      tailplane({ x0: 0.6, x1: 6.2, le0: -14.6, le1: -17.6, c0: 3.2, c1: 1.4, y0: 4.9, y1: 5.3, t: 0.2, color: BELLY, pk: 0, aileron: [0, 1, 0.33] });
      for (const j of spec.jets) {
        jetPod(bd, j.x, j.y, j.z, j.r, j.len, P1, 1, 2.6);
        m.exhausts.push({ x: j.x, y: j.y, z: j.z - j.len / 2 - 0.3, r: j.r * 0.6 });
      }
      // Wing-to-body fairing.
      bd.box(-2.05, 1.95, -4.0, 2.05, 2.9, 4.8, BELLY);
      navLights(bd, 17.9, 3.3, -5.0);
      beacon(bd, 5.98, 2.0, 1.92);
      for (const side of [1, -1]) bd.box(side * 2.1 - 0.2, 2.2, 3.9, side * 2.1 + 0.2, 2.45, 4.1, STROBE, 0, LK.head);
      // APU exhaust.
      bd.cyl('z', 0, 5.3, -18.85, 0.18, 0.1, 8, DARK);
      break;
    }
    case 'heavy': {
      const R = 3.25;
      st = [
        { z: 35.3, w: 0.2, h: 0.2, y: 5.2 },
        { z: 34.3, w: 1.6, h: 1.6, y: 5.4 },
        { z: 31.8, w: 2.9, h: 3.0, y: 5.9 },
        { z: 30.0, w: R, h: R, y: 6.0 },
        { z: -18.0, w: R, h: R, y: 6.0 },
        { z: -27.0, w: 1.9, h: 2.0, y: 7.0 },
        { z: -34.6, w: 0.45, h: 0.7, y: 8.0 },
        { z: -35.3, w: 0.12, h: 0.2, y: 8.1 },
      ];
      // The nose (ahead of the cargo door's hinge) lifts: build it with the door.
      const split = spec.doors.find((d) => d.kind === 'nose');
      const bodySt = split ? [stationAt(st, split.z1), ...st.filter((s) => s.z < split.z1 - 0.01)] : st;
      loft(bd, bodySt, livery(null, [-0.18, 0.05]), true);
      windowRow(bd, st, 25.0, 20.0, 9.25, 6, 0.3, 0.32);
      // Upper deck hump.
      const hump: Station[] = [
        { z: 31.0, w: 0.4, h: 0.4, y: 7.6 },
        { z: 29.5, w: 1.9, h: 1.6, y: 8.2 },
        { z: 16.0, w: 2.2, h: 1.8, y: 8.25 },
        { z: 10.5, w: 0.6, h: 0.8, y: 8.6 },
      ];
      loft(bd, hump, livery({ z0: 29.2, z1: 30.4, up: 0.25 }, [-2, -2], false));
      wings({ x0: 3.0, x1: 32.2, le0: 12.5, le1: -10.5, c0: 13.5, c1: 3.6, y0: 3.4, y1: 5.6, t: 0.9, color: BELLY, pk: 0, aileron: [0.75, 0.95, 0.2], flap: [0.06, 0.62, 0.22] });
      rudder(-22.0, -33.2, 10.5, 5.0, 8.0, 19.4, 0.35, 0.3);
      tailplane({ x0: 1.0, x1: 11.0, le0: -25.5, le1: -32.5, c0: 6.4, c1: 2.6, y0: 7.6, y1: 8.2, t: 0.35, color: BELLY, pk: 0, aileron: [0, 1, 0.3] });
      for (const j of spec.jets) {
        jetPod(bd, j.x, j.y, j.z, j.r, j.len, P1, 1, 4.3 + Math.abs(j.x) * 0.07);
        m.exhausts.push({ x: j.x, y: j.y, z: j.z - j.len / 2 - 0.3, r: j.r * 0.6 });
      }
      bd.box(-3.3, 2.9, -8.0, 3.3, 4.6, 8.0, BELLY);
      navLights(bd, 32.2, 5.7, -10.8);
      beacon(bd, 10.05, 18.0, 2.75);
      for (const side of [1, -1]) bd.box(side * 3.3 - 0.3, 3.4, 9.8, side * 3.3 + 0.3, 3.7, 10.1, STROBE, 0, LK.head);
      if (split) {
        const nose = new VBuilder();
        loft(nose, [...st.filter((s) => s.z > split.z1 + 0.01), stationAt(st, split.z1)], livery({ z0: 32.6, z1: 34.0, up: 0.25 }, [-0.18, 0.05]), true);
        const pivot = { x: 0, y: st[3].y + R * 0.98, z: split.z1 };
        nose.translate(-pivot.x, -pivot.y, -pivot.z);
        m.doors.push({ geo: nose.build(), pivot, door: split });
      }
      break;
    }
    case 'fighter': {
      st = [
        { z: 7.6, w: 0.02, h: 0.02, y: 2.05 },
        { z: 6.6, w: 0.32, h: 0.3, y: 2.08 },
        { z: 4.8, w: 0.6, h: 0.6, y: 2.2 },
        { z: 2.6, w: 0.95, h: 0.72, y: 2.2 },
        { z: 0.0, w: 1.2, h: 0.65, y: 2.12 },
        { z: -4.5, w: 1.0, h: 0.62, y: 2.12 },
        { z: -6.0, w: 0.7, h: 0.6, y: 2.1 },
        { z: -6.4, w: 0.62, h: 0.58, y: 2.1 },
      ];
      loft(bd, st, (z, a) => (Math.sin(a) < -0.25 ? { c: shade(WHITE, 0.82), pk: 1 } : { c: WHITE, pk: z > 6.3 ? 2 : 1 }));
      // Intakes.
      for (const side of [1, -1]) {
        bd.box(side * 0.95 - 0.35, 1.55, 0.0, side * 0.95 + 0.35, 2.15, 3.2, WHITE, 1);
        bd.box(side * 0.95 - 0.3, 1.6, 3.2, side * 0.95 + 0.3, 2.1, 3.22, rgb(0x101014));
      }
      wings({ x0: 1.0, x1: 5.0, le0: 1.4, le1: -3.6, c0: 5.0, c1: 1.2, y0: 2.0, y1: 1.9, t: 0.16, color: WHITE, pk: 1, aileron: [0.5, 0.95, 0.3], flap: [0.05, 0.48, 0.3] });
      tailplane({ x0: 0.8, x1: 3.0, le0: -4.0, le1: -6.2, c0: 2.5, c1: 0.8, y0: 2.0, y1: 1.85, t: 0.1, color: WHITE, pk: 1, aileron: [0, 1, 0.98] });
      rudder(-3.4, -6.0, 3.0, 1.2, 2.7, 4.9, 0.08, 0.3);
      // Missiles on the tips.
      for (const side of [1, -1]) bd.cyl('z', side * 5.05, 1.9, -1.5, 0.08, 2.4, 6, WHITE);
      for (const j of spec.jets) {
        bd.cyl('z', j.x, j.y, j.z, j.r, 0.6, 12, rgb(0x3a3b40), true, rgb(0x15151a));
        m.exhausts.push({ x: j.x, y: j.y, z: j.z - 0.4, r: j.r * 0.85 });
      }
      navLights(bd, 5.0, 1.95, -1.8);
      // Cockpit tub under the canopy.
      bd.box(-0.45, 2.5, 2.5, 0.45, 2.62, 5.3, INTERIOR);
      const cd = spec.doors[0];
      const c = new VBuilder();
      const cs: Station[] = [
        { z: cd.z0, w: 0.05, h: 0.05, y: 2.55 },
        { z: cd.z0 - 0.8, w: 0.45, h: 0.55, y: 2.6 },
        { z: cd.z1 + 0.6, w: 0.45, h: 0.6, y: 2.62 },
        { z: cd.z1, w: 0.2, h: 0.2, y: 2.62 },
      ];
      loft(c, cs, (_z, a) => (Math.sin(a) < 0.05 ? { c: shade(WHITE, 0.6), pk: 1 } : { c: Math.sin(a) > 0.8 ? GLASS_HI : GLASS, pk: 0, lk: LK.cab }), false);
      const cp = { x: 0, y: cd.y1, z: cd.z1 };
      c.translate(-cp.x, -cp.y, -cp.z);
      m.doors.push({ geo: c.build(), pivot: cp, door: cd });
      break;
    }
    case 'heli': {
      st = [
        { z: 3.2, w: 0.25, h: 0.35, y: 1.25 },
        { z: 2.7, w: 0.75, h: 0.65, y: 1.35 },
        { z: 1.6, w: 0.9, h: 0.82, y: 1.5 },
        { z: -0.6, w: 0.85, h: 0.82, y: 1.55 },
        { z: -1.8, w: 0.45, h: 0.5, y: 1.85 },
        { z: -5.6, w: 0.14, h: 0.16, y: 2.05 },
        { z: -6.0, w: 0.1, h: 0.14, y: 2.1 },
      ];
      loft(bd, st, (z, a) => {
        const s = Math.sin(a);
        if (z > 1.5 && z < 3.1 && (s > -0.55 || z > 2.6) && Math.abs(Math.cos(a)) < 0.98) return { c: s > 0.7 ? GLASS_HI : GLASS, pk: 0, lk: LK.cab };
        if (s > -0.2 && s < 0.12) return { c: WHITE, pk: 2 };
        return { c: WHITE, pk: 1 };
      });
      // Engine fairing and mast.
      bd.box(-0.55, 2.3, -1.6, 0.55, 2.7, 0.9, WHITE, 1);
      bd.cyl('y', 0, 2.9, -0.2, 0.12, 0.5, 8, DARK);
      // Skids and cross tubes.
      for (const side of [1, -1]) {
        bd.box(side * 1.05 - 0.05, 0.05, -1.9, side * 1.05 + 0.05, 0.13, 2.0, METAL);
        for (const z of [1.2, -0.9]) bd.box(Math.min(side * 1.05, side * 0.6), 0.1, z - 0.04, Math.max(side * 1.05, side * 0.6), 0.85, z + 0.04, METAL);
      }
      // Tail fins and the tail rotor guard.
      rudder(-5.3, -5.9, 0.7, 0.45, 2.05, 3.05, 0.05, 0.25);
      tailplane({ x0: 0.1, x1: 0.95, le0: -4.4, le1: -4.5, c0: 0.55, c1: 0.4, y0: 2.0, y1: 2.0, t: 0.05, color: WHITE, pk: 1, aileron: [0, 1, 0.01] });
      // Police lights: light bar on the skids, "POLICE" band.
      for (const side of [1, -1]) {
        bd.box(side * 0.95 - 0.06, 0.9, 1.9, side * 0.95 + 0.06, 1.0, 2.15, side > 0 ? rgb(0xff3040) : rgb(0x3060ff), 0, side > 0 ? LK.sirenR : LK.sirenB);
      }
      beacon(bd, 2.72, -1.0, 0.72);
      navLights(bd, 0.95, 2.0, -4.6);
      // Searchlight under the nose.
      bd.cyl('z', 0.55, 0.62, 2.4, 0.16, 0.3, 8, DARK);
      bd.box(0.43, 0.5, 2.55, 0.67, 0.74, 2.58, STROBE, 0, LK.head);
      m.spot = { x: 0.55, y: 0.62, z: 2.6 };
      // Main rotor: four long blades.
      const rot = new VBuilder();
      rot.cyl('y', 0, 0, 0, 0.22, 0.18, 8, METAL);
      for (let b = 0; b < 4; b++) {
        const g = new VBuilder();
        g.box(0.15, -0.03, -0.14, 5.4, 0.02, 0.14, DARK);
        g.box(5.0, -0.031, -0.141, 5.4, 0.021, 0.141, rgb(0xf2c14a));
        rot.merge(g, new THREE.Matrix4().makeRotationY((b / 4) * Math.PI * 2));
      }
      m.spinners.push({ geo: rot.build(), pivot: { x: 0, y: 3.18, z: -0.2 }, axis: 'y', r: 5.4 });
      const tr = new VBuilder();
      tr.cyl('x', 0, 0, 0, 0.07, 0.12, 6, METAL);
      for (const a of [0, Math.PI]) {
        const g = new VBuilder();
        g.box(-0.02, 0.05, -0.06, 0.02, 0.7, 0.06, DARK);
        tr.merge(g, new THREE.Matrix4().makeRotationX(a));
      }
      m.spinners.push({ geo: tr.build(), pivot: { x: -0.2, y: 2.35, z: -5.7 }, axis: 'x', r: 0.7 });
      break;
    }
  }

  // Doors (the nose and canopy were built above).
  for (const d of spec.doors) {
    if (d.kind === 'nose' || d.kind === 'canopy') continue;
    m.doors.push(doorPart(bd, st, d, WHITE, 1));
  }
  // Gear.
  if (spec.cls !== 'heli' || spec.retract) {
    for (const leg of spec.gear) {
      if (spec.cls === 'heli') continue;
      const part = gearLeg(leg, fixedGear && !leg.steer, WHITE, 1);
      m.gear.push(part);
      // Wheel-well doors (dark recess) on retractables.
      if (spec.retract) bd.box(leg.x - leg.r * 0.9, leg.r + leg.len - 0.05, leg.z - leg.r * 1.4, leg.x + leg.r * 0.9, leg.r + leg.len + 0.02, leg.z + leg.r * 1.4, rgb(0x1a1b20));
    }
  }
  // Propellers on everything else that has them (biplane and the rest set theirs above).
  m.body = bd.build();
  return m;
}

const CACHE = new Map<string, AirModel>();

/** Geometry for an aircraft (shared between every copy of the type). */
export function airModel(spec: AircraftSpec): AirModel {
  let m = CACHE.get(spec.id);
  if (!m) CACHE.set(spec.id, (m = build(spec)));
  return m;
}

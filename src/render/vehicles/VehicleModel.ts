import * as THREE from 'three';
import { buildMoto } from './MotoModel';
import { VBuilder, rgb, shade, LK, type RGB, type V3 } from './VBuilder';
import { tuneKey } from '@/data/tuning';
import type { VehicleSpec, LampSpec, DoorSpec, LidSpec } from '@/world/vehicles/catalog';

/**
 * Builds a vehicle's meshes from its catalogue entry. The shell is lofted from
 * cross-sections sampled along the length, so every model gets a properly
 * shaped body (bonnet, windscreen, roof, boot, wheel arches) instead of boxes.
 * Doors, bonnet and boot come out as separate pieces that can swing open.
 */

const GLASS_LO = rgb(0x1b2a3a);
const GLASS_HI = rgb(0x5f7f9a);
const UNDER = rgb(0x18181c);
const TRIM = rgb(0x26282d);
const CHROME = rgb(0xd8dce2);
const RUBBER = rgb(0x1a1a1e);
const BAY = rgb(0x2b2b30);
const METAL = rgb(0x8a8f96);
const BEDLINER = rgb(0x2c2c31);

const LENS: Record<LampSpec['kind'], RGB> = {
  head: rgb(0xfff4d8),
  tail: rgb(0xb81c22),
  brake: rgb(0xe0262c),
  indL: rgb(0xffa11a),
  indR: rgb(0xffa11a),
  reverse: rgb(0xeeeeee),
  sirenR: rgb(0xff2a2a),
  sirenB: rgb(0x2a6aff),
  beacon: rgb(0xffb020),
  cab: rgb(0xfff2a0),
};

export interface Section {
  z: number;
  yBot: number;
  yBelt: number;
  yTop: number;
  w: number;
  wTop: number;
  crown: number;
  cabin: number; // 0..1 how much greenhouse this station has
  bed: boolean;
}

export interface PartGeo {
  geo: THREE.BufferGeometry;
  /** Pivot in body space. */
  pivot: V3;
}

export interface DoorGeo extends PartGeo {
  spec: DoorSpec;
}

export interface LidGeo extends PartGeo {
  spec: LidSpec;
  kind: 'hood' | 'trunk';
}

export interface WheelSlot {
  x: number;
  z: number;
  r: number;
  steer: boolean;
  driven: boolean;
  axle: number;
}

export interface ModelGeo {
  body: THREE.BufferGeometry;
  doors: DoorGeo[];
  lids: LidGeo[];
  wheel: THREE.BufferGeometry;
  wheels: WheelSlot[];
  decals: { text: string; fg: number; bg: number; w: number; h: number; pos: V3; side: 1 | -1; door: number }[];
  /** Points that glow on the ground at night (headlight beams). */
  beams: V3[];
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (t: number) => t * t * (3 - 2 * t);

function interp(pts: [number, number][], z: number): number {
  if (z <= pts[0][0]) return pts[0][1];
  for (let i = 0; i < pts.length - 1; i++) {
    const [z0, v0] = pts[i];
    const [z1, v1] = pts[i + 1];
    if (z <= z1) return z1 - z0 < 1e-6 ? v1 : lerp(v0, v1, (z - z0) / (z1 - z0));
  }
  return pts[pts.length - 1][1];
}

/** Cross-section of the shell at z. */
export function sectionAt(spec: VehicleSpec, z: number): Section {
  const b = spec.body;
  const zF = spec.length / 2;
  const zR = -spec.length / 2;
  const half = spec.width / 2;
  const nr = b.noseRound ?? 0.1;
  const tr = b.tailRound ?? 0.1;
  let top: [number, number][];
  if (b.style === 'box') {
    top = [
      [zR, b.roofY],
      [zF, b.roofY],
    ];
  } else if (b.style === 'cab') {
    top = [
      [zR, b.tailY],
      [b.zC - 0.02, b.deckY],
      [b.zC, b.roofY - 0.25],
      [b.zR2, b.roofY],
      [b.zR1, b.roofY],
      [b.zA, b.hoodY],
      [zF - 0.08, b.noseY],
      [zF, b.noseY - 0.1],
    ];
  } else {
    top = [
      [zR, b.tailY - 0.06],
      [zR + 0.06 + tr * 0.4, b.tailY],
      [Math.min(b.zC, zR + 0.1 + tr), b.deckY],
      [b.zC, b.deckY],
      [b.zR2, b.roofY],
      [b.zR1, b.roofY],
      [b.zA, b.hoodY],
      [zF - 0.06 - nr * 0.3, lerp(b.noseY, b.hoodY, 0.12)],
      [zF, b.noseY - 0.05],
    ];
    if (b.bedTo !== undefined) {
      top = [
        [zR, b.tailY],
        [b.bedTo, b.deckY],
        [b.zC, b.deckY + 0.02],
        [b.zC + 0.04, b.roofY - 0.2],
        [b.zR2, b.roofY],
        [b.zR1, b.roofY],
        [b.zA, b.hoodY],
        [zF - 0.08, b.noseY],
        [zF, b.noseY - 0.08],
      ];
    }
  }
  top.sort((a, c) => a[0] - c[0]);
  const yTop = interp(top, z);
  // Wedge belt line on supercars: low at the nose, high over the engine.
  const belt = b.style === 'super' ? interp([[zR, b.beltY + 0.06], [b.zR2, b.beltY + 0.08], [b.zA, b.beltY - 0.04], [zF, b.noseY - 0.04]], z) : b.beltY;
  const yBelt = Math.min(belt, yTop - 0.03);
  // Plan shape: rounded nose and tail.
  const tn = clamp((zF - z) / Math.max(0.05, nr), 0, 1);
  const tt = clamp((z - zR) / Math.max(0.05, tr), 0, 1);
  const w = half * lerp(b.noseW, 1, smooth(tn)) * lerp(b.tailW, 1, smooth(tt));
  // Greenhouse amount 0..1.
  const span = Math.max(0.05, b.roofY - b.beltY);
  const cabin = b.style === 'box' ? 0 : clamp((yTop - b.beltY - 0.05) / span, 0, 1);
  const bed = b.bedTo !== undefined && z < b.bedTo;
  const wTop = bed ? w * 0.92 : w * lerp(0.93, b.roofW, cabin);
  const crown = bed ? -(yBelt - (b.rideY + 0.38)) : b.style === 'box' ? 0.02 : 0.03 + cabin * 0.05;
  // Sills, raised at the very ends and cut into round arches over the wheels.
  let yBot = b.rideY + (1 - tn) * 0.08 + (1 - tt) * 0.06;
  const R = spec.wheelR * 1.16;
  for (const az of spec.axles) {
    const dz = z - az;
    if (Math.abs(dz) < R) yBot = Math.max(yBot, spec.wheelR + Math.sqrt(R * R - dz * dz) * 0.94);
  }
  yBot = Math.min(yBot, yBelt - 0.12);
  return { z, yBot, yBelt, yTop, w, wTop, crown, cabin, bed };
}

/** Half cross-section points from the bottom centre to the top centre. */
function ring(s: Section): { x: number; y: number }[] {
  const lower = s.yBot + (s.yBelt - s.yBot) * 0.55;
  return [
    { x: 0, y: s.yBot },
    { x: s.w * 0.9, y: s.yBot },
    { x: s.w, y: Math.min(s.yBot + 0.1, lower) },
    { x: s.w, y: lower },
    { x: s.w * 0.975, y: s.yBelt },
    { x: s.wTop, y: Math.max(s.yTop, s.yBelt) },
    { x: s.wTop * 0.55, y: Math.max(s.yTop, s.yBelt) + s.crown * 0.8 },
    { x: 0, y: Math.max(s.yTop, s.yBelt) + s.crown },
  ];
}

function stations(spec: VehicleSpec): number[] {
  const zF = spec.length / 2;
  const zR = -spec.length / 2;
  const b = spec.body;
  const step = clamp(spec.length / 40, 0.1, 0.35);
  const out: number[] = [];
  for (let z = zR; z < zF; z += step) out.push(z);
  out.push(zF);
  const keys = [b.zA, b.zR1, b.zR2, b.zC, ...b.pillars.flatMap((p) => [p - 0.06, p + 0.06])];
  if (b.bedTo !== undefined) keys.push(b.bedTo);
  for (const d of spec.doors) keys.push(d.z0, d.z1);
  for (const l of [spec.hood, spec.trunk]) if (l) keys.push(l.z0, l.z1);
  for (const a of spec.axles) for (const k of [-1, -0.7, -0.35, 0, 0.35, 0.7, 1]) keys.push(a + k * spec.wheelR * 1.16);
  for (const k of keys) if (k > zR + 0.01 && k < zF - 0.01) out.push(k);
  out.sort((a, c) => a - c);
  const dedup: number[] = [];
  for (const z of out) if (!dedup.length || z - dedup[dedup.length - 1] > 0.015) dedup.push(z);
  return dedup;
}

interface Ctx {
  spec: VehicleSpec;
  has: (e: string) => boolean;
  paint: RGB;
  second: RGB;
  interior: RGB;
}

/** Colour, paint key and target builder for one panel of the shell. */
type Target = 'body' | `door${number}` | 'hood' | 'trunk' | 'skip';

function panelStyle(c: Ctx, j: number, zm: number, s0: Section, s1: Section): { color: RGB | RGB[] | 'glass'; pk: number } {
  const { spec, has } = c;
  const b = spec.body;
  const cab = Math.min(s0.cabin, s1.cabin);
  const P1 = { color: c.paint, pk: 1 };
  const P2 = { color: c.second, pk: 2 };
  if (j === 0) return { color: UNDER, pk: 0 };
  if (has('sideCurve')) {
    const d = spec.doors[0];
    if (d && j >= 1 && j <= 4 && zm < d.z1 + 0.05 && zm > d.z1 - 0.16) return { color: CHROME, pk: 0 };
  }
  if (has('sideIntakes') && (j === 2 || j === 3) && zm < spec.doors[0].z1 - 0.05 && zm > spec.axles[spec.axles.length - 1] + spec.wheelR * 1.2) return { color: TRIM, pk: 0 };
  if (j <= 3) {
    if (has('twoTone') && j <= 2) return P2;
    if (has('redStripe') && j === 3) return { color: rgb(0xd0262c), pk: 0 };
    if (has('woodPanel') && j === 3 && zm < b.zA - 0.2 && zm > -spec.length / 2 + 0.3) return { color: rgb(0x8a5a36), pk: 0 };
    if (has('checker') && j === 3) return { color: Math.floor(zm / 0.18) % 2 === 0 ? rgb(0x1f1f24) : rgb(0xf2f0ea), pk: 0 };
    return P1;
  }
  if (j === 4) {
    if (cab > 0.35 && b.style !== 'box') {
      // Mid-engined cars only have a short quarter light behind the door.
      const glassRear = b.style === 'super' ? Math.max(b.zC, b.zR2 - 0.3) : b.zC;
      const inGlass = zm < b.zA - 0.1 && zm > glassRear + 0.1 && !b.pillars.some((p) => Math.abs(zm - p) < 0.06);
      const blind = has('vanBlind') && zm < b.pillars[0];
      if (inGlass && !blind) return { color: 'glass', pk: 0 };
    }
    return P1;
  }
  // Top panels.
  if (s0.bed && s1.bed) return { color: j === 5 ? shade(c.paint, 0.8) : BEDLINER, pk: j === 5 ? 1 : 0 };
  if (spec.trunk && has('engineLouvres') && j === 6 && zm > spec.trunk.z0 && zm < spec.trunk.z1) return { color: Math.floor(zm / 0.09) % 2 ? TRIM : rgb(0x101014), pk: 0 };
  if (spec.trunk && has('engineCover') && j === 6 && zm > spec.trunk.z0 && zm < spec.trunk.z1) return { color: 'glass', pk: 0 };
  if (cab > 0.15 && zm > b.zR1 && zm < b.zA && b.style !== 'box') return { color: 'glass', pk: 0 };
  if (cab > 0.15 && zm < b.zR2 && zm > b.zC && b.style !== 'box' && !(has('vanBlind') && b.style === 'van')) return { color: 'glass', pk: 0 };
  if (has('racingStripes') && j === 6) return P2;
  if (zm <= b.zR1 && zm >= b.zR2 && has('twoTone') && spec.cls !== 'icecream') return P2;
  return P1;
}

function targetFor(spec: VehicleSpec, j: number, zm: number, side: 1 | -1, s: Section): Target {
  // Pillars stay with the body so the roof is held up with the doors open.
  const pillar = j === 4 && spec.body.pillars.some((p) => Math.abs(zm - p) < 0.07);
  if (j >= 1 && j <= 4 && !pillar) {
    const di = spec.doors.findIndex((d) => d.side === side && zm < d.z0 && zm > d.z1);
    if (di >= 0) return `door${di}`;
  }
  const lidPanel = j >= 5 || (j === 4 && s.cabin < 0.2);
  if (lidPanel) {
    if (spec.hood && zm > spec.hood.z0 && zm < spec.hood.z1) return 'hood';
    if (spec.trunk && zm > spec.trunk.z0 && zm < spec.trunk.z1 && spec.trunk.z1 - spec.trunk.z0 > 0.2) return 'trunk';
  }
  return 'body';
}

function glassColors(a: V3, b: V3, c: V3, d: V3, yLo: number, yHi: number): RGB[] {
  const g = (p: V3): RGB => {
    const t = clamp((p.y - yLo) / Math.max(0.05, yHi - yLo), 0, 1);
    return [lerp(GLASS_LO[0], GLASS_HI[0], t * t), lerp(GLASS_LO[1], GLASS_HI[1], t * t), lerp(GLASS_LO[2], GLASS_HI[2], t * t)];
  };
  return [g(a), g(b), g(c), g(d)];
}

function lamp(bd: VBuilder, l: LampSpec, x: number): void {
  const lk = LK[l.kind];
  const c = LENS[l.kind];
  const hw = l.w / 2;
  const hh = l.h / 2;
  if (l.face === 0) {
    // Roof light: a small block lit on every face.
    bd.box(x - hw, l.y - hh, l.z - 0.12, x + hw, l.y + hh, l.z + 0.12, c, 0, lk);
    return;
  }
  const up = l.up ?? 0;
  const f = l.face;
  // Lens plane, tilted back by `up`.
  const n = new THREE.Vector3(0, up, f).normalize();
  const t = new THREE.Vector3(0, 1, 0).sub(n.clone().multiplyScalar(n.y)).normalize();
  const o = new THREE.Vector3(x, l.y, l.z);
  const P = (u: number, v: number, d: number): V3 => ({ x: o.x + u, y: o.y + t.y * v + n.y * d, z: o.z + t.z * v + n.z * d });
  const ref = P(0, 0, -0.2);
  // Housing then the lens slightly proud of it.
  bd.poly([P(-hw - 0.02, -hh - 0.02, 0.005), P(hw + 0.02, -hh - 0.02, 0.005), P(hw + 0.02, hh + 0.02, 0.005), P(-hw - 0.02, hh + 0.02, 0.005)], TRIM, 0, 0, ref);
  bd.poly([P(-hw, -hh, 0.02), P(hw, -hh, 0.02), P(hw, hh, 0.02), P(-hw, hh, 0.02)], c, 0, lk, ref);
  for (const [u0, v0, u1, v1] of [
    [-hw, -hh, hw, -hh],
    [hw, -hh, hw, hh],
    [hw, hh, -hw, hh],
    [-hw, hh, -hw, -hh],
  ])
    bd.poly([P(u0, v0, 0.005), P(u1, v1, 0.005), P(u1, v1, 0.02), P(u0, v0, 0.02)], shade(c, 0.7), 0, lk, ref);
}

const hashOf = (t: string): number => {
  let h = 2166136261;
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
};

interface Bay {
  y0: number;
  top: number;
  zc: number;
  len: number;
  wb: number;
  z0: number;
  z1: number;
}

/**
 * The engine under the bonnet. The layout follows the car (a four in a
 * hatchback, a V8 with a big air cleaner in a muscle car, a long straight six
 * in a coupe…) and the workshop's engine choice dresses it differently:
 * cold-air intake and red cam cover, turbo with intercooler and hoses, or a
 * polished V8 with headers.
 */
function engineDetail(body: VBuilder, spec: VehicleSpec, o: Bay): void {
  const { y0, top, zc, len, wb, z0, z1 } = o;
  const kit = spec.tune?.engine ?? 'stock';
  const r = hashOf(spec.id);
  const cls = spec.cls;
  const big = ['muscle', 'luxury', 'limo', 'pickup', 'suv', 'van', 'boxtruck'].includes(cls);
  const style: 'i4' | 'i6' | 'v6' | 'v8' = kit === 'v8' ? 'v8' : big ? (r > 0.45 ? 'v8' : 'v6') : cls === 'sports' || cls === 'super' ? (r > 0.5 ? 'i6' : 'v6') : cls === 'compact' || cls === 'hatch' ? 'i4' : r > 0.7 ? 'v6' : 'i4';
  const inline = style === 'i4' || style === 'i6';
  const hgt = top - y0;
  const head = Math.min(0.12, hgt * 0.3);
  const cover = kit === 'sport' ? rgb(0xc8322f) : kit === 'v8' ? rgb(0x1f1f24) : style === 'v8' ? rgb(0x2a2a30) : [rgb(0xb02a2a), rgb(0x2f5fc8), rgb(0x1f1f24), rgb(0xc8a23a)][Math.floor(r * 4) % 4];
  const plastic = rgb(0x2a2c31);
  const cyls = style === 'i4' ? 4 : style === 'i6' ? 6 : style === 'v6' ? 3 : 4;
  const span = Math.max(0.3, Math.min(len - 0.1, style === 'i6' ? 0.9 : 0.62));
  const zb0 = zc - span / 2;
  const topBlock = top - head - 0.04;
  const zAt = (k: number) => zb0 + 0.06 + (k * (span - 0.12)) / Math.max(1, cyls - 1);
  if (!inline) {
    for (const sx of [1, -1]) {
      body.box(sx * 0.04, y0, zb0, sx * 0.34, topBlock, zb0 + span, METAL);
      body.box(sx * 0.1, topBlock, zb0 + 0.02, sx * 0.36, top - 0.04, zb0 + span - 0.02, style === 'v8' && kit === 'v8' ? CHROME : cover);
      for (let k = 0; k < cyls; k++) body.cyl('y', sx * 0.22, top - 0.04, zAt(k), 0.04, 0.03, 8, rgb(0x15151a), true, rgb(0x55585e));
    }
    body.box(-0.1, topBlock + 0.02, zb0 + 0.04, 0.1, top - 0.02, zb0 + span - 0.04, kit === 'v8' ? CHROME : plastic);
  } else {
    body.box(-0.2, y0, zb0, 0.2, topBlock, zb0 + span, METAL);
    body.box(-0.19, topBlock, zb0 + 0.02, 0.19, top - 0.04, zb0 + span - 0.02, cover);
    for (let k = 0; k < cyls; k++) {
      body.cyl('y', 0, top - 0.04, zAt(k), 0.035, 0.03, 8, rgb(0x15151a), true, rgb(0x55585e));
      body.cyl('x', -0.27, topBlock - 0.02, zAt(k), 0.03, 0.14, 8, plastic);
    }
    body.box(-0.36, topBlock - 0.07, zb0 + 0.02, -0.24, topBlock + 0.03, zb0 + span - 0.02, plastic);
  }
  // Exhaust manifold or headers.
  const hdr = kit === 'v8' || kit === 'turbo' ? CHROME : rgb(0x5a4a42);
  for (const sx of inline ? [1] : [1, -1])
    for (let k = 0; k < cyls; k++) body.cyl('x', sx * (inline ? 0.25 : 0.38), y0 + hgt * 0.35, zAt(k), 0.028, 0.08, 6, hdr);
  for (const sx of inline ? [1] : [1, -1]) body.cyl('z', sx * (inline ? 0.25 : 0.4), y0 + hgt * 0.3, zc, 0.032, span, 6, hdr);
  // Air intake.
  const ax = wb - 0.32;
  if (kit === 'sport' || kit === 'turbo') {
    body.cyl('z', ax - 0.05, y0 + hgt * 0.5, z1 - 0.34, 0.1, 0.18, 12, rgb(0xd8dce2), true, rgb(0x15151a));
    body.cyl('x', (ax - 0.05) / 2, top - 0.1, zc + span / 2 + 0.05, 0.04, ax - 0.05, 8, rgb(0x1f1f24));
  } else if (style === 'v8' && (cls === 'muscle' || kit === 'v8')) {
    body.cyl('y', 0, top - 0.02, zc, 0.19, 0.06, 18, kit === 'v8' ? CHROME : rgb(0x2a2a2e), true, rgb(0x15151a));
  } else {
    body.box(ax - 0.12, y0 + 0.02, z0 + 0.1, ax + 0.12, Math.min(y0 + 0.28, top - 0.04), z0 + 0.4, plastic);
  }
  // Oil cap, battery, coolant tank, brake fluid.
  body.cyl('y', 0.14, top - 0.05, zb0 + 0.03, 0.025, 0.04, 8, rgb(0xe0b030));
  body.box(-wb + 0.06, y0, z0 + 0.12, -wb + 0.3, Math.min(y0 + 0.26, top - 0.06), z0 + 0.4, rgb(0x1f1f24));
  body.box(-wb + 0.06, y0, z0 + 0.5, -wb + 0.22, top - 0.1, z0 + 0.64, rgb(0x3a6a9a));
  body.cyl('y', -wb + 0.2, top - 0.1, z0 + 0.43, 0.03, 0.06, 8, rgb(0xe8e4dc));
  if (kit === 'sport' || kit === 'v8') body.cyl('x', 0, top - 0.02, z0 + 0.12, 0.02, wb * 2 - 0.2, 6, CHROME);
  // Radiator, fan and belts at the nose.
  body.box(-wb + 0.05, y0, z1 - 0.12, wb - 0.05, top - 0.04, z1 - 0.05, rgb(0x1f1f24));
  body.cyl('z', 0, y0 + hgt * 0.5, z1 - 0.2, Math.min(0.2, hgt * 0.42), 0.04, 14, rgb(0x34363c), true, rgb(0x15151a));
  for (let k = 0; k < 3; k++) body.box(-0.12 + k * 0.1, y0 + 0.02, zb0 + span, -0.07 + k * 0.1, top - 0.1, zb0 + span + 0.03, rgb(0x2a2a30));
  if (kit === 'turbo') {
    const tx = inline ? 0.34 : 0.44;
    body.cyl('z', tx, y0 + hgt * 0.4, zb0 + span * 0.4, 0.085, 0.14, 14, rgb(0xb8b0a0), true, rgb(0x6b655a));
    body.cyl('x', tx - 0.1, y0 + hgt * 0.4, zb0 + span * 0.4 + 0.08, 0.035, 0.22, 8, rgb(0x2f6fb5));
    body.box(-0.32, y0 + 0.03, z1 - 0.07, 0.32, y0 + hgt * 0.45, z1 - 0.02, rgb(0x8a8f96));
    body.cyl('z', 0.34, y0 + hgt * 0.3, (zb0 + span * 0.4 + z1) / 2, 0.03, Math.max(0.1, z1 - zb0 - span * 0.4 - 0.2), 8, rgb(0x2f6fb5));
    body.cyl('y', -0.3, top - 0.06, zb0 + 0.1, 0.03, 0.08, 8, rgb(0xc8322f));
  }
}

/** Builds every part of a vehicle in body space. */
export function buildModel(spec: VehicleSpec): ModelGeo {
  const has = (e: string) => spec.extras.includes(e);
  const ctx: Ctx = {
    spec,
    has,
    // Paint is stored as a white multiplier and recoloured per vehicle.
    paint: [1, 1, 1],
    second: [1, 1, 1],
    interior: spec.cls === 'super' ? rgb(0x3a1a1a) : spec.cls === 'luxury' || spec.cls === 'limo' ? rgb(0xb89a72) : rgb(0x3a3b40),
  };
  const zs = stations(spec);
  const secs = zs.map((z) => sectionAt(spec, z));
  const rings = secs.map(ring);
  const parts = new Map<Target, VBuilder>();
  const get = (t: Target) => {
    let p = parts.get(t);
    if (!p) parts.set(t, (p = new VBuilder()));
    return p;
  };

  // ------------------------------------------------------------ the shell
  for (let i = 0; i < zs.length - 1; i++) {
    const s0 = secs[i];
    const s1 = secs[i + 1];
    const r0 = rings[i];
    const r1 = rings[i + 1];
    const zm = (s0.z + s1.z) / 2;
    const ref = { x: 0, y: (s0.yBot + s0.yTop) / 2, z: zm };
    for (let j = 0; j < r0.length - 1; j++) {
      const st = panelStyle(ctx, j, zm, s0, s1);
      for (const side of [1, -1] as const) {
        const t = targetFor(spec, j, zm, side, s0);
        if (t === 'skip') continue;
        const A = { x: side * r0[j].x, y: r0[j].y, z: s0.z };
        const B = { x: side * r1[j].x, y: r1[j].y, z: s1.z };
        const C = { x: side * r1[j + 1].x, y: r1[j + 1].y, z: s1.z };
        const D = { x: side * r0[j + 1].x, y: r0[j + 1].y, z: s0.z };
        let pk = st.pk;
        let color = st.color;
        if (t.startsWith('door') && has('policeDoors') && j >= 2 && j <= 3) {
          color = ctx.second;
          pk = 2;
        }
        const cols = color === 'glass' ? glassColors(A, B, C, D, s0.yBelt, Math.max(s0.yTop, s1.yTop) + 0.05) : color;
        get(t).quad(A, B, C, D, cols, pk, 0, ref);
        if (t.startsWith('door')) {
          // Inner trim panel so an open door is not hollow.
          const inset = (p: V3) => ({ x: p.x - side * 0.05, y: p.y, z: p.z });
          get(t).quad(inset(D), inset(C), inset(B), inset(A), j === 4 && color === 'glass' ? cols : ctx.interior, 0, 0, { x: side * 3, y: ref.y, z: zm });
        }
      }
    }
  }
  // End caps.
  for (const [k, dir] of [
    [0, -1],
    [zs.length - 1, 1],
  ] as const) {
    const r = rings[k];
    const z = zs[k];
    const pts: V3[] = [];
    for (let j = 0; j < r.length; j++) pts.push({ x: r[j].x, y: r[j].y, z });
    for (let j = r.length - 2; j >= 1; j--) pts.push({ x: -r[j].x, y: r[j].y, z });
    const body = get('body');
    const s = secs[k];
    // Fan from the centre so concave sections (pick-up beds) stay correct.
    const c = { x: 0, y: (s.yBot + s.yBelt) / 2, z };
    for (let j = 0; j < pts.length; j++) {
      const a = pts[j];
      const b = pts[(j + 1) % pts.length];
      if (Math.abs((a.x - c.x) * (b.y - c.y) - (a.y - c.y) * (b.x - c.x)) < 1e-6) continue;
      body.poly([c, a, b], ctx.paint, 1, 0, { x: 0, y: c.y, z: z - dir });
    }
  }

  const body = get('body');
  const b = spec.body;
  const zF = spec.length / 2;
  const zR = -spec.length / 2;
  const front = secs[secs.length - 1];
  const rear = secs[0];
  const half = spec.width / 2;

  // --------------------------------------------------------- cabin inside
  if (spec.seats > 0 && b.style !== 'box' && !has('busInterior')) {
    const cabFront = b.zA - 0.15;
    const cabRear = b.style === 'cab' ? b.zC + 0.08 : Math.max(b.zC, b.zR2 - 0.25);
    const floorY = b.rideY + 0.14;
    // Everything inside scales to the cabin height so nothing pokes through the roof.
    let roofIn = Infinity;
    for (let k = 0; k <= 8; k++) {
      const sk = sectionAt(spec, lerp(cabRear, cabFront, k / 8));
      roofIn = Math.min(roofIn, Math.max(sk.yTop, sk.yBelt));
    }
    const ks = clamp((roofIn - 0.08 - floorY) / 1.14, 0.4, 1);
    const wIn = sectionAt(spec, (cabFront + cabRear) / 2).w - 0.12;
    body.box(-wIn, floorY - 0.04, cabRear, wIn, floorY, cabFront, rgb(0x2a2a2e));
    const beltY = sectionAt(spec, cabFront).yBelt;
    body.box(-wIn, beltY - 0.22, cabFront - 0.28, wIn, beltY + 0.03, cabFront, rgb(0x232328));
    // Steering wheel on the driver's (left) side.
    const sx = Math.min(0.42, wIn * 0.55);
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      body.box(sx + Math.cos(a) * 0.17 - 0.025, beltY + 0.06 + Math.sin(a) * 0.17 - 0.025, cabFront - 0.42, sx + Math.cos(a) * 0.17 + 0.025, beltY + 0.06 + Math.sin(a) * 0.17 + 0.025, cabFront - 0.38, rgb(0x18181c));
    }
    const rows = spec.seats >= 6 ? 3 : spec.seats >= 4 ? 2 : 1;
    const pitch = Math.min(0.95, (cabFront - 0.75 - cabRear) / Math.max(1, rows - 0.4));
    for (let r = 0; r < rows; r++) {
      const zs0 = cabFront - 0.75 - r * pitch;
      if (zs0 < cabRear + 0.2) break;
      const xs = r === 0 && spec.seats > 1 ? [sx, -sx] : r === 0 ? [sx] : [0];
      for (const x of xs) {
        const sw = r === 0 ? 0.24 : wIn - 0.08;
        body.box(x - sw, floorY + 0.18 * ks, zs0 - 0.25, x + sw, floorY + 0.32 * ks, zs0 + 0.25, ctx.interior);
        body.box(x - sw, floorY + 0.32 * ks, zs0 - 0.32, x + sw, floorY + 0.95 * ks, zs0 - 0.2, shade(ctx.interior, 0.85));
        if (r === 0) body.box(x - 0.12, floorY + 0.95 * ks, zs0 - 0.3, x + 0.12, floorY + 1.12 * ks, zs0 - 0.22, shade(ctx.interior, 0.85));
      }
    }
    if (has('limoGlass')) body.box(-wIn, floorY, -0.25, wIn, beltY - 0.05, -0.18, rgb(0x1a1a1e));
  }

  // ---------------------------------------------------- engine & boot bays
  const bay = (z0: number, z1: number, kind: 'engine' | 'boot' | 'mid') => {
    // The bay must sit under the lowest point of the lid, and its floor on the
    // chassis rather than on the raised sill over the wheel arches.
    let lidY = Infinity;
    let wMin = Infinity;
    for (let k = 0; k <= 6; k++) {
      const sk = sectionAt(spec, lerp(z0, z1, k / 6));
      lidY = Math.min(lidY, sk.yTop);
      wMin = Math.min(wMin, sk.w);
    }
    const y0 = b.rideY + 0.1;
    const wb = wMin * 0.86;
    const top = lidY - 0.06;
    if (top - y0 < 0.18) return;
    body.box(-wb, y0, z0 + 0.02, wb, top, z1 - 0.02, BAY, 0, 0, 't');
    body.box(-wb + 0.02, y0, z0 + 0.04, wb - 0.02, y0 + 0.02, z1 - 0.04, shade(BAY, 0.8));
    const hgt = top - y0;
    if (kind === 'boot') {
      body.cyl('y', 0, y0 + Math.min(0.09, hgt / 2), (z0 + z1) / 2, Math.min(0.3, (z1 - z0) / 2 - 0.05), Math.min(0.14, hgt - 0.04), 14, RUBBER, true, rgb(0x55585e));
      return;
    }
    const zc = (z0 + z1) / 2;
    const len = Math.max(0.3, z1 - z0 - 0.35);
    if (kind === 'engine') {
      engineDetail(body, spec, { y0, top, zc, len, wb, z0, z1 });
    } else {
      // Mid-engine: a big multi-cylinder unit with turbos and pipes, all on show.
      const big = has('engineCover') || spec.tune?.engine === 'v8';
      const bankW = big ? 0.42 : 0.34;
      for (const sx of [1, -1]) {
        body.box(sx * 0.06, y0, zc - len / 2, sx * bankW, top - 0.14, zc + len / 2, METAL);
        const cyls = big ? 8 : 5;
        for (let k = 0; k < cyls; k++) {
          const zz = zc - len / 2 + 0.08 + (k * (len - 0.16)) / Math.max(1, cyls - 1);
          body.box(sx * 0.1, top - 0.14, zz - 0.04, sx * (bankW - 0.04), top - 0.06, zz + 0.04, big ? rgb(0x1f1f24) : rgb(0xc8322f));
        }
      }
      body.box(-0.08, top - 0.2, zc - len / 2, 0.08, top - 0.02, zc + len / 2, big ? rgb(0x2f5fc8) : rgb(0x1f1f24));
      const turbos = spec.tune?.engine === 'turbo' || big ? 4 : 2;
      for (let k = 0; k < turbos; k++) {
        const x = (k % 2 ? -1 : 1) * (wb - 0.2);
        const zz = zc + (k < 2 ? 0.2 : -0.25);
        body.cyl('x', x, Math.min(y0 + 0.32, top - 0.14), zz, 0.12, 0.18, 12, rgb(0xb8b0a0), true, rgb(0x6b655a));
      }
      for (const sx of [1, -1]) body.cyl('z', sx * 0.28, y0 + 0.18, z0 + 0.25, 0.06, z1 - z0 - 0.3, 8, CHROME);
    }
  };
  if (spec.engine === 'front' && spec.hood) bay(spec.hood.z0, Math.min(spec.hood.z1, zF - 0.2), 'engine');
  if (spec.engine === 'mid') {
    if (spec.trunk) bay(spec.trunk.z0, spec.trunk.z1, 'mid');
    if (spec.hood) bay(spec.hood.z0, Math.min(spec.hood.z1, zF - 0.35), 'boot');
  }
  if (spec.engine === 'rear' && spec.trunk) bay(spec.trunk.z0 + 0.1, spec.trunk.z1, 'engine');
  if (spec.engine === 'rear' && spec.hood) bay(spec.hood.z0, Math.min(spec.hood.z1, zF - 0.3), 'boot');
  if (spec.engine === 'front' && spec.trunk && b.style !== 'pickup' && b.style !== 'box' && spec.trunk.z1 - spec.trunk.z0 > 0.4) bay(Math.max(zR + 0.15, spec.trunk.z0), spec.trunk.z1, 'boot');

  // ------------------------------------------------------------- lights
  for (const l of spec.lamps) {
    lamp(body, l, l.x);
    if (l.mirror) lamp(body, l, -l.x);
  }

  // ------------------------------------------------------------- extras
  const fy = front.yBot;
  const ry = rear.yBot;
  if (has('bumpers') || has('bumpersChrome')) {
    const c = has('bumpersChrome') ? CHROME : TRIM;
    body.box(-front.w - 0.02, fy - 0.02, zF - 0.1, front.w + 0.02, fy + 0.22, zF + 0.07, c);
    body.box(-rear.w - 0.02, ry - 0.02, zR - 0.07, rear.w + 0.02, ry + 0.22, zR + 0.1, c);
  }
  if (has('splitter')) body.box(-front.w + 0.05, fy - 0.04, zF - 0.25, front.w - 0.05, fy + 0.02, zF + 0.06, rgb(0x141418));
  if (has('diffuser')) for (let k = -3; k <= 3; k++) body.box(k * 0.22 - 0.02, ry - 0.02, zR - 0.02, k * 0.22 + 0.02, ry + 0.16, zR + 0.45, rgb(0x141418));
  if (has('plates')) {
    body.box(-0.26, fy + 0.04, zF + 0.07, 0.26, fy + 0.17, zF + 0.09, rgb(0xf2f0ea));
    body.box(-0.26, ry + 0.24, zR - 0.09, 0.26, ry + 0.38, zR - 0.07, rgb(0xf2d24a));
  }
  const grilleY = (front.yBot + front.yTop) / 2;
  if (has('grille')) body.box(-0.42, grilleY - 0.1, zF - 0.02, 0.42, grilleY + 0.08, zF + 0.025, rgb(0x141418));
  if (has('grilleSlim')) body.box(-0.5, grilleY - 0.02, zF - 0.02, 0.5, grilleY + 0.06, zF + 0.025, rgb(0x141418));
  if (has('grilleTall')) {
    body.box(-0.46, grilleY - 0.2, zF - 0.02, 0.46, grilleY + 0.16, zF + 0.035, CHROME);
    for (let k = -4; k <= 4; k++) body.box(k * 0.1 - 0.025, grilleY - 0.17, zF + 0.035, k * 0.1 + 0.025, grilleY + 0.13, zF + 0.045, rgb(0x141418));
  }
  if (has('hexGrille')) {
    body.box(-0.62, fy + 0.04, zF - 0.06, -0.18, fy + 0.2, zF + 0.01, rgb(0x101014));
    body.box(0.18, fy + 0.04, zF - 0.06, 0.62, fy + 0.2, zF + 0.01, rgb(0x101014));
  }
  if (has('horseshoeGrille')) {
    body.box(-0.2, fy + 0.04, zF - 0.06, 0.2, fy + 0.34, zF + 0.03, CHROME);
    body.box(-0.16, fy + 0.07, zF + 0.03, 0.16, fy + 0.31, zF + 0.04, rgb(0x101014));
    body.box(-0.75, fy + 0.04, zF - 0.1, -0.3, fy + 0.22, zF - 0.02, rgb(0x101014));
    body.box(0.3, fy + 0.04, zF - 0.1, 0.75, fy + 0.22, zF - 0.02, rgb(0x101014));
  }
  if (has('pushBar')) {
    body.box(-0.62, fy + 0.05, zF + 0.12, 0.62, fy + 0.1, zF + 0.18, rgb(0x141418));
    body.box(-0.62, fy + 0.45, zF + 0.12, 0.62, fy + 0.5, zF + 0.18, rgb(0x141418));
    for (const x of [-0.5, 0.5]) body.box(x - 0.04, fy + 0.05, zF + 0.08, x + 0.04, fy + 0.55, zF + 0.18, rgb(0x141418));
  }
  if (has('wipers')) {
    const s = sectionAt(spec, b.zA - 0.12);
    for (const x of [0.38, -0.12]) body.box(x - 0.3, s.yTop + 0.03, b.zA - 0.14, x + 0.15, s.yTop + 0.06, b.zA - 0.1, rgb(0x141418));
  }
  if (has('antenna')) body.box(-half + 0.25, sectionAt(spec, zR + 0.6).yTop, zR + 0.55, -half + 0.27, sectionAt(spec, zR + 0.6).yTop + 0.6, zR + 0.57, rgb(0x141418));
  if (has('roofRails') || has('roofRack')) {
    const s = sectionAt(spec, (b.zR1 + b.zR2) / 2);
    const y = s.yTop + s.crown;
    for (const x of [s.wTop * 0.85, -s.wTop * 0.85]) body.box(x - 0.03, y, b.zR2 + 0.15, x + 0.03, y + 0.07, b.zR1 - 0.15, has('roofRack') ? METAL : rgb(0x141418));
    if (has('roofRack')) for (let z = b.zR2 + 0.3; z < b.zR1 - 0.2; z += 0.5) body.box(-s.wTop * 0.85, y + 0.07, z - 0.03, s.wTop * 0.85, y + 0.11, z + 0.03, METAL);
  }
  if (has('lightBar')) {
    const zc = (b.zR1 + b.zR2) / 2 + 0.1;
    const s = sectionAt(spec, zc);
    body.box(-0.62, s.yTop + s.crown, zc - 0.14, 0.62, s.yTop + s.crown + 0.06, zc + 0.14, rgb(0x141418));
  }
  if (has('spotlight')) body.cyl('z', half - 0.05, sectionAt(spec, b.zA - 0.2).yBelt + 0.12, b.zA - 0.2, 0.06, 0.16, 8, CHROME);
  if (has('taxiSign')) {
    const zc = (b.zR1 + b.zR2) / 2;
    const s = sectionAt(spec, zc);
    body.box(-0.34, s.yTop + s.crown, zc - 0.12, 0.34, s.yTop + s.crown + 0.12, zc + 0.12, rgb(0x1f1f24));
  }
  if (has('spareWheel')) body.cyl('z', 0, rear.yBot + 0.45, zR - 0.12, spec.wheelR * 0.95, spec.wheelW, 16, RUBBER, true, rgb(0x55585e));
  if (has('mudflaps'))
    for (const a of spec.axles.slice(1)) for (const sx of [1, -1]) body.box(sx * (spec.track / 2 - 0.15), 0.12, a - spec.wheelR - 0.12, sx * (spec.track / 2 + 0.15), spec.wheelR * 1.1, a - spec.wheelR - 0.08, RUBBER);
  const exMod = spec.tune?.exhaust;
  if (has('dualExhaust') || has('quadExhaust') || exMod)
    for (const sx of has('quadExhaust') ? [0.28, 0.4, -0.28, -0.4] : [0.5, -0.5]) {
      const rr = exMod === 'race' ? 0.075 : exMod === 'sport' ? 0.065 : 0.055;
      body.cyl('z', sx, ry + 0.1, zR - 0.02, rr, exMod === 'race' ? 0.26 : 0.18, 10, exMod === 'race' ? rgb(0x8a8f96) : CHROME, true, rgb(0x101014));
    }
  if (has('hoodOrnament')) body.box(-0.02, front.yTop + 0.02, zF - 0.2, 0.02, front.yTop + 0.14, zF - 0.14, CHROME);
  if (has('chromeTrim'))
    for (const sx of [1, -1])
      for (let z = zR + 0.3; z < zF - 0.3; z += 0.25) {
        const s = sectionAt(spec, z + 0.125);
        body.box(sx * s.w - 0.012, s.yBelt - 0.03, z, sx * s.w + 0.012, s.yBelt, Math.min(z + 0.25, zF - 0.3), CHROME);
      }
  if (has('sideSkirt'))
    for (const sx of [1, -1]) {
      const az = spec.axles;
      body.box(sx * (half - 0.08), 0.55, az[az.length - 1] + spec.wheelR + 0.15, sx * (half - 0.02), 0.95, az[0] - spec.wheelR - 0.15, rgb(0x55585e));
    }
  if (has('fuelTanks')) for (const sx of [1, -1]) body.cyl('z', sx * (half - 0.32), 0.78, 0.7, 0.3, 1.1, 12, CHROME, true, METAL);
  if (has('stacks'))
    for (const sx of [1, -1]) {
      body.cyl('y', sx * (half - 0.15), 2.6, b.zC - 0.12, 0.08, 3.2, 10, CHROME, true, rgb(0x141418));
    }
  if (has('fifthWheel')) body.box(-0.6, 1.12, (spec.hitch ?? -2) - 0.5, 0.6, 1.2, (spec.hitch ?? -2) + 0.5, rgb(0x2a2a2e));
  if (has('airHorns')) for (const sx of [0.35, -0.35]) body.cyl('z', sx, b.roofY + 0.08, b.zR1 - 0.25, 0.05, 0.5, 8, CHROME);
  if (has('cabLights'))
    for (let k = -2; k <= 2; k++) body.box(k * 0.22 - 0.05, b.roofY + 0.02, b.zR1 - 0.04, k * 0.22 + 0.05, b.roofY + 0.08, b.zR1 + 0.02, rgb(0xffa11a), 0, LK.tail);
  if (has('reflectors')) for (const sx of [1, -1]) for (let z = zR + 0.6; z < zF - 0.5; z += 1.6) body.box(sx * (half + 0.001), b.rideY + 0.12, z, sx * (half + 0.012), b.rideY + 0.2, z + 0.12, rgb(0xffa11a), 0, LK.tail);
  if (has('trailerFrame')) {
    body.box(-0.55, b.rideY - 0.25, zR + 0.3, -0.35, b.rideY, zF - 0.3, rgb(0x2a2a2e));
    body.box(0.35, b.rideY - 0.25, zR + 0.3, 0.55, b.rideY, zF - 0.3, rgb(0x2a2a2e));
  }
  if (has('landingGear')) for (const sx of [1, -1]) body.box(sx * 0.9 - 0.06, 0, (spec.kingpin ?? 3) - 1.8, sx * 0.9 + 0.06, b.rideY, (spec.kingpin ?? 3) - 1.7, rgb(0x55585e));
  if (has('tank')) {
    body.cyl('z', 0, 2.15, 0, 1.15, spec.length - 0.4, 22, ctx.paint, true, shade(ctx.paint, 0.85), 1);
    for (let z = zR + 1; z < zF - 0.5; z += 2.2) body.cyl('z', 0, 2.15, z, 1.18, 0.08, 22, CHROME, false);
    body.box(-0.25, 3.3, -1, 0.25, 3.4, 1, METAL);
    body.box(-0.95, 1.0, zR + 0.4, 0.95, 1.12, zF - 0.4, rgb(0x2a2a2e));
  }
  if (has('cargoBox') || has('ambulanceBox')) {
    const amb = has('ambulanceBox');
    const z0 = zR + 0.02;
    const z1 = b.zC - (amb ? -0.02 : 0.12);
    const y0 = b.rideY + 0.25;
    const y1 = amb ? 2.78 : 3.25;
    const w = half - 0.02;
    body.box(-w, y0, z0, w, y1, z1, amb ? rgb(0xf2f0ea) : ctx.second, amb ? 0 : 2);
    body.box(-w - 0.01, y1 - 0.06, z0 - 0.01, w + 0.01, y1 + 0.02, z1 + 0.01, amb ? rgb(0xe8e4dc) : shade(ctx.second, 0.9), amb ? 0 : 2);
    if (amb) {
      for (const sx of [1, -1]) body.box(sx * w - 0.006, 1.32, z0 + 0.1, sx * w + 0.006, 1.5, z1 - 0.1, rgb(0xd0262c));
      body.box(-0.05, y0 + 0.1, z0 - 0.012, 0.05, y1 - 0.2, z0 - 0.002, rgb(0x55585e));
      body.box(-w + 0.2, 1.7, z0 - 0.012, -0.12, 2.2, z0 - 0.002, rgb(0x2a3a4a));
      body.box(0.12, 1.7, z0 - 0.012, w - 0.2, 2.2, z0 - 0.002, rgb(0x2a3a4a));
    } else {
      body.box(-0.03, y0 + 0.1, z0 - 0.012, 0.03, y1 - 0.1, z0 - 0.002, rgb(0x55585e));
      for (let k = 0; k < 4; k++) body.box(-w + 0.05, y0 + 0.4 + k * 0.6, z0 - 0.014, w - 0.05, y0 + 0.43 + k * 0.6, z0 - 0.004, rgb(0x55585e));
    }
  }
  if (has('serviceWindow')) {
    const z0 = -2.2;
    const z1 = -0.4;
    body.box(-half - 0.01, 1.4, z0, -half + 0.01, 2.2, z1, rgb(0x2a3a4a));
    body.box(-half - 0.5, 2.25, z0 - 0.1, -half, 2.32, z1 + 0.1, ctx.second, 2);
    body.box(-half - 0.25, 1.36, z0, -half, 1.42, z1, CHROME);
  }
  if (has('iceCreamCone')) {
    const zc = -1.2;
    const y = b.roofY;
    body.cyl('y', 0, y + 0.35, zc, 0.22, 0.7, 10, rgb(0xd8a050));
    body.cyl('y', 0, y + 0.9, zc, 0.36, 0.4, 12, rgb(0xff8fb4), true, rgb(0xffb8d0));
    body.cyl('y', 0, y + 1.2, zc, 0.24, 0.3, 12, rgb(0xfff2e0), true, rgb(0xfff8ee));
    body.box(-0.05, y + 1.32, zc - 0.05, 0.05, y + 1.45, zc + 0.05, rgb(0xd0262c));
  }
  if (has('bedCargo') && b.bedTo !== undefined) {
    body.box(-0.7, b.rideY + 0.4, b.bedTo - 0.5, 0.7, b.rideY + 0.75, b.bedTo - 0.1, rgb(0x3a3f4a));
    body.box(-0.5, b.rideY + 0.4, zR + 0.6, -0.05, b.rideY + 0.7, zR + 1.1, rgb(0x9b7653));
  }
  if (has('sleeper')) {
    const s = sectionAt(spec, b.zR1);
    body.poly(
      [
        { x: -s.wTop, y: b.roofY, z: b.zR1 - 0.6 },
        { x: s.wTop, y: b.roofY, z: b.zR1 - 0.6 },
        { x: s.wTop * 0.9, y: b.roofY + 0.55, z: b.zR2 + 0.2 },
        { x: -s.wTop * 0.9, y: b.roofY + 0.55, z: b.zR2 + 0.2 },
      ],
      ctx.paint,
      1,
      0,
      { x: 0, y: 0, z: 0 },
    );
    for (const sx of [1, -1])
      body.poly(
        [
          { x: sx * s.wTop, y: b.roofY, z: b.zR1 - 0.6 },
          { x: sx * s.wTop * 0.9, y: b.roofY + 0.55, z: b.zR2 + 0.2 },
          { x: sx * s.wTop * 0.9, y: b.roofY, z: b.zR2 + 0.2 },
        ],
        ctx.paint,
        1,
        0,
        { x: 0, y: 0, z: 0 },
      );
    body.box(-s.wTop * 0.9, b.roofY, b.zR2 + 0.15, s.wTop * 0.9, b.roofY + 0.55, b.zR2 + 0.2, ctx.paint, 1);
  }

  // ------------------------------------------------------------ city bus
  if (has('busInterior')) {
    const wIn = sectionAt(spec, 0).w - 0.1;
    const fy = b.rideY + 0.14;
    const seatC = rgb(0x2f4f8a);
    const trim = rgb(0x3a3b40);
    body.box(-wIn, fy - 0.05, zR + 0.1, wIn, fy, zF - 0.1, rgb(0x55585e));
    body.box(-0.06, fy, zR + 0.2, 0.06, fy + 0.01, zF - 0.5, rgb(0xd8b43a));
    const inDoor = (side: number, z: number) => spec.doors.some((d) => d.side === side && z < d.z0 + 0.35 && z > d.z1 - 0.35);
    const zStart = spec.cls === 'trailer' ? zF - 0.8 : zF - 2.7;
    for (let z = zStart; z > zR + 0.9; z -= 0.82) {
      for (const sx of [1, -1]) {
        if (inDoor(sx, z)) continue;
        const x0 = sx * (wIn - 0.52);
        const x1 = sx * (wIn - 0.04);
        body.box(Math.min(x0, x1), fy + 0.34, z - 0.36, Math.max(x0, x1), fy + 0.44, z + 0.34, seatC);
        body.box(Math.min(x0, x1), fy + 0.44, z - 0.36, Math.max(x0, x1), fy + 0.98, z - 0.28, seatC);
        body.box(Math.min(x0, x1), fy, z - 0.3, Math.max(x0, x1), fy + 0.34, z + 0.28, trim);
      }
    }
    // Poles by the doors and down the aisle.
    for (const d of spec.doors) for (const dz of [d.z0 + 0.2, d.z1 - 0.2]) body.cyl('y', d.side * (wIn - 0.55), (fy + b.roofY) / 2, dz, 0.025, b.roofY - fy - 0.1, 6, CHROME);
    for (let z = zF - 3.2; z > zR + 1; z -= 1.65) body.cyl('y', 0.0, (fy + b.roofY) / 2, z, 0.022, b.roofY - fy - 0.1, 6, CHROME);
    if (spec.cls !== 'trailer') {
      // Driver's seat, wheel and dash.
      body.box(0.3, fy + 0.34, zF - 1.55, 0.85, fy + 0.46, zF - 1.0, rgb(0x1f1f24));
      body.box(0.3, fy + 0.46, zF - 1.62, 0.85, fy + 1.0, zF - 1.55, rgb(0x1f1f24));
      body.box(-wIn, fy + 0.2, zF - 0.55, wIn, fy + 0.85, zF - 0.1, rgb(0x232328));
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2;
        body.box(0.58 + Math.cos(a) * 0.2 - 0.025, fy + 0.95 + Math.sin(a) * 0.12 - 0.025, zF - 0.85 - Math.sin(a) * 0.1, 0.58 + Math.cos(a) * 0.2 + 0.025, fy + 0.95 + Math.sin(a) * 0.12 + 0.025, zF - 0.81 - Math.sin(a) * 0.1, rgb(0x18181c));
      }
      // Destination sign over the windscreen.
      body.box(-0.9, b.roofY - 0.42, zF - 0.62, 0.9, b.roofY - 0.2, zF - 0.55, rgb(0xff9a1a));
    }
  }
  if (has('busRoof')) {
    const hr = b.roofY + 0.03;
    for (const z of [zF * 0.4, -zF * 0.35]) body.box(-0.8, hr, z - 0.8, 0.8, hr + 0.22, z + 0.8, rgb(0xd8dce2));
  }
  if (has('bellows')) {
    // The accordion joint of an articulated bus, drawn as ribbed rings.
    const front = has('bellowsFront');
    const z0 = front ? zF : zR;
    const dir = front ? 1 : -1;
    for (let k = 0; k < 6; k++) {
      const zz = z0 + dir * (0.03 + k * 0.07);
      const w = k % 2 ? 1.16 : 1.22;
      body.box(-w, b.rideY + 0.55, Math.min(zz, zz + dir * 0.07), w, b.roofY - 0.1, Math.max(zz, zz + dir * 0.07), k % 2 ? rgb(0x2b2b30) : rgb(0x1a1a1e));
    }
  }

  // ------------------------------------------------------- lids & doors
  const doors: DoorGeo[] = [];
  spec.doors.forEach((d, i) => {
    const bd = parts.get(`door${i}`);
    if (!bd) return;
    const s = sectionAt(spec, d.z0 - 0.05);
    const pivot = { x: d.side * s.w, y: 0, z: d.z0 };
    const sh = sectionAt(spec, (d.z0 + d.z1) / 2);
    if (has('busInterior') && d.kind === 'slide') {
      // Glazed bus doors: light frames, a seam between the two leaves, a rail
      // and a kick plate, so a closed door reads as a door and not as a hole.
      const x0 = d.side * (sh.w + 0.004);
      const x1 = d.side * (sh.w + 0.045);
      const lo = Math.min(x0, x1);
      const hi = Math.max(x0, x1);
      const yb = spec.body.rideY + 0.02;
      const yt = spec.body.roofY - 0.12;
      const frame = rgb(0xd9dde2);
      const zc = (d.z0 + d.z1) / 2;
      for (const z of [d.z0 - 0.04, d.z1 + 0.04]) bd.box(lo, yb, z - 0.04, hi, yt, z + 0.04, frame);
      bd.box(lo, yb, zc - 0.035, hi, yt, zc + 0.035, rgb(0x1b1c20));
      for (const z of [zc - 0.06, zc + 0.06]) bd.box(lo, yb, z - 0.025, hi, yt, z + 0.025, frame);
      bd.box(lo, yt - 0.06, d.z1 + 0.04, hi, yt, d.z0 - 0.04, frame);
      bd.box(lo, yb, d.z1 + 0.04, hi, yb + 0.42, d.z0 - 0.04, ctx.second, 2);
      bd.box(lo, yb + 1.05, d.z1 + 0.06, hi, yb + 1.1, d.z0 - 0.06, frame);
      bd.box(lo - 0.01, yb + 0.9, zc - 0.32, hi + 0.01, yb + 0.96, zc + 0.32, rgb(0xffb21a));
    }
    // Handle near the rear edge.
    bd.box(d.side * (sh.w + 0.005) - 0.015, sh.yBelt - 0.16, d.z1 + 0.12, d.side * (sh.w + 0.03) + 0.015, sh.yBelt - 0.12, d.z1 + 0.3, has('handlesChrome') ? CHROME : TRIM);
    // Mirrors ride on the front doors.
    if (i < 2 && (has('mirrors') || has('mirrorsBig') || has('mirrorsSuper')) && d.kind === 'hinge' && d.z0 > spec.body.zR1) {
      const big = has('mirrorsBig');
      const sm = sectionAt(spec, d.z0 - 0.15);
      const y = sm.yBelt + (big ? 0.25 : 0.06);
      const out = big ? 0.32 : 0.2;
      const mc = has('mirrorsSuper') ? ctx.paint : TRIM;
      bd.box(d.side * sm.w, y, d.z0 - 0.2, d.side * (sm.w + out * 0.6), y + 0.05, d.z0 - 0.14, TRIM);
      bd.box(d.side * (sm.w + out * 0.45) - 0.03, y - (big ? 0.18 : 0.04), d.z0 - 0.22, d.side * (sm.w + out) + 0.03, y + (big ? 0.18 : 0.1), d.z0 - 0.12, mc, has('mirrorsSuper') ? 1 : 0);
      bd.box(d.side * (sm.w + out * 0.45) - 0.02, y - (big ? 0.16 : 0.03), d.z0 - 0.232, d.side * (sm.w + out) + 0.02, y + (big ? 0.16 : 0.09), d.z0 - 0.22, GLASS_HI);
    }
    bd.translate(-pivot.x, -pivot.y, -pivot.z);
    doors.push({ geo: bd.build(), pivot, spec: d });
  });
  const lids: LidGeo[] = [];
  for (const [key, spec_] of [
    ['hood', spec.hood],
    ['trunk', spec.trunk],
  ] as const) {
    const bd = parts.get(key);
    if (!bd || !spec_) continue;
    if (key === 'hood' && has('hoodScoop')) {
      const zc = (spec_.z0 + spec_.z1) / 2;
      const s = sectionAt(spec, zc);
      bd.box(-0.22, s.yTop + s.crown - 0.02, zc - 0.3, 0.22, s.yTop + s.crown + 0.1, zc + 0.2, ctx.paint, 1);
      bd.box(-0.18, s.yTop + s.crown + 0.02, zc + 0.2, 0.18, s.yTop + s.crown + 0.09, zc + 0.21, rgb(0x101014));
    }
    if (key === 'trunk' && (has('spoiler') || has('spoilerSmall') || has('whaleTail') || has('rearWing'))) {
      const zt = spec_.z0 + (has('whaleTail') ? 0.4 : 0.16);
      const s = sectionAt(spec, zt);
      const y = s.yTop + s.crown;
      const tall = has('spoiler') ? 0.22 : has('whaleTail') ? 0.12 : has('rearWing') ? 0.3 : 0.05;
      const w = s.wTop * (has('rearWing') ? 1.05 : 0.95);
      if (tall > 0.06) for (const x of [w * 0.7, -w * 0.7]) bd.box(x - 0.03, y, zt - 0.05, x + 0.03, y + tall, zt + 0.05, rgb(0x141418));
      bd.box(-w, y + tall, zt - (has('whaleTail') ? 0.3 : 0.14), w, y + tall + 0.05, zt + (has('whaleTail') ? 0.2 : 0.12), has('rearWing') ? ctx.second : ctx.paint, has('rearWing') ? 2 : 1);
    }
    const front = spec_.hinge === 'rear' ? spec_.z0 : spec_.z1;
    const s = sectionAt(spec, front);
    const pivot = { x: 0, y: s.yTop + s.crown * 0.5, z: front };
    bd.translate(-pivot.x, -pivot.y, -pivot.z);
    lids.push({ geo: bd.build(), pivot, spec: spec_, kind: key });
  }

  // ------------------------------------------------------------- wheels
  const wheels: WheelSlot[] = [];
  spec.axles.forEach((z, ai) => {
    const twin = spec.dually?.includes(ai);
    const steer = ai === 0 && spec.cls !== 'trailer';
    const driven = spec.cls !== 'trailer' && (spec.perf.drive === 'awd' || (spec.perf.drive === 'fwd' ? ai === 0 : ai > 0));
    for (const sx of [1, -1]) {
      wheels.push({ x: sx * spec.track / 2, z, r: spec.wheelR, steer, driven, axle: ai });
      if (twin) wheels.push({ x: sx * (spec.track / 2 - spec.wheelW - 0.03), z, r: spec.wheelR, steer: false, driven, axle: ai });
    }
  });

  const decals: ModelGeo['decals'] = [];
  if (spec.decal) {
    const d = spec.decal;
    if (d.where === 'box') {
      const zc = has('tank') ? 0 : has('cargoBox') || has('ambulanceBox') ? (zR + b.zC) / 2 : 0;
      const y = has('tank') ? 2.15 : has('ambulanceBox') ? 2.0 : (b.rideY + b.roofY) / 2;
      const len = has('tank') ? spec.length * 0.5 : has('ambulanceBox') ? 2.4 : Math.min(spec.length * 0.6, 6);
      const hx = has('tank') ? 1.16 : half + 0.012;
      for (const side of [1, -1] as const) decals.push({ ...d, w: len, h: len * 0.16, pos: { x: side * hx, y, z: zc }, side, door: -1 });
    } else {
      spec.doors.forEach((dd, i) => {
        if (i > 1) return;
        const s = sectionAt(spec, (dd.z0 + dd.z1) / 2);
        decals.push({ ...d, w: 0.9, h: 0.2, pos: { x: dd.side * (s.w + 0.012), y: (s.yBot + s.yBelt) / 2 + 0.05, z: (dd.z0 + dd.z1) / 2 }, side: dd.side, door: i });
      });
    }
  }

  const beams: V3[] = spec.lamps.filter((l) => l.kind === 'head').map((l) => ({ x: l.x, y: l.y, z: l.z }));
  return { body: body.build(), doors, lids, wheel: buildWheel(spec), wheels, decals, beams };
}

/** Tyre + rim along local x (outer face at +x). */
export function buildWheel(spec: VehicleSpec): THREE.BufferGeometry {
  const r = spec.wheelR;
  const w = spec.wheelW;
  const bd = new VBuilder();
  const segs = r > 0.42 ? 24 : 20;
  const tread = rgb(0x1c1c20);
  const wall = rgb(0x2c2c31);
  const rim = rgb(spec.rimColor);
  const dark = rgb(0x121216);
  const ref = { x: 0, y: 0, z: 0 };
  const P = (x: number, rr: number, a: number): V3 => ({ x, y: Math.cos(a) * rr, z: Math.sin(a) * rr });
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    bd.quad(P(-w / 2, r, a0), P(-w / 2, r, a1), P(w / 2, r, a1), P(w / 2, r, a0), i % 2 ? tread : shade(tread, 1.25), 0, 0, ref);
    // Sidewalls.
    for (const sx of [1, -1]) {
      const x = (sx * w) / 2;
      bd.quad(P(x, r, a0), P(x, r, a1), P(x, r * 0.7, a1), P(x, r * 0.7, a0), wall, 0, 0, { x: -sx, y: 0, z: 0 });
    }
  }
  // Inner face: dark hub.
  const inner: V3[] = [];
  for (let i = 0; i < segs; i++) inner.push(P(-w / 2 + 0.001, r * 0.7, (i / segs) * Math.PI * 2));
  bd.poly(inner, dark, 0, 0, { x: 1, y: 0, z: 0 });
  // Rim face, slightly recessed, patterned so the spin reads.
  const xr = w / 2 - 0.015;
  const rings = [0, r * 0.18, r * 0.48, r * 0.7];
  const spokes = spec.rim === 'five' ? 5 : spec.rim === 'mesh' ? 14 : spec.rim === 'turbine' ? 9 : spec.rim === 'steel' ? 6 : spec.rim === 'center' ? 10 : 8;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const am = ((i + 0.5) / segs) * spokes;
    const onSpoke = spec.rim === 'turbine' ? (am + 0.3) % 1 < 0.45 : spec.rim === 'mesh' ? am % 1 < 0.5 : am % 1 < 0.42;
    for (let k = 0; k < 3; k++) {
      const x = xr - (k === 1 ? 0.03 : 0);
      let c: RGB;
      if (k === 0) c = shade(rim, 0.85);
      else if (k === 1) {
        if (spec.rim === 'cap') c = shade(rim, i % 2 ? 0.95 : 1.05);
        else if (spec.rim === 'steel') c = onSpoke ? dark : shade(rim, 0.9);
        else if (spec.rim === 'center') c = onSpoke ? shade(rim, 0.75) : rim;
        else c = onSpoke ? rim : dark;
      } else c = rim;
      bd.quad(P(x, rings[k], a0), P(x, rings[k], a1), P(x, rings[k + 1], a1), P(x, rings[k + 1], a0), c, 0, 0, { x: -1, y: 0, z: 0 });
    }
  }
  // Hub nut and centre cap.
  bd.cyl('x', xr + 0.01, 0, 0, r * 0.1, 0.03, 8, shade(rim, 0.7), true, rim);
  return bd.build();
}

const cache = new Map<string, ModelGeo>();

/** Template geometry for a model, built once and cloned per vehicle. */
export function modelGeo(spec: VehicleSpec): ModelGeo {
  const key = `${spec.id}|${tuneKey(spec.tune)}`;
  let m = cache.get(key);
  if (!m) cache.set(key, (m = spec.cls === 'moto' ? buildMoto(spec) : buildModel(spec)));
  return m;
}

import * as THREE from 'three';
import { LK, VBuilder, rgb, shade, type RGB, type V3 } from './VBuilder';
import { buildWheel, type ModelGeo } from './VehicleModel';
import type { VehicleSpec } from '@/world/vehicles/catalog';

/** Where the rider sits (body space): seat top height and z. */
export function riderSeat(spec: VehicleSpec): { y: number; z: number } {
  if (spec.extras.includes('cruiser')) return { y: 0.74, z: -0.3 };
  if (spec.extras.includes('scooter')) return { y: 0.8, z: -0.18 };
  return { y: 0.88, z: -0.22 };
}

const PAINT: RGB = [1, 1, 1];
const STEEL = rgb(0xb8bcc2);
const CHROME = rgb(0xe6e9ee);
const DARK = rgb(0x24242a);
const BLACK = rgb(0x141418);
const SEAT = rgb(0x1c1a1e);
const GLASS = rgb(0x6f8fa8);
const LAMP: Record<string, RGB> = { head: rgb(0xfff4d0), tail: rgb(0xd8262b), brake: rgb(0xff3030), indL: rgb(0xffa020), indR: rgb(0xffa020) };

/** A square-section bar from a to b. */
function beam(bd: VBuilder, a: V3, b: V3, t: number, color: RGB, pk = 0): void {
  const d = new THREE.Vector3(b.x - a.x, b.y - a.y, b.z - a.z);
  const len = d.length();
  if (len < 1e-4) return;
  d.normalize();
  const up = Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const u = new THREE.Vector3().crossVectors(d, up).normalize().multiplyScalar(t / 2);
  const v = new THREE.Vector3().crossVectors(u, d).normalize().multiplyScalar(t / 2);
  const P = (o: V3, su: number, sv: number): V3 => ({ x: o.x + u.x * su + v.x * sv, y: o.y + u.y * su + v.y * sv, z: o.z + u.z * su + v.z * sv });
  const ref = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
  const corners: [number, number][] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  for (let i = 0; i < 4; i++) {
    const [s0, t0] = corners[i];
    const [s1, t1] = corners[(i + 1) % 4];
    bd.quad(P(a, s0, t0), P(a, s1, t1), P(b, s1, t1), P(b, s0, t0), i === 0 ? shade(color, 0.75) : color, pk, 0, ref);
  }
  bd.poly(corners.map(([s, q]) => P(a, s, q)), color, pk, 0, ref);
  bd.poly(corners.map(([s, q]) => P(b, s, q)), color, pk, 0, ref);
}

/** A tapered block: a side profile (y, z points) extruded across ±hw (narrower on top by `top`). */
function profile(bd: VBuilder, pts: [number, number][], hw: number, color: RGB, pk = 0, top = 1): void {
  const n = pts.length;
  const ymid = pts.reduce((a, p) => a + p[0], 0) / n;
  const ref = { x: 0, y: ymid, z: pts.reduce((a, p) => a + p[1], 0) / n };
  const W = (y: number) => (y > ymid ? hw * top : hw);
  const L = pts.map(([y, z]) => ({ x: W(y), y, z }));
  const R = pts.map(([y, z]) => ({ x: -W(y), y, z }));
  bd.poly(L, color, pk, 0, ref);
  bd.poly(R, color, pk, 0, ref);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    bd.quad(L[i], L[j], R[j], R[i], color, pk, 0, ref);
  }
}

/**
 * Motorcycles: frame, fork, tank, seat, engine and exhaust from bars and
 * extruded profiles, in three flavours picked by the spec's extras — a
 * faired sport bike, a long low cruiser in chrome, and a step-through scooter.
 */
export function buildMoto(spec: VehicleSpec): ModelGeo {
  const bd = new VBuilder();
  const has = (e: string) => spec.extras.includes(e);
  const [zf, zr] = spec.axles;
  const rF = spec.wheelR;
  const rR = spec.wheelR;
  const seat = riderSeat(spec);
  const cruiser = has('cruiser');
  const scooter = has('scooter');
  // Steering head: up and back from the front hub (rake).
  const rake = cruiser ? 0.5 : scooter ? 0.3 : 0.38;
  const headY = cruiser ? 0.95 : scooter ? 0.92 : 0.9;
  const head: V3 = { x: 0, y: headY, z: zf - (headY - rF) * Math.tan(rake) };
  const pivot: V3 = { x: 0, y: rR + 0.12, z: zr + (scooter ? 0.42 : 0.55) };

  // Fork legs and triple clamp.
  for (const sx of [1, -1]) beam(bd, { x: sx * 0.07, y: rF, z: zf }, { x: sx * 0.07, y: head.y + 0.05, z: head.z }, cruiser ? 0.06 : 0.05, cruiser ? CHROME : STEEL);
  bd.box(-0.1, head.y + 0.03, head.z - 0.05, 0.1, head.y + 0.08, head.z + 0.05, DARK);
  // Handlebars.
  const barY = head.y + (cruiser ? 0.22 : scooter ? 0.1 : 0.06);
  const barZ = head.z - (cruiser ? 0.12 : 0.02);
  const barW = cruiser ? 0.42 : scooter ? 0.3 : 0.3;
  if (cruiser) {
    for (const sx of [1, -1]) beam(bd, { x: sx * 0.08, y: head.y + 0.06, z: head.z }, { x: sx * 0.12, y: barY, z: barZ }, 0.03, CHROME);
    beam(bd, { x: -barW, y: barY, z: barZ - 0.08 }, { x: barW, y: barY, z: barZ - 0.08 }, 0.03, CHROME);
  } else beam(bd, { x: -barW, y: barY, z: barZ }, { x: barW, y: barY, z: barZ }, 0.03, DARK);
  for (const sx of [1, -1]) {
    bd.box(sx * barW - 0.05, barY - 0.025, barZ - 0.025 - (cruiser ? 0.08 : 0), sx * barW + 0.05, barY + 0.025, barZ + 0.025 - (cruiser ? 0.08 : 0), BLACK);
    // Mirrors on stalks.
    beam(bd, { x: sx * (barW - 0.06), y: barY, z: barZ }, { x: sx * (barW + 0.02), y: barY + 0.16, z: barZ + 0.02 }, 0.015, DARK);
    bd.box(sx * (barW + 0.02) - 0.04, barY + 0.15, barZ, sx * (barW + 0.02) + 0.04, barY + 0.2, barZ + 0.03, DARK);
  }
  // Front mudguard.
  bd.box(-0.07, rF * 2 + 0.02, zf - rF * 0.6, 0.07, rF * 2 + 0.05, zf + rF * 0.55, scooter ? PAINT : DARK, scooter ? 1 : 0);

  if (scooter) {
    // Leg shield, floorboard and the rounded rear body over the engine.
    profile(bd, [[0.32, head.z - 0.02], [head.y + 0.02, head.z - 0.06], [head.y - 0.05, head.z - 0.2], [0.42, head.z - 0.24]], 0.2, PAINT, 1, 0.75);
    bd.box(-0.17, 0.26, pivot.z - 0.02, 0.17, 0.32, head.z - 0.2, BLACK);
    profile(bd, [[0.3, pivot.z], [seat.y - 0.06, pivot.z + 0.05], [seat.y - 0.04, zr - 0.1], [0.62, zr - 0.32], [0.38, zr - 0.25]], 0.17, PAINT, 1, 0.85);
    bd.box(-0.13, seat.y - 0.05, zr - 0.08, 0.13, seat.y + 0.04, pivot.z + 0.05, SEAT);
    // Engine and swingarm on the left, a small exhaust on the right.
    bd.box(0.04, rR - 0.08, zr - 0.05, 0.14, rR + 0.1, pivot.z, DARK);
    bd.cyl('z', -0.12, rR, zr + 0.1, 0.04, 0.34, 8, CHROME);
    // Front basket / headlamp housing and a top box.
    bd.box(-0.09, head.y - 0.06, head.z + 0.0, 0.09, head.y + 0.06, head.z + 0.1, PAINT, 1);
    if (has('topbox')) bd.box(-0.16, seat.y + 0.02, zr - 0.45, 0.16, seat.y + 0.28, zr - 0.08, DARK);
    bd.box(-0.12, 0.62, zr - 0.38, 0.12, 0.66, zr - 0.05, DARK);
  } else {
    // Frame rails from the head down to the swingarm pivot.
    for (const sx of [1, -1]) {
      beam(bd, { x: sx * 0.06, y: head.y - 0.02, z: head.z - 0.03 }, { x: sx * 0.11, y: pivot.y + 0.18, z: pivot.z + 0.02 }, 0.06, cruiser ? BLACK : shade(STEEL, 0.8));
      beam(bd, { x: sx * 0.11, y: pivot.y + 0.18, z: pivot.z }, { x: sx * 0.11, y: pivot.y - 0.04, z: pivot.z }, 0.06, cruiser ? BLACK : shade(STEEL, 0.8));
      // Swingarm to the rear hub.
      beam(bd, { x: sx * 0.1, y: pivot.y, z: pivot.z }, { x: sx * 0.09, y: rR, z: zr }, 0.05, cruiser ? CHROME : DARK);
      // Rear shock.
      beam(bd, { x: sx * 0.1, y: rR + 0.05, z: zr + 0.12 }, { x: sx * 0.08, y: seat.y - 0.08, z: zr + 0.35 }, 0.035, cruiser ? CHROME : rgb(0xd8a020));
    }
    // Engine.
    const ez = (head.z + pivot.z) / 2;
    bd.box(-0.13, 0.22, ez - 0.22, 0.13, 0.5, ez + 0.2, DARK);
    if (cruiser) {
      // V-twin: two finned cylinders in chrome.
      for (const [dz, lean] of [
        [0.1, 0.45],
        [-0.12, -0.45],
      ] as const) {
        const base = { x: 0, y: 0.48, z: ez + dz };
        const top = { x: 0, y: 0.78, z: ez + dz + Math.sin(lean) * 0.3 };
        beam(bd, base, top, 0.15, CHROME);
        for (let k = 0; k < 4; k++) {
          const t = 0.2 + k * 0.2;
          beam(bd, { x: -0.1, y: base.y + (top.y - base.y) * t, z: base.z + (top.z - base.z) * t }, { x: 0.1, y: base.y + (top.y - base.y) * t, z: base.z + (top.z - base.z) * t }, 0.03, shade(CHROME, 0.8));
        }
      }
      bd.cyl('x', 0.14, 0.34, ez - 0.02, 0.11, 0.04, 12, CHROME);
    } else {
      bd.box(-0.11, 0.5, ez - 0.12, 0.11, 0.68, ez + 0.14, shade(DARK, 1.3));
      bd.cyl('x', 0.14, 0.34, ez - 0.08, 0.09, 0.04, 10, STEEL);
      bd.box(-0.12, 0.46, ez + 0.18, 0.12, 0.66, ez + 0.24, BLACK); // radiator
    }
    // Tank and seat.
    if (cruiser) {
      profile(bd, [[head.y - 0.06, head.z - 0.08], [head.y + 0.02, head.z - 0.2], [seat.y + 0.03, seat.z + 0.34], [seat.y - 0.12, seat.z + 0.3], [head.y - 0.2, head.z - 0.12]], 0.16, PAINT, 1, 0.7);
      // Stepped saddle and a passenger pad.
      profile(bd, [[seat.y - 0.08, seat.z + 0.3], [seat.y + 0.02, seat.z + 0.22], [seat.y + 0.04, seat.z - 0.1], [seat.y + 0.1, seat.z - 0.22], [seat.y + 0.08, seat.z - 0.42], [seat.y - 0.08, seat.z - 0.42]], 0.17, SEAT, 0, 0.85);
      bd.box(-0.09, rR * 2 + 0.03, zr - rR * 0.9, 0.09, rR * 2 + 0.07, zr + rR * 0.5, PAINT, 1);
      bd.box(-0.11, rR * 2 - 0.1, zr - rR * 0.95, 0.11, rR * 2 + 0.03, zr - rR * 0.7, PAINT, 1);
      if (has('saddlebags'))
        for (const sx of [1, -1]) {
          const x0 = sx * 0.17;
          const x1 = sx * 0.34;
          bd.box(Math.min(x0, x1), 0.42, zr - 0.15, Math.max(x0, x1), 0.72, zr + 0.3, rgb(0x3a2418));
          bd.box(Math.min(x0, x1) - 0.005, 0.66, zr - 0.16, Math.max(x0, x1) + 0.005, 0.73, zr + 0.31, rgb(0x2a1a10));
        }
      // Floorboards and fat exhaust pipes on the right.
      for (const sx of [1, -1]) bd.box(sx > 0 ? 0.15 : -0.32, 0.26, ez + 0.1, sx > 0 ? 0.32 : -0.15, 0.29, ez + 0.36, BLACK);
      for (const dy of [0, 0.1]) beam(bd, { x: -0.16, y: 0.3 + dy, z: ez }, { x: -0.2, y: 0.34 + dy, z: zr - 0.42 }, 0.07, CHROME);
      // Windscreen-less, round lamp with a chrome bucket.
      bd.cyl('z', 0, head.y - 0.02, head.z + 0.14, 0.11, 0.12, 12, CHROME, true, CHROME);
    } else {
      profile(bd, [[head.y - 0.05, head.z - 0.06], [head.y + 0.05, head.z - 0.16], [seat.y + 0.1, seat.z + 0.38], [seat.y - 0.06, seat.z + 0.26], [head.y - 0.22, head.z - 0.12]], 0.17, PAINT, 1, 0.65);
      // Split seat and a pointed tail.
      bd.box(-0.12, seat.y - 0.06, seat.z - 0.2, 0.12, seat.y + 0.02, seat.z + 0.26, SEAT);
      profile(bd, [[seat.y - 0.1, seat.z - 0.18], [seat.y + 0.08, seat.z - 0.22], [seat.y + 0.12, zr - 0.3], [seat.y - 0.02, zr - 0.34], [seat.y - 0.16, zr + 0.05]], 0.12, PAINT, 2, 0.7);
      bd.box(-0.1, seat.y + 0.02, seat.z - 0.5, 0.1, seat.y + 0.08, seat.z - 0.22, SEAT);
      // Hugger and plate.
      bd.box(-0.07, rR * 2 + 0.01, zr - 0.05, 0.07, rR * 2 + 0.04, zr + rR * 0.7, DARK);
      bd.box(-0.1, seat.y - 0.24, zr - 0.33, 0.1, seat.y - 0.1, zr - 0.31, rgb(0xf2f0ea));
      // Underseat exhaust can.
      bd.cyl('z', -0.13, seat.y - 0.18, zr + 0.05, 0.06, 0.42, 8, shade(STEEL, 0.9), true, BLACK);
      beam(bd, { x: -0.08, y: 0.24, z: ez - 0.1 }, { x: -0.13, y: seat.y - 0.18, z: zr + 0.26 }, 0.045, shade(STEEL, 0.8));
      // Foot pegs.
      for (const sx of [1, -1]) bd.box(sx > 0 ? 0.12 : -0.2, 0.36, pivot.z + 0.05, sx > 0 ? 0.2 : -0.12, 0.39, pivot.z + 0.1, DARK);
      if (has('fairing')) {
        // Nose fairing with a smoked screen and a belly pan in the second colour.
        profile(bd, [[head.y - 0.32, head.z + 0.22], [head.y + 0.04, head.z + 0.22], [head.y + 0.14, head.z - 0.02], [head.y - 0.36, head.z - 0.12]], 0.2, PAINT, 1, 0.7);
        profile(bd, [[head.y + 0.12, head.z + 0.02], [head.y + 0.3, head.z - 0.16], [head.y + 0.3, head.z - 0.2], [head.y + 0.1, head.z - 0.04]], 0.13, GLASS);
        bd.box(-0.18, 0.3, ez - 0.2, 0.18, 0.56, head.z - 0.1, PAINT, 1);
        bd.box(-0.14, 0.22, ez - 0.25, 0.14, 0.3, ez + 0.25, PAINT, 2);
      }
    }
  }
  // Lamps.
  for (const l of spec.lamps) {
    const c = LAMP[l.kind] ?? LAMP.tail;
    const d = 0.03;
    const z0 = l.face > 0 ? l.z - d : l.z;
    const z1 = l.face > 0 ? l.z : l.z + d;
    bd.box(l.x - l.w / 2, l.y - l.h / 2, z0, l.x + l.w / 2, l.y + l.h / 2, z1, c, 0, LK[l.kind as keyof typeof LK] ?? 0);
  }
  // Number plate light / fender stays are implied; side stand for parked bikes.
  beam(bd, { x: 0.14, y: 0.3, z: pivot.z + 0.12 }, { x: 0.28, y: 0.02, z: pivot.z + 0.02 }, 0.025, DARK);

  const wheels = spec.axles.map((z, i) => ({ x: 0, z, r: spec.wheelR, steer: i === 0, driven: i > 0, axle: i }));
  const beams = spec.lamps.filter((l) => l.kind === 'head').map((l) => ({ x: l.x, y: l.y, z: l.z }));
  return { body: bd.build(), doors: [], lids: [], wheel: buildWheel(spec), wheels, decals: [], beams };
}

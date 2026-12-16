import type { VehicleSpec } from './catalog';

/** Window slots of a car: windscreen, rear glass, and the four side windows. */
export type WindowId = 'wind' | 'rear' | 'fl' | 'fr' | 'rl' | 'rr';
export const WINDOW_IDS: WindowId[] = ['wind', 'rear', 'fl', 'fr', 'rl', 'rr'];

export type Zone =
  | { kind: 'body' }
  | { kind: 'tire'; i: number }
  | { kind: 'window'; id: WindowId }
  | { kind: 'rider' };

/** Which way the bullet travels in the vehicle's frame (so we know the face it enters). */
export interface Entry {
  /** Local direction of travel (x = left, z = nose). */
  dx: number;
  dz: number;
}

export function isBike(spec: VehicleSpec): boolean {
  return spec.cls === 'moto' || spec.track <= 0;
}

/** Cars with real glass. Trailers, buses' big panes and bikes are handled elsewhere. */
export function hasGlass(spec: VehicleSpec): boolean {
  return !isBike(spec) && spec.cls !== 'trailer';
}

/** Does this vehicle have a window in that slot (box trucks have no rear glass, etc.)? */
export function hasWindow(spec: VehicleSpec, id: WindowId): boolean {
  if (!hasGlass(spec)) return false;
  if (id === 'rear') return !['boxtruck', 'semi', 'bus', 'icecream', 'van', 'ambulance'].includes(spec.cls);
  if (id === 'rl' || id === 'rr') return spec.seats > 2 && !['boxtruck', 'semi', 'pickup', 'icecream'].includes(spec.cls);
  return true;
}

/**
 * Classifies a hit at local point (lx, lz) and height `ly` above the ground.
 * `wheels` are the body's wheel centres (x left, z nose). Pure and cheap.
 */
export function hitZone(spec: VehicleSpec, wheels: { x: number; z: number; r: number }[], lx: number, ly: number, lz: number, _e?: Entry): Zone {
  if (isBike(spec)) {
    if (ly < spec.wheelR * 1.1) {
      let bi = -1;
      let bd = 0.7;
      wheels.forEach((w, i) => {
        const d = Math.abs(w.z - lz);
        if (d < bd) {
          bd = d;
          bi = i;
        }
      });
      if (bi >= 0) return { kind: 'tire', i: bi };
    }
    return ly > spec.body.beltY * 0.9 ? { kind: 'rider' } : { kind: 'body' };
  }
  // Tyres: low hits near a wheel.
  if (ly < spec.wheelR * 1.7) {
    let bi = -1;
    let bd = spec.wheelR + 0.45;
    wheels.forEach((w, i) => {
      const d = Math.hypot(w.x - lx, w.z - lz);
      if (d < bd) {
        bd = d;
        bi = i;
      }
    });
    if (bi >= 0) return { kind: 'tire', i: bi };
  }
  const b = spec.body;
  if (hasGlass(spec) && ly > b.beltY && ly < b.roofY + 0.1) {
    const sideEntry = Math.abs(lx) > spec.width * 0.42;
    if (sideEntry) {
      // Side glass between the windscreen pillar and the rear pillar.
      if (lz > b.zA + 0.1 || lz < b.zC - 0.1) return { kind: 'body' };
      const front = lz > (b.zA + b.zC) / 2 - 0.25;
      const id: WindowId = lx > 0 ? (front ? 'fl' : 'rl') : front ? 'fr' : 'rr';
      return hasWindow(spec, id) ? { kind: 'window', id } : { kind: 'body' };
    }
    // From above or the ends: windscreen, roof, rear glass by where it lands.
    if (lz > b.zA + 0.15) return { kind: 'body' };
    if (lz >= b.zR1 - 0.1) return { kind: 'window', id: 'wind' };
    if (lz >= b.zR2 - 0.1) return { kind: 'body' };
    if (lz >= b.zC - 0.2 && hasWindow(spec, 'rear')) return { kind: 'window', id: 'rear' };
    return { kind: 'body' };
  }
  return { kind: 'body' };
}

/** Picks a plausible zone when we have no precise point (police fire, gamepad). */
export function randomZone(spec: VehicleSpec, wheelCount: number, rnd = Math.random): Zone {
  const r = rnd();
  if (isBike(spec)) return r < 0.25 ? { kind: 'tire', i: Math.floor(rnd() * wheelCount) } : r < 0.6 ? { kind: 'rider' } : { kind: 'body' };
  if (r < 0.22) return { kind: 'tire', i: Math.floor(rnd() * wheelCount) };
  if (r < 0.5) {
    const ids = WINDOW_IDS.filter((id) => hasWindow(spec, id));
    if (ids.length) return { kind: 'window', id: ids[Math.floor(rnd() * ids.length)] };
  }
  return { kind: 'body' };
}

/** Per-vehicle state of what has been shot out. */
export interface DamageState {
  /** One entry per wheel: true once punctured. */
  flat: boolean[];
  windows: Partial<Record<WindowId, boolean>>;
}

export function newDamage(wheelCount: number): DamageState {
  return { flat: new Array(wheelCount).fill(false), windows: {} };
}

/** Handling effect of the damage, in the vehicle's frame. All values are 0..1 unless noted. */
export interface Handling {
  /** Grip lost at the front and rear axle. */
  gripF: number;
  gripR: number;
  /** Extra rolling drag (fraction of weight). */
  drag: number;
  /** Signed pull: positive drifts left. */
  pull: number;
  /** Top speed multiplier. */
  top: number;
  /** Both flats on the same side: the car swings hard that way. */
  veer: number;
}

export function handlingOf(d: DamageState, wheels: { x: number; rear: boolean }[]): Handling {
  let nF = 0;
  let nR = 0;
  let cF = 0;
  let cR = 0;
  let pull = 0;
  let left = 0;
  let right = 0;
  wheels.forEach((w, i) => {
    if (w.rear) cR++;
    else cF++;
    if (!d.flat[i]) return;
    if (w.rear) nR++;
    else nF++;
    const side = w.x >= 0 ? 1 : -1;
    // Flat front tyres drag harder than rear ones.
    pull += side * (w.rear ? 0.45 : 1);
    if (side > 0) left++;
    else right++;
  });
  const flats = nF + nR;
  const win = d.windows;
  const wind = (win.wind ? 0.035 : 0) + (win.rear ? 0.015 : 0);
  const sideN = (win.fl ? 1 : 0) + (win.fr ? 1 : 0) + (win.rl ? 1 : 0) + (win.rr ? 1 : 0);
  const sideBroken = sideN * 0.012;
  // Open glass on one side makes the draught push the car a hair.
  const open = ((win.fl ? 1 : 0) + (win.rl ? 1 : 0) - (win.fr ? 1 : 0) - (win.rr ? 1 : 0)) * 0.12;
  const veer = left >= 2 || right >= 2 ? 1 : 0;
  return {
    gripF: cF ? 0.55 * (nF / cF) : 0,
    gripR: cR ? 0.55 * (nR / cR) : 0,
    drag: flats * 0.045,
    pull: pull * 1 + open,
    top: Math.max(0.35, 1 - flats * 0.12 - wind - sideBroken),
    veer: veer * (left >= 2 ? 1 : -1),
  };
}

/** How many of the punctured wheels sit on the left (+) or right (−)? 2 of one side = veer. */
export function veerSide(d: DamageState, wheels: { x: number }[]): -1 | 0 | 1 {
  let l = 0;
  let r = 0;
  wheels.forEach((w, i) => {
    if (d.flat[i]) (w.x >= 0 ? l++ : r++);
  });
  return l >= 2 ? 1 : r >= 2 ? -1 : 0;
}

/** Window slot a driver sits behind, given which side the wheel is on (left-hand drive). */
export const DRIVER_WINDOW: WindowId = 'fl';

export interface BoxHit {
  lx: number;
  ly: number;
  lz: number;
  /** Local travel direction of the ray (x left, z nose), normalised on the ground plane. */
  dx: number;
  dz: number;
}

/**
 * Where a ray first enters a vehicle's box (local frame; y up from the ground).
 * Origin and direction are in the vehicle's frame. Returns null when it misses.
 */
export function rayBox(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, hw: number, hd: number, top: number): BoxHit | null {
  let t0 = 0;
  let t1 = 1e9;
  const slab = (o: number, d: number, lo: number, hi: number): boolean => {
    if (Math.abs(d) < 1e-9) return o >= lo && o <= hi;
    let a = (lo - o) / d;
    let b = (hi - o) / d;
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, b);
    return t0 <= t1;
  };
  if (!slab(ox, dx, -hw, hw) || !slab(oz, dz, -hd, hd) || !slab(oy, dy, 0.05, top)) return null;
  const h = Math.hypot(dx, dz) || 1;
  return { lx: ox + dx * t0, ly: oy + dy * t0, lz: oz + dz * t0, dx: dx / h, dz: dz / h };
}

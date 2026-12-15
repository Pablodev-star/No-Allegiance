/**
 * Airline routes: the real paths a scheduled aircraft follows from stand to
 * stand. Every leg is a sampled 3D track (rounded corners, altitudes along the
 * way) with a speed limit; the flight moves along it with real acceleration,
 * braking and cornering limits, so pushback, taxi, the take-off roll, the
 * climb, the approach and the landing all play out in the world.
 *
 * Pure (no three.js): the airport drives a FlightState from it.
 */

import { INTL, AURELIA_AIRPORT, gateStand } from './plan';
import type { Port } from './schedule';

export interface P3 {
  x: number;
  y: number;
  z: number;
}

/** A track sampled every metre or so, with distance, heading and curvature at each point. */
export class Track {
  readonly pts: P3[] = [];
  /** Distance along the track at each point. */
  readonly dist: number[] = [];
  readonly length: number;

  constructor(pts: P3[]) {
    let d = 0;
    for (let i = 0; i < pts.length; i++) {
      if (i > 0) {
        const a = pts[i - 1];
        const b = pts[i];
        const step = Math.hypot(b.x - a.x, b.z - a.z);
        if (step < 1e-6) continue;
        d += step;
      }
      this.pts.push(pts[i]);
      this.dist.push(d);
    }
    this.length = d;
  }

  private index(s: number): number {
    const dist = this.dist;
    let lo = 0;
    let hi = dist.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (dist[mid] <= s) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  /** Position at distance s. */
  at(s: number, out: P3 = { x: 0, y: 0, z: 0 }): P3 {
    const n = this.pts.length;
    if (n === 1 || s <= 0) return Object.assign(out, this.pts[0]);
    if (s >= this.length) return Object.assign(out, this.pts[n - 1]);
    const i = this.index(s);
    const a = this.pts[i];
    const b = this.pts[i + 1];
    const k = (s - this.dist[i]) / (this.dist[i + 1] - this.dist[i] || 1);
    out.x = a.x + (b.x - a.x) * k;
    out.y = a.y + (b.y - a.y) * k;
    out.z = a.z + (b.z - a.z) * k;
    return out;
  }

  /** Direction of travel at s (yaw: atan2(dx, dz)). */
  heading(s: number): number {
    const a = this.at(Math.max(0, Math.min(this.length - 2, s - 1)));
    const b = this.at(Math.min(this.length, Math.max(2, s + 1)));
    return Math.atan2(b.x - a.x, b.z - a.z);
  }

  /** Climb angle at s. */
  slope(s: number): number {
    const a = this.at(s - 4);
    const b = this.at(s + 4);
    return Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z) || 1);
  }

  /** Signed curvature at s (1/m; positive turns towards +yaw). */
  curve(s: number, span = 6): number {
    const h0 = this.heading(s - span);
    const h1 = this.heading(s + span);
    return wrap(h1 - h0) / (span * 2);
  }
}

export const wrap = (a: number): number => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};

/**
 * A polyline with its corners rounded off (radius r, or less where the legs
 * are short), sampled about every `step` metres. Heights ease along each leg.
 */
export function rounded(pts: P3[], r: number, step = 1.5): P3[] {
  if (pts.length < 3) return sample(pts, step);
  const out: P3[] = [pts[0]];
  let from = pts[0];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const c = pts[i + 1];
    const l1 = Math.hypot(b.x - a.x, b.z - a.z);
    const l2 = Math.hypot(c.x - b.x, c.z - b.z);
    const u1 = { x: (b.x - a.x) / (l1 || 1), z: (b.z - a.z) / (l1 || 1) };
    const u2 = { x: (c.x - b.x) / (l2 || 1), z: (c.z - b.z) / (l2 || 1) };
    const turn = Math.acos(Math.max(-1, Math.min(1, u1.x * u2.x + u1.z * u2.z)));
    if (turn < 0.01) {
      out.push(...sample([from, b], step).slice(1));
      from = b;
      continue;
    }
    // Tangent length for radius r, limited by the legs.
    const t = Math.min(r * Math.tan(turn / 2), l1 * 0.48, l2 * 0.48);
    const rr = t / Math.tan(turn / 2);
    const p1 = { x: b.x - u1.x * t, y: b.y + (a.y - b.y) * (t / (l1 || 1)), z: b.z - u1.z * t };
    const p2 = { x: b.x + u2.x * t, y: b.y + (c.y - b.y) * (t / (l2 || 1)), z: b.z + u2.z * t };
    out.push(...sample([from, p1], step).slice(1));
    // The arc from p1 to p2.
    const side = u1.x * u2.z - u1.z * u2.x > 0 ? 1 : -1;
    const cx = p1.x - u1.z * rr * side;
    const cz = p1.z + u1.x * rr * side;
    const a0 = Math.atan2(p1.z - cz, p1.x - cx);
    const sweep = turn * side;
    const n = Math.max(2, Math.ceil((rr * turn) / step));
    for (let k = 1; k <= n; k++) {
      const f = k / n;
      const ang = a0 + sweep * f;
      out.push({ x: cx + Math.cos(ang) * rr, y: p1.y + (p2.y - p1.y) * f, z: cz + Math.sin(ang) * rr });
    }
    from = p2;
  }
  out.push(...sample([from, pts[pts.length - 1]], step).slice(1));
  return out;
}

function sample(pts: P3[], step: number): P3[] {
  const out: P3[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / step));
    for (let k = 1; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n, z: a.z + ((b.z - a.z) * k) / n });
  }
  return out;
}

/** A cubic curve, sampled. */
export function bezier(p0: P3, p1: P3, p2: P3, p3: P3, n = 60): P3[] {
  const out: P3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    const k0 = u * u * u;
    const k1 = 3 * u * u * t;
    const k2 = 3 * u * t * t;
    const k3 = t * t * t;
    out.push({ x: p0.x * k0 + p1.x * k1 + p2.x * k2 + p3.x * k3, y: p0.y * k0 + p1.y * k1 + p2.y * k2 + p3.y * k3, z: p0.z * k0 + p1.z * k1 + p2.z * k2 + p3.z * k3 });
  }
  return out;
}

export type LegKind = 'push' | 'taxi' | 'hold' | 'roll' | 'climb' | 'cruise' | 'final' | 'rollout' | 'gone';

export interface Leg {
  kind: LegKind;
  track: Track;
  /** Top speed along the leg (m/s). */
  v: number;
  /** Speed to be at by the end. */
  vEnd: number;
  /** Speeding up and slowing down (m/s²). */
  acc: number;
  dec: number;
  /** Moving backwards (pushback): the nose points against the track. */
  back?: boolean;
  /** On the ground (wheels down, no bank). */
  ground: boolean;
  /** Uses the runway: only one aircraft at a time. */
  runway?: Port;
}

/** Sideways grip on the ground and in the air (m/s²): limits speed in corners. */
const LAT_GROUND = 1.6;

/** Speed limit at s from the leg's top speed, its corners and the stop at its end. */
export function speedLimit(leg: Leg, s: number): number {
  let v = leg.v;
  if (leg.ground && !leg.back) {
    const k = Math.max(Math.abs(leg.track.curve(s)), Math.abs(leg.track.curve(s + 25)) * 0.8, Math.abs(leg.track.curve(s + 50)) * 0.6);
    if (k > 1e-4) v = Math.min(v, Math.max(3.5, Math.sqrt(LAT_GROUND / k)));
  }
  const left = Math.max(0, leg.track.length - s);
  v = Math.min(v, Math.sqrt(leg.vEnd * leg.vEnd + 2 * leg.dec * left));
  return v;
}

export interface RoutePlan {
  legs: Leg[];
  /** Where it ends up parked (yaw = nose). */
  park: { x: number; z: number; yaw: number } | null;
}

const P = (x: number, z: number, y = 0): P3 => ({ x, y, z });

const leg = (kind: LegKind, pts: P3[], o: Partial<Leg> & { v: number; vEnd: number }, r = 0): Leg => ({
  kind,
  track: new Track(r > 0 ? rounded(pts, r) : pts.length > 2 ? pts : sample(pts, 1.5)),
  acc: 1.2,
  dec: 1.4,
  ground: true,
  ...o,
});

// ------------------------------------------------------------ the shuttle

const RWY_I = INTL.runway;
const RWY_A = AURELIA_AIRPORT.runway;
const TAXI_A = AURELIA_AIRPORT.taxiway.z;
/** Where the shuttle parks at Aurelia, and the stands for arrivals. */
export const AURELIA_STANDS = [
  { x: AURELIA_AIRPORT.stand.x, z: AURELIA_AIRPORT.stand.z, yaw: Math.PI },
  { x: 1960, z: AURELIA_AIRPORT.stand.z, yaw: Math.PI },
  { x: 1800, z: AURELIA_AIRPORT.stand.z, yaw: Math.PI },
];

/** Pushback from an intl gate: nose swings to face west along the lane. */
function pushIntl(gate: number): Leg {
  const s = gateStand(gate);
  const zEnd = -548;
  return leg('push', bezier(P(s.x, s.z), P(s.x, s.z - 34), P(s.x + 8, zEnd), P(s.x + 32, zEnd)), { v: 2.6, vEnd: 0, acc: 0.5, dec: 0.5, back: true });
}

/** Out of Westreach eastbound: lane, taxiway, the west end, the roll and the climb. `then` is the climb-out track. */
function departIntl(gate: number, climb: P3[]): Leg[] {
  const s = gateStand(gate);
  const tx = INTL.taxiway;
  const wEnd = INTL.links[0];
  return [
    pushIntl(gate),
    leg('taxi', [P(s.x + 32, -548), P(INTL.apron.x0 - 10, -548), P(INTL.apron.x0 - 10, tx.z), P(wEnd, tx.z), P(wEnd, RWY_I.z + 26)], { v: 12, vEnd: 0, acc: 0.9, dec: 1.3 }, 26),
    leg('roll', rounded([P(wEnd, RWY_I.z + 26), P(wEnd, RWY_I.z), P(RWY_I.x1 - 120, RWY_I.z)], 22), { v: 71, vEnd: 71, acc: 3.4, dec: 3, runway: 'intl' }),
    leg('climb', rounded([P(RWY_I.x1 - 120, RWY_I.z, 0), ...climb], 380, 4), { v: 120, vEnd: 120, acc: 2.2, dec: 1.5, ground: false }),
  ];
}

/** Into Westreach westbound: final from the east, roll-out, off at the middle link, taxi to the gate. */
function arriveIntl(gate: number, from: P3[]): Leg[] {
  const s = gateStand(gate);
  const tx = INTL.taxiway;
  const mid = INTL.links[1];
  const td = RWY_I.x1 - 40;
  return [
    leg('final', rounded([...from, P(RWY_I.x1 + 700, RWY_I.z, 55), P(td, RWY_I.z, 0)], 380, 4), { v: 120, vEnd: 60, acc: 1.5, dec: 1.1, ground: false, runway: 'intl' }),
    leg('rollout', [P(td, RWY_I.z), P(mid + 30, RWY_I.z)], { v: 60, vEnd: 11, acc: 1, dec: 4.4, runway: 'intl' }),
    leg('taxi', [P(mid + 30, RWY_I.z), P(mid, RWY_I.z), P(mid, tx.z), P(s.x, tx.z), P(s.x, s.z)], { v: 12, vEnd: 0, acc: 0.9, dec: 0.9 }, 24),
  ];
}

/** Out of Aurelia westbound: push to the taxiway, east end, roll west. */
function departAurelia(stand: number, climb: P3[]): Leg[] {
  const s = AURELIA_STANDS[stand];
  const eEnd = AURELIA_AIRPORT.links[1];
  return [
    leg('push', bezier(P(s.x, s.z), P(s.x, s.z + 24), P(s.x - 6, TAXI_A), P(s.x - 26, TAXI_A)), { v: 2.6, vEnd: 0, acc: 0.5, dec: 0.5, back: true }),
    leg('taxi', [P(s.x - 26, TAXI_A), P(eEnd, TAXI_A), P(eEnd, RWY_A.z - 22)], { v: 12, vEnd: 0, acc: 0.9, dec: 1.3 }, 24),
    leg('roll', rounded([P(eEnd, RWY_A.z - 22), P(eEnd, RWY_A.z), P(RWY_A.x0 + 80, RWY_A.z)], 20), { v: 71, vEnd: 71, acc: 3.6, dec: 3, runway: 'aurelia' }),
    leg('climb', rounded([P(RWY_A.x0 + 80, RWY_A.z, 0), ...climb], 380, 4), { v: 120, vEnd: 120, acc: 2.2, dec: 1.5, ground: false }),
  ];
}

/** Into Aurelia eastbound: final from the west, roll to the east end, taxi to a stand. */
function arriveAurelia(stand: number, from: P3[]): Leg[] {
  const s = AURELIA_STANDS[stand];
  const eEnd = AURELIA_AIRPORT.links[1];
  const td = RWY_A.x0 + 50;
  return [
    leg('final', rounded([...from, P(RWY_A.x0 - 700, RWY_A.z, 55), P(td, RWY_A.z, 0)], 380, 4), { v: 120, vEnd: 60, acc: 1.5, dec: 1.1, ground: false, runway: 'aurelia' }),
    leg('rollout', [P(td, RWY_A.z), P(eEnd - 30, RWY_A.z)], { v: 60, vEnd: 11, acc: 1, dec: 3.2, runway: 'aurelia' }),
    leg('taxi', [P(eEnd - 30, RWY_A.z), P(eEnd, RWY_A.z), P(eEnd, TAXI_A), P(s.x, TAXI_A), P(s.x, s.z)], { v: 12, vEnd: 0, acc: 0.9, dec: 0.9 }, 22),
  ];
}

/** Westreach → Aurelia. */
export function shuttleOut(gate: number, stand: number): RoutePlan {
  return {
    legs: [...departIntl(gate, [P(-700, RWY_I.z, 110), P(-150, -250, 210)]), ...arriveAurelia(stand, [P(-150, -250, 210), P(450, 380, 190)])],
    park: AURELIA_STANDS[stand],
  };
}

/** Aurelia → Westreach. */
export function shuttleBack(stand: number, gate: number): RoutePlan {
  const g = gateStand(gate);
  return {
    legs: [...departAurelia(stand, [P(1000, RWY_A.z, 110), P(400, 160, 210)]), ...arriveIntl(gate, [P(400, 160, 210), P(-200, -420, 190)])],
    park: { x: g.x, z: g.z, yaw: g.yaw },
  };
}

/** A departure to somewhere off the map: climbs out north-east and is gone. */
export function outbound(gate: number): RoutePlan {
  const legs = departIntl(gate, [P(-700, RWY_I.z, 120), P(-250, -1100, 250), P(250, -2300, 330)]);
  legs.push(leg('gone', [P(250, -2300, 330), P(300, -2500, 340)], { v: 130, vEnd: 130, acc: 1, dec: 1, ground: false }));
  return { legs, park: null };
}

// ------------------------------------------------------------ flying it

export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  speed: number;
  ground: boolean;
  /** Gear wanted down. */
  gear: boolean;
  /** Engine thrust setting 0–1 (for the sound and exhaust). */
  power: number;
}

/** Where a flight is along its plan. */
export class Flight {
  li = 0;
  s = 0;
  v = 0;
  done = false;
  /** Held at the runway (waiting for it to clear). */
  holding = false;
  readonly pose: Pose;
  private tmp: P3 = { x: 0, y: 0, z: 0 };
  private waited = 0;

  constructor(readonly plan: RoutePlan) {
    const first = plan.legs[0];
    const p = first.track.at(0);
    const h = first.track.heading(0);
    this.pose = { x: p.x, y: p.y, z: p.z, yaw: first.back ? h + Math.PI : h, pitch: 0, roll: 0, speed: 0, ground: true, gear: true, power: 0 };
  }

  get leg(): Leg | null {
    return this.plan.legs[this.li] ?? null;
  }

  /** Metres left in the current leg. */
  get left(): number {
    const l = this.leg;
    return l ? l.track.length - this.s : 0;
  }

  /**
   * Moves along. `clear(port)` says whether that runway is free; a flight
   * about to roll waits at the hold line until it is.
   */
  step(dt: number, clear: (port: Port) => boolean = () => true, blocked?: (x: number, z: number, heading: number) => boolean): void {
    const l = this.leg;
    if (!l || this.done) return;
    const pose = this.pose;
    if (blocked && l.ground && l.kind !== 'roll' && l.kind !== 'rollout' && this.waited < 30 && blocked(pose.x, pose.z, l.track.heading(this.s))) {
      // Something parked in the way: brake and wait behind it (not forever:
      // two aircraft nose to nose would never sort it out).
      this.waited += dt;
      this.v = Math.max(0, this.v - 3 * dt);
      this.s = Math.min(l.track.length, this.s + this.v * dt);
      const p = l.track.at(this.s, this.tmp);
      pose.x = p.x;
      pose.z = p.z;
      pose.speed = this.v;
      pose.power = 0.08;
      return;
    }
    if (l.kind === 'roll' && this.s === 0 && this.v < 0.5 && l.runway && !clear(l.runway)) {
      this.holding = true;
      pose.speed = 0;
      pose.power = 0.08;
      return;
    }
    this.holding = false;
    if (this.waited >= 30) this.waited = this.v > 3 ? 0 : this.waited;
    else this.waited = Math.max(0, this.waited - dt * 0.5);
    const lim = speedLimit(l, this.s);
    if (this.v < lim) this.v = Math.min(lim, this.v + l.acc * dt);
    else this.v = Math.max(lim, this.v - l.dec * 1.6 * dt);
    this.s += Math.max(this.v, l.vEnd === 0 ? 0.35 : 0) * dt;
    if (this.s >= l.track.length) {
      const over = this.s - l.track.length;
      this.li++;
      const next = this.leg;
      if (!next) {
        this.s = l.track.length;
        this.done = true;
        this.v = 0;
      } else {
        this.s = next.kind === 'roll' || l.vEnd === 0 ? 0 : over;
        if (l.vEnd === 0) this.v = 0;
      }
    }
    const cur = this.leg ?? l;
    const p = cur.track.at(this.s, this.tmp);
    const h = cur.track.heading(this.s);
    pose.x = p.x;
    pose.z = p.z;
    pose.speed = this.v;
    const yaw = cur.back ? h + Math.PI : h;
    pose.yaw = pose.yaw + wrap(yaw - pose.yaw) * Math.min(1, dt * 8);
    if (cur.ground) {
      pose.y = 0;
      pose.ground = true;
      pose.roll += (0 - pose.roll) * Math.min(1, dt * 3);
      // Nose up at the end of the take-off roll.
      const rot = cur.kind === 'roll' ? Math.max(0, Math.min(1, (this.v - 60) / 10)) * 0.16 : 0;
      pose.pitch += (rot - pose.pitch) * Math.min(1, dt * 2);
      pose.gear = true;
    } else {
      pose.y = p.y;
      pose.ground = false;
      // Bank into the turn, nose follows the climb or descent (a little up on final).
      const k = cur.track.curve(this.s, 20);
      const bank = Math.max(-0.5, Math.min(0.5, Math.atan((this.v * this.v * k) / 9.8)));
      pose.roll += (bank - pose.roll) * Math.min(1, dt * 1.5);
      const climb = cur.track.slope(this.s);
      const flare = cur.kind === 'final' && p.y < 12 ? 0.08 : 0;
      pose.pitch += (climb * 0.9 + (cur.kind === 'final' ? 0.04 : 0.03) + flare - pose.pitch) * Math.min(1, dt * 1.5);
      // Wheels up once climbing away, down again for the approach.
      pose.gear = cur.kind === 'final' ? this.left < 4000 : cur.kind === 'climb' ? p.y < 60 : false;
    }
    pose.power = cur.kind === 'roll' || cur.kind === 'climb' ? 0.95 : cur.kind === 'cruise' || cur.kind === 'gone' ? 0.7 : cur.kind === 'final' ? 0.45 : cur.kind === 'rollout' ? 0.15 : cur.kind === 'push' ? 0.05 : this.v < 1 ? 0.08 : 0.25;
  }

  /** On or about to use this runway (for the runway lock). */
  onRunway(port: Port): boolean {
    const l = this.leg;
    if (!l || this.done) return false;
    if (l.runway !== port) return false;
    if (l.kind === 'roll') return !this.holding;
    if (l.kind === 'final') return this.left < 2600;
    return true;
  }
}

/** Total time a plan takes flown flat out (seconds), roughly, for the timetable. */
export function planTime(plan: RoutePlan, dt = 0.25): number {
  const f = new Flight(plan);
  let t = 0;
  while (!f.done && t < 3600) {
    f.step(dt);
    t += dt;
  }
  return t;
}

import { pointAt, project, type Connector, type Lane, type Path, type RoadNet } from '@/world/roads/RoadNet';
import type { Controls } from './physics';
import type { Vehicle } from './Vehicle';

type Piece = { path: Lane | Connector; s1: number };

export interface TrafficView {
  net: RoadNet;
  /** Signal clock (seconds). */
  time: number;
  /** Vehicles near a point. */
  near(x: number, z: number, r: number): Vehicle[];
  /** Pedestrians crossing near a point (positions). */
  walkers?(x: number, z: number, r: number): { x: number; z: number }[];
}

export interface Destination {
  x: number;
  z: number;
  /** Final parking pose, if the trip ends in a space. */
  park?: { x: number; z: number; yaw: number };
  /** Finish in this exact lane (so a stop is on the kerb side). */
  lane?: number;
}

const isLane = (p: Lane | Connector): p is Lane => (p as Lane).seg !== undefined;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/**
 * An AI driver: follows lanes and junction connectors with pure pursuit,
 * keeps its distance (IDM), stops for lights, stop signs, roundabout traffic
 * and people crossing, signals its turns, and backs out if it gets stuck.
 * It drives through the same physics as the player.
 */
export class Driver {
  private pieces: Piece[] = [];
  private s = 0;
  private recover = 0;
  private stopWait = 0;
  private stopped = false;
  private hornCool = 0;
  /** Honk queued after a cut-off: [delay, length] in seconds. */
  private hornT: [number, number] | null = null;
  private prevGap = Infinity;
  /** Gentle or keen: scales cruising speed and gaps. */
  readonly temper: number;
  dest: Destination | null = null;
  state: 'drive' | 'park' | 'arrived' | 'lost' = 'drive';
  /** Debug/AI: what the driver is waiting for. */
  waiting: '' | 'light' | 'stop' | 'yield' | 'car' | 'walker' = '';
  /** Lanes ahead (for the GPS-like trip display of NPCs). */
  blockedBy: Vehicle | null = null;
  private parkT = 0;
  private parkFrom: { x: number; z: number; yaw: number } | null = null;
  private tmp = { x: 0, z: 0, tx: 0, tz: 1 };
  /** Police in a hurry: scales cruising speed (1 = law-abiding). */
  boost = 1;
  /** Runs red lights, stop signs and yields; doesn't wait for pedestrians. */
  reckless = false;

  constructor(
    private net: RoadNet,
    rand: () => number,
  ) {
    this.temper = 0.86 + rand() * 0.2;
  }

  /** Joins the lane under the vehicle and cruises (random turns). */
  joinNearest(v: Vehicle): boolean {
    const b = v.body;
    const near = this.net.nearestLane(b.x, b.z, 18, Math.sin(b.yaw), Math.cos(b.yaw));
    if (!near) return false;
    this.pieces = [{ path: near.lane, s1: near.lane.len }];
    this.s = near.s;
    this.state = 'drive';
    return true;
  }

  /** Plans a trip; falls back to cruising if there is no route. */
  goTo(v: Vehicle, d: Destination): boolean {
    const b = v.body;
    const r = this.net.routeDrive(b.x, b.z, d.x, d.z, Math.sin(b.yaw), Math.cos(b.yaw), d.lane ?? -1);
    this.dest = d;
    if (!r || !r.steps.length) {
      this.state = 'lost';
      return this.joinNearest(v);
    }
    this.pieces = r.steps.map((st) => ({ path: st.path, s1: st.s1 }));
    this.s = r.steps[0].s0;
    this.state = 'drive';
    return true;
  }

  /** Metres of road left on the current plan. */
  get remaining(): number {
    let len = -this.s;
    for (const pc of this.pieces) len += pc.s1;
    return len;
  }

  get current(): Lane | Connector | null {
    return this.pieces[0]?.path ?? null;
  }

  /** Path points ahead of the car, every `step` metres up to `dist`. */
  private ahead(dist: number, step: number, out: { x: number; z: number; d: number }[]): void {
    out.length = 0;
    let s = this.s;
    let d = 0;
    for (let i = 0; i < this.pieces.length && d <= dist; i++) {
      const pc = this.pieces[i];
      const end = pc.s1;
      while (s <= end && d <= dist) {
        const q = pointAt(pc.path, s, this.tmp);
        out.push({ x: q.x, z: q.z, d });
        s += step;
        d += step;
      }
      s = s - end;
    }
  }

  private extend(): void {
    // Cruising: pick the next connector at random (mostly straight on).
    while (this.pieces.length < 4) {
      const last = this.pieces[this.pieces.length - 1];
      if (!last) return;
      const p = last.path;
      if (isLane(p)) {
        if (!p.out.length) return;
        const opts = p.out.filter((c) => c.turn !== 2);
        const list = opts.length ? opts : p.out;
        const w = list.map((c) => (c.turn === 0 ? 3 : 1));
        let r = Math.random() * w.reduce((a, b) => a + b, 0);
        let pick = list[0];
        for (let i = 0; i < list.length; i++) {
          r -= w[i];
          if (r <= 0) {
            pick = list[i];
            break;
          }
        }
        this.pieces.push({ path: pick, s1: pick.len });
      } else {
        this.pieces.push({ path: p.to, s1: p.to.len });
      }
    }
  }

  private pts: { x: number; z: number; d: number }[] = [];

  update(v: Vehicle, view: TrafficView, dt: number): Controls {
    const b = v.body;
    const c: Controls = { throttle: 0, brake: 0, steer: 0, handbrake: false };
    this.hornCool = Math.max(0, this.hornCool - dt);
    v.horn = false;
    if (this.hornT) {
      this.hornT[0] -= dt;
      if (this.hornT[0] <= 0) {
        v.horn = v.condition === 'ok';
        this.hornT[1] += this.hornT[0];
        this.hornT[0] = 0;
        if (this.hornT[1] <= 0) this.hornT = null;
      }
    }
    if (this.state === 'arrived') {
      c.brake = 1;
      c.handbrake = true;
      return c;
    }
    if (this.state === 'park') return this.parkStep(v, dt, c);
    if (!this.pieces.length) {
      if (!this.joinNearest(v)) {
        c.brake = 1;
        return c;
      }
    }
    if (!this.dest || this.state === 'lost') this.extend();
    const sn = Math.sin(b.yaw);
    const cs = Math.cos(b.yaw);
    const speed = Math.max(0, v.forward);
    // Track progress from the front axle.
    const fx = b.x + sn * b.zf;
    const fz = b.z + cs * b.zf;
    let pc = this.pieces[0];
    let pr = project(pc.path, fx, fz, this.s, 14);
    this.s = Math.max(this.s, pr.s);
    while (this.s >= pc.s1 - 0.4 && this.pieces.length > 1) {
      this.s = Math.max(0, this.s - pc.s1);
      this.pieces.shift();
      pc = this.pieces[0];
      if (!this.dest || this.state === 'lost') this.extend();
      pr = project(pc.path, fx, fz, 0, 14);
      this.s = pr.s;
    }
    // Knocked off the road: find the way back.
    if (pr.d > 9 && this.recover <= 0) {
      if (this.dest && this.state !== 'lost') this.goTo(v, this.dest);
      else this.joinNearest(v);
      pc = this.pieces[0];
      if (!pc) return c;
    }
    // End of the trip.
    if (this.pieces.length === 1 && this.dest && this.state === 'drive' && (this.s >= pc.s1 - 1.5 || (speed < 0.4 && this.s >= pc.s1 - 4))) {
      if (this.dest.park) {
        this.state = 'park';
        this.parkT = 0;
        this.parkFrom = { x: b.x, z: b.z, yaw: b.yaw };
        return this.parkStep(v, dt, c);
      }
      this.state = 'arrived';
      c.brake = 1;
      return c;
    }

    // ------------------------------------------------------------ steering
    const look = 3.2 + speed * 0.38;
    this.ahead(Math.max(look, 42), 2, this.pts);
    const pts = this.pts;
    let tgt = pts[pts.length - 1];
    for (const p of pts)
      if (p.d >= look) {
        tgt = p;
        break;
      }
    // Pure pursuit from the rear axle.
    const rx = b.x + sn * b.zr;
    const rz = b.z + cs * b.zr;
    const dx = tgt.x - rx;
    const dz = tgt.z - rz;
    const lx = dx * cs - dz * sn;
    const lz = dx * sn + dz * cs;
    const L2 = Math.max(1, lx * lx + lz * lz);
    const wb = b.zf - b.zr;
    const delta = Math.atan((2 * wb * lx) / L2);
    c.steer = clamp(delta / v.spec.perf.steer, -1, 1);

    // --------------------------------------------------------------- speed
    const lane = isLane(pc.path) ? pc.path : null;
    let vMax = (lane ? lane.speed : (pc.path as Connector).to.speed * 0.55) * this.temper;
    vMax = Math.min(vMax * this.boost, v.spec.perf.top * Math.min(0.97, 0.8 * this.boost));
    // Bends ahead.
    for (let i = 2; i < pts.length - 2; i++) {
      const a = pts[i - 2];
      const m = pts[i];
      const e = pts[i + 2];
      const ux = m.x - a.x;
      const uz = m.z - a.z;
      const wx = e.x - m.x;
      const wz = e.z - m.z;
      const ang = Math.abs(Math.atan2(ux * wz - uz * wx, ux * wx + uz * wz));
      const k = ang / 4;
      if (k > 0.002) vMax = Math.min(vMax, Math.sqrt((3.2 * Math.min(1.8, this.boost)) / k) + pts[i].d * 0.32);
    }
    // Stop line ahead (lights, stop signs, roundabout yield).
    let stopAt = Infinity;
    this.waiting = '';
    let dLeft = pc.s1 - this.s;
    for (let i = 0; i < (this.reckless ? 0 : Math.min(3, this.pieces.length)); i++) {
      const p = this.pieces[i].path;
      if (i > 0) dLeft += this.pieces[i].s1;
      // A trip that ends part-way along a lane never reaches that lane's junction.
      if (!isLane(p) || p.to < 0 || this.pieces[i].s1 < p.len - 1) continue;
      const next = this.pieces[i + 1]?.path as Connector | undefined;
      const dist = i === 0 ? pc.s1 - this.s : dLeft;
      if (dist > 60) break;
      const ctl = view.net.ctl[p.to];
      if (ctl.control === 'signal') {
        const light = view.net.light(p.to, p.approach, view.time);
        const canStop = dist > (speed * speed) / (2 * 4.5) + 1;
        if (light === 'red' || (light === 'yellow' && canStop)) {
          stopAt = Math.min(stopAt, dist - 1.2);
          this.waiting = 'light';
        }
      } else if (ctl.control === 'stop' && i === 0) {
        if (!this.stopped) {
          stopAt = Math.min(stopAt, dist - 1.2);
          this.waiting = 'stop';
          if (dist < 3 && speed < 0.4) {
            this.stopWait += dt;
            if (this.stopWait > 1.2 && this.boxClear(view, ctl.j.x, ctl.j.z, ctl.j.r, v)) this.stopped = true;
          }
        }
      } else if (ctl.control === 'round' && i === 0 && next && dist < 14) {
        if (!this.ringClear(view, ctl.j.x, ctl.j.z, ctl.j.r, ctl.j.island, next, v)) {
          stopAt = Math.min(stopAt, dist - 0.8);
          this.waiting = 'yield';
        }
      }
      if (i === 0 && ctl.control !== 'stop') this.stopped = false;
      break;
    }
    // The end of the trip is a wall to ease up to, so the car settles rather than brakes late.
    if (this.dest && this.state === 'drive' && this.pieces.length === 1 && !this.dest.park) stopAt = Math.min(stopAt, Math.max(0.01, pc.s1 - this.s + 0.9));
    if (lane === null) {
      this.stopped = false;
      this.stopWait = 0;
    } else if (pc.s1 - this.s > 6) {
      this.stopped = false;
      this.stopWait = 0;
    }
    // Who's in front: anything sitting on our path ahead.
    let gap = Infinity;
    let leadV = 0;
    this.blockedBy = null;
    const near = view.near(b.x, b.z, 48);
    for (const o of near) {
      if (o === v || o === v.trailer || o === v.tractor) continue;
      const ob = o.body;
      const ox = ob.x - b.x;
      const oz = ob.z - b.z;
      if (ox * sn + oz * cs < 0) continue;
      const reach = 1.1 + ob.hw;
      for (const p of pts) {
        if (p.d > 46) break;
        if (Math.abs(p.x - ob.x) > reach + ob.hd || Math.abs(p.z - ob.z) > reach + ob.hd) continue;
        // Distance from path point to the other box.
        const ccos = Math.cos(ob.yaw);
        const ssin = Math.sin(ob.yaw);
        const qx = p.x - ob.x;
        const qz = p.z - ob.z;
        const u = Math.abs(qx * ccos - qz * ssin) - ob.hw;
        const w = Math.abs(qx * ssin + qz * ccos) - ob.hd;
        const dd = Math.hypot(Math.max(0, u), Math.max(0, w));
        if (dd < 1.0) {
          const g = p.d - (b.hd - b.zf) - 0.5;
          if (g < gap) {
            gap = Math.max(0.01, g);
            leadV = Math.max(0, o.forward * (Math.sin(ob.yaw) * sn + Math.cos(ob.yaw) * cs));
            this.blockedBy = o;
          }
          break;
        }
      }
    }
    // People crossing in front.
    if (view.walkers && !this.reckless) {
      for (const w of view.walkers(b.x, b.z, 22)) {
        for (const p of pts) {
          if (p.d > 18) break;
          if (Math.abs(p.x - w.x) < 1.6 && Math.abs(p.z - w.z) < 1.6) {
            const g = p.d - b.hd - 1.5;
            if (g < gap) {
              gap = Math.max(0.01, g);
              leadV = 0;
              this.waiting = 'walker';
            }
            break;
          }
        }
      }
    }
    if (stopAt < gap) {
      gap = Math.max(0.01, stopAt);
      leadV = 0;
    } else if (this.blockedBy) this.waiting = 'car';
    // Intelligent driver model.
    const aMax = clamp((v.spec.perf.power * 1000) / v.spec.perf.mass / 40, 1.2, 3.2);
    const bComf = 3.2;
    const s0 = 2.4;
    const T = 1.15 / this.temper;
    const v0 = Math.max(0.5, vMax);
    const sStar = s0 + speed * T + (speed * (speed - leadV)) / (2 * Math.sqrt(aMax * bComf));
    let acc = aMax * (1 - Math.pow(speed / v0, 4) - (gap < Infinity ? Math.pow(Math.max(0, sStar) / gap, 2) : 0));
    acc = clamp(acc, -9, aMax);
    if (gap < 0.8 && speed < 1) acc = -9;
    if (acc > 0.05) c.throttle = clamp(0.2 + acc / aMax, 0, 1);
    else if (acc < -0.25) c.brake = clamp(-acc / 7, 0.1, 1);
    // Someone pulled out right in front and we had to stand on the brakes (a
    // lead car that was always there, a light or a queue doesn't count): honk.
    if (!this.hornT && this.hornCool <= 0 && !this.reckless && speed > 6 && acc < -5 && stopAt > gap && gap < 24 && this.prevGap > gap + 8 && speed - leadV > 5) {
      this.hornT = [0.2 + Math.random() * 0.35, 0.45 + Math.random() * 0.5];
      this.hornCool = 7;
    }
    this.prevGap = gap;
    if (speed < 0.3 && acc <= 0.05) c.brake = 1;
    // Turn signals for the next junction turn.
    v.indicator = 0;
    for (let i = 0, d = pc.s1 - this.s; i < Math.min(3, this.pieces.length); i++) {
      const p = this.pieces[i].path;
      if (!isLane(p) && (p as Connector).turn !== 0 && (p as Connector).turn !== 2 && d < 38) {
        v.indicator = (p as Connector).turn as -1 | 1;
        break;
      }
      if (i > 0) d += this.pieces[i].s1;
    }
    // Stuck (pushed sideways, wedged into something): back out and try again.
    const wantMove = vMax > 2 && (gap > 7 || gap === Infinity);
    if (this.recover > 0) {
      this.recover -= dt;
      v.body.gear = -1;
      c.throttle = 0.55;
      c.brake = 0;
      c.steer = -c.steer;
      if (this.recover <= 0) v.body.gear = 1;
      return c;
    }
    v.body.gear = 1;
    if (wantMove && speed < 0.5) {
      v.stuck += dt;
      if (v.stuck > 2.5) {
        v.stuck = 0;
        this.recover = 1.4;
      }
    } else v.stuck = Math.max(0, v.stuck - dt);
    // A long wait behind the player: lean on the horn.
    if (this.blockedBy?.occupant === 'player' && speed < 0.5 && this.blockedBy.speed < 0.5) {
      this.stopWait += dt;
      if (this.stopWait > 3 && this.hornCool <= 0) {
        v.horn = true;
        if (this.stopWait > 3.6) {
          this.hornCool = 5;
          this.stopWait = 0;
        }
      }
    }
    return c;
  }

  /** Nobody else is inside the junction disc. */
  private boxClear(view: TrafficView, x: number, z: number, r: number, self: Vehicle): boolean {
    for (const o of view.near(x, z, r + 2)) {
      if (o === self || o.parked) continue;
      if (Math.hypot(o.body.x - x, o.body.z - z) < r && o.speed > 0.5) return false;
    }
    return true;
  }

  /** No one circulating towards our entry point. */
  private ringClear(view: TrafficView, x: number, z: number, r: number, island: number, entry: Connector, self: Vehicle): boolean {
    const e = entry.pts[0];
    const ae = Math.atan2(e.z - z, e.x - x);
    for (const o of view.near(x, z, r + 6)) {
      if (o === self || o.parked) continue;
      const d = Math.hypot(o.body.x - x, o.body.z - z);
      if (d < island || d > r + 1) continue;
      if (o.speed < 0.8) continue;
      let da = Math.atan2(o.body.z - z, o.body.x - x) - ae;
      while (da < 0) da += Math.PI * 2;
      while (da > Math.PI * 2) da -= Math.PI * 2;
      // Circulation runs with decreasing angle: upstream cars have da in (0, ~1.4).
      if (da > 0 && da < 1.5) return false;
    }
    return true;
  }

  /** Eases the car into its space and switches off. */
  private parkStep(v: Vehicle, dt: number, c: Controls): Controls {
    const b = v.body;
    const p = this.dest?.park;
    if (!p || !this.parkFrom) {
      this.state = 'arrived';
      c.brake = 1;
      return c;
    }
    this.parkT = Math.min(1, this.parkT + dt / 3.2);
    const t = this.parkT * this.parkT * (3 - 2 * this.parkT);
    const f = this.parkFrom;
    let dy = p.yaw - f.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    const nx = f.x + (p.x - f.x) * t;
    const nz = f.z + (p.z - f.z) * t;
    b.vx = (nx - b.x) / Math.max(1e-3, dt);
    b.vz = (nz - b.z) / Math.max(1e-3, dt);
    b.x = nx;
    b.z = nz;
    b.yaw = f.yaw + dy * t;
    b.w = 0;
    c.brake = this.parkT >= 1 ? 1 : 0;
    if (this.parkT >= 1) {
      b.vx = b.vz = 0;
      this.state = 'arrived';
    }
    return c;
  }
}

/** Distance along a path at which a point sits (for spawning on lanes). */
export function laneOffsetPoint(p: Path, s: number): { x: number; z: number; yaw: number } {
  const q = pointAt(p, s);
  return { x: q.x, z: q.z, yaw: Math.atan2(q.tx, q.tz) };
}

import { Vehicle } from '@/world/vehicles/Vehicle';
import { VEHICLE_BY_ID, pickPaint, vehicleName, type VehicleSpec } from '@/world/vehicles/catalog';
import type { VehicleSystem } from '@/world/vehicles/VehicleSystem';
import { vehiclePrice } from '@/data/shopStats';
import { TRACK_W, along, gridSlots, nearest, track, type Track } from './track';

export type RallyMode = 'solo' | 'race';
export type RallyLevel = 'club' | 'pro' | 'story';

export interface RallyOptions {
  mode: RallyMode;
  laps: number;
  rivals: number;
  level: RallyLevel;
  /** Story race: the rival to beat (name shown, car id). */
  boss?: { name: string; car: string; paint?: { primary: number; secondary: number } };
}

/** Rival drivers' names, for the leaderboard. */
const NAMES = ['T. Okoro', 'M. Vasquez', 'J. Lindqvist', 'R. Daly', 'S. Moreau', 'K. Haddad', 'P. Ferro', 'L. Brandt'];
const RIVAL_POOL = ['hopper', 'ryu', 'lumen', 'ravager', 'vento', 'outrider', 'tempesta', 'spritz', 'merit'];

interface Runner {
  name: string;
  v: Vehicle;
  /** Samples travelled since the start (continuous, may be negative before the line). */
  prog: number;
  idx: number;
  finished: number | null;
  /** Rival only. */
  ai?: { grip: number; line: number; stuck: number; reverse: number; off: number; seed: number };
}

export interface RallyResult {
  rows: { name: string; car: string; time: number | null; you: boolean }[];
  place: number;
  total: number;
  bestLap: number | null;
  laps: number;
}

const STEP = 2;

/**
 * One rally race round the Gravel Point stage. Tracks everyone's progress
 * along the stage (no cutting across the infield: progress only counts while
 * you follow the course), times laps and sectors, and drives the rivals.
 */
export class RallyRace {
  readonly t: Track = track();
  phase: 'count' | 'race' | 'done' = 'count';
  /** Countdown (5 red lights, then green). */
  count = 4.6;
  clock = 0;
  lapStart = 0;
  lap = 0;
  sector = 1;
  lastLap: number | null = null;
  bestLap: number | null = null;
  /** Split times this lap (seconds since lap start) per sector gate. */
  splits: number[] = [];
  /** Delta vs the reference split at the last gate (+ slower). */
  delta: number | null = null;
  wrongWay = 0;
  offTrack = 0;
  readonly me: Runner;
  readonly rivals: Runner[] = [];
  result: RallyResult | null = null;
  /** Fired on events for sounds / toasts. */
  onEvent: ((e: 'light' | 'go' | 'lap' | 'sector' | 'finish' | 'best', n?: number) => void) | null = null;

  constructor(
    private sys: VehicleSystem,
    car: Vehicle,
    readonly opts: RallyOptions,
    private refSplits: number[],
  ) {
    const n = opts.mode === 'race' ? Math.max(1, Math.min(5, opts.rivals)) : 0;
    const slots = gridSlots(this.t, n + 1);
    // You start at the back of the field.
    const mine = slots[n];
    this.place(car, mine);
    this.me = { name: 'You', v: car, prog: this.progAt(mine.x, mine.z), idx: nearest(this.t, mine.x, mine.z).i, finished: null };
    const specs = this.pickRivals(car.spec, n);
    for (let i = 0; i < n; i++) {
      const boss = opts.boss && i === 0 ? opts.boss : null;
      const spec = VEHICLE_BY_ID[boss?.car ?? specs[i]];
      const at = slots[i];
      const v = new Vehicle(spec, boss?.paint ?? pickPaint(spec, Math.random), at.x, at.z, at.yaw, 1);
      v.mission = true;
      v.occupant = 'ai';
      v.engineOn = true;
      v.controls = { throttle: 0, brake: 1, steer: 0, handbrake: true };
      sys.add(v);
      const grip = opts.level === 'pro' ? 10.2 : opts.level === 'story' ? 8.8 : 8.2;
      this.rivals.push({
        name: boss?.name ?? NAMES[(i * 3 + Math.floor(Math.random() * 8)) % NAMES.length],
        v,
        prog: this.progAt(at.x, at.z),
        idx: nearest(this.t, at.x, at.z).i,
        finished: null,
        ai: { grip: grip * (boss ? 1.04 : 0.94 + Math.random() * 0.1), line: (Math.random() - 0.5) * 2.4, stuck: 0, reverse: 0, off: 0, seed: Math.random() * 10 },
      });
    }
    // Rival names must not repeat.
    const seen = new Set<string>();
    for (const r of this.rivals) {
      let k = 0;
      while (seen.has(r.name)) r.name = NAMES[(NAMES.indexOf(r.name) + 1 + k++) % NAMES.length];
      seen.add(r.name);
    }
  }

  /** Rivals in cars like yours (by price), so a hatchback isn't racing supercars. */
  private pickRivals(spec: VehicleSpec, n: number): string[] {
    const mine = vehiclePrice(spec);
    const pool = RIVAL_POOL.filter((id) => VEHICLE_BY_ID[id]).sort((a, b) => Math.abs(Math.log(vehiclePrice(VEHICLE_BY_ID[a]) / mine)) - Math.abs(Math.log(vehiclePrice(VEHICLE_BY_ID[b]) / mine)));
    const out: string[] = [];
    for (let i = 0; i < n; i++) out.push(pool[i % Math.min(pool.length, 4)]);
    return out;
  }

  private progAt(x: number, z: number): number {
    const nr = nearest(this.t, x, z);
    const m = this.t.pts.length;
    // Behind the line counts as negative progress.
    return nr.i > m / 2 ? nr.i - m : nr.i;
  }

  private place(v: Vehicle, at: { x: number; z: number; yaw: number }): void {
    const b = v.body;
    b.x = at.x;
    b.z = at.z;
    b.yaw = at.yaw;
    b.vx = b.vz = b.w = 0;
    b.y = 0;
  }

  get laps(): number {
    return this.opts.laps;
  }

  get m(): number {
    return this.t.pts.length;
  }

  /** Current lap time. */
  get lapTime(): number {
    return this.phase === 'race' ? this.clock - this.lapStart : 0;
  }

  /** 1-based race position. */
  position(): number {
    const mine = this.me.finished ?? Infinity;
    let p = 1;
    for (const r of this.rivals) {
      if (r.finished !== null) {
        if (r.finished < mine) p++;
      } else if (this.me.finished === null && r.prog > this.me.prog) p++;
    }
    return p;
  }

  /** Follow a runner along the stage; refuses jumps (cutting across the infield). */
  private track(r: Runner): number {
    const b = r.v.body;
    const nr = nearest(this.t, b.x, b.z, r.idx);
    const m = this.m;
    let d = nr.i - r.idx;
    if (d > m / 2) d -= m;
    if (d < -m / 2) d += m;
    if (Math.abs(d) > 14 || nr.d > TRACK_W / 2 + 22) return nr.d;
    r.idx = nr.i;
    r.prog += d;
    return nr.d;
  }

  /** Puts the player's car back on the stage at the last good spot. */
  resetMe(): void {
    const at = along(this.t, this.me.idx, 0, 0);
    this.place(this.me.v, at);
    this.offTrack = 0;
    this.wrongWay = 0;
  }

  update(dt: number, freeze: boolean): void {
    if (this.phase === 'count') {
      const before = Math.ceil(this.count);
      this.count -= dt;
      const now = Math.ceil(this.count);
      for (const r of [this.me, ...this.rivals]) {
        r.v.body.vx = r.v.body.vz = r.v.body.w = 0;
      }
      if (now !== before && now > 0) this.onEvent?.('light', 5 - now);
      if (this.count <= 0) {
        this.phase = 'race';
        this.clock = 0;
        this.lapStart = 0;
        this.onEvent?.('go');
      }
      for (const r of this.rivals) r.v.controls = { throttle: 0, brake: 1, steer: 0, handbrake: true };
      return;
    }
    if (freeze) return;
    this.clock += dt;
    // The player.
    if (this.me.finished === null) {
      const prev = this.me.prog;
      const d = this.track(this.me);
      this.offTrack = d > TRACK_W / 2 + 14 ? this.offTrack + dt : 0;
      this.wrongWay = this.me.prog < prev - 0.01 && this.me.v.speed > 3 ? this.wrongWay + dt : Math.max(0, this.wrongWay - dt * 2);
      this.gates(prev, this.me.prog);
    }
    for (const r of this.rivals) this.drive(r, dt);
    if (this.me.finished !== null && this.phase === 'race') {
      // Wait a moment for the rest, then wrap up (estimating who's still out).
      const allIn = this.rivals.every((r) => r.finished !== null);
      if (allIn || this.clock - this.me.finished > 6) this.finish();
    }
  }

  /** Sector and lap gates crossed between two progress values. */
  private gates(a: number, b: number): void {
    if (b <= a) return;
    const m = this.m;
    const secs = this.t.sectors;
    for (;;) {
      const lapBase = this.lap * m;
      const gate = this.sector < secs.length ? lapBase + secs[this.sector] : lapBase + m;
      if (b < gate) break;
      if (this.sector < secs.length) {
        const split = this.clock - this.lapStart;
        this.splits[this.sector - 1] = split;
        const ref = this.refSplits[this.sector - 1];
        this.delta = ref ? split - ref : null;
        this.sector++;
        this.onEvent?.('sector', this.sector - 1);
      } else {
        const t = this.clock - this.lapStart;
        this.splits[secs.length - 1] = t;
        const ref = this.refSplits[secs.length - 1];
        this.delta = ref ? t - ref : null;
        this.lastLap = t;
        const best = this.bestLap === null || t < this.bestLap;
        if (best) this.bestLap = t;
        this.lap++;
        this.lapStart = this.clock;
        this.sector = 1;
        this.onEvent?.('lap', this.lap);
        if (this.lap >= this.laps) {
          this.me.finished = this.clock;
          this.onEvent?.('finish');
          if (this.rivals.length === 0) this.finish();
          break;
        }
        this.splits = [];
      }
    }
  }

  /** Splits of the lap that just ended (for records), copied before they reset. */
  lapSplits(): number[] {
    return [...this.splits];
  }

  // ---------------------------------------------------------------- rivals

  private drive(r: Runner, dt: number): void {
    const v = r.v;
    const ai = r.ai!;
    const b = v.body;
    if (!v.alive) return;
    const d = this.track(r);
    if (r.finished === null && r.prog >= this.laps * this.m + this.t.sectors[0]) {
      r.finished = this.clock;
    }
    if (r.finished !== null) {
      // Cool-down lap: roll to a stop.
      v.controls = { throttle: 0, brake: Math.min(1, v.speed / 10), steer: 0, handbrake: false };
      if (v.speed < 2) v.controls.handbrake = true;
    }
    // Way off the stage (a big crash): back onto it, out of sight if possible.
    ai.off = d > TRACK_W / 2 + 18 ? ai.off + dt : 0;
    if (ai.off > 4) {
      const at = along(this.t, r.idx, 0, ai.line);
      this.place(v, at);
      ai.off = 0;
      ai.stuck = 0;
    }
    if (r.finished !== null) return;
    const speed = v.speed;
    // Rubber band: harder when behind the player, easier when far ahead.
    const gap = (r.prog - this.me.prog) * STEP;
    const band = this.me.finished !== null ? 1 : gap < -70 ? 1.1 : gap > 140 ? 0.9 : 1;
    const look = 6 + speed * 0.42;
    const tgt = along(this.t, r.idx, look, ai.line * Math.max(0, 1 - Math.abs(this.t.pts[r.idx].k) * 25));
    const sn = Math.sin(b.yaw);
    const cs = Math.cos(b.yaw);
    const rx = b.x + sn * b.zr;
    const rz = b.z + cs * b.zr;
    const dx = tgt.x - rx;
    const dz = tgt.z - rz;
    const lx = dx * cs - dz * sn;
    const lz = dx * sn + dz * cs;
    const L2 = Math.max(1, lx * lx + lz * lz);
    const wb = b.zf - b.zr;
    let steer = Math.max(-1, Math.min(1, Math.atan((2 * wb * lx) / L2) / v.spec.perf.steer));
    // Corner speed from the tightest bend in braking distance.
    const reach = Math.ceil((10 + speed * 1.7) / STEP);
    let kmax = 0;
    for (let k = 0; k < reach; k++) kmax = Math.max(kmax, Math.abs(this.t.pts[(r.idx + k) % this.m].k));
    const vmax = Math.min(60, Math.sqrt((ai.grip * band) / Math.max(1e-3, kmax)));
    const throttle = speed < vmax ? 1 : speed < vmax + 1.5 ? 0.3 : 0;
    const brake = speed > vmax + 1.5 ? Math.min(1, (speed - vmax) / 5) : 0;
    // Stuck against something: back off and try again.
    if (ai.reverse > 0) {
      ai.reverse -= dt;
      v.controls = { throttle: 0.7, brake: 0, steer: -steer, handbrake: false };
      b.gear = -1;
      if (ai.reverse <= 0) b.gear = 1;
      return;
    }
    ai.stuck = speed < 1.2 && this.phase === 'race' ? ai.stuck + dt : 0;
    if (ai.stuck > 1.8) {
      ai.stuck = 0;
      ai.reverse = 1.1;
    }
    // A little wobble so they don't look like trains.
    steer = Math.max(-1, Math.min(1, steer + Math.sin(this.clock * 1.3 + ai.seed) * 0.03));
    if (b.gear !== 1) b.gear = 1;
    v.controls = { throttle, brake, steer, handbrake: false };
  }

  /** Everyone's final standing; rivals still running get an estimated time. */
  private finish(): void {
    if (this.phase === 'done') return;
    this.phase = 'done';
    const total = this.laps * this.m;
    const rows = [this.me, ...this.rivals].map((r) => {
      let time = r.finished;
      if (time === null && r !== this.me) {
        const pace = Math.max(1, r.prog) / Math.max(1, this.clock);
        time = this.clock + Math.max(0, total - r.prog) / Math.max(0.5, pace);
      }
      return { name: r.name, car: vehicleName(r.v.spec), time, you: r === this.me };
    });
    rows.sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity));
    this.result = { rows, place: rows.findIndex((r) => r.you) + 1, total: this.me.finished ?? 0, bestLap: this.bestLap, laps: this.laps };
    this.onEvent?.('finish', this.result.place);
  }

  /** Gives up (left the car, menu): no result. */
  abort(): void {
    this.phase = 'done';
  }

  dispose(): void {
    for (const r of this.rivals) if (r.v.view && r.v.occupant !== 'player') this.sys.remove(r.v);
  }
}

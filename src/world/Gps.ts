import type { RoadNet, Route, P2, Connector } from './roads/RoadNet';

export interface GpsCue {
  /** Distance along the route where it happens. */
  at: number;
  kind: 'left' | 'right' | 'uturn' | 'light' | 'arrive';
}

export interface GpsView {
  mode: 'walk' | 'drive';
  /** Metres left. */
  remaining: number;
  /** Game minutes left (expected waits at lights included). */
  minutes: number;
  /** Traffic lights still ahead. */
  lights: number;
  /** Next manoeuvre and how far away it is. */
  next: GpsCue | null;
  nextIn: number;
  recalculating: boolean;
}

/** Walking pace and driving pace in metres per real second, for the ETA. */
const PACE = { walk: 4.6, drive: 11 };

/**
 * Turn-by-turn navigation to the player's waypoint: picks a pavement route
 * on foot and a lane route by car (expected waits at lights included),
 * tracks progress, calls out turns and lights, and recalculates when the
 * player leaves the route.
 */
export class Gps {
  route: Route | null = null;
  private cum: number[] = [];
  private cues: GpsCue[] = [];
  private idx = 0;
  private along = 0;
  private target: P2 | null = null;
  private mode: 'walk' | 'drive' = 'walk';
  private off = 0;
  private cooldown = 0;
  private announced = new Set<string>();
  recalculating = false;
  /** Called with a short spoken-style warning ("Turn left in 150 m"). */
  onCue?: (text: string, urgent: boolean) => void;

  constructor(private net: RoadNet) {}

  /** Plans (or re-plans) a route. */
  plan(from: P2, heading: number, to: P2, mode: 'walk' | 'drive'): void {
    this.target = { ...to };
    this.mode = mode;
    const r =
      mode === 'drive' ? this.net.routeDrive(from.x, from.z, to.x, to.z, Math.sin(heading), Math.cos(heading)) : this.net.routeWalk(from.x, from.z, to.x, to.z);
    this.route = r;
    this.idx = 0;
    this.along = 0;
    this.off = 0;
    this.cooldown = 1.5;
    this.announced.clear();
    this.cum = [0];
    this.cues = [];
    if (!r) return;
    for (let i = 1; i < r.line.length; i++) this.cum.push(this.cum[i - 1] + Math.hypot(r.line[i].x - r.line[i - 1].x, r.line[i].z - r.line[i - 1].z));
    const total = this.cum[this.cum.length - 1];
    if (mode === 'drive' && r.steps.length) {
      // Manoeuvres from the junction connectors along the way.
      let acc = Math.hypot(r.line[1].x - r.line[0].x, r.line[1].z - r.line[0].z);
      for (const st of r.steps) {
        const c = st.path as Connector;
        if (c.turn !== undefined) {
          if (c.turn === 1) this.cues.push({ at: acc, kind: 'left' });
          else if (c.turn === -1) this.cues.push({ at: acc, kind: 'right' });
          else if (c.turn === 2) this.cues.push({ at: acc, kind: 'uturn' });
          if (c.junction >= 0 && this.net.ctl[c.junction]?.control === 'signal') this.cues.push({ at: acc - 1, kind: 'light' });
        }
        acc += st.s1 - st.s0;
      }
    } else {
      // On foot: bends in the pavement line.
      for (let i = 1; i < r.line.length - 1; i++) {
        const a = r.line[i - 1];
        const b = r.line[i];
        const c = r.line[i + 1];
        const t0 = Math.atan2(b.x - a.x, b.z - a.z);
        const t1 = Math.atan2(c.x - b.x, c.z - b.z);
        let d = t1 - t0;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        if (Math.abs(d) > 0.9 && Math.hypot(c.x - b.x, c.z - b.z) > 3) {
          const last = this.cues[this.cues.length - 1];
          if (!last || this.cum[i] - last.at > 20) this.cues.push({ at: this.cum[i], kind: d > 0 ? 'left' : 'right' });
        }
      }
    }
    this.cues.sort((a, b) => a.at - b.at);
    this.cues.push({ at: total, kind: 'arrive' });
  }

  clear(): void {
    this.route = null;
    this.target = null;
    this.cues = [];
  }

  /** Follows the player along the route; re-plans when they stray or switch between walking and driving. */
  update(dt: number, pos: P2, heading: number, target: P2 | null, mode: 'walk' | 'drive'): void {
    this.cooldown -= dt;
    if (!target) {
      if (this.route) this.clear();
      return;
    }
    const moved = !this.target || Math.hypot(this.target.x - target.x, this.target.z - target.z) > 1;
    if (moved || mode !== this.mode) {
      this.plan(pos, heading, target, mode);
      return;
    }
    const r = this.route;
    if (!r) {
      if (this.cooldown <= 0) this.plan(pos, heading, target, mode);
      return;
    }
    // Nearest point on the line, searching a window ahead of the last one.
    let best = Infinity;
    let bi = this.idx;
    let bt = 0;
    const end = Math.min(r.line.length - 1, this.idx + 40);
    for (let i = Math.max(0, this.idx - 3); i < end; i++) {
      const a = r.line[i];
      const b = r.line[i + 1];
      const vx = b.x - a.x;
      const vz = b.z - a.z;
      const l2 = vx * vx + vz * vz || 1;
      const t = Math.max(0, Math.min(1, ((pos.x - a.x) * vx + (pos.z - a.z) * vz) / l2));
      const d = Math.hypot(a.x + vx * t - pos.x, a.z + vz * t - pos.z);
      if (d < best) {
        best = d;
        bi = i;
        bt = t;
      }
    }
    this.idx = bi;
    this.along = this.cum[bi] + (this.cum[bi + 1] - this.cum[bi]) * bt;
    const limit = mode === 'drive' ? 24 : 16;
    this.off = best > limit ? this.off + dt : 0;
    this.recalculating = this.off > 1.2;
    if (this.recalculating && this.cooldown <= 0) {
      this.onCue?.('Recalculating', false);
      this.plan(pos, heading, target, mode);
    }
    // Call-outs at fixed distances before each manoeuvre.
    const v = this.view();
    if (v?.next && this.onCue) {
      const n = v.next;
      const key = (d: number) => `${n.kind}@${Math.round(n.at)}:${d}`;
      const far = mode === 'drive' ? 160 : 40;
      const near = mode === 'drive' ? 45 : 12;
      const name = n.kind === 'left' ? 'Turn left' : n.kind === 'right' ? 'Turn right' : n.kind === 'uturn' ? 'Make a U-turn' : n.kind === 'light' ? 'Traffic light ahead' : 'Arriving at your waypoint';
      if (v.nextIn < far && v.nextIn > near && !this.announced.has(key(far))) {
        this.announced.add(key(far));
        this.onCue(`${name} in ${Math.round(v.nextIn / 10) * 10} m`, false);
      } else if (v.nextIn <= near && !this.announced.has(key(near))) {
        this.announced.add(key(near));
        this.announced.add(key(far));
        this.onCue(n.kind === 'arrive' ? 'Arriving at your waypoint' : `${name} now`, true);
      }
    }
  }

  view(): GpsView | null {
    const r = this.route;
    if (!r) return null;
    const total = this.cum[this.cum.length - 1] || r.length;
    const remaining = Math.max(0, total - this.along);
    const next = this.cues.find((c) => c.at > this.along + 2 && c.kind !== 'light') ?? null;
    const lights = this.cues.filter((c) => c.kind === 'light' && c.at > this.along).length;
    // Scale the planner's estimate by what is left; waits at lights come from the planner.
    const share = total > 0 ? remaining / total : 0;
    const seconds = Math.max(r.eta * share, remaining / PACE[this.mode]);
    return { mode: this.mode, remaining, minutes: seconds, lights, next, nextIn: next ? next.at - this.along : 0, recalculating: this.recalculating };
  }

  /** The part of the route still ahead (for drawing). */
  ahead(): P2[] {
    const r = this.route;
    if (!r) return [];
    return r.line.slice(this.idx + 1);
  }
}

/** Estimated travel in game minutes (1 real second = 1 game minute) for the map's route preview. */
export function estimate(net: RoadNet, from: P2, to: P2): { walk: { m: number; min: number; lights: number } | null; drive: { m: number; min: number; lights: number } | null } {
  const w = net.routeWalk(from.x, from.z, to.x, to.z);
  const d = net.routeDrive(from.x, from.z, to.x, to.z);
  return {
    walk: w ? { m: w.length, min: Math.max(w.eta, w.length / PACE.walk), lights: w.lights } : null,
    drive: d ? { m: d.length, min: Math.max(d.eta, d.length / PACE.drive), lights: d.lights } : null,
  };
}

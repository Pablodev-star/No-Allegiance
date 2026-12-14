import type { CityData, Junction, RoadSeg } from '@/world/map/types';
import type { RoadType } from '@/world/map/layout';
import { SpatialGrid } from '@/world/map/geom';
import { HALF } from '@/world/map/layout';

export interface P2 {
  x: number;
  z: number;
}

/** A polyline with cumulative lengths. */
export interface Path {
  pts: P2[];
  cum: number[];
  len: number;
}

export interface Lane extends Path {
  id: number;
  seg: number;
  /** 1 = from the road's start (a) to its end (b). */
  dir: 1 | -1;
  /** 0 is the lane next to the centre line. */
  index: number;
  offset: number;
  speed: number;
  type: RoadType;
  /** Junction indices at the lane's start and end (−1 = none). */
  from: number;
  to: number;
  /** Which approach of the `to` junction this lane belongs to (−1 = none). */
  approach: number;
  out: Connector[];
}

export interface Connector extends Path {
  id: number;
  from: Lane;
  to: Lane;
  junction: number;
  /** −1 right, 0 straight, 1 left, 2 U-turn. */
  turn: -1 | 0 | 1 | 2;
}

export type Control = 'signal' | 'stop' | 'round' | 'none';
export type Light = 'green' | 'yellow' | 'red';

export interface JunctionCtl {
  j: Junction;
  index: number;
  control: Control;
  /** Arriving roads, sorted by angle; each gets its own green. */
  approaches: { seg: number; dir: 1 | -1; angle: number; x: number; z: number; nx: number; nz: number; half: number }[];
  offset: number;
  green: number;
  cycle: number;
}

export type Surface = 'road' | 'walk' | 'off';

const LANES: Record<RoadType, number[]> = {
  highway: [3.35, 7.1],
  avenue: [2.3],
  street: [2.25],
  rural: [1.8],
  dirt: [1.2],
};
export const SPEED: Record<RoadType, number> = { highway: 27, avenue: 16, street: 12.5, rural: 20, dirt: 9 };
const YELLOW = 2.6;
const ALL_RED = 1.4;
const WALK = 6;

function makePath(pts: P2[]): Path {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  return { pts, cum, len: cum[cum.length - 1] };
}

/** Point and unit tangent at distance s along a path. */
export function pointAt(p: Path, s: number, out: { x: number; z: number; tx: number; tz: number } = { x: 0, z: 0, tx: 0, tz: 1 }): { x: number; z: number; tx: number; tz: number } {
  const { pts, cum } = p;
  if (s <= 0) s = 0;
  if (s >= p.len) s = p.len;
  let lo = 0;
  let hi = cum.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (cum[m] <= s) lo = m;
    else hi = m;
  }
  const a = pts[lo];
  const b = pts[Math.min(lo + 1, pts.length - 1)];
  const l = cum[Math.min(lo + 1, pts.length - 1)] - cum[lo] || 1;
  const t = Math.min(1, Math.max(0, (s - cum[lo]) / l));
  out.x = a.x + (b.x - a.x) * t;
  out.z = a.z + (b.z - a.z) * t;
  out.tx = (b.x - a.x) / l;
  out.tz = (b.z - a.z) / l;
  return out;
}

/** Closest distance along the path to (x, z), searched near `hint`. */
export function project(p: Path, x: number, z: number, hint = -1, window = 30): { s: number; d: number } {
  let best = Infinity;
  let bestS = 0;
  const { pts, cum } = p;
  let i0 = 0;
  let i1 = pts.length - 1;
  if (hint >= 0) {
    while (i0 < pts.length - 1 && cum[i0 + 1] < hint - window) i0++;
    i1 = i0;
    while (i1 < pts.length - 1 && cum[i1] < hint + window) i1++;
  }
  for (let i = i0; i < i1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2));
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    const d = (x - px) ** 2 + (z - pz) ** 2;
    if (d < best) {
      best = d;
      bestS = cum[i] + Math.sqrt(l2) * t;
    }
  }
  return { s: bestS, d: Math.sqrt(best) };
}

function offsetLine(pts: P2[], off: number): P2[] {
  // Offset to the right of the direction of travel: right = (−dz, dx).
  const out: P2[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l = Math.hypot(dx, dz) || 1;
    out.push({ x: pts[i].x + (-dz / l) * off, z: pts[i].z + (dx / l) * off });
  }
  return out;
}

function trim(pts: P2[], from: number, to: number): P2[] {
  const p = makePath(pts);
  const out: P2[] = [];
  const s0 = Math.max(0, from);
  const s1 = Math.min(p.len, p.len - to);
  if (s1 - s0 < 1) return [pointAt(p, (s0 + s1) / 2), pointAt(p, (s0 + s1) / 2 + 0.5)].map(({ x, z }) => ({ x, z }));
  const a = pointAt(p, s0);
  out.push({ x: a.x, z: a.z });
  for (let i = 0; i < pts.length; i++) if (p.cum[i] > s0 + 0.5 && p.cum[i] < s1 - 0.5) out.push(pts[i]);
  const b = pointAt(p, s1);
  out.push({ x: b.x, z: b.z });
  return out;
}

function bezier(p0: P2, c0: P2, c1: P2, p1: P2, n: number): P2[] {
  const out: P2[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    out.push({
      x: u * u * u * p0.x + 3 * u * u * t * c0.x + 3 * u * t * t * c1.x + t * t * t * p1.x,
      z: u * u * u * p0.z + 3 * u * u * t * c0.z + 3 * u * t * t * c1.z + t * t * t * p1.z,
    });
  }
  return out;
}

interface Piece {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  half: number;
  walk: number;
  seg: number;
}

class Heap<T> {
  private a: { k: number; v: T }[] = [];
  get size(): number {
    return this.a.length;
  }
  push(k: number, v: T): void {
    const a = this.a;
    a.push({ k, v });
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].k <= a[i].k) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop(): T | undefined {
    const a = this.a;
    if (!a.length) return undefined;
    const top = a[0].v;
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l].k < a[m].k) m = l;
        if (r < a.length && a[r].k < a[m].k) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

export interface RouteStep {
  path: Lane | Connector;
  s0: number;
  s1: number;
}

export interface Route {
  steps: RouteStep[];
  /** Polyline for drawing, start to end. */
  line: P2[];
  length: number;
  /** Seconds, including expected waits at lights. */
  eta: number;
  lights: number;
  mode: 'drive' | 'walk';
}

/**
 * The drivable road graph: lanes for each direction of every road, connector
 * curves through junctions, traffic-light timing and A* routing for both cars
 * and pedestrians.
 */
export class RoadNet {
  readonly lanes: Lane[] = [];
  readonly connectors: Connector[] = [];
  readonly ctl: JunctionCtl[] = [];
  private jIndex = new Map<string, number>();
  private grid = new SpatialGrid<Piece>(24, HALF + 600);
  private laneGrid = new SpatialGrid<{ lane: Lane; i: number }>(24, HALF + 600);
  private tmp = new Set<Piece>();
  private tmpL = new Set<{ lane: Lane; i: number }>();
  /** Lanes by road and direction. */
  private bySeg = new Map<number, Lane[]>();

  constructor(readonly city: CityData) {
    city.junctions.forEach((j, i) => this.jIndex.set(j.id, i));
    this.buildLanes();
    this.buildJunctions();
    this.buildConnectors();
    for (const r of city.roads) {
      for (let i = 0; i < r.pts.length - 1; i++) {
        const a = r.pts[i];
        const b = r.pts[i + 1];
        const pad = r.half + r.sidewalk + 1;
        this.grid.insert({ ax: a.x, az: a.z, bx: b.x, bz: b.z, half: r.half, walk: r.sidewalk, seg: r.id }, { x0: Math.min(a.x, b.x) - pad, z0: Math.min(a.z, b.z) - pad, x1: Math.max(a.x, b.x) + pad, z1: Math.max(a.z, b.z) + pad });
      }
    }
    for (const lane of this.lanes)
      for (let i = 0; i < lane.pts.length - 1; i++) {
        const a = lane.pts[i];
        const b = lane.pts[i + 1];
        this.laneGrid.insert({ lane, i }, { x0: Math.min(a.x, b.x) - 2, z0: Math.min(a.z, b.z) - 2, x1: Math.max(a.x, b.x) + 2, z1: Math.max(a.z, b.z) + 2 });
      }
  }

  junctionIndex(id: string | null): number {
    return id === null ? -1 : (this.jIndex.get(id) ?? -1);
  }

  private buildLanes(): void {
    for (const r of this.city.roads) {
      const ja = this.junctionIndex(r.a);
      const jb = this.junctionIndex(r.b);
      const ta = ja >= 0 ? this.city.junctions[ja].r + 0.8 : 0;
      const tb = jb >= 0 ? this.city.junctions[jb].r + 0.8 : 0;
      const list: Lane[] = [];
      for (const dir of [1, -1] as const) {
        const base = dir === 1 ? r.pts : [...r.pts].reverse();
        LANES[r.type].forEach((off, index) => {
          const pts = trim(offsetLine(base, off), dir === 1 ? ta : tb, dir === 1 ? tb : ta);
          const lane: Lane = {
            ...makePath(pts),
            id: this.lanes.length,
            seg: r.id,
            dir,
            index,
            offset: off,
            speed: SPEED[r.type],
            type: r.type,
            from: dir === 1 ? ja : jb,
            to: dir === 1 ? jb : ja,
            approach: -1,
            out: [],
          };
          this.lanes.push(lane);
          list.push(lane);
        });
      }
      this.bySeg.set(r.id, list);
    }
  }

  private buildJunctions(): void {
    const ends = new Map<number, { seg: RoadSeg; dir: 1 | -1 }[]>();
    for (const r of this.city.roads) {
      const ja = this.junctionIndex(r.a);
      const jb = this.junctionIndex(r.b);
      // A road arrives at b travelling a→b (dir 1) and at a travelling b→a (dir −1).
      if (jb >= 0) (ends.get(jb) ?? ends.set(jb, []).get(jb)!).push({ seg: r, dir: 1 });
      if (ja >= 0) (ends.get(ja) ?? ends.set(ja, []).get(ja)!).push({ seg: r, dir: -1 });
    }
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    this.city.junctions.forEach((j, index) => {
      const list = ends.get(index) ?? [];
      const approaches = list.map(({ seg, dir }) => {
        // Direction pointing out of the junction along the arriving road.
        const pts = seg.pts;
        const near = dir === 1 ? pts[pts.length - 1] : pts[0];
        let far = near;
        let k = dir === 1 ? pts.length - 1 : 0;
        while (Math.hypot(far.x - near.x, far.z - near.z) < j.r + 4 && k > 0 && k < pts.length - 1) {
          k -= dir;
          far = pts[k];
        }
        if (far === near) far = dir === 1 ? pts[Math.max(0, pts.length - 2)] : pts[Math.min(pts.length - 1, 1)];
        const dx = far.x - near.x;
        const dz = far.z - near.z;
        const l = Math.hypot(dx, dz) || 1;
        return { seg: seg.id, dir, angle: Math.atan2(dz, dx), x: j.x + (dx / l) * j.r, z: j.z + (dz / l) * j.r, nx: dx / l, nz: dz / l, half: seg.half };
      });
      approaches.sort((a, b) => a.angle - b.angle);
      const types = list.map((e) => e.seg.type);
      const major = types.filter((t) => t === 'highway' || t === 'avenue').length;
      const paved = types.filter((t) => t !== 'dirt' && t !== 'rural').length;
      let control: Control = 'none';
      if (j.island > 0) control = 'round';
      else if (list.length >= 3 && paved >= 2) control = 'signal';
      else if (list.length >= 3) control = 'stop';
      const green = 9 + (major > 0 ? 5 : 0);
      const cycle = approaches.length * (green + YELLOW + ALL_RED) + WALK + ALL_RED;
      this.ctl.push({ j, index, control, approaches, offset: rnd() * cycle, green, cycle });
      // Tag the lanes that arrive here with their approach.
      approaches.forEach((a, ai) => {
        for (const lane of this.bySeg.get(a.seg) ?? []) if (lane.to === index && lane.dir === a.dir) lane.approach = ai;
      });
    });
  }

  private buildConnectors(): void {
    for (const lane of this.lanes) {
      const ji = lane.to;
      if (ji < 0) {
        continue;
      }
      const ctl = this.ctl[ji];
      const j = ctl.j;
      const end = lane.pts[lane.pts.length - 1];
      const pe = lane.pts[Math.max(0, lane.pts.length - 2)];
      const t0x = end.x - pe.x;
      const t0z = end.z - pe.z;
      const l0 = Math.hypot(t0x, t0z) || 1;
      const outs = this.lanes.filter((o) => o.from === ji);
      const deadEnd = ctl.approaches.length <= 1;
      for (const o of outs) {
        const sameRoad = o.seg === lane.seg;
        if (sameRoad && !deadEnd && ctl.control !== 'round') continue;
        // Keep lane discipline: inner → inner, outer → outer (or the only lane).
        const want = Math.min(lane.index, (LANES[o.type].length ?? 1) - 1);
        if (o.index !== want) continue;
        const st = o.pts[0];
        const sn = o.pts[Math.min(1, o.pts.length - 1)];
        const t1x = sn.x - st.x;
        const t1z = sn.z - st.z;
        const l1 = Math.hypot(t1x, t1z) || 1;
        const cross = (t0x / l0) * (t1z / l1) - (t0z / l0) * (t1x / l1);
        const dot = (t0x / l0) * (t1x / l1) + (t0z / l0) * (t1z / l1);
        let turn: Connector['turn'] = dot > 0.8 ? 0 : cross < 0 ? 1 : -1;
        if (sameRoad) turn = 2;
        let pts: P2[];
        if (ctl.control === 'round' || (sameRoad && j.island > 0)) {
          // Round the island anticlockwise (seen from above): angle decreasing.
          const R = j.island + Math.max(2.6, (j.r - j.island) * 0.45);
          const a0 = Math.atan2(end.z - j.z, end.x - j.x);
          const a1 = Math.atan2(st.z - j.z, st.x - j.x);
          let d = a0 - a1;
          while (d <= 0.35) d += Math.PI * 2;
          pts = [end];
          const steps = Math.max(4, Math.ceil(d / 0.25));
          for (let k = 0; k <= steps; k++) {
            const a = a0 - 0.22 - ((d - 0.44) * k) / steps;
            pts.push({ x: j.x + Math.cos(a) * R, z: j.z + Math.sin(a) * R });
          }
          pts.push(st);
        } else {
          const dist = Math.hypot(st.x - end.x, st.z - end.z);
          const k = turn === 2 ? j.r * 0.9 : Math.max(2, dist * 0.42);
          pts = bezier(end, { x: end.x + (t0x / l0) * k, z: end.z + (t0z / l0) * k }, { x: st.x - (t1x / l1) * k, z: st.z - (t1z / l1) * k }, st, 8);
        }
        const c: Connector = { ...makePath(pts), id: this.connectors.length, from: lane, to: o, junction: ji, turn };
        this.connectors.push(c);
        lane.out.push(c);
      }
    }
    // Lanes that lead nowhere (unconnected dead ends): U-turn onto the opposite lane.
    for (const lane of this.lanes) {
      if (lane.out.length) continue;
      const opp = (this.bySeg.get(lane.seg) ?? []).find((o) => o.dir !== lane.dir && o.index === 0);
      if (!opp) continue;
      const end = lane.pts[lane.pts.length - 1];
      const pe = lane.pts[Math.max(0, lane.pts.length - 2)];
      const st = opp.pts[0];
      const tx = end.x - pe.x;
      const tz = end.z - pe.z;
      const l = Math.hypot(tx, tz) || 1;
      const k = 6;
      const pts = bezier(end, { x: end.x + (tx / l) * k, z: end.z + (tz / l) * k }, { x: st.x + (tx / l) * k, z: st.z + (tz / l) * k }, st, 10);
      const c: Connector = { ...makePath(pts), id: this.connectors.length, from: lane, to: opp, junction: -1, turn: 2 };
      this.connectors.push(c);
      lane.out.push(c);
    }
  }

  // --------------------------------------------------------------- signals

  /** Light shown to an approach at time t (seconds). */
  light(ji: number, approach: number, t: number): Light {
    const c = this.ctl[ji];
    if (!c || c.control !== 'signal' || approach < 0) return 'green';
    const slot = c.green + YELLOW + ALL_RED;
    const local = (((t + c.offset) % c.cycle) + c.cycle) % c.cycle;
    const k = Math.floor(local / slot);
    if (k !== approach) return 'red';
    const u = local - k * slot;
    return u < c.green ? 'green' : u < c.green + YELLOW ? 'yellow' : 'red';
  }

  /** Seconds until this approach next turns green (0 if green now). */
  untilGreen(ji: number, approach: number, t: number): number {
    const c = this.ctl[ji];
    if (!c || c.control !== 'signal' || approach < 0) return 0;
    const slot = c.green + YELLOW + ALL_RED;
    const local = (((t + c.offset) % c.cycle) + c.cycle) % c.cycle;
    const start = approach * slot;
    if (local >= start && local < start + c.green) return 0;
    return (((start - local) % c.cycle) + c.cycle) % c.cycle;
  }

  /** Pedestrians cross on the all-red walk phase at the end of every cycle. */
  walkSignal(ji: number, t: number): boolean {
    const c = this.ctl[ji];
    if (!c || c.control !== 'signal') return true;
    const local = (((t + c.offset) % c.cycle) + c.cycle) % c.cycle;
    const w0 = c.approaches.length * (c.green + YELLOW + ALL_RED);
    return local >= w0 && local < w0 + WALK;
  }

  private expectedWait(ji: number): number {
    const c = this.ctl[ji];
    if (!c) return 0;
    if (c.control === 'signal') return ((c.cycle - c.green) * (c.cycle - c.green)) / (2 * c.cycle);
    if (c.control === 'stop') return 3;
    if (c.control === 'round') return 1.5;
    return 0;
  }

  // ---------------------------------------------------------------- queries

  /** What's under a point: carriageway, pavement or neither. */
  surfaceAt(x: number, z: number): Surface {
    let best: Surface = 'off';
    for (const p of this.grid.query({ x0: x, z0: z, x1: x, z1: z }, this.tmp)) {
      const dx = p.bx - p.ax;
      const dz = p.bz - p.az;
      const l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - p.ax) * dx + (z - p.az) * dz) / l2));
      const d = Math.hypot(x - (p.ax + dx * t), z - (p.az + dz * t));
      if (d <= p.half) {
        best = 'road';
        break;
      }
      if (d <= p.half + p.walk + 0.2) best = 'walk';
    }
    this.tmp.clear();
    if (best !== 'road') {
      for (const c of this.ctl) {
        const d = Math.hypot(x - c.j.x, z - c.j.z);
        if (d > c.j.r + c.j.walk + 1) continue;
        if (d <= c.j.r && d >= c.j.island) return 'road';
        if (d <= c.j.r + c.j.walk) best = 'walk';
      }
    }
    return best;
  }

  /** Nearest lane to a point, preferring lanes heading along (hx, hz) when given. */
  nearestLane(x: number, z: number, radius = 14, hx = 0, hz = 0): { lane: Lane; s: number; d: number } | null {
    let best: { lane: Lane; s: number; d: number } | null = null;
    let bestScore = Infinity;
    for (const { lane, i } of this.laneGrid.query({ x0: x - radius, z0: z - radius, x1: x + radius, z1: z + radius }, this.tmpL)) {
      const a = lane.pts[i];
      const b = lane.pts[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2));
      const d = Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t));
      if (d > radius) continue;
      const l = Math.sqrt(l2);
      const along = hx || hz ? (dx * hx + dz * hz) / l : 1;
      const score = d + (1 - along) * 8;
      if (score < bestScore) {
        bestScore = score;
        best = { lane, s: lane.cum[i] + l * t, d };
      }
    }
    this.tmpL.clear();
    return best;
  }

  lanesOf(seg: number): Lane[] {
    return this.bySeg.get(seg) ?? [];
  }

  // ---------------------------------------------------------------- routing

  /** Fastest drive from (x0,z0) to (x1,z1), respecting lane directions. */
  routeDrive(x0: number, z0: number, x1: number, z1: number, hx = 0, hz = 0, goalLane = -1): Route | null {
    const start = this.nearestLane(x0, z0, 40, hx, hz);
    const goal = goalLane >= 0 ? { lane: this.lanes[goalLane], s: 0, d: 0 } : this.nearestLane(x1, z1, 120);
    if (!start || !goal) return null;
    const goalLanes = new Map<number, number>();
    // Either direction of the goal road works.
    for (const l of goalLane >= 0 ? [goal.lane] : this.lanesOf(goal.lane.seg)) {
      const p = project(l, x1, z1);
      goalLanes.set(l.id, p.s);
    }
    const cost = new Map<number, number>();
    const prev = new Map<number, { lane: number; via: Connector | null }>();
    const heap = new Heap<number>();
    const maxV = 27;
    const h = (l: Lane) => {
      const e = l.pts[l.pts.length - 1];
      return Math.hypot(e.x - x1, e.z - z1) / maxV;
    };
    const startCost = (start.lane.len - start.s) / start.lane.speed;
    cost.set(start.lane.id, startCost);
    prev.set(start.lane.id, { lane: -1, via: null });
    heap.push(startCost + h(start.lane), start.lane.id);
    let found = -1;
    let guard = 0;
    while (heap.size && guard++ < 20000) {
      const id = heap.pop()!;
      const lane = this.lanes[id];
      const c = cost.get(id)!;
      if (goalLanes.has(id) && (id !== start.lane.id || goalLanes.get(id)! >= start.s)) {
        found = id;
        break;
      }
      for (const con of lane.out) {
        const next = con.to;
        const wait = con.junction >= 0 ? this.expectedWait(con.junction) : 0;
        const nc = c + con.len / (next.speed * 0.6) + wait + (goalLanes.has(next.id) ? goalLanes.get(next.id)! : next.len) / next.speed;
        if (nc < (cost.get(next.id) ?? Infinity)) {
          cost.set(next.id, nc);
          prev.set(next.id, { lane: id, via: con });
          heap.push(nc + h(next), next.id);
        }
      }
    }
    if (found < 0) return null;
    // Walk back.
    const chain: { lane: Lane; via: Connector | null }[] = [];
    for (let id = found; id >= 0; ) {
      const p = prev.get(id)!;
      chain.push({ lane: this.lanes[id], via: p.via });
      id = p.lane;
    }
    chain.reverse();
    const steps: RouteStep[] = [];
    let lights = 0;
    chain.forEach((c, i) => {
      if (c.via) {
        steps.push({ path: c.via, s0: 0, s1: c.via.len });
        if (c.via.junction >= 0 && this.ctl[c.via.junction].control === 'signal') lights++;
      }
      const s0 = i === 0 ? start.s : 0;
      const s1 = i === chain.length - 1 ? goalLanes.get(c.lane.id)! : c.lane.len;
      steps.push({ path: c.lane, s0, s1: Math.max(s0, s1) });
    });
    return this.finish(steps, cost.get(found)!, lights, 'drive', x0, z0, x1, z1);
  }

  /** Walking route along the pavements (either direction on any road). */
  routeWalk(x0: number, z0: number, x1: number, z1: number): Route | null {
    const start = this.nearestLane(x0, z0, 80);
    const goal = this.nearestLane(x1, z1, 120);
    if (!start || !goal) return null;
    // Graph over junction indices plus virtual dead-end nodes; edges are roads.
    const roads = this.city.roads;
    const nodeOf = (seg: RoadSeg, end: 'a' | 'b') => {
      const j = this.junctionIndex(seg[end]);
      return j >= 0 ? `j${j}` : `e${seg.id}${end}`;
    };
    const adj = new Map<string, { to: string; seg: RoadSeg; fwd: boolean; len: number }[]>();
    const lenOf = (r: RoadSeg) => makePath(r.pts).len;
    const add = (a: string, e: { to: string; seg: RoadSeg; fwd: boolean; len: number }) => (adj.get(a) ?? adj.set(a, []).get(a)!).push(e);
    const lens = new Map<number, number>();
    for (const r of roads) {
      const len = lenOf(r);
      lens.set(r.id, len);
      add(nodeOf(r, 'a'), { to: nodeOf(r, 'b'), seg: r, fwd: true, len });
      add(nodeOf(r, 'b'), { to: nodeOf(r, 'a'), seg: r, fwd: false, len });
    }
    const sSeg = roads[start.lane.seg];
    const gSeg = roads[goal.lane.seg];
    const sPath = makePath(sSeg.pts);
    const gPath = makePath(gSeg.pts);
    const sProj = project(sPath, x0, z0).s;
    const gProj = project(gPath, x1, z1).s;
    const W = 4.6;
    const crossWait = (node: string) => (node.startsWith('j') ? this.expectedWait(Number(node.slice(1))) * 0.5 : 0);
    const dist = new Map<string, number>();
    const prev = new Map<string, { from: string; seg: RoadSeg; fwd: boolean }>();
    const heap = new Heap<string>();
    const an = nodeOf(sSeg, 'a');
    const bn = nodeOf(sSeg, 'b');
    dist.set(an, sProj / W);
    dist.set(bn, (sPath.len - sProj) / W);
    heap.push(dist.get(an)!, an);
    heap.push(dist.get(bn)!, bn);
    const ga = nodeOf(gSeg, 'a');
    const gb = nodeOf(gSeg, 'b');
    let best = Infinity;
    let bestEnd = '';
    if (sSeg.id === gSeg.id) {
      best = Math.abs(gProj - sProj) / W;
      bestEnd = 'direct';
    }
    let guard = 0;
    while (heap.size && guard++ < 20000) {
      const n = heap.pop()!;
      const d = dist.get(n)!;
      if (d >= best) break;
      if (n === ga || n === gb) {
        const tot = d + (n === ga ? gProj : gPath.len - gProj) / W;
        if (tot < best) {
          best = tot;
          bestEnd = n;
        }
      }
      for (const e of adj.get(n) ?? []) {
        const nd = d + e.len / W + crossWait(e.to);
        if (nd < (dist.get(e.to) ?? Infinity)) {
          dist.set(e.to, nd);
          prev.set(e.to, { from: n, seg: e.seg, fwd: e.fwd });
          heap.push(nd, e.to);
        }
      }
    }
    if (!bestEnd) return null;
    // Build the polyline along road centres (offset to the pavement).
    const line: P2[] = [{ x: x0, z: z0 }];
    const slice = (seg: RoadSeg, s0: number, s1: number) => {
      const p = makePath(seg.pts);
      const off = seg.half + Math.max(1, seg.sidewalk * 0.5);
      const n = Math.max(2, Math.ceil(Math.abs(s1 - s0) / 4));
      // Stay on the pavement nearest to where we are (cross only when the road changes).
      const q0 = pointAt(p, s0);
      const last = line[line.length - 1];
      const side = Math.hypot(q0.x - q0.tz * off - last.x, q0.z + q0.tx * off - last.z) <= Math.hypot(q0.x + q0.tz * off - last.x, q0.z - q0.tx * off - last.z) ? 1 : -1;
      for (let i = 0; i <= n; i++) {
        const q = pointAt(p, s0 + ((s1 - s0) * i) / n);
        line.push({ x: q.x - q.tz * off * side, z: q.z + q.tx * off * side });
      }
    };
    let lights = 0;
    if (bestEnd === 'direct') slice(sSeg, sProj, gProj);
    else {
      const chain: { seg: RoadSeg; fwd: boolean; to: string }[] = [];
      for (let n = bestEnd; prev.has(n); ) {
        const p = prev.get(n)!;
        chain.push({ seg: p.seg, fwd: p.fwd, to: n });
        n = p.from;
      }
      chain.reverse();
      const first = chain.length ? (chain[0].fwd ? an : bn) : bestEnd;
      slice(sSeg, sProj, first === an ? 0 : sPath.len);
      for (const c of chain) {
        const L = lens.get(c.seg.id)!;
        slice(c.seg, c.fwd ? 0 : L, c.fwd ? L : 0);
        if (c.to.startsWith('j') && this.ctl[Number(c.to.slice(1))].control === 'signal') lights++;
      }
      slice(gSeg, bestEnd === ga ? 0 : gPath.len, gProj);
    }
    line.push({ x: x1, z: z1 });
    const length = makePath(line).len;
    return { steps: [], line, length, eta: best + Math.hypot(x0 - line[1].x, z0 - line[1].z) / W, lights, mode: 'walk' };
  }

  private finish(steps: RouteStep[], eta: number, lights: number, mode: 'drive' | 'walk', x0: number, z0: number, x1: number, z1: number): Route {
    const line: P2[] = [{ x: x0, z: z0 }];
    let length = 0;
    for (const st of steps) {
      const n = Math.max(1, Math.ceil((st.s1 - st.s0) / 4));
      for (let i = 0; i <= n; i++) {
        const q = pointAt(st.path, st.s0 + ((st.s1 - st.s0) * i) / n);
        line.push({ x: q.x, z: q.z });
      }
      length += st.s1 - st.s0;
    }
    line.push({ x: x1, z: z1 });
    return { steps, line, length, eta, lights, mode };
  }
}

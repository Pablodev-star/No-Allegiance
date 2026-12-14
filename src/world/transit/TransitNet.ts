import type { CityData } from '@/world/map/types';
import { pointAt, type Lane, type RoadNet } from '@/world/roads/RoadNet';
import { activeWindow, type ServiceWindow } from '@/data/transit';

export interface BusStop {
  id: number;
  name: string;
  /** Pole and shelter, on the kerb. */
  x: number;
  z: number;
  /** Where the people queue. */
  wx: number;
  wz: number;
  /** Where the bus halts, in its lane, and the lane's heading there. */
  px: number;
  pz: number;
  yaw: number;
  lane: number;
  /** Direction of the kerb from the lane (unit). */
  outx: number;
  outz: number;
  lines: number[];
}

export interface BusLine {
  id: number;
  code: string;
  name: string;
  color: number;
  /** Stops in loop order (the bus goes round and round). */
  stops: number[];
  service: ServiceWindow[];
  /** Full loop for the map. */
  path: [number, number][];
  /** Index into `path` where each stop sits. */
  stopIdx: number[];
  /** Length of one loop (m). */
  length: number;
}

interface Cand {
  lane: Lane;
  s: number;
  x: number;
  z: number;
  yaw: number;
  out: { x: number; z: number };
  half: number;
  sidewalk: number;
  seg: number;
}

interface LineDef {
  code: string;
  name: string;
  color: number;
  anchors: [number, number][];
  /** Back and forth along the anchors instead of a ring. */
  pingPong: boolean;
  service: ServiceWindow[];
}

const DAY: ServiceWindow[] = [
  { from: 300, to: 420, headway: 12, art: false },
  { from: 420, to: 570, headway: 6, art: true },
  { from: 570, to: 960, headway: 10, art: false },
  { from: 960, to: 1140, headway: 6, art: true },
  { from: 1140, to: 1440, headway: 12, art: false },
];

/** The lines. Anchors are snapped to the nearest stop site and joined by road routes. */
const LINES: LineDef[] = [
  {
    code: '1',
    name: 'Main Street Loop',
    color: 0x2f9bff,
    anchors: [[-80, -50], [150, -30], [272, -20], [452, -60], [452, 96], [272, 92], [132, 120], [-100, 110]],
    pingPong: false,
    service: DAY,
  },
  {
    code: '2',
    name: 'Palm Avenue',
    color: 0xff4d5e,
    anchors: [[162, -540], [160, -200], [150, -30], [132, 120], [120, 398]],
    pingPong: true,
    service: DAY,
  },
  {
    code: '3',
    name: 'Ocean Drive & Keys',
    color: 0x3fd07a,
    anchors: [[-330, 356], [-20, 384], [262, 406], [540, 372], [700, 548]],
    pingPong: true,
    service: [
      { from: 330, to: 1380, headway: 11, art: false },
    ],
  },
  {
    code: '4',
    name: 'Airport Shuttle',
    color: 0xffa033,
    anchors: [[162, -540], [332, -540], [520, -310], [452, -232], [452, -60]],
    pingPong: true,
    service: [{ from: 270, to: 1410, headway: 14, art: false }],
  },
  {
    code: '5',
    name: 'Flats & Route 9',
    color: 0xb678ff,
    anchors: [[-560, 40], [-400, -40], [-250, 50], [-80, -50], [-100, 110]],
    pingPong: true,
    service: [{ from: 360, to: 1320, headway: 16, art: false }],
  },
  {
    code: 'N1',
    name: 'Night Owl',
    color: 0x9aa7b8,
    anchors: [[-80, -50], [150, -30], [132, 120], [120, 398], [262, 406], [132, 120]],
    pingPong: false,
    service: [{ from: 1380, to: 330, headway: 25, art: false }],
  },
];

/** Bus stops and lines of the island, built once from the road graph. */
export class TransitNet {
  readonly stops: BusStop[] = [];
  readonly lines: BusLine[] = [];

  constructor(
    private city: CityData,
    private net: RoadNet,
    private district: (x: number, z: number) => string,
  ) {
    const cands = this.sites();
    const used = new Map<Cand, number>();
    const chosen: { line: BusLine; def: LineDef }[] = [];
    for (const def of LINES) {
      const line = this.build(def, cands, used);
      if (line) chosen.push({ line, def });
    }
    this.finish(cands, used);
  }

  stop(id: number): BusStop {
    return this.stops[id];
  }
  line(id: number): BusLine {
    return this.lines[id];
  }

  /** Where each loop's lane position of a stop sits (for the driver). */
  private sites(): Cand[] {
    const out: Cand[] = [];
    const net = this.net;
    for (const lane of net.lanes) {
      const seg = this.city.roads[lane.seg];
      if (!seg || (seg.type !== 'avenue' && seg.type !== 'street') || seg.sidewalk <= 0) continue;
      const sibs = net.lanesOf(lane.seg).filter((l) => l.dir === lane.dir);
      if (lane.index !== Math.max(...sibs.map((l) => l.index))) continue;
      if (lane.len < 80) continue;
      for (let s = 38; s <= lane.len - 38; s += 130) {
        const q = pointAt(lane, s);
        // Away from the centre line: the side of the lane the kerb is on.
        let bx = 0;
        let bz = 0;
        let bd = Infinity;
        for (const p of seg.pts) {
          const d = Math.hypot(p.x - q.x, p.z - q.z);
          if (d < bd) {
            bd = d;
            bx = p.x;
            bz = p.z;
          }
        }
        const rx = -q.tz;
        const rz = q.tx;
        const side = (q.x - bx) * rx + (q.z - bz) * rz >= 0 ? 1 : -1;
        out.push({ lane, s, x: q.x, z: q.z, yaw: Math.atan2(q.tx, q.tz), out: { x: rx * side, z: rz * side }, half: seg.half, sidewalk: seg.sidewalk, seg: seg.id });
      }
    }
    return out;
  }

  private snap(cands: Cand[], x: number, z: number, hx: number, hz: number): Cand | null {
    let best: Cand | null = null;
    let bs = Infinity;
    for (const c of cands) {
      const d = Math.hypot(c.x - x, c.z - z);
      if (d > 140) continue;
      const align = hx || hz ? Math.sin(c.yaw) * hx + Math.cos(c.yaw) * hz : 1;
      const score = d + (1 - align) * 70;
      if (score < bs) {
        bs = score;
        best = c;
      }
    }
    return best;
  }

  private build(def: LineDef, cands: Cand[], used: Map<Cand, number>): BusLine | null {
    const A = def.anchors;
    const order: [number, number][] = [...A];
    if (def.pingPong) for (let i = A.length - 2; i >= 1; i--) order.push(A[i]);
    // Snap each anchor, facing towards the next one.
    const sites: Cand[] = [];
    for (let i = 0; i < order.length; i++) {
      const nx = order[(i + 1) % order.length];
      const hx = nx[0] - order[i][0];
      const hz = nx[1] - order[i][1];
      const l = Math.hypot(hx, hz) || 1;
      const c = this.snap(cands, order[i][0], order[i][1], hx / l, hz / l);
      if (c && sites[sites.length - 1] !== c) sites.push(c);
    }
    if (sites.length < 3) return null;
    const seq: Cand[] = [];
    const path: [number, number][] = [];
    let length = 0;
    const seqIdx: number[] = [];
    const add = (c: Cand) => {
      if (seq[seq.length - 1] !== c) {
        seq.push(c);
        seqIdx.push(Math.max(0, path.length - 1));
      }
    };
    for (let i = 0; i < sites.length; i++) {
      const a = sites[i];
      const b = sites[(i + 1) % sites.length];
      const hx = Math.sin(a.yaw);
      const hz = Math.cos(a.yaw);
      add(a);
      const r = this.net.routeDrive(a.x, a.z, b.x, b.z, hx, hz, b.lane.id);
      if (!r) continue;
      length += r.length;
      for (const p of r.line) path.push([p.x, p.z]);
      for (const st of r.steps) {
        const p = st.path as Lane;
        if (p.seg === undefined) continue;
        for (const c of cands) if (c.lane === p && c.s > st.s0 + 6 && c.s < st.s1 - 2) add(c);
      }
      add(b);
    }
    // The loop closes on its first stop.
    if (seq.length > 1 && seq[seq.length - 1] === seq[0]) {
      seq.pop();
      seqIdx.pop();
    }
    const id = this.lines.length;
    const stops: number[] = [];
    const stopIdx: number[] = [];
    seq.forEach((c, k) => {
      let sid = used.get(c);
      if (sid === undefined) {
        sid = used.size;
        used.set(c, sid);
      }
      if (stops[stops.length - 1] !== sid) {
        stops.push(sid);
        stopIdx.push(seqIdx[k]);
      }
    });
    const line: BusLine = { id, code: def.code, name: def.name, color: def.color, stops, service: def.service, path, stopIdx, length };
    this.lines.push(line);
    return line;
  }

  private finish(_cands: Cand[], used: Map<Cand, number>): void {
    const names = new Map<string, number>();
    for (const [c, id] of used) {
      const seg = this.city.roads[c.seg];
      const q = pointAt(c.lane, c.s);
      const edge = c.half - Math.abs(c.lane.offset);
      const kerb = edge + 0.7;
      const walk = edge + Math.max(1.2, c.sidewalk * 0.55);
      const base = `${seg.name} · ${this.district(c.x, c.z)}`;
      const n = (names.get(base) ?? 0) + 1;
      names.set(base, n);
      this.stops[id] = {
        id,
        name: n > 1 ? `${base} ${n}` : base,
        x: q.x + c.out.x * kerb,
        z: q.z + c.out.z * kerb,
        wx: q.x + c.out.x * walk,
        wz: q.z + c.out.z * walk,
        px: q.x,
        pz: q.z,
        yaw: c.yaw,
        lane: c.lane.id,
        outx: c.out.x,
        outz: c.out.z,
        lines: [],
      };
    }
    for (const l of this.lines) for (const s of l.stops) if (!this.stops[s].lines.includes(l.id)) this.stops[s].lines.push(l.id);
  }

  /** Lines running at this minute of the day. */
  running(minuteOfDay: number): BusLine[] {
    return this.lines.filter((l) => activeWindow(l, minuteOfDay));
  }
}

/** Pure rules for public transport: fares, timetables and trip planning. */

export const BUS_FARE = 3;
export const TAXI_BASE = 5;
/** Metres of road per extra dollar of taxi fare. */
export const TAXI_M_PER_DOLLAR = 70;
/** Minimum time (minutes of game time) a called taxi takes to arrive. */
export const TAXI_WAIT_MIN = 3;

export interface ServiceWindow {
  /** Minutes of the day (0..1440). */
  from: number;
  to: number;
  /** Minutes between buses. */
  headway: number;
  /** An articulated bus runs in this window. */
  art: boolean;
}

export interface LineTimetable {
  service: ServiceWindow[];
}

/** The window running at this minute of the day, or null when the line sleeps. */
export function activeWindow(line: LineTimetable, minuteOfDay: number): ServiceWindow | null {
  const m = ((minuteOfDay % 1440) + 1440) % 1440;
  for (const w of line.service) {
    if (w.from <= w.to ? m >= w.from && m < w.to : m >= w.from || m < w.to) return w;
  }
  return null;
}

/** How many buses of a line share the road for a loop of `loopSeconds`. */
export function busesWanted(loopSeconds: number, headwayMinutes: number): number {
  // One game minute is one real second.
  return Math.max(1, Math.round(loopSeconds / Math.max(1, headwayMinutes)));
}

export function taxiFare(distance: number): number {
  return Math.max(TAXI_BASE + 2, Math.round(TAXI_BASE + distance / TAXI_M_PER_DOLLAR));
}

export function clockLabel(minuteOfDay: number): string {
  const m = ((Math.round(minuteOfDay) % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${h.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')}`;
}

export interface TripLeg {
  line: number;
  from: number;
  to: number;
  stops: number;
}

/**
 * Plans a bus trip between two stops: direct on a shared line, or with one
 * change. `lines[i].stops` are stop ids in loop order.
 */
export function planBus(lines: { id: number; stops: number[] }[], from: number, to: number): TripLeg[] | null {
  if (from === to) return [];
  const pos = (l: { stops: number[] }, s: number) => l.stops.indexOf(s);
  const ride = (l: { stops: number[] }, a: number, b: number) => {
    const i = pos(l, a);
    const j = pos(l, b);
    const n = l.stops.length;
    return ((j - i) % n + n) % n;
  };
  let best: TripLeg[] | null = null;
  let cost = Infinity;
  for (const l of lines) {
    if (pos(l, from) < 0 || pos(l, to) < 0) continue;
    const n = ride(l, from, to);
    if (n < cost) {
      cost = n;
      best = [{ line: l.id, from, to, stops: n }];
    }
  }
  if (best) return best;
  for (const a of lines) {
    if (pos(a, from) < 0) continue;
    for (const b of lines) {
      if (b === a || pos(b, to) < 0) continue;
      for (const s of a.stops) {
        if (pos(b, s) < 0 || s === from || s === to) continue;
        const n = ride(a, from, s) + ride(b, s, to) + 4;
        if (n < cost) {
          cost = n;
          best = [
            { line: a.id, from, to: s, stops: ride(a, from, s) },
            { line: b.id, from: s, to, stops: ride(b, s, to) },
          ];
        }
      }
    }
  }
  return best;
}

/**
 * Airline timetable. Pure and deterministic: every departure is worked out
 * from the world clock (game minutes since day 1), so the boards, the ticket
 * desk and the aircraft all agree without anything being saved.
 *
 * Only the shuttle between Solmera International (Westreach) and Aurelia
 * Regional actually carries passengers; the other departures are scenery.
 */

export type Port = 'intl' | 'aurelia';

export interface Departure {
  /** Flight number, e.g. "SA 214". */
  no: string;
  from: Port;
  /** Where it goes (a port for the shuttle, a name for the rest). */
  to: Port | string;
  /** Destination as shown on the boards. */
  dest: string;
  /** Carries passengers you can buy a ticket for. */
  real: boolean;
  /** Gate index (intl: 0–5 = A1–A6; aurelia: 0). */
  gate: number;
  /** Departure time, world minutes. */
  dep: number;
}

export const PORT_NAME: Record<Port, string> = { intl: 'Solmera Intl', aurelia: 'Port Aurelia' };

/** Shuttle every two hours each way; Aurelia's leaves an hour after Westreach's. */
export const SHUTTLE_EVERY = 120;
const SHUTTLE_AT: Record<Port, number> = { intl: 20, aurelia: 80 };
/** The shuttle's gate at Westreach, and where flights from Aurelia pull in. */
export const SHUTTLE_GATE = 2;
export const ARRIVAL_GATE = 4;

/** Scenery departures: gate, destination, prefix and timing (every `every` minutes from `at`). */
const OTHERS: { gate: number; dest: string; code: string; every: number; at: number }[] = [
  { gate: 0, dest: 'Corvella', code: 'SA', every: 240, at: 45 },
  { gate: 1, dest: 'Tamaru Bay', code: 'KL', every: 180, at: 105 },
  { gate: 3, dest: 'Ostrava Nord', code: 'VX', every: 300, at: 170 },
  { gate: 5, dest: 'Isla Brava', code: 'SA', every: 210, at: 10 },
];

/** Minutes before departure when things happen. */
export const T = {
  /** The aircraft is at the gate. */
  arrive: 95,
  /** The desk sells seats until this long before. */
  sales: 18,
  /** Boarding opens. */
  boarding: 60,
  /** The gate stops letting people through. */
  gateClose: 4,
  /** The door shuts. */
  doors: 1.5,
};

/** About how long a shuttle takes, gate to gate (minutes). */
export const SHUTTLE_TIME = 220;

export const TICKET_PRICE = 140;

const flightNo = (code: string, base: number, k: number): string => `${code} ${base + (((k % 40) + 40) % 40)}`;

/** Every departure from `port` leaving between `from` and `to` (world minutes), in order. */
export function departures(port: Port, from: number, to: number): Departure[] {
  const out: Departure[] = [];
  const every = SHUTTLE_EVERY;
  const at = SHUTTLE_AT[port];
  for (let k = Math.ceil((from - at) / every); k * every + at <= to; k++) {
    const other: Port = port === 'intl' ? 'aurelia' : 'intl';
    out.push({ no: flightNo('SA', port === 'intl' ? 200 : 300, k), from: port, to: other, dest: PORT_NAME[other], real: true, gate: port === 'intl' ? SHUTTLE_GATE : 0, dep: k * every + at });
  }
  if (port === 'intl') {
    for (const o of OTHERS) {
      for (let k = Math.ceil((from - o.at) / o.every); k * o.every + o.at <= to; k++) {
        out.push({ no: flightNo(o.code, 400 + o.gate * 60, k), from: port, to: o.dest, dest: o.dest, real: false, gate: o.gate, dep: k * o.every + o.at });
      }
    }
  }
  return out.sort((a, b) => a.dep - b.dep || a.gate - b.gate);
}

/** The next real flight from `port` you can still buy a seat on. */
export function nextSellable(port: Port, now: number): Departure | null {
  return departures(port, now + T.sales, now + T.sales + SHUTTLE_EVERY * 2).find((d) => d.real) ?? null;
}

export type Status = 'scheduled' | 'checkin' | 'boarding' | 'final' | 'closed' | 'departed' | 'cancelled';

/** What the boards say about a departure right now. */
export function statusOf(d: Departure, now: number, cancelled = false): Status {
  if (cancelled) return 'cancelled';
  const left = d.dep - now;
  if (left <= 0) return 'departed';
  if (left <= T.gateClose) return 'closed';
  if (left <= 12) return 'final';
  if (left <= T.boarding) return 'boarding';
  if (left <= T.boarding + 60) return 'checkin';
  return 'scheduled';
}

export const STATUS_TEXT: Record<Status, string> = {
  scheduled: 'ON TIME',
  checkin: 'CHECK-IN',
  boarding: 'BOARDING',
  final: 'FINAL CALL',
  closed: 'GATE CLOSED',
  departed: 'DEPARTED',
  cancelled: 'CANCELLED',
};

/** "14:05" for a world minute. */
export function clockText(min: number): string {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** The boarding pass you carry. */
export interface Ticket {
  no: string;
  from: Port;
  to: Port;
  dep: number;
  gate: number;
  /** Scanned at the gate (the pass itself has been taken). */
  scanned?: boolean;
}

export const gateName = (port: Port, gate: number): string => (port === 'intl' ? `A${gate + 1}` : 'R1');

/** A ticket is good until its gate closes. */
export function ticketValid(t: Ticket, now: number): boolean {
  return now < t.dep - T.gateClose;
}

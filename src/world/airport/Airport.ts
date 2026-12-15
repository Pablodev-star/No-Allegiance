import * as THREE from 'three';
import type { App } from '@/App';
import type { Interactable } from '@/world/Sandbox';
import type { GameSession } from '@/world/GameSession';
import type { AirSystem } from '@/world/air/AirSystem';
import type { Wanted } from '@/world/crime/Wanted';
import type { Actor } from '@/world/people/Population';
import type { Collider } from '@/world/CityData';
import type { CityQuery } from '@/world/CityData';
import type { DialogueChoice, DialogueDef } from '@/data/dialogues';
import { Craft } from '@/world/air/AirSystem';
import { AIRCRAFT_BY_ID } from '@/world/air/aircraft';
import { FlightBoard, type BoardRow } from '@/ui/hud/FlightBoard';
import { buildTerminal, type TBox, type TerminalBuild } from '@/render/airport/TerminalModel';
import { randomAppearance, type Appearance } from '@/data/appearance';
import { angleLerp } from '@/core/math';
import { Pursuer } from '@/world/nav';
import { INTL, AURELIA_AIRPORT, gateStand } from './plan';
import { ARRIVAL_GATE, PORT_NAME, SHUTTLE_TIME, STATUS_TEXT, T, TICKET_PRICE, clockText, departures, gateName, nextSellable, statusOf, ticketValid, type Departure, type Port, type Ticket } from './schedule';
import { AURELIA_STANDS, Flight, outbound, shuttleBack, shuttleOut, type RoutePlan } from './route';

export interface AirportHost {
  readonly pos: THREE.Vector3;
  heading: number;
  readonly session: GameSession;
  readonly air: AirSystem;
  readonly wanted: Wanted;
  /** Carrying any weapon (in hand or in the bag). */
  carriesWeapon(): boolean;
  /** On foot and free to talk or act. */
  canAct(): boolean;
  openDialogue(def: DialogueDef, done?: (emits: string[]) => void): void;
  /** Caught. */
  bust(): void;
  /** The hijacked aircraft is in the air: the air force wakes up. */
  hijacked(c: Craft): void;
}

/** One aircraft working a timetable slot (or just arrived). */
interface Op {
  dep: Departure;
  craft: Craft;
  /** Where it is parked now: port and gate/stand index. */
  port: Port;
  gate: number;
  plan: RoutePlan | null;
  flight: Flight | null;
  /** Where it ends up. */
  dest: { port: Port; gate: number } | null;
  state: 'gate' | 'moving' | 'arrived';
  /** World minute it can be cleared away after arriving. */
  clearAt: number;
  hijack: boolean;
  doorOpen: boolean;
}

const UNIFORM = (rand: () => number, top = 5, color = 3): Appearance => ({ ...randomAppearance(rand), top, topColor: color, bottom: 5, bottomColor: 1, shoes: 1, shoesColor: 1, hat: 0, glasses: 0, chain: false });

/** Terminal colliders live in the shared CityQuery: add them once per query. */
const BUILT = new WeakMap<CityQuery, { solids: Collider[]; gateDoors: Collider[]; lanes: Collider[]; exit: Collider }>();

const NEAR_R = 170;
const FAR_R = 240;
const CENTRE = { x: -1400, z: -400 };

/**
 * Solmera International and Aurelia Regional at work: the terminal (built
 * when you're close), its staff and passengers, the boards, check-in, the
 * security line, the gates and jetways, and the airliners that really push
 * back, taxi, take off, fly across the bay, land and pull in to the gate.
 */
export class Airport {
  private t: TerminalBuild | null = null;
  private ops: Op[] = [];
  private seen = new Set<string>();
  private cancelled = new Set<string>();
  private cols!: { solids: Collider[]; gateDoors: Collider[]; lanes: Collider[]; exit: Collider };
  private staff: { a: Actor; post: { x: number; z: number; face: number }; kind: 'desk' | 'gate' | 'guard' | 'sit' | 'aurelia'; gate?: number }[] = [];
  private screenT = 0;
  /** The ticket shown at a gate: its door stays open for you. */
  scanned: Ticket | null = null;
  /** Riding as a passenger on this flight. */
  aboard: Op | null = null;
  private landedT = -1;
  /** Security alarm (seconds left; 0 = calm) and how far it went. */
  private alarm = 0;
  private alarmLevel = 0;
  private airsideT = 0;
  private lastZ = 0;
  private beepT = 0;
  private toldPass = 0;
  private nav = new WeakMap<Actor, Pursuer>();
  /** Inside the terminal (the roof comes off). */
  inside = false;
  private its: Interactable[] = [];
  private tmp = new THREE.Vector3();
  private fids: FlightBoard;
  private fidsData: { dep: BoardRow[]; arr: BoardRow[]; gates: BoardRow[][] } = { dep: [], arr: [], gates: [] };

  constructor(
    private app: App,
    private host: AirportHost,
  ) {
    this.addColliders();
    this.fids = new FlightBoard(app.layers.hud);
    const now = this.now;
    // Aircraft already at their gates when you arrive.
    for (const port of ['intl', 'aurelia'] as Port[]) for (const d of departures(port, now, now + T.arrive)) this.spawn(d);
    this.buildInteractables();
    this.lastZ = host.pos.z;
  }

  private get now(): number {
    return this.host.session.data.clock;
  }

  // ------------------------------------------------------------ colliders

  private addColliders(): void {
    const q = this.app.cityQuery;
    const known = BUILT.get(q);
    if (known) {
      this.cols = known;
      return;
    }
    // The layout is the same every time: build it once without meshes to learn the solids.
    const t = buildTerminal();
    const mk = (b: TBox, off = false): Collider => {
      const c: Collider = { x: b.x, z: b.z, hw: b.hw, hd: b.hd, rot: 0, h: b.h, off };
      q.addCollider(c);
      return c;
    };
    const solids = t.solids.map((b) => mk(b));
    for (const d of t.decks) q.addDeck({ x: d.x, z: d.z, hw: d.hw, hd: d.hd, rot: 0, y: d.y });
    this.cols = { solids, gateDoors: t.gates.map((g) => mk(g.doorBox)), lanes: t.lanes.map((l) => mk(l.box)), exit: mk(t.exit.box) };
    BUILT.set(q, this.cols);
    t.dispose();
  }

  // ------------------------------------------------------------ geometry

  private near(): boolean {
    const p = this.host.pos;
    return Math.hypot(p.x - CENTRE.x, p.z - CENTRE.z) < (this.t ? FAR_R : NEAR_R);
  }

  private inHall(x: number, z: number): boolean {
    const H = INTL.hall;
    const C = INTL.concourse;
    return (x > H.x0 && x < H.x1 && z > H.z0 && z < H.z1) || (x > C.x0 && x < C.x1 && z > C.z0 && z < C.z1);
  }

  /** The jetway (gate index) you're standing in, or -1. */
  private inTube(x: number, z: number): number {
    if (!this.t) return -1;
    for (let i = 0; i < this.t.gates.length; i++) for (const r of this.t.gates[i].tube) if (x > r.x0 - 0.2 && x < r.x1 + 0.2 && z > r.z0 - 0.2 && z < r.z1 + 0.2) return i;
    return -1;
  }

  /** Past security (or in a jetway). */
  private airside(x: number, z: number): boolean {
    return (this.inHall(x, z) && z < INTL.securityZ) || this.inTube(x, z) >= 0;
  }

  // ------------------------------------------------------------ flights

  private key(d: Departure): string {
    return `${d.from}:${d.no}:${d.dep}`;
  }

  private standOf(port: Port, gate: number): { x: number; z: number; yaw: number } {
    return port === 'intl' ? gateStand(gate) : AURELIA_STANDS[gate];
  }

  private occupied(port: Port, gate: number): Op | null {
    const s = this.standOf(port, gate);
    return (
      this.ops.find((o) => o.port === port && o.gate === gate && (o.state !== 'moving' || Math.hypot(o.craft.st.x - s.x, o.craft.st.z - s.z) < 70)) ??
      this.ops.find((o) => o.state !== 'arrived' && o.dest?.port === port && o.dest.gate === gate && o.port !== port) ??
      null
    );
  }

  /** The aircraft for a departure appears at its gate. */
  private spawn(d: Departure): void {
    const k = this.key(d);
    if (this.seen.has(k)) return;
    const port = d.from;
    const gate = d.gate;
    const busy = this.occupied(port, gate);
    if (busy) {
      if (busy.state === 'arrived' && busy !== this.aboard && !this.nearCraft(busy.craft, 120)) {
        this.clear(busy);
      } else if (this.now < d.dep - 30) {
        // The last one is still pushing back or parked: try again in a moment.
        return;
      } else {
        // Still blocked with half an hour to go: this one doesn't run.
        this.seen.add(k);
        if (d.real) this.cancelled.add(k);
        return;
      }
    }
    this.seen.add(k);
    const s = this.standOf(port, gate);
    const spec = AIRCRAFT_BY_ID[d.real || Math.abs(d.dep) % 3 ? 'aeris22' : 'atlas74'];
    const livery = spec.liveries[(Math.abs(d.dep) + gate) % spec.liveries.length];
    const c = new Craft(spec, 'airline', s.x, 0, s.z, s.yaw, livery, null);
    c.driven = true;
    c.stolen = false;
    this.host.air.addCraft(c);
    const dest = d.real ? (port === 'intl' ? { port: 'aurelia' as Port, gate: 1 } : { port: 'intl' as Port, gate: ARRIVAL_GATE }) : null;
    this.ops.push({ dep: d, craft: c, port, gate, plan: null, flight: null, dest, state: 'gate', clearAt: Infinity, hijack: false, doorOpen: false });
  }

  private clear(o: Op): void {
    const i = this.ops.indexOf(o);
    if (i >= 0) this.ops.splice(i, 1);
    if (o.craft === this.host.air.mine) return;
    this.host.air.removeCraft(o.craft);
  }

  private nearCraft(c: Craft, r: number): boolean {
    const p = this.host.pos;
    return Math.hypot(c.st.x - p.x, c.st.z - p.z) < r;
  }

  private planFor(o: Op): RoutePlan {
    if (!o.dep.real) return outbound(o.gate);
    if (o.port === 'intl') {
      // Aurelia: the first free arrival stand.
      const stand = [1, 2].find((g) => !this.occupied('aurelia', g)) ?? 1;
      o.dest = { port: 'aurelia', gate: stand };
      return shuttleOut(o.gate, stand);
    }
    const gate = [ARRIVAL_GATE, 5, 1].find((g) => !this.occupied('intl', g)) ?? ARRIVAL_GATE;
    o.dest = { port: 'intl', gate };
    return shuttleBack(o.gate, gate);
  }

  private arrivalTaxiing(port: Port): boolean {
    return this.ops.some((o) => o.state === 'moving' && o.port !== port && o.dest?.port === port && (o.flight?.leg?.kind === 'rollout' || (o.flight?.leg?.kind === 'taxi' && o.flight.plan.legs.slice(0, o.flight.li).some((l) => l.kind === 'rollout'))));
  }

  /** Another aircraft (or the player's) on the ground just ahead along the way. */
  private ahead(me: Craft, x: number, z: number, h: number): boolean {
    const fx = Math.sin(h);
    const fz = Math.cos(h);
    for (const c of this.host.air.crafts) {
      if (c === me || c.st.y > 4) continue;
      const dx = c.st.x - x;
      const dz = c.st.z - z;
      const along = dx * fx + dz * fz;
      if (along < 4 || along > 48) continue;
      if (Math.abs(dx * fz - dz * fx) < 18 + c.spec.span * 0.25) return true;
    }
    return false;
  }

  private runwayClear(port: Port, me: Op): boolean {
    return !this.ops.some((o) => o !== me && o.flight && o.flight.onRunway(port));
  }

  private updateFlights(dt: number): void {
    const now = this.now;
    // New aircraft for the coming departures.
    for (const port of ['intl', 'aurelia'] as Port[]) for (const d of departures(port, now + 1, now + T.arrive)) this.spawn(d);
    for (const o of [...this.ops]) {
      const c = o.craft;
      if (c.wreckT >= 0 || (c.role !== 'airline' && !o.hijack)) {
        // Crashed, or taken: it's not the airline's any more.
        this.ops.splice(this.ops.indexOf(o), 1);
        continue;
      }
      if (o.state === 'gate' && now > o.dep.dep + 20 && this.aboard !== o && !o.hijack && !this.nearCraft(c, 160)) {
        // Long gone by the timetable (the clock jumped, or a save was loaded): nobody saw it leave.
        this.clear(o);
        continue;
      }
      if (o.state === 'gate') {
        const left = o.dep.dep - now;
        const open = left > T.doors && !o.hijack;
        if (open !== o.doorOpen) {
          o.doorOpen = open;
          c.view.openDoor(c.view.boardingDoor, open);
        }
        c.st.engineOn = left < 1.2 && !o.hijack;
        // Pushback waits (a few minutes at most) for an arrival still taxiing in.
        if (left <= 0 && !o.hijack && (left < -8 || !this.arrivalTaxiing(o.port))) {
          o.plan = this.planFor(o);
          o.flight = new Flight(o.plan);
          o.state = 'moving';
          if (this.scanned && this.scanned.no === o.dep.no && this.aboard !== o) this.scanned = null;
        }
      }
      if (o.flight && (o.state === 'moving' || o.hijack)) {
        o.flight.step(dt, (p) => this.runwayClear(p, o), (x, z, h) => this.ahead(c, x, z, h));
        this.place(c, o.flight);
        if (o.flight.done) {
          if (o.hijack) {
            this.ops.splice(this.ops.indexOf(o), 1);
            this.host.air.takeControl(c);
            c.engines = c.spec.jets.map(() => 100);
            this.app.notify.toast({ kind: 'warning', title: 'The aircraft is yours', body: 'W throttle · A/D bank · Space pull up · Shift push down · G gear. Every fighter in the bay is coming.', icon: 'plane', duration: 8 });
            this.host.hijacked(c);
            continue;
          }
          if (!o.plan!.park) {
            this.clear(o);
            continue;
          }
          o.state = 'arrived';
          o.port = o.dest!.port;
          o.gate = o.dest!.gate;
          o.flight = null;
          c.st.engineOn = false;
          c.st.speed = 0;
          c.view.openDoor(c.view.boardingDoor, true);
          o.doorOpen = true;
          o.clearAt = now + 45;
          if (this.aboard === o) this.landedT = 0;
        }
      }
      if (o.state === 'arrived' && now > o.clearAt && this.aboard !== o && !this.nearCraft(c, 140)) this.clear(o);
    }
  }

  /** Puts the airframe where the autopilot says. */
  private place(c: Craft, f: Flight): void {
    const p = f.pose;
    const s = c.st;
    s.x = p.x;
    s.y = p.y;
    s.z = p.z;
    s.yaw = p.yaw;
    s.pitch = p.pitch;
    s.roll = p.roll;
    s.speed = p.speed;
    s.ground = p.ground;
    s.engineOn = true;
    s.rpm += ((p.power > 0.04 ? 1 : 0.5) - s.rpm) * 0.02;
    s.throttle += (p.power - s.throttle) * 0.05;
    s.gearDown = p.gear;
    s.gearK += ((p.gear ? 1 : 0) - s.gearK) * 0.01;
  }

  // ------------------------------------------------------------ the passenger

  private updateAboard(dt: number): void {
    const o = this.aboard;
    if (!o) return;
    if (o.craft.wreckT >= 0) {
      this.aboard = null;
      return;
    }
    if (this.landedT < 0) return;
    this.landedT += dt;
    if (this.landedT < 2.5) return;
    // At the gate: off you get.
    this.landedT = -1;
    this.aboard = null;
    const c = o.craft;
    if (o.port === 'intl') {
      const g = this.t?.gates[o.gate];
      const gx = INTL.gates[o.gate];
      this.host.air.disembark(g ? g.cab.x + 1 : gx - 3.4, -462.45, Math.PI / 2);
      this.app.notify.toast({ kind: 'info', title: 'Welcome to Westreach', body: 'Follow the jetway into the terminal. The exit is past security, on the right.', icon: 'plane', duration: 6 });
    } else {
      const d = c.doorSpot(this.tmp);
      this.host.air.disembark(d.x + Math.cos(c.st.yaw) * 1.5, d.z - Math.sin(c.st.yaw) * 1.5, c.st.yaw + Math.PI / 2);
      this.app.notify.toast({ kind: 'info', title: 'Welcome to Port Aurelia', body: 'Mind the stairs. The town is north of the terminal.', icon: 'plane', duration: 6 });
    }
    this.app.audio.play('doorOpen');
  }

  /** Climb aboard your flight. */
  private board(o: Op): void {
    const h = this.host;
    if (h.carriesWeapon()) {
      // The crew see it at the door, the captain calls it in, the police are waiting.
      this.app.notify.toast({ kind: 'warning', title: 'Weapon on board', body: 'The cabin crew saw it. The doors stay shut and the police are on their way up the jetway.', icon: 'gun', duration: 5 });
      h.wanted.force(3, h.pos.x, h.pos.z);
      this.alarm = 120;
      this.alarmLevel = Math.max(this.alarmLevel, 3);
      setTimeout(() => {
        if (this.host.air.phase === 'foot') this.host.bust();
      }, 2500);
      return;
    }
    h.session.removeItem('ticket');
    h.session.data.ticket = null;
    this.scanned = null;
    this.aboard = o;
    this.landedT = -1;
    h.air.ride(o.craft);
    this.app.audio.play('doorClose');
    this.app.notify.toast({ kind: 'info', title: `${o.dep.no} to ${o.dep.dest}`, body: `Find your seat. Departure ${clockText(o.dep.dep)}.`, icon: 'plane', duration: 5 });
  }

  /** Take the aircraft. */
  private hijack(o: Op): void {
    const h = this.host;
    const c = o.craft;
    h.wanted.force(5, c.st.x, c.st.z);
    h.session.removeItem('ticket');
    h.session.data.ticket = null;
    this.scanned = null;
    o.hijack = true;
    this.cancelled.add(this.key(o.dep));
    h.air.ride(c);
    c.view.openDoor('all', false);
    o.doorOpen = false;
    this.app.audio.play('scream', { volume: 0.6 });
    this.app.audio.play('alarm', { volume: 0.5 });
    // At gunpoint, the tug pushes you back onto the taxiway; then she's yours.
    const st = this.standOf(o.port, o.gate);
    const plan = o.port === 'intl' ? shuttleOut(o.gate, 1) : shuttleBack(o.gate, ARRIVAL_GATE);
    o.plan = { legs: [plan.legs[0]], park: null };
    o.flight = new Flight(o.plan);
    o.flight.pose.yaw = st.yaw;
    c.st.engineOn = true;
    this.app.notify.toast({ kind: 'warning', title: 'Hijack!', body: 'The ground crew push you back with your gun on them. Take off before the airport is shut.', icon: 'star', duration: 6 });
  }

  // ------------------------------------------------------------ interactions

  private ticketFor(port: Port): Ticket | null {
    const t = this.host.session.data.ticket;
    if (!t || !this.host.session.hasItem('ticket')) return null;
    return t.from === port && ticketValid(t, this.now) ? t : null;
  }

  private buildInteractables(): void {
    const h = this.host;
    const mk = (id: string, x: number, z: number, r: number, verb: string, label: () => string, enabled: () => boolean, go: () => void): Interactable => {
      const it: Interactable = { id, position: new THREE.Vector3(x, 0, z), radius: r, verb, label: '', enabled: () => enabled() && h.canAct(), onInteract: go };
      Object.defineProperty(it, 'label', { get: label });
      return it;
    };
    // Check-in desks at Westreach.
    const t = buildTerminalPlan();
    t.desks.forEach((d, i) => this.its.push(mk(`air:desk:${i}`, d.front.x, d.front.z, 1.8, 'Talk', () => 'Solmera Air · tickets', () => this.near(), () => this.desk('intl'))));
    // Gate desks.
    INTL.gates.forEach((_, i) => {
      const at = t.gates[i].desk;
      this.its.push(mk(`air:gate:${i}`, at.x, at.z, 1.8, 'Show pass', () => `Gate A${i + 1}`, () => this.near(), () => this.gateDesk('intl', i)));
      // The jetway cab: board (or take) the aircraft at this gate.
      const cab = t.gates[i].cab;
      this.its.push(mk(`air:board:${i}`, cab.x + 0.6, cab.z, 2.2, 'Board', () => this.boardLabel('intl', i), () => this.cabOp('intl', i) !== null, () => this.cabBoard('intl', i)));
      this.its.push(mk(`air:hijack:${i}`, cab.x + 1.6, cab.z, 2.2, 'Hijack', () => 'Take the aircraft · ★★★★★', () => this.cabOp('intl', i) !== null && h.carriesWeapon(), () => this.cabHijack('intl', i)));
    });
    // Aurelia Regional: a desk out front, the gate at the back, airstairs on the apron.
    const A = AURELIA_AIRPORT.terminal;
    this.its.push(mk('air:au:desk', A.x - 8, A.z - A.d / 2 - 1.6, 2, 'Talk', () => 'Solmera Air · tickets', () => this.nearAurelia(), () => this.desk('aurelia')));
    this.its.push(mk('air:au:gate', A.x + 6, A.z + A.d / 2 + 1.6, 2, 'Show pass', () => 'Gate R1', () => this.nearAurelia(), () => this.gateDesk('aurelia', 0)));
    const stairs = mk('air:au:board', 0, 0, 2.6, 'Board', () => this.boardLabel('aurelia', 0), () => this.stairsOp() !== null, () => this.cabBoard('aurelia', 0));
    const steal = mk('air:au:hijack', 0, 0, 2.6, 'Hijack', () => 'Take the aircraft · ★★★★★', () => this.stairsOp() !== null && h.carriesWeapon(), () => this.cabHijack('aurelia', 0));
    this.its.push(stairs, steal);
  }

  private nearAurelia(): boolean {
    const p = this.host.pos;
    return Math.hypot(p.x - AURELIA_AIRPORT.terminal.x, p.z - AURELIA_AIRPORT.terminal.z) < 120;
  }

  /** The aircraft at a gate that's still taking passengers. */
  private cabOp(port: Port, gate: number): Op | null {
    return this.ops.find((o) => o.port === port && o.gate === gate && o.state === 'gate' && o.dep.real && o.doorOpen && !o.hijack) ?? null;
  }

  private stairsOp(): Op | null {
    const o = this.cabOp('aurelia', 0);
    if (!o) return null;
    const d = o.craft.doorSpot(this.tmp);
    const p = this.host.pos;
    return Math.hypot(d.x - p.x, d.z - p.z) < 4 ? o : null;
  }

  private boardLabel(port: Port, gate: number): string {
    const o = this.cabOp(port, gate);
    return o ? `${o.dep.no} to ${o.dep.dest}` : 'Board';
  }

  private cabBoard(port: Port, gate: number): void {
    const o = this.cabOp(port, gate);
    if (!o) return;
    const s = this.scanned;
    if (!s || s.no !== o.dep.no || s.dep !== o.dep.dep) {
      this.app.notify.toast({ kind: 'warning', title: 'Boarding pass?', body: port === 'intl' ? 'Your pass has to be scanned at the gate desk first.' : 'Show your pass at the gate desk behind the terminal first.', icon: 'ticket' });
      return;
    }
    this.board(o);
  }

  private cabHijack(port: Port, gate: number): void {
    const o = this.cabOp(port, gate);
    if (o) this.hijack(o);
  }

  /** Buying a seat at the desk. */
  private desk(port: Port): void {
    const h = this.host;
    const now = this.now;
    const have = this.ticketFor(port);
    const lines: DialogueDef['lines'] = {};
    if (have) {
      lines.a = { speaker: 'agent', text: `You're all set: ${have.no} to ${PORT_NAME[have.to]}, departing ${clockText(have.dep)} from gate ${gateName(port, have.gate)}. Boarding starts ${clockText(have.dep - T.boarding)}. Security is straight ahead.`, next: null };
      h.openDialogue({ id: 'airdesk', start: 'a', lines });
      return;
    }
    const next = nextSellable(port, now);
    const choices: DialogueChoice[] = [];
    if (next) {
      const can = h.session.data.money >= TICKET_PRICE;
      choices.push({ text: `${next.dest} · ${next.no} at ${clockText(next.dep)} · gate ${gateName(port, next.gate)} · $${TICKET_PRICE}`, next: can ? 'sold' : 'broke', emit: can ? `airbuy:${next.no}:${next.dep}` : undefined });
    }
    if (port === 'intl') {
      const seen = new Set<string>();
      for (const d of departures('intl', now + T.sales, now + 600)) {
        if (d.real || seen.has(d.dest)) continue;
        seen.add(d.dest);
        choices.push({ text: `${d.dest} · ${d.no} at ${clockText(d.dep)}`, next: 'full' });
        if (seen.size >= 4) break;
      }
    }
    choices.push({ text: 'Just looking.', next: 'bye', tone: 'calm' });
    lines.a = { speaker: 'agent', text: `Welcome to Solmera Air. Where are we flying today? It's ${clockText(now)}; the desk closes ${T.sales} minutes before departure.`, choices };
    lines.sold = { speaker: 'agent', text: `Here's your boarding pass. Have it ready at security and at the gate. Boarding starts an hour before departure. No weapons past the line, please.`, next: null };
    lines.broke = { speaker: 'agent', text: `I'm sorry, the fare is $${TICKET_PRICE} and the card didn't go through.`, next: null };
    lines.full = { speaker: 'agent', text: "I'm afraid that one's fully booked, and so is the waiting list. Maybe next season.", next: null };
    lines.bye = { speaker: 'agent', text: 'Have a pleasant day.', next: null };
    h.openDialogue({ id: 'airdesk', start: 'a', lines }, (emits) => {
      const e = emits.find((x) => x.startsWith('airbuy:'));
      if (!e || !next) return;
      if (!h.session.addItem('ticket')) return;
      h.session.addMoney(-TICKET_PRICE);
      h.session.data.ticket = { no: next.no, from: port, to: next.to as Port, dep: next.dep, gate: next.gate };
      this.app.audio.play('buy');
      this.app.notify.toast({ kind: 'success', title: 'Boarding pass', body: `${next.no} to ${next.dest} · ${clockText(next.dep)} · gate ${gateName(port, next.gate)}`, icon: 'ticket', duration: 6 });
    });
  }

  /** Handing over the pass at the gate. */
  private gateDesk(port: Port, gate: number): void {
    const h = this.host;
    const t = this.ticketFor(port);
    const o = this.ops.find((x) => x.port === port && x.gate === gate && x.state === 'gate' && x.dep.real);
    const say = (text: string) => h.openDialogue({ id: 'airgate', start: 'a', lines: { a: { speaker: 'gateAgent', text, next: null } } });
    if (!t) return say(this.scanned ? 'You are checked in. Go ahead, down the jetway.' : 'Do you have a boarding pass? You can buy one at the Solmera Air desk.');
    if (t.gate !== gate) return say(`This is gate ${gateName(port, gate)}. Your flight leaves from gate ${gateName(port, t.gate)}.`);
    if (!o || o.dep.no !== t.no) return say('The aircraft is not at the gate yet. Please take a seat; we will call your flight.');
    const st = statusOf(o.dep, this.now);
    if (st === 'scheduled' || st === 'checkin') return say(`Boarding hasn't started yet. We begin at ${clockText(o.dep.dep - T.boarding)}.`);
    if (port === 'aurelia' && h.carriesWeapon()) {
      // The arch by the gate at Aurelia.
      this.beep(true);
      return;
    }
    h.session.removeItem('ticket');
    // Kept in the save too, so a reload between the gate and the door still boards.
    h.session.data.ticket = { ...t, scanned: true };
    this.scanned = h.session.data.ticket;
    this.app.audio.play('tick');
    this.app.notify.toast({ kind: 'success', title: 'Pass scanned', body: port === 'intl' ? `Gate ${gateName(port, gate)}: down the jetway and on board.` : 'Walk out to the aircraft and up the stairs.', icon: 'ticket' });
  }

  interactables(): Interactable[] {
    const o = this.cabOp('aurelia', 0);
    if (o) {
      const d = o.craft.doorSpot(this.tmp);
      for (const it of this.its) if (it.id === 'air:au:board' || it.id === 'air:au:hijack') it.position.set(d.x + (it.id === 'air:au:hijack' ? 1.2 : 0), 0, d.z);
    }
    return this.its;
  }

  // ------------------------------------------------------------ security

  private beep(armed: boolean): void {
    const h = this.host;
    if (this.beepT > 0) return;
    this.beepT = 2.5;
    if (!armed) {
      this.app.audio.play('tick', { pitch: 1.3 });
      return;
    }
    this.app.audio.play('alarm', { volume: 0.7 });
    this.alarm = 120;
    if (this.alarmLevel < 2) {
      this.alarmLevel = 2;
      h.wanted.force(2, h.pos.x, h.pos.z);
      this.app.notify.toast({ kind: 'warning', title: 'Metal detector', body: 'BEEP. Security is coming. Keep going and it only gets worse.', icon: 'star', duration: 5 });
    }
  }

  private updateSecurity(dt: number): void {
    const h = this.host;
    const p = h.pos;
    this.beepT = Math.max(0, this.beepT - dt);
    this.alarm = Math.max(0, this.alarm - dt);
    if (!this.alarm) this.alarmLevel = Math.min(this.alarmLevel, h.wanted.stars);
    const t = this.t;
    const secZ = INTL.securityZ;
    const onFoot = h.air.phase === 'foot';
    // Walking through an arch.
    if (onFoot && t && this.lastZ >= secZ && p.z < secZ) {
      for (const l of t.lanes) {
        if (Math.abs(p.x - l.x) < 1.2) {
          const armed = h.carriesWeapon();
          this.beep(armed);
          (l.light.material as THREE.MeshBasicMaterial).color.setHex(armed ? 0xff3030 : 0x3fdc6a);
        }
      }
    }
    this.lastZ = p.z;
    // Lane barriers lift for a valid pass (or stay up for whoever's at them when it's chaos).
    const pass = this.ticketFor('intl');
    if (t) {
      t.lanes.forEach((l, i) => {
        const near = Math.abs(p.x - l.x) < 2 && p.z > l.z + 2.5 && p.z < l.z + 7;
        const open = (near && !!pass) || (Math.abs(p.x - l.x) < 2 && p.z < l.z + 3.6 && p.z > l.z - 1);
        this.cols.lanes[i].off = open;
        l.barrier.rotation.z += ((open ? 1.45 : 0) - l.barrier.rotation.z) * Math.min(1, dt * 6);
        if (near && !pass && this.toldPass <= 0 && onFoot) {
          this.toldPass = 6;
          this.app.notify.toast({ kind: 'info', title: 'Security', body: 'Boarding pass, please. Tickets are sold at the Solmera Air desks.', icon: 'ticket', duration: 3 });
        }
      });
      // Arrivals exit: opens from airside only.
      const ex = t.exit;
      const out = Math.abs(p.x - ex.x) < 2.5 && p.z < ex.z && p.z > ex.z - 5;
      const through = Math.abs(p.x - ex.x) < 1.6 && Math.abs(p.z - ex.z) < 0.8 && this.cols.exit.off;
      this.cols.exit.off = out || through;
      ex.door.position.x += ((this.cols.exit.off ? ex.x + 2.2 : ex.x) - ex.door.position.x) * Math.min(1, dt * 6);
    }
    this.toldPass -= dt;
    // Gate doors: open for the pass holder, for anyone in the jetway and for arrivals.
    INTL.gates.forEach((gx, i) => {
      const tube = this.inTube(p.x, p.z) === i;
      const s = this.scanned;
      const mine = !!s && s.from === 'intl' && s.gate === i && Math.abs(p.x - gx) < 4 && p.z < -438 && p.z > -450;
      const open = tube || mine || (Math.abs(p.x - gx) < 2 && p.z < -445.5);
      this.cols.gateDoors[i].off = open;
      if (t) {
        const d = t.gates[i].door;
        d.position.x += ((open ? gx + 2.3 : gx) - d.position.x) * Math.min(1, dt * 5);
      }
    });
    // Armed and airside with the alarm up: it escalates.
    if (onFoot && this.alarm > 0 && this.airside(p.x, p.z)) {
      this.airsideT += dt;
      if (this.airsideT > 5 && this.alarmLevel < 3) {
        this.alarmLevel = 3;
        h.wanted.force(3, p.x, p.z);
        this.app.notify.toast({ kind: 'warning', title: 'Airport police', body: 'Airside lockdown. They know you are armed.', icon: 'star' });
      }
      if (this.inTube(p.x, p.z) >= 0 && this.alarmLevel < 4) {
        this.alarmLevel = 4;
        h.wanted.force(4, p.x, p.z);
      }
    } else this.airsideT = 0;
  }

  // ------------------------------------------------------------ people

  private spawnStaff(): void {
    const pop = this.app.world.population;
    const t = this.t!;
    const rand = Math.random;
    let n = 0;
    const put = (post: { x: number; z: number; face: number }, kind: Airport['staff'][number]['kind'], look: Appearance, gate?: number) => {
      const a = pop.spawnPerson(post.x, post.z, kind === 'guard' ? 'cop' : 'clerk', look, 7100 + n++);
      a.heading = a.idleFace = post.face;
      a.ctl = (act, dt) => this.staffStep(act, dt);
      this.staff.push({ a, post, kind, gate });
    };
    t.desks.forEach((d) => put(d.agent, 'desk', UNIFORM(rand)));
    INTL.gates.forEach((_, i) => put(t.gates[i].agent, 'gate', UNIFORM(rand), i));
    t.guards.forEach((g) => put(g, 'guard', UNIFORM(rand, 5, 8)));
    // Passengers waiting.
    const seats = [...t.seatsLand.sort(() => rand() - 0.5).slice(0, 7), ...t.seatsAir.sort(() => rand() - 0.5).slice(0, 14)];
    for (const s of seats) put(s, 'sit', randomAppearance(rand));
  }

  private dropStaff(): void {
    const pop = this.app.world.population;
    for (const s of this.staff) if (pop.actorOf(s.a.r) === s.a) pop.remove(s.a);
    this.staff = [];
  }

  private staffStep(a: Actor, dt: number): void {
    const s = this.staff.find((x) => x.a === a);
    if (!s) return;
    const pop = this.app.world.population;
    const p = this.host.pos;
    const pd = Math.hypot(p.x - a.pos.x, p.z - a.pos.z);
    // Security on alert: after you, and hands on you is an arrest.
    if (s.kind === 'guard' && this.alarm > 0 && this.host.air.phase === 'foot' && pd < 60) {
      let pur = this.nav.get(a);
      if (!pur) this.nav.set(a, (pur = new Pursuer()));
      a.speed = Math.min(5.6, a.speed + dt * 6);
      const way = pur.steer(this.app.cityQuery, a.pos, { x: p.x, z: p.z }, dt);
      const wx = way.x - a.pos.x;
      const wz = way.z - a.pos.z;
      const wd = Math.hypot(wx, wz) || 1;
      pop.move(a, wx / wd, wz / wd, Math.min(Math.max(0, pd - 0.6), a.speed * dt));
      if (pd < 1.1) {
        a.model.play('grab');
        this.alarm = 0;
        this.host.bust();
      }
      return;
    }
    const dx = s.post.x - a.pos.x;
    const dz = s.post.z - a.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.3) {
      a.speed = 1.5;
      pop.move(a, dx / d, dz / d, Math.min(d, a.speed * dt));
      return;
    }
    a.speed = 0;
    a.model.pose = s.kind === 'sit' ? 'sit' : 'none';
    const face = pd < 6 && s.kind !== 'sit' ? Math.atan2(p.x - a.pos.x, p.z - a.pos.z) : s.post.face;
    a.heading = angleLerp(a.heading, face, Math.min(1, dt * 4));
  }

  // ------------------------------------------------------------ the boards

  private updateScreens(): void {
    const t = this.t;
    if (!t) return;
    const now = this.now;
    const deps = departures('intl', now - 8, now + 600).slice(0, 7);
    const C = { w: '#ffffff', y: '#ffd24a', g: '#3fdc6a', r: '#ff6060', b: '#7ad0ff' };
    const statusColor = (st: string) => (st === 'BOARDING' || st === 'FINAL CALL' ? C.g : st === 'CANCELLED' || st === 'GATE CLOSED' ? C.r : st === 'DEPARTED' ? C.b : C.w);
    const rows = deps.map((d): [string, number, string][] => {
      const st = STATUS_TEXT[statusOf(d, now, this.cancelled.has(this.key(d)))];
      return [
        [clockText(d.dep), 3, C.y],
        [d.no, 26, C.w],
        [d.dest.toUpperCase(), 58, C.w],
        [gateName('intl', d.gate), 122, C.y],
        [st, 138, statusColor(st)],
      ];
    });
    for (const i of [0, 2, 3]) t.boards[i]?.draw(`DEPARTURES   ${clockText(now)}`, rows);
    const tone = (st: string): BoardRow['tone'] => (st === 'BOARDING' || st === 'FINAL CALL' || st === 'LANDED' ? 'ok' : st === 'CANCELLED' || st === 'GATE CLOSED' ? 'bad' : st === 'DEPARTED' ? 'done' : 'plain');
    this.fidsData.dep = deps.map((d) => {
      const st = STATUS_TEXT[statusOf(d, now, this.cancelled.has(this.key(d)))];
      return { cells: [clockText(d.dep), d.no, d.dest, gateName('intl', d.gate), st], tone: tone(st) };
    });
    this.fidsData.gates = INTL.gates.map((_, i) =>
      departures('intl', now - 2, now + 300)
        .filter((x) => x.gate === i)
        .slice(0, 3)
        .map((d) => {
          const st = STATUS_TEXT[statusOf(d, now, this.cancelled.has(this.key(d)))];
          return { cells: [clockText(d.dep), d.no, d.dest, `A${i + 1}`, st], tone: tone(st) };
        }),
    );
    // Arrivals: the shuttle from Aurelia.
    const arrRows: BoardRow[] = [];
    const arr = departures('aurelia', now - SHUTTLE_TIME - 20, now + 400)
      .slice(0, 7)
      .map((d): [string, number, string][] => {
        const op = this.ops.find((o) => o.dep.no === d.no && o.dep.dep === d.dep);
        const eta = d.dep + SHUTTLE_TIME;
        const st = this.cancelled.has(this.key(d)) ? 'CANCELLED' : op?.state === 'arrived' ? 'LANDED' : op?.flight && op.flight.leg?.kind === 'final' ? 'APPROACH' : now > eta + 5 ? 'LANDED' : now > d.dep ? 'IN FLIGHT' : 'ON TIME';
        arrRows.push({ cells: [clockText(eta), d.no, 'Port Aurelia', '', st], tone: st === 'LANDED' ? 'ok' : st === 'CANCELLED' ? 'bad' : 'plain' });
        return [
          [clockText(eta), 3, C.y],
          [d.no, 26, C.w],
          ['PORT AURELIA', 58, C.w],
          [st, 120, st === 'LANDED' ? C.g : st === 'CANCELLED' ? C.r : C.w],
        ];
      });
    t.boards[1]?.draw('ARRIVALS', arr, '#7ad0ff');
    this.fidsData.arr = arrRows;
    // Gate monitors.
    INTL.gates.forEach((_, i) => {
      const d = departures('intl', now - 2, now + 180).find((x) => x.gate === i);
      const m = t.gates[i].monitor;
      if (!d) return m.message(`GATE A${i + 1}`, 'NO DEPARTURES', '#7ad0ff');
      const st = STATUS_TEXT[statusOf(d, now, this.cancelled.has(this.key(d)))];
      m.draw(`GATE A${i + 1}  ${d.no}`, [[[d.dest.toUpperCase(), 3, C.w]], [[`DEP ${clockText(d.dep)}`, 3, C.y]], [[st, 3, statusColor(st)]], [[d.real ? 'SOLMERA AIR' : 'PARTNER', 3, C.b]]]);
    });
  }

  // ------------------------------------------------------------ update

  update(dt: number): void {
    const app = this.app;
    const p = this.host.pos;
    this.updateFlights(dt);
    this.updateAboard(dt);
    // The terminal exists while you're near it.
    if (this.near() && !this.t) {
      this.t = buildTerminal();
      app.scene.add(this.t.group);
      this.spawnStaff();
      this.screenT = 0;
    } else if (!this.near() && this.t) {
      this.dropStaff();
      this.t.dispose();
      this.t = null;
    }
    this.updateSecurity(dt);
    // Ticket gone stale.
    const tk = this.host.session.data.ticket;
    if (tk?.scanned && !this.scanned && !this.aboard) this.scanned = tk;
    if (tk && !this.aboard && !ticketValid(tk, this.now) && (!this.scanned || this.now > tk.dep)) {
      this.host.session.data.ticket = null;
      if (this.host.session.hasItem('ticket')) this.host.session.removeItem('ticket');
      if (this.scanned && this.scanned.no === tk.no) this.scanned = null;
      app.notify.toast({ kind: 'warning', title: 'Missed it', body: `${tk.no} has closed. Your boarding pass is no good now.`, icon: 'ticket' });
    }
    const t = this.t;
    if (!t) {
      this.fids.hide();
      return;
    }
    const onFoot = this.host.air.phase === 'foot';
    this.inside = onFoot && (this.inHall(p.x, p.z) || this.inTube(p.x, p.z) >= 0);
    t.shell.visible = !this.inside;
    const tube = onFoot ? this.inTube(p.x, p.z) : -1;
    t.gates.forEach((g, i) => (g.roof.visible = tube !== i));
    // Staff that wandered off the population (too far for a moment) come back.
    const pop = app.world.population;
    if (this.staff.some((s) => pop.actorOf(s.a.r) !== s.a && s.a.mood !== 'dead')) {
      this.dropStaff();
      this.spawnStaff();
    }
    this.screenT -= dt;
    if (this.screenT <= 0) {
      this.screenT = 1;
      this.updateScreens();
    }
    this.readBoards();
  }

  /** Standing in front of a screen: show what it says, readably. */
  private readBoards(): void {
    const t = this.t;
    const p = this.host.pos;
    if (!t || !this.inside || !this.host.canAct()) return this.fids.hide();
    const head = ['TIME', 'FLIGHT', 'DESTINATION', 'GATE', 'STATUS'];
    for (let i = 0; i < t.boards.length; i++) {
      const m = t.boards[i].mesh.position;
      const front = i === 2 || i === 3 ? m.z - p.z : p.z - m.z;
      if (Math.abs(p.x - m.x) < 5 && front > 0.5 && front < 9) {
        if (i === 1) return this.fids.show(`ARRIVALS · ${clockText(this.now)}`, ['ETA', 'FLIGHT', 'FROM', '', 'STATUS'], this.fidsData.arr);
        return this.fids.show(`DEPARTURES · ${clockText(this.now)}`, head, this.fidsData.dep);
      }
    }
    for (let i = 0; i < t.gates.length; i++) {
      const m = t.gates[i].monitor.mesh.position;
      if (Math.abs(p.x - m.x) < 3.5 && p.z > m.z && p.z - m.z < 6) {
        const rows = this.fidsData.gates[i] ?? [];
        return this.fids.show(`GATE A${i + 1} · ${clockText(this.now)}`, head, rows.length ? rows : [{ cells: ['', '', 'No departures', '', ''] }]);
      }
    }
    this.fids.hide();
  }

  /** The player was arrested or died: forget passes and alarms. */
  reset(): void {
    this.alarm = 0;
    this.alarmLevel = 0;
    if (this.host.session.data.ticket?.scanned) this.host.session.data.ticket = null;
    this.scanned = null;
    this.aboard = null;
    this.landedT = -1;
  }

  dispose(): void {
    this.fids.destroy();
    this.dropStaff();
    this.t?.dispose();
    this.t = null;
    for (const o of this.ops) if (o.craft !== this.host.air.mine) this.host.air.removeCraft(o.craft);
    this.ops = [];
    for (const c of [...this.cols.gateDoors, ...this.cols.lanes]) c.off = false;
    this.cols.exit.off = false;
  }
}

/** The terminal's layout (positions only), shared by the interactables. */
let PLAN: TerminalBuild | null = null;
function buildTerminalPlan(): TerminalBuild {
  if (!PLAN) {
    PLAN = buildTerminal();
    // Keep the numbers, drop the GPU side.
    PLAN.dispose();
  }
  return PLAN;
}

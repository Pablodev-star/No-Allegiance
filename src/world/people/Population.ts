import { forSaleSet } from '@/world/homes/realEstate';
import * as THREE from 'three';
import type { CityData, CityQuery } from '@/world/CityData';
import type { StructureKind } from '@/world/map/types';
import type { RoadNet, P2 } from '@/world/roads/RoadNet';
import type { VehicleSystem } from '@/world/vehicles/VehicleSystem';
import type { Vehicle } from '@/world/vehicles/Vehicle';
import { Driver } from '@/world/vehicles/Driver';
import { CharacterModel, type CharAction } from '@/render/CharacterModel';
import { randomAppearance, type Appearance } from '@/data/appearance';
import { Rng, angleLerp } from '@/core/math';
import { DISTRICTS } from '@/world/map/layout';
import { RETAIL_KINDS, shopProfile, staffNeeded, staffShifts } from '@/world/interiors/shops';

/** Somewhere a resident spends time. Indoor places hide them. */
export interface Place {
  x: number;
  z: number;
  kind: 'home' | 'work' | 'leisure' | 'shop' | 'beach' | 'pool' | 'park';
  indoor: boolean;
  /** Parking space for drivers (−1 = none). */
  spot: number;
  /** Index of the building (in city.structures), for indoor places. */
  si?: number;
}

/** One block of a resident's day: be at `place` from `from` to `to` (minutes of the day). */
export interface Stop {
  place: Place;
  from: number;
  to: number;
  /** How they get here from the previous stop. */
  mode: 'walk' | 'car';
}

export interface Resident {
  id: number;
  seed: number;
  home: Place;
  work: Place | null;
  workStart: number;
  workEnd: number;
  /** Days of the week (0 = Monday) they work. */
  workDays: boolean[];
  leisure: Place;
  shop: Place;
  outing: Place;
  pool: Place | null;
  /** Home parking space with their car, or −1. */
  car: number;
  /** Their car was taken (by the player): they walk from now on. */
  carLost: boolean;
}

export type ResidentState =
  | { kind: 'at'; stop: Stop }
  | { kind: 'travel'; from: Stop; to: Stop; t: number };

const WORK: StructureKind[] = ['shop', 'strip', 'store', 'diner', 'bar', 'restaurant', 'hotel', 'motel', 'civic', 'church', 'school', 'fire', 'police', 'mall', 'warehouse', 'hangar', 'tower', 'terminal', 'market', 'carwash', 'garage'];
const HOMES: StructureKind[] = ['house', 'bungalow', 'townhouse', 'cottage', 'farmhouse', 'mansion', 'trailer'];
const LEISURE: StructureKind[] = ['bar', 'diner', 'restaurant', 'mall', 'market'];
const SHOPS: StructureKind[] = ['shop', 'strip', 'store', 'market', 'mall', 'kiosk'];
/** Game minutes per metre: walking ~70 m/min, driving ~550 m/min (plus parking). */
const WALK_MPM = 70;
const DRIVE_MPM = 550;

const VIEW_R = 120;
const MAX_ACTORS = 34;

/** How a person on screen feels right now. */
export type Mood = 'calm' | 'flee' | 'fight' | 'dive' | 'thrown' | 'dead';
/** Who hurt someone (the player's crimes are the ones that matter). */
export type Attacker = 'player' | 'npc' | 'police' | 'car' | 'blast';

/** What the people around need to know about the player this frame. */
export interface PlayerInfo {
  pos: THREE.Vector3;
  inCar: boolean;
  /** A gun or explosive in hand. */
  armed: boolean;
  /** Down, arrested or otherwise not a target. */
  out: boolean;
  /** The player's car, if driving. */
  car: Vehicle | null;
}

export interface PopulationHooks {
  /** Someone got hurt (or killed). */
  hurt?(a: Actor, by: Attacker, killed: boolean): void;
  /** An angry NPC lands a blow on the player. */
  strikePlayer?(a: Actor, damage: number): void;
  /** A pedestrian was struck by a car. */
  runOver?(a: Actor, v: Vehicle, killed: boolean): void;
}

/** What a resident on screen is doing. */
export interface Actor {
  r: Resident;
  model: CharacterModel;
  pos: THREE.Vector3;
  heading: number;
  speed: number;
  /** Walking route and progress. */
  path: P2[];
  seg: number;
  /** Where the walk ends: enter a building, get in a car, or stand around. */
  then: 'vanish' | 'idle' | 'car';
  car: Vehicle | null;
  driver: Driver | null;
  waitT: number;
  idleFace: number;
  /** Stop this actor is serving (to know when the schedule moves on). */
  stop: Stop | null;
  dest: Stop | null;
  /** Hidden health: tougher builds take more. */
  hp: number;
  maxHp: number;
  /** 0..1: how likely they stand their ground. */
  brave: number;
  mood: Mood;
  moodT: number;
  /** Where the danger is (flee) or who they fight. */
  threat: THREE.Vector3;
  /** Sliding velocity (dives, knock-backs). */
  vx: number;
  vz: number;
  atkCd: number;
  diveCd: number;
  /** Seconds since death. */
  deadT: number;
  /** 'clerk' and 'cop' are placed by other systems; `ctl` then drives them. */
  role: 'resident' | 'stroller' | 'clerk' | 'cop';
  ctl: ((a: Actor, dt: number) => void) | null;
  /** Weapon id in hand (cops). */
  weapon: string | null;
  /** Interior they stand in (clerks): retired when it shuts. */
  site: number;
  /** Seconds since the player last hurt or threatened them (no 911 call while it's happening). */
  harmT: number;
  /** On the phone to the police (they stop to make the call). */
  calling: boolean;
}

/**
 * Residents of Solmera Bay. Every person has a home, many a job and a car,
 * and a week of routines that repeats (work days, evenings out, beach or pool
 * at the weekend). Only people near the camera exist as walking characters;
 * the rest of the city is worked out from the clock.
 */
export class Population {
  readonly residents: Resident[] = [];
  readonly group = new THREE.Group();
  private actors = new Map<number, Actor>();
  private byCar = new Map<number, Resident>();
  private timer = 0;
  private beaches: P2[] = [];
  private parks: P2[] = [];
  private tmp = new THREE.Vector3();
  private strollers = 0;
  private strollerId = 1_000_000;
  private rng = new Rng(77);
  /** 0..1 how busy the streets are (time of day, weather). */
  bustle = 1;
  hooks: PopulationHooks = {};
  /** Set by the game each frame. */
  player: PlayerInfo | null = null;
  /** Residents who died: world minute they come back to their routine. */
  readonly deadUntil = new Map<number, number>();
  private minutes = 0;
  private specialId = 2_000_000;

  constructor(
    private city: CityData,
    private query: CityQuery,
    private net: RoadNet,
    private vehicles: VehicleSystem,
  ) {
    this.findOutdoorSpots();
    this.populate();
  }

  // --------------------------------------------------------------- setup

  private door(i: number): P2 {
    const s = this.city.structures[i];
    const out = s.d / 2 + 1.2;
    let x = s.x + Math.sin(s.rot) * out;
    let z = s.z + Math.cos(s.rot) * out;
    // Nudge onto walkable ground.
    for (let k = 0; k < 6 && (!this.query.walkable(x, z) || this.query.buildingAt(x, z, 0.3)); k++) {
      x += Math.sin(s.rot) * 1.2;
      z += Math.cos(s.rot) * 1.2;
    }
    return { x, z };
  }

  private findOutdoorSpots(): void {
    const rng = new Rng(this.city.seed * 13 + 5);
    const sample = (cx: number, cz: number, r: number, n: number, ok: (x: number, z: number) => boolean) => {
      const out: P2[] = [];
      for (let k = 0; k < n * 30 && out.length < n; k++) {
        const a = rng.next() * Math.PI * 2;
        const d = Math.sqrt(rng.next()) * r;
        const x = cx + Math.cos(a) * d;
        const z = cz + Math.sin(a) * d;
        if (ok(x, z)) out.push({ x, z });
      }
      return out;
    };
    const free = (x: number, z: number) => this.query.walkable(x, z) && !this.query.buildingAt(x, z, 1) && this.net.surfaceAt(x, z) === 'off';
    const b = DISTRICTS.beach.label;
    this.beaches = sample(b.x, b.z + 40, 260, 60, (x, z) => free(x, z) && this.query.district(x, z).id === 'beach');
    for (const id of ['oldtown', 'palmcrest', 'harbor', 'flats'] as const) {
      const l = DISTRICTS[id].label;
      this.parks.push(...sample(l.x, l.z, 140, 12, free));
    }
  }

  private populate(): void {
    const city = this.city;
    const rng = new Rng(city.seed * 7 + 99);
    const works = city.structures.map((s, i) => ({ s, i })).filter((o) => WORK.includes(o.s.kind));
    const leis = city.structures.map((s, i) => ({ s, i })).filter((o) => LEISURE.includes(o.s.kind));
    const shops = city.structures.map((s, i) => ({ s, i })).filter((o) => SHOPS.includes(o.s.kind));
    const homeSpots = new Map<number, number[]>();
    city.parking.forEach((p, i) => {
      if (p.kind === 'home' && p.home >= 0) (homeSpots.get(p.home) ?? homeSpots.set(p.home, []).get(p.home)!).push(i);
    });
    const garageSpots = new Map<number, number[]>();
    city.parking.forEach((p, i) => {
      if (p.kind === 'garage' && p.home >= 0) (garageSpots.get(p.home) ?? garageSpots.set(p.home, []).get(p.home)!).push(i);
    });
    const workSpots = city.parking.map((p, i) => ({ p, i })).filter((o) => o.p.kind === 'work' || o.p.kind === 'lot');
    const usedSpots = new Set<number>();
    const nearestSpot = (x: number, z: number, maxD: number): number => {
      let best = -1;
      let bd = maxD;
      for (const o of workSpots) {
        if (usedSpots.has(o.i)) continue;
        const d = Math.hypot(o.p.x - x, o.p.z - z);
        if (d < bd) {
          bd = d;
          best = o.i;
        }
      }
      if (best >= 0) usedSpots.add(best);
      return best;
    };
    const nearest = <T extends { s: { x: number; z: number } }>(list: T[], x: number, z: number, jitter: number): T => {
      let best = list[0];
      let bd = Infinity;
      for (const o of list) {
        const d = Math.hypot(o.s.x - x, o.s.z - z) * (1 + rng.next() * jitter);
        if (d < bd) {
          bd = d;
          best = o;
        }
      }
      return best;
    };
    const place = (i: number, kind: Place['kind'], spot = -1): Place => ({ ...this.door(i), kind, indoor: true, spot, si: i });
    // Homes on the market stand empty (nobody lives there, no car on the drive).
    const forSale = forSaleSet(city);
    city.structures.forEach((s, hi) => {
      if (!HOMES.includes(s.kind)) return;
      const spots = homeSpots.get(hi) ?? [];
      const empty = forSale.has(hi);
      if (empty) for (const sp of [...spots, ...(garageSpots.get(hi) ?? [])]) this.vehicles.reserveSpot(sp);
      const n = s.kind === 'mansion' ? 2 : s.kind === 'townhouse' ? 2 : 1 + (rng.next() < 0.35 ? 1 : 0);
      const pool = city.pools.find((p) => Math.hypot(p.x - s.x, p.z - s.z) < 30);
      for (let k = 0; k < n; k++) {
        const id = this.residents.length;
        const car = k < spots.length && rng.next() < 0.85 ? spots[k] : -1;
        const employed = rng.next() < 0.78;
        const range = car >= 0 ? 0.9 : 0.25;
        const w = employed && works.length ? nearest(works, s.x + (rng.next() - 0.5) * 900 * range, s.z + (rng.next() - 0.5) * 900 * range, 0.5) : null;
        const workStart = (6.5 + rng.next() * 4) * 60;
        const workEnd = workStart + (6 + rng.next() * 3.5) * 60;
        const days = [true, true, true, true, true, rng.next() < 0.25, rng.next() < 0.1];
        if (rng.next() < 0.2) days[Math.floor(rng.next() * 5)] = false;
        const l = nearest(leis, s.x, s.z, 1.5);
        const sh = nearest(shops, s.x, s.z, 1);
        const outing = rng.next() < 0.5 && this.beaches.length ? this.beaches[Math.floor(rng.next() * this.beaches.length)] : this.parks[Math.floor(rng.next() * this.parks.length)] ?? this.door(hi);
        const r: Resident = {
          id,
          seed: Math.floor(rng.next() * 1e9),
          home: place(hi, 'home', car),
          work: w ? place(w.i, 'work', car >= 0 ? nearestSpot(w.s.x, w.s.z, 70) : -1) : null,
          workStart,
          workEnd,
          workDays: days,
          leisure: place(l.i, 'leisure', car >= 0 ? nearestSpot(l.s.x, l.s.z, 60) : -1),
          shop: place(sh.i, 'shop', -1),
          outing: { ...outing, kind: this.beaches.includes(outing) ? 'beach' : 'park', indoor: false, spot: -1 },
          pool: pool ? { x: pool.x + 2, z: pool.z + 2, kind: 'pool', indoor: false, spot: -1 } : null,
          car,
          carLost: false,
        };
        // An empty home still draws its numbers, so everyone else stays as they were.
        if (empty) continue;
        this.residents.push(r);
        if (car >= 0) {
          this.byCar.set(car, r);
          this.vehicles.claimSpot(car, id);
          for (const p of [r.work, r.leisure]) if (p && p.spot >= 0) this.vehicles.reserveSpot(p.spot);
        }
      }
    });
    this.staffShops(place);
  }

  /**
   * Shops, bars and restaurants get a crew whose shifts cover the opening
   * hours: weekday and weekend staff, early and late. Short-handed places
   * hire from the neighbourhood.
   */
  private staffShops(place: (i: number, kind: Place['kind'], spot?: number) => Place): void {
    const crews = new Map<number, Resident[]>();
    for (const r of this.residents) if (r.work?.si !== undefined) (crews.get(r.work.si) ?? crews.set(r.work.si, []).get(r.work.si)!).push(r);
    const retail = new Set<Resident>();
    this.city.structures.forEach((s, i) => {
      const prof = shopProfile(s);
      if (!prof) return;
      const crew = crews.get(i) ?? [];
      const need = staffNeeded(prof);
      if (crew.length < need) {
        const pool = this.residents
          .filter((r) => !retail.has(r) && !crew.includes(r) && (r.work === null || !this.isRetail(r.work.si)))
          .map((r) => ({ r, d: Math.hypot(r.home.x - s.x, r.home.z - s.z) }))
          .sort((a, b) => a.d - b.d);
        for (let k = 0; crew.length < need && k < pool.length; k++) {
          const r = pool[k].r;
          r.work = place(i, 'work', -1);
          crew.push(r);
        }
      }
      staffShifts(prof, crew.length).forEach((sh, k) => {
        const r = crew[k];
        r.workStart = sh.start;
        r.workEnd = sh.end;
        r.workDays = sh.days;
        retail.add(r);
      });
      this.crews.set(i, crew);
    });
  }

  private isRetail(si: number | undefined): boolean {
    return si !== undefined && RETAIL_KINDS.includes(this.city.structures[si].kind);
  }

  /** Staff of each shop (by structure index). */
  readonly crews = new Map<number, Resident[]>();

  // ------------------------------------------------------------ schedule

  /** The resident's plan for a day of the week. Same weekday, same plan. */
  schedule(r: Resident, weekday: number): Stop[] {
    const rnd = new Rng(r.seed + weekday * 7919);
    const H = (h: number) => h * 60;
    const mode = (to: Place): 'walk' | 'car' => (r.car >= 0 && !r.carLost && Math.hypot(to.x - r.home.x, to.z - r.home.z) > 420 ? 'car' : 'walk');
    const stops: Stop[] = [];
    const add = (place: Place, from: number, to: number) => {
      const prev = stops[stops.length - 1];
      const m = place === r.home && prev ? (prev.mode === 'car' ? 'car' : 'walk') : mode(place);
      if (prev) {
        // Leave early enough to arrive on time.
        const travel = this.travelTime(prev.place, place, m);
        prev.to = Math.min(prev.to, from - travel);
      }
      stops.push({ place, from, to, mode: m });
    };
    add(r.home, 0, H(24));
    const working = r.work && r.workDays[weekday];
    if (working) {
      add(r.work!, r.workStart, r.workEnd);
      if (rnd.next() < 0.3 && r.workEnd < H(20.5)) add(r.leisure, r.workEnd + 50, r.workEnd + H(1 + rnd.next() * 1.5));
    } else if (weekday >= 5) {
      const roll = rnd.next();
      if (roll < 0.45) add(r.outing, H(10.5 + rnd.next() * 2), H(16 + rnd.next() * 2));
      else if (roll < 0.7 && r.pool) add(r.pool, H(11 + rnd.next() * 2), H(15 + rnd.next() * 2));
      else if (roll < 0.9) add(r.shop, H(10 + rnd.next() * 4), H(11 + rnd.next() * 4) + H(1));
      if (rnd.next() < 0.35) add(r.leisure, H(19.5 + rnd.next()), H(22 + rnd.next() * 1.5));
    } else {
      if (rnd.next() < 0.6) add(r.shop, H(9.5 + rnd.next() * 3), H(11.5 + rnd.next() * 3));
      if (rnd.next() < 0.5) add(r.outing, H(15 + rnd.next() * 2), H(17.5 + rnd.next()));
    }
    // Home again for the night.
    const last = stops[stops.length - 1];
    if (last.place !== r.home) add(r.home, Math.min(H(23.9), last.to + this.travelTime(last.place, r.home, last.mode === 'car' ? 'car' : 'walk')), H(24));
    // Pool is in the back garden: no trip there.
    for (const s of stops) if (s.place.kind === 'pool') s.mode = 'walk';
    return stops;
  }

  private travelTime(a: P2, b: P2, mode: 'walk' | 'car'): number {
    const d = Math.hypot(a.x - b.x, a.z - b.z) * 1.3;
    return mode === 'car' ? 4 + d / DRIVE_MPM : 1 + d / WALK_MPM;
  }

  /** Where a resident is (or is heading) at a world minute. */
  stateAt(r: Resident, minutes: number): ResidentState {
    const day = Math.floor(minutes / 1440);
    const t = minutes - day * 1440;
    const stops = this.schedule(r, ((day % 7) + 7) % 7);
    for (let i = 0; i < stops.length; i++) {
      const s = stops[i];
      if (t >= s.from && t < s.to) return { kind: 'at', stop: s };
      const n = stops[i + 1];
      if (n && t >= s.to && t < n.from) return { kind: 'travel', from: s, to: n, t: (t - s.to) / Math.max(0.01, n.from - s.to) };
    }
    return { kind: 'at', stop: stops[0] };
  }

  /** Where the resident's car should be at a world minute (a parking space), or −1 when on the move. */
  private carSpotAt(r: Resident, minutes: number): number {
    const st = this.stateAt(r, minutes);
    if (st.kind === 'at') return st.stop.mode === 'car' || st.stop.place === r.home ? (st.stop.place.spot >= 0 ? st.stop.place.spot : r.car) : r.car;
    return st.to.mode === 'car' ? -1 : st.from.mode === 'car' ? (st.from.place.spot >= 0 ? st.from.place.spot : r.car) : r.car;
  }

  // -------------------------------------------------------------- update

  /** Pedestrian positions near a point (for drivers). */
  walkers(x: number, z: number, rad: number): P2[] {
    const out: P2[] = [];
    for (const a of this.actors.values()) if (!a.car && a.mood !== 'dead' && a.model.root.visible && Math.abs(a.pos.x - x) < rad && Math.abs(a.pos.z - z) < rad) out.push(a.pos);
    return out;
  }

  update(dt: number, minutes: number, focus: THREE.Vector3, signalTime: number, player: THREE.Vector3 | null): void {
    this.minutes = minutes;
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = 0.5;
      this.think(minutes, focus);
    }
    for (const a of [...this.actors.values()]) this.step(a, dt, signalTime, minutes, focus, player);
  }

  /** Passers-by: people out on errands nobody tracks, so the pavements feel alive. */
  private stroll(minutes: number, focus: THREE.Vector3): void {
    const hour = (minutes / 60) % 24;
    const day = hour > 7 && hour < 22 ? 1 : hour > 5 && hour < 24 ? 0.45 : 0.15;
    const want = Math.round(16 * day * this.bustle);
    for (let k = 0; k < 40; k++) {
      if (this.strollers >= want || this.actors.size >= MAX_ACTORS) return;
      const a = this.rng.next() * Math.PI * 2;
      const d = 30 + this.rng.next() * 70;
      const x = focus.x + Math.cos(a) * d;
      const z = focus.z + Math.sin(a) * d;
      if (this.net.surfaceAt(x, z) !== 'walk' || !this.query.walkable(x, z) || this.query.buildingAt(x, z, 0.4)) continue;
      const b = this.rng.next() * Math.PI * 2;
      const e = 70 + this.rng.next() * 140;
      const route = this.net.routeWalk(x, z, x + Math.cos(b) * e, z + Math.sin(b) * e);
      if (!route || route.line.length < 3) continue;
      const id = this.strollerId++;
      const here: Place = { x, z, kind: 'park', indoor: false, spot: -1 };
      const r: Resident = { id, seed: id * 2654435761, home: here, work: null, workStart: 0, workEnd: 0, workDays: [], leisure: here, shop: here, outing: here, pool: null, car: -1, carLost: true };
      const act = this.actor(r, x, z);
      act.path = route.line.slice(1);
      act.seg = 0;
      act.path.unshift({ x, z });
      act.then = 'vanish';
      this.strollers++;
    }
  }

  /** Spawns and retires actors, and keeps parked cars where the routines put them. */
  private think(minutes: number, focus: THREE.Vector3): void {
    this.stroll(minutes, focus);
    const near = (p: P2, r = VIEW_R) => Math.hypot(p.x - focus.x, p.z - focus.z) < r;
    for (const r of this.residents) {
      // Car whereabouts for spaces around the camera.
      if (r.car >= 0 && !r.carLost && this.vehicles.isTaken(r.car)) r.carLost = true;
      if (r.car >= 0 && !r.carLost && !this.actors.get(r.id)?.car) {
        const spot = this.carSpotAt(r, minutes);
        for (const sp of [r.car, r.work?.spot ?? -1, r.leisure.spot]) {
          if (sp < 0) continue;
          const s = this.city.parking[sp];
          if (!near(s, VIEW_R + 60)) continue;
          const v = this.vehicles.vehicleAtSpot(sp);
          if (v && (v.playerOwned || v.occupant)) {
            if (v.playerOwned && sp === r.car) r.carLost = true;
            continue;
          }
          if (!v) this.vehicles.setSpotCar(sp, sp === spot, r.car);
        }
      }
      if (this.actors.has(r.id)) continue;
      if (this.actors.size >= MAX_ACTORS) continue;
      const back = this.deadUntil.get(r.id);
      if (back !== undefined) {
        if (minutes < back) continue;
        this.deadUntil.delete(r.id);
      }
      const st = this.stateAt(r, minutes);
      if (st.kind === 'at') {
        if (!st.stop.place.indoor && near(st.stop.place)) this.spawnIdle(r, st.stop);
        continue;
      }
      const { from, to } = st;
      if (!near(from.place) && !near(to.place)) {
        const mx = from.place.x + (to.place.x - from.place.x) * st.t;
        const mz = from.place.z + (to.place.z - from.place.z) * st.t;
        if (!near({ x: mx, z: mz })) continue;
      }
      if (to.mode === 'car' && !r.carLost) {
        // Only if we can see them leave: their car must be parked here and on screen.
        const spot = from.place.spot >= 0 ? from.place.spot : r.car;
        const v = this.vehicles.vehicleAtSpot(spot);
        if (v && v.parked && !v.playerOwned && st.t < 0.5 && near(from.place, VIEW_R - 20)) {
          const b = v.body;
          const side = { x: b.x + Math.cos(b.yaw) * (b.hw + 0.6), z: b.z - Math.sin(b.yaw) * (b.hw + 0.6) };
          this.spawnWalker(r, from.place, side, 0, 'car', v, from, to);
        }
        continue;
      }
      if (to.mode === 'car') continue;
      this.spawnWalker(r, from.place, to.place, st.t, to.place.indoor ? 'vanish' : 'idle', null, from, to);
    }
  }

  private makeModel(r: Resident): CharacterModel {
    const rnd = new Rng(r.seed);
    const m = new CharacterModel(randomAppearance(() => rnd.next()));
    this.group.add(m.root);
    return m;
  }

  private spawnIdle(r: Resident, stop: Stop): void {
    const rnd = new Rng(r.seed + 3);
    const x = stop.place.x + (rnd.next() - 0.5) * 6;
    const z = stop.place.z + (rnd.next() - 0.5) * 6;
    const a = this.actor(r, x, z);
    a.then = 'idle';
    a.stop = stop;
    a.idleFace = rnd.next() * Math.PI * 2;
  }

  private actor(r: Resident, x: number, z: number, look?: Appearance): Actor {
    const model = look ? new CharacterModel(look) : this.makeModel(r);
    if (look) this.group.add(model.root);
    const rnd = new Rng(r.seed + 11);
    const build = model.appearance.body;
    const maxHp = (build === 'heavy' ? 115 : build === 'athletic' ? 110 : build === 'slim' ? 80 : 95) * (0.85 + rnd.next() * 0.3);
    const a: Actor = {
      r,
      model,
      pos: new THREE.Vector3(x, this.query.groundY(x, z), z),
      heading: 0,
      speed: 0,
      path: [],
      seg: 0,
      then: 'idle',
      car: null,
      driver: null,
      waitT: 0,
      idleFace: 0,
      stop: null,
      dest: null,
      hp: maxHp,
      maxHp,
      brave: Math.min(1, rnd.next() * (build === 'athletic' || build === 'heavy' ? 1.25 : 0.95)),
      mood: 'calm',
      moodT: 0,
      threat: new THREE.Vector3(),
      vx: 0,
      vz: 0,
      atkCd: 0,
      diveCd: 0,
      deadT: 0,
      role: r.id >= 1_000_000 ? 'stroller' : 'resident',
      ctl: null,
      weapon: null,
      site: -1,
      harmT: 999,
      calling: false,
    };
    model.root.position.copy(a.pos);
    this.actors.set(r.id, a);
    return a;
  }

  private spawnWalker(r: Resident, from: P2, to: P2, t: number, then: Actor['then'], car: Vehicle | null, fromStop: Stop, toStop: Stop): void {
    let path: P2[];
    if (then === 'car') path = [from, to];
    else {
      const route = this.net.routeWalk(from.x, from.z, to.x, to.z);
      path = route ? route.line : [from, to];
    }
    // Start part-way along when the trip is already under way.
    let L = 0;
    for (let i = 1; i < path.length; i++) L += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
    let skip = L * Math.min(0.95, t);
    let seg = 0;
    let sx = path[0].x;
    let sz = path[0].z;
    while (seg < path.length - 1) {
      const a = path[seg];
      const b = path[seg + 1];
      const l = Math.hypot(b.x - a.x, b.z - a.z);
      if (skip <= l) {
        const k = l > 0 ? skip / l : 0;
        sx = a.x + (b.x - a.x) * k;
        sz = a.z + (b.z - a.z) * k;
        break;
      }
      skip -= l;
      seg++;
    }
    const a = this.actor(r, sx, sz);
    a.path = path;
    a.seg = seg;
    a.then = then;
    a.car = car;
    a.stop = fromStop;
    a.dest = toStop;
  }

  private retire(a: Actor): void {
    if (a.role === 'stroller') this.strollers--;
    a.model.hold(null);
    a.model.dispose();
    this.group.remove(a.model.root);
    this.actors.delete(a.r.id);
  }

  private step(a: Actor, dt: number, signalTime: number, minutes: number, focus: THREE.Vector3, player: THREE.Vector3 | null): void {
    const far = Math.hypot(a.pos.x - focus.x, a.pos.z - focus.z) > VIEW_R + 50;
    // A calm witness stops where they are to make the call (a scared one keeps running).
    if (a.calling && !a.driver && !a.ctl && a.mood === 'calm') {
      a.speed = 0;
      this.finish(a, dt, far);
      return;
    }
    // Driving.
    if (a.driver && a.car) {
      const v = a.car;
      if (!v.view || v.playerOwned || !v.alive) {
        a.r.carLost = v.playerOwned || !v.alive;
        this.vehicles.drivers.delete(v);
        if (v.occupant === 'ai') v.occupant = null;
        this.retire(a);
        return;
      }
      a.pos.set(v.body.x, v.body.y, v.body.z);
      if (a.driver.state === 'arrived' && v.speed < 0.4) {
        // Park, get out, walk in.
        this.vehicles.drivers.delete(v);
        v.occupant = null;
        v.setEngine(false);
        v.controls = { throttle: 0, brake: 1, steer: 0, handbrake: true };
        const spot = a.dest?.place.spot ?? -1;
        if (spot >= 0) this.vehicles.parkOn(v, spot);
        else if (a.dest?.place === a.r.home) this.vehicles.parkOn(v, a.r.car);
        v.owner = a.r.id;
        v.view?.openDoor(0, true);
        setTimeout(() => v.view?.openDoor(0, false), 900);
        const side = { x: v.body.x + Math.cos(v.body.yaw) * (v.body.hw + 0.6), z: v.body.z - Math.sin(v.body.yaw) * (v.body.hw + 0.6) };
        const dest = a.dest!.place;
        const route = this.net.routeWalk(side.x, side.z, dest.x, dest.z);
        a.path = route && route.length < Math.hypot(dest.x - side.x, dest.z - side.z) * 2.5 + 30 ? route.line : [side, dest];
        a.seg = 0;
        a.pos.set(side.x, 0, side.z);
        a.then = dest.indoor ? 'vanish' : 'idle';
        a.car = null;
        a.driver = null;
        a.model.root.visible = true;
      }
      if (far && a.car) {
        // Off screen: the trip finishes in the abstract.
        this.vehicles.drivers.delete(v);
        this.vehicles.remove(v);
        this.retire(a);
      }
      return;
    }
    const m = a.model;
    if (this.react(a, dt, far)) return;
    if (a.path.length && a.seg < a.path.length - 1) {
      const b = a.path[a.seg + 1];
      const dx = b.x - a.pos.x;
      const dz = b.z - a.pos.z;
      const d = Math.hypot(dx, dz);
      // Crossings: wait for the walk signal at lights, and for traffic elsewhere.
      let wait = false;
      if (d > 2 && d < 30) {
        const mx = a.pos.x + dx * 0.5;
        const mz = a.pos.z + dz * 0.5;
        if (this.net.surfaceAt(mx, mz) === 'road' && this.net.surfaceAt(a.pos.x, a.pos.z) !== 'road') {
          const ji = this.junctionNear(mx, mz);
          if (ji >= 0 && this.net.ctl[ji].control === 'signal') wait = !this.net.walkSignal(ji, signalTime);
          else wait = this.vehicles.near(mx, mz, 9).some((v) => v.speed > 1.5);
        }
      }
      a.waitT = wait ? a.waitT + dt : 0;
      if (wait && a.waitT < 60) {
        a.speed = Math.max(0, a.speed - dt * 4);
      } else {
        a.speed = Math.min(1.35, a.speed + dt * 3);
        const step = Math.min(d, a.speed * dt);
        if (d > 0.01) {
          a.pos.x += (dx / d) * step;
          a.pos.z += (dz / d) * step;
          a.heading = angleLerp(a.heading, Math.atan2(dx, dz), Math.min(1, dt * 8));
        }
        if (d < 0.3) a.seg++;
      }
    } else if (a.then === 'car' && a.car) {
      // At the car: open the door, get in, drive off.
      const v = a.car;
      if (!v.view || v.playerOwned || !v.parked) {
        this.retire(a);
        return;
      }
      v.view.openDoor(0, true);
      v.occupant = 'ai';
      v.owner = a.r.id;
      v.setEngine(true);
      m.root.visible = false;
      setTimeout(() => v.view?.openDoor(0, false), 600);
      const d = new Driver(this.net, () => Math.random());
      const dest = a.dest!.place;
      const spot = dest.spot >= 0 ? dest.spot : dest === a.r.home ? a.r.car : -1;
      const sp = spot >= 0 ? this.city.parking[spot] : null;
      if (sp) this.vehicles.setSpotCar(spot, false, -1);
      d.goTo(v, sp ? { x: sp.x, z: sp.z, park: { x: sp.x, z: sp.z, yaw: sp.yaw } } : { x: dest.x, z: dest.z });
      this.vehicles.drivers.set(v, d);
      a.driver = d;
      a.then = 'vanish';
      return;
    } else if (a.then === 'vanish') {
      this.retire(a);
      return;
    } else {
      // Standing about: chat, sunbathe, look at the sea. Leave when the plan moves on.
      a.speed = Math.max(0, a.speed - dt * 4);
      a.heading = angleLerp(a.heading, a.idleFace, Math.min(1, dt * 3));
      const st = this.stateAt(a.r, minutes);
      if (st.kind !== 'at' || st.stop.place !== a.stop?.place) {
        if (st.kind === 'travel' && st.to.mode !== 'car') {
          const to = st.to.place;
          const route = this.net.routeWalk(a.pos.x, a.pos.z, to.x, to.z);
          a.path = route ? route.line : [{ x: a.pos.x, z: a.pos.z }, to];
          a.seg = 0;
          a.then = to.indoor ? 'vanish' : 'idle';
          a.stop = st.to;
        } else a.then = 'vanish';
      }
    }
    // Keep out of the player's way (they don't mind being bumped yet).
    if (player) {
      const dx = a.pos.x - player.x;
      const dz = a.pos.z - player.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.8 && d > 0.001) {
        a.pos.x += (dx / d) * (0.8 - d);
        a.pos.z += (dz / d) * (0.8 - d);
      }
    }
    this.dodge(a);
    // Step aside from cars driving at them.
    for (const v of this.vehicles.near(a.pos.x, a.pos.z, 3)) {
      if (v.speed < 2) continue;
      const b = v.body;
      const c = Math.cos(b.yaw);
      const s = Math.sin(b.yaw);
      const lx = (a.pos.x - b.x) * c - (a.pos.z - b.z) * s;
      const lz = (a.pos.x - b.x) * s + (a.pos.z - b.z) * c;
      if (Math.abs(lx) < b.hw + 0.5 && Math.abs(lz) < b.hd + 0.5) {
        const side = lx >= 0 ? 1 : -1;
        a.pos.x += c * side * 0.25;
        a.pos.z -= s * side * 0.25;
      }
    }
    this.finish(a, dt, far);
  }

  /** Common tail: cars hitting them, ground, animation, leaving the view. */
  private finish(a: Actor, dt: number, far: boolean): void {
    a.harmT += dt;
    if (a.mood !== 'dead') this.struck(a);
    if (!this.actors.has(a.r.id)) return;
    const m = a.model;
    const gy = this.query.groundY(a.pos.x, a.pos.z);
    a.pos.y += (gy - a.pos.y) * Math.min(1, dt * 10);
    m.root.position.copy(a.pos);
    m.root.rotation.y = a.heading;
    m.update(dt, a.speed / 4.6);
    if (far) this.retire(a);
  }

  // ------------------------------------------------------------- reactions

  /** Fleeing, fighting, diving, flying and lying dead. Returns true when handled. */
  private react(a: Actor, dt: number, far: boolean): boolean {
    if (a.ctl) {
      if (a.mood === 'dead') this.deadStep(a, dt);
      else if (a.mood === 'dive' || a.mood === 'thrown') {
        this.slide(a, dt);
        a.moodT -= dt;
        if (a.moodT <= 0) {
          a.mood = 'calm';
          a.model.pose = 'none';
        }
      } else a.ctl(a, dt);
      if (this.actors.has(a.r.id)) this.finish(a, dt, far && a.role !== 'cop');
      return true;
    }
    if (a.mood === 'calm') return false;
    a.moodT -= dt;
    a.atkCd -= dt;
    const pl = this.player;
    switch (a.mood) {
      case 'dead':
        this.deadStep(a, dt);
        break;
      case 'dive':
      case 'thrown':
        this.slide(a, dt);
        if (a.moodT <= 0) {
          if (a.mood === 'thrown' && a.hp > 0) this.panic(a, a.threat, 10);
          else this.calm(a);
        }
        break;
      case 'flee': {
        // Away from the danger, as fast as legs go.
        const dx = a.pos.x - a.threat.x;
        const dz = a.pos.z - a.threat.z;
        const d = Math.hypot(dx, dz) || 1;
        a.speed = Math.min(5.4 + a.brave * 0.6, a.speed + dt * 6);
        this.move(a, dx / d, dz / d, a.speed * dt);
        if (a.moodT <= 0 && d > 25) this.calm(a);
        if (Math.random() < dt * 0.25) this.scream(a);
        break;
      }
      case 'fight': {
        if (!pl || pl.out || pl.inCar || a.moodT <= 0) {
          this.calm(a);
          break;
        }
        if (pl.armed && a.brave < 0.92) {
          this.panic(a, pl.pos, 10);
          break;
        }
        const dx = pl.pos.x - a.pos.x;
        const dz = pl.pos.z - a.pos.z;
        const d = Math.hypot(dx, dz) || 1;
        if (d > 32) {
          this.calm(a);
          break;
        }
        if (d > 1.15) {
          a.speed = Math.min(4.3, a.speed + dt * 6);
          this.move(a, dx / d, dz / d, Math.min(d - 1, a.speed * dt));
        } else {
          a.speed = Math.max(0, a.speed - dt * 8);
          a.heading = angleLerp(a.heading, Math.atan2(dx, dz), Math.min(1, dt * 10));
          if (a.atkCd <= 0) {
            const moves: CharAction[] = ['slap', 'punch', 'punch', 'kick'];
            const mv = moves[Math.floor(Math.random() * moves.length)];
            a.model.play(mv);
            a.atkCd = 0.85 + Math.random() * 0.7;
            const dmg = (mv === 'kick' ? 8 : mv === 'punch' ? 6 : 3) * (0.7 + a.brave * 0.6) * (a.maxHp / 95);
            setTimeout(() => {
              const p = this.player;
              if (!p || a.mood !== 'fight' || !this.actors.has(a.r.id)) return;
              if (Math.hypot(p.pos.x - a.pos.x, p.pos.z - a.pos.z) < 1.7) this.hooks.strikePlayer?.(a, dmg);
            }, 160);
          }
        }
        break;
      }
    }
    if (this.actors.has(a.r.id)) this.finish(a, dt, far);
    return true;
  }

  /** Walk on in the world (straight line, buildings in the way). */
  move(a: Actor, ux: number, uz: number, step: number): void {
    const px = a.pos.x;
    const pz = a.pos.z;
    const r = this.query.resolve(px + ux * step, pz + uz * step, 0.35, px, pz);
    a.pos.x = r.x;
    a.pos.z = r.z;
    if (step > 1e-4) a.heading = angleLerp(a.heading, Math.atan2(ux, uz), 0.25);
  }

  private slide(a: Actor, dt: number): void {
    const px = a.pos.x;
    const pz = a.pos.z;
    const r = this.query.resolve(px + a.vx * dt, pz + a.vz * dt, 0.35, px, pz);
    a.pos.x = r.x;
    a.pos.z = r.z;
    const k = Math.exp(-dt * (a.mood === 'dead' ? 4 : 3));
    a.vx *= k;
    a.vz *= k;
    a.speed = 0;
  }

  private deadStep(a: Actor, dt: number): void {
    a.deadT += dt;
    if (Math.abs(a.vx) + Math.abs(a.vz) > 0.05) this.slide(a, dt);
    a.speed = 0;
    // Lie there a while, then fade away.
    const LIE = 28;
    if (a.deadT > LIE) a.model.setOpacity(Math.max(0, 1 - (a.deadT - LIE) / 2.5));
    if (a.deadT > LIE + 2.5) this.retire(a);
  }

  /** Back to their day: walk to wherever they should be (or home). */
  private calm(a: Actor): void {
    a.mood = 'calm';
    a.model.pose = 'none';
    a.speed = Math.min(a.speed, 1.4);
    const st = this.stateAt(a.r, this.minutes);
    const to = st.kind === 'at' ? st.stop.place : st.to.place;
    const route = this.net.routeWalk(a.pos.x, a.pos.z, to.x, to.z);
    a.path = route ? route.line : [{ x: a.pos.x, z: a.pos.z }, to];
    a.seg = 0;
    a.then = to.indoor || a.role === 'stroller' ? 'vanish' : 'idle';
    a.stop = st.kind === 'at' ? st.stop : st.to;
    a.car = null;
  }

  private panic(a: Actor, from: { x: number; z: number }, t: number): void {
    if (a.mood === 'dead') return;
    if (a.mood !== 'flee') this.scream(a);
    a.mood = 'flee';
    a.moodT = t + Math.random() * 4;
    a.threat.set(from.x, 0, from.z);
    a.model.pose = 'none';
  }

  private scream(a: Actor): void {
    const pl = this.player;
    if (!pl) return;
    const d = Math.hypot(pl.pos.x - a.pos.x, pl.pos.z - a.pos.z);
    if (d < 40) this.onSound?.('scream', a.pos, Math.max(0.1, 1 - d / 40));
  }

  /** Sounds people make (screams, grunts), played by the game. */
  onSound: ((kind: 'scream' | 'grunt' | 'thud', at: THREE.Vector3, volume: number) => void) | null = null;

  /** Fight back or run, depending on who they are and what the player has. */
  private decide(a: Actor, from: { x: number; z: number }): void {
    const pl = this.player;
    const scared = !pl || pl.inCar || pl.armed || a.hp < a.maxHp * 0.35 || a.brave < 0.42;
    if (a.role === 'cop' || a.ctl) return;
    if (scared) this.panic(a, from, 9);
    else {
      a.mood = 'fight';
      a.moodT = 18 + a.brave * 14;
      a.atkCd = 0.4 + Math.random() * 0.4;
      a.model.pose = 'brace';
      a.path = [];
    }
  }

  // ---------------------------------------------------------- public API

  /** People standing about or walking (not driving, not dead). */
  *people(): IterableIterator<Actor> {
    for (const a of this.actors.values()) if (!a.driver && a.mood !== 'dead' && a.model.root.visible) yield a;
  }

  /** Still in the world, alive (a witness who walked off or died can't call). */
  present(a: Actor): boolean {
    return this.actors.get(a.r.id) === a && a.mood !== 'dead';
  }

  /** AI-driven cars and bikes that can see (x, z): the people inside are witnesses too. */
  witnessCars(x: number, z: number, r: number): Vehicle[] {
    const out: Vehicle[] = [];
    for (const v of this.vehicles.near(x, z, r * 0.8)) {
      if (v.occupant !== 'ai') continue;
      if (Math.hypot(v.body.x - x, v.body.z - z) < r * 0.8 && this.canSee(v.body.x, v.body.z, x, z)) out.push(v);
    }
    return out;
  }

  /** Every actor including the dead (for bodies). */
  all(): IterableIterator<Actor> {
    return this.actors.values();
  }

  /** Hurts someone. Returns true if it killed them. */
  hitPerson(a: Actor, damage: number, from: { x: number; z: number }, by: Attacker, push = 1.2): boolean {
    if (a.mood === 'dead' || damage <= 0) return false;
    a.hp -= damage;
    if (by === 'player') a.harmT = 0;
    const dx = a.pos.x - from.x;
    const dz = a.pos.z - from.z;
    const d = Math.hypot(dx, dz) || 1;
    a.vx += (dx / d) * push;
    a.vz += (dz / d) * push;
    if (a.hp <= 0) {
      this.kill(a);
      this.hooks.hurt?.(a, by, true);
      return true;
    }
    a.model.play('hit');
    if (Math.random() < 0.6) this.onSound?.('grunt', a.pos, 0.6);
    if (by === 'player') this.decide(a, from);
    else if (by !== 'police') this.panic(a, from, 8);
    this.hooks.hurt?.(a, by, false);
    return false;
  }

  private kill(a: Actor): void {
    a.hp = 0;
    a.mood = 'dead';
    a.deadT = 0;
    a.model.pose = 'dead';
    a.model.hold(null);
    a.path = [];
    this.onSound?.('thud', a.pos, 0.6);
    if (a.role === 'resident' || a.role === 'clerk') this.deadUntil.set(a.r.id, this.minutes + 7 * 1440);
  }

  /** Violence nearby: people within `r` who can see it react. */
  alarm(x: number, z: number, r: number, severe: boolean, except?: Actor): void {
    for (const a of this.people()) {
      if (a === except || a.ctl || a.mood === 'fight' || a.mood === 'flee') continue;
      const d = Math.hypot(a.pos.x - x, a.pos.z - z);
      if (d > r) continue;
      if (severe || d < r * 0.4 || a.brave < 0.3) this.panic(a, { x, z }, 6 + Math.random() * 6);
      else {
        // Stop and stare.
        a.idleFace = Math.atan2(x - a.pos.x, z - a.pos.z);
        a.waitT = 0;
      }
    }
  }

  /** People (on foot or at a wheel) who can see a point. */
  witnesses(x: number, z: number, r: number, except?: Actor): number {
    let n = 0;
    for (const a of this.people()) {
      if (a === except || a.role === 'cop') continue;
      const d = Math.hypot(a.pos.x - x, a.pos.z - z);
      if (d < r && this.canSee(a.pos.x, a.pos.z, x, z)) n++;
    }
    for (const v of this.vehicles.near(x, z, r * 0.8)) {
      if (v.occupant !== 'ai') continue;
      if (Math.hypot(v.body.x - x, v.body.z - z) < r * 0.8 && this.canSee(v.body.x, v.body.z, x, z)) n++;
    }
    return n;
  }

  /** Line of sight at eye height, blocked by buildings. */
  canSee(ax: number, az: number, bx: number, bz: number): boolean {
    const dx = bx - ax;
    const dz = bz - az;
    const d = Math.hypot(dx, dz);
    if (d < 1) return true;
    return !this.query.rayHitsBuilding(ax, 1.6, az, dx / d, 0, dz / d, d - 0.5);
  }

  /** Someone placed by another system (clerks, officers, a thrown-out driver). */
  spawnPerson(x: number, z: number, role: Actor['role'], look?: Appearance, seed?: number): Actor {
    const id = this.specialId++;
    const here: Place = { x, z, kind: 'park', indoor: false, spot: -1 };
    const r: Resident = { id, seed: seed ?? id * 2654435761, home: here, work: null, workStart: 0, workEnd: 0, workDays: [], leisure: here, shop: here, outing: here, pool: null, car: -1, carLost: true };
    const a = this.actor(r, x, z, look);
    a.role = role;
    a.then = 'idle';
    a.idleFace = 0;
    return a;
  }

  /** Spawns a resident (a clerk on shift) as an actor at a point, if not already out. */
  spawnResident(r: Resident, x: number, z: number, face: number): Actor | null {
    if (this.actors.has(r.id) || this.deadUntil.has(r.id)) return null;
    const a = this.actor(r, x, z);
    a.role = 'clerk';
    a.then = 'idle';
    a.idleFace = a.heading = face;
    return a;
  }

  /** Makes someone react to being attacked (fight back or run). */
  provoke(a: Actor, from: { x: number; z: number }): void {
    a.ctl = null;
    if (a.mood === 'calm') this.decide(a, from);
  }

  /** Takes someone off the street now. */
  remove(a: Actor): void {
    if (this.actors.get(a.r.id) === a) this.retire(a);
  }

  actorOf(r: Resident): Actor | null {
    return this.actors.get(r.id) ?? null;
  }

  /** The driver of a car is pulled out and thrown to the ground (carjacking). */
  ejectDriver(v: Vehicle, by: { x: number; z: number }): Actor {
    const b = v.body;
    const side = { x: b.x + Math.cos(b.yaw) * (b.hw + 0.7), z: b.z - Math.sin(b.yaw) * (b.hw + 0.7) };
    let a: Actor | null = null;
    for (const x of this.actors.values()) if (x.car === v && x.driver) a = x;
    this.vehicles.drivers.delete(v);
    if (v.occupant === 'ai') v.occupant = null;
    if (a) {
      a.driver = null;
      a.car = null;
      a.model.root.visible = true;
      a.r.carLost = true;
      a.pos.set(side.x, b.y, side.z);
    } else a = this.spawnPerson(side.x, side.z, 'stroller', undefined, Math.floor(Math.random() * 1e9));
    if (a.role === 'stroller') this.strollers++;
    a.path = [];
    a.mood = 'thrown';
    a.moodT = 1.1;
    a.threat.set(by.x, 0, by.z);
    const dx = side.x - b.x;
    const dz = side.z - b.z;
    const d = Math.hypot(dx, dz) || 1;
    a.vx = (dx / d) * 3.2;
    a.vz = (dz / d) * 3.2;
    a.heading = Math.atan2(-dx, -dz);
    a.model.play('thrown', 1);
    a.hp -= 6;
    a.harmT = 0;
    return a;
  }

  /**
   * A round reached the person at the wheel. Returns whether they died (the car
   * then drives on by itself until it crashes) and who they were.
   */
  shootDriver(v: Vehicle, dmg: number, _from: { x: number; z: number }, by: Attacker): { killed: boolean; actor: Actor | null } | null {
    if (v.driverDead) return null;
    let a: Actor | null = null;
    for (const x of this.actors.values()) if (x.car === v && x.driver) a = x;
    let killed: boolean;
    if (a) {
      a.hp -= dmg;
      killed = a.hp <= 0;
    } else {
      v.driverHp -= dmg;
      killed = v.driverHp <= 0;
    }
    if (!killed) {
      v.controls.throttle = 1;
      return { killed: false, actor: a };
    }
    v.driverDead = true;
    this.vehicles.drivers.delete(v);
    v.horn = false;
    if (a) {
      a.driver = null;
      a.car = null;
      a.model.root.visible = true;
      a.pos.set(v.body.x, v.body.y, v.body.z);
      a.vx = v.body.vx * 0.5;
      a.vz = v.body.vz * 0.5;
      this.kill(a);
      this.hooks.hurt?.(a, by, true);
    }
    // The nearby street reacts to the shooting.
    this.alarm(v.body.x, v.body.z, 30, true, a ?? undefined);
    return { killed: true, actor: a };
  }

  // ----------------------------------------------------------- cars

  /** Jump clear of a car about to hit them, to whichever side is nearer. */
  private dodge(a: Actor): void {
    if (a.mood !== 'calm' && a.mood !== 'flee' && a.mood !== 'fight') return;
    if (a.diveCd > 0) {
      a.diveCd -= 1 / 60;
      return;
    }
    for (const v of this.vehicles.near(a.pos.x, a.pos.z, 16)) {
      const sp = v.speed;
      if (sp < 5 || v.isTrailer) continue;
      const b = v.body;
      const c = Math.cos(b.yaw);
      const s = Math.sin(b.yaw);
      const lx = (a.pos.x - b.x) * c - (a.pos.z - b.z) * s;
      const lz = (a.pos.x - b.x) * s + (a.pos.z - b.z) * c;
      // Moving direction in car frame (reversing counts too).
      const dirZ = v.forward >= 0 ? 1 : -1;
      const ahead = lz * dirZ;
      if (ahead < b.hd * 0.5 || ahead > b.hd + sp * 0.85) continue;
      if (Math.abs(lx) > b.hw + 0.9) continue;
      a.diveCd = 1.5;
      // Some freeze.
      if (Math.random() < 0.18 + Math.max(0, sp - 22) * 0.02) return;
      const side = lx >= 0 ? 1 : -1;
      const ux = c * side;
      const uz = -s * side;
      const need = b.hw + 1.1 - Math.abs(lx);
      a.mood = 'dive';
      a.moodT = 0.95;
      a.vx = ux * Math.max(4.5, need * 3.4);
      a.vz = uz * Math.max(4.5, need * 3.4);
      a.heading = Math.atan2(ux, uz);
      a.model.play('dive');
      a.threat.set(b.x, 0, b.z);
      a.path = a.path.length ? a.path : [];
      return;
    }
  }

  /** A car body overlapping them: damage by speed and where it hit. */
  private struck(a: Actor): void {
    for (const v of this.vehicles.near(a.pos.x, a.pos.z, 4)) {
      const b = v.body;
      if (Math.abs(b.y - a.pos.y) > 1.4) continue;
      const c = Math.cos(b.yaw);
      const s = Math.sin(b.yaw);
      const lx = (a.pos.x - b.x) * c - (a.pos.z - b.z) * s;
      const lz = (a.pos.x - b.x) * s + (a.pos.z - b.z) * c;
      if (Math.abs(lx) > b.hw + 0.3 || Math.abs(lz) > b.hd + 0.3) continue;
      // Velocity of the car at the contact point.
      const vx = b.vx;
      const vz = b.vz;
      const rel = Math.hypot(vx - a.vx, vz - a.vz);
      if (rel < 2.6) {
        // Slow bump: just shoved aside.
        const side = lx >= 0 ? 1 : -1;
        a.pos.x += c * side * 0.15;
        a.pos.z -= s * side * 0.15;
        continue;
      }
      const front = Math.abs(lz) > b.hd * 0.6 && Math.abs(lx) < b.hw;
      const k = front ? 1 : 0.55;
      const dmg = Math.pow(rel - 2, 1.35) * 5.2 * k;
      a.vx = vx * 0.9 + c * Math.sign(lx || 1) * rel * 0.35;
      a.vz = vz * 0.9 - s * Math.sign(lx || 1) * rel * 0.35;
      // The car loses a little momentum and gets a dent.
      const m = Math.min(0.12, 75 / b.mass);
      b.vx *= 1 - m;
      b.vz *= 1 - m;
      this.onSound?.('thud', a.pos, Math.min(1, rel / 15));
      const by: Attacker = v.occupant === 'player' ? 'player' : 'car';
      a.hp -= dmg;
      if (by === 'player') a.harmT = 0;
      const killed = a.hp <= 0;
      if (killed) this.kill(a);
      else {
        a.mood = 'thrown';
        a.moodT = 1.1;
        a.threat.set(b.x, 0, b.z);
        a.model.play('thrown', lx >= 0 ? 1 : -1);
        a.model.pose = 'none';
      }
      this.hooks.runOver?.(a, v, killed);
      this.hooks.hurt?.(a, by, killed);
      return;
    }
  }

  private junctionNear(x: number, z: number): number {
    let best = -1;
    let bd = Infinity;
    for (const c of this.net.ctl) {
      const d = Math.hypot(c.j.x - x, c.j.z - z);
      if (d < c.j.r + 10 && d < bd) {
        bd = d;
        best = c.index;
      }
    }
    return best;
  }

  /** Number of people currently on screen. */
  get visible(): number {
    return this.actors.size;
  }

  reset(): void {
    for (const a of [...this.actors.values()]) this.retire(a);
    for (const r of this.residents) r.carLost = false;
    this.deadUntil.clear();
  }

  /** Marks the resident who owned a car as without it (the player took it). */
  carTaken(v: Vehicle): void {
    const r = v.owner >= 0 ? this.residents[v.owner] : null;
    if (r) r.carLost = true;
    void this.tmp;
  }
}

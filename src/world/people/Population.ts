import * as THREE from 'three';
import type { CityData, CityQuery } from '@/world/CityData';
import type { StructureKind } from '@/world/map/types';
import type { RoadNet, P2 } from '@/world/roads/RoadNet';
import type { VehicleSystem } from '@/world/vehicles/VehicleSystem';
import type { Vehicle } from '@/world/vehicles/Vehicle';
import { Driver } from '@/world/vehicles/Driver';
import { CharacterModel } from '@/render/CharacterModel';
import { randomAppearance } from '@/data/appearance';
import { Rng, angleLerp } from '@/core/math';
import { DISTRICTS } from '@/world/map/layout';

/** Somewhere a resident spends time. Indoor places hide them. */
export interface Place {
  x: number;
  z: number;
  kind: 'home' | 'work' | 'leisure' | 'shop' | 'beach' | 'pool' | 'park';
  indoor: boolean;
  /** Parking space for drivers (−1 = none). */
  spot: number;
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

/** What a resident on screen is doing. */
interface Actor {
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
    const place = (i: number, kind: Place['kind'], spot = -1): Place => ({ ...this.door(i), kind, indoor: true, spot });
    city.structures.forEach((s, hi) => {
      if (!HOMES.includes(s.kind)) return;
      const spots = homeSpots.get(hi) ?? [];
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
        this.residents.push(r);
        if (car >= 0) {
          this.byCar.set(car, r);
          this.vehicles.claimSpot(car, id);
          for (const p of [r.work, r.leisure]) if (p && p.spot >= 0) this.vehicles.reserveSpot(p.spot);
        }
      }
    });
  }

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
      if (rnd.next() < 0.3) add(r.leisure, r.workEnd + 50, r.workEnd + H(1 + rnd.next() * 1.5));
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
    for (const a of this.actors.values()) if (!a.car && a.model.root.visible && Math.abs(a.pos.x - x) < rad && Math.abs(a.pos.z - z) < rad) out.push(a.pos);
    return out;
  }

  update(dt: number, minutes: number, focus: THREE.Vector3, signalTime: number, player: THREE.Vector3 | null): void {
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

  private actor(r: Resident, x: number, z: number): Actor {
    const model = this.makeModel(r);
    const a: Actor = { r, model, pos: new THREE.Vector3(x, this.query.groundY(x, z), z), heading: 0, speed: 0, path: [], seg: 0, then: 'idle', car: null, driver: null, waitT: 0, idleFace: 0, stop: null, dest: null };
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
    if (a.r.id >= 1_000_000) this.strollers--;
    a.model.dispose();
    this.group.remove(a.model.root);
    this.actors.delete(a.r.id);
  }

  private step(a: Actor, dt: number, signalTime: number, minutes: number, focus: THREE.Vector3, player: THREE.Vector3 | null): void {
    const far = Math.hypot(a.pos.x - focus.x, a.pos.z - focus.z) > VIEW_R + 50;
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
    const gy = this.query.groundY(a.pos.x, a.pos.z);
    a.pos.y += (gy - a.pos.y) * Math.min(1, dt * 10);
    m.root.position.copy(a.pos);
    m.root.rotation.y = a.heading;
    m.update(dt, a.speed / 4.6);
    if (far) this.retire(a);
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
  }

  /** Marks the resident who owned a car as without it (the player took it). */
  carTaken(v: Vehicle): void {
    const r = v.owner >= 0 ? this.residents[v.owner] : null;
    if (r) r.carLost = true;
    void this.tmp;
  }
}

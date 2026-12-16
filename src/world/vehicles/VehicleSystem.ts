import { popsOf, loudness, soundKind, exhaustTips } from '@/data/tuning';
import * as THREE from 'three';
import type { CityData, CityQuery, Collider } from '@/world/CityData';
import type { ParkSpot } from '@/world/map/types';
import { SpatialGrid } from '@/world/map/geom';
import { HALF } from '@/world/map/layout';
import type { RoadNet, Lane } from '@/world/roads/RoadNet';
import { pointAt } from '@/world/roads/RoadNet';
import type { AudioEngine, EngineVoice, LoopVoice } from '@/core/Audio';
import { Rng } from '@/core/math';
import type { WindowId } from './damage';
import { VehicleView } from '@/render/vehicles/VehicleView';
import { Skidmarks } from '@/render/vehicles/Skidmarks';
import { Particles } from '@/render/vehicles/Particles';
import { VEHICLES, VEHICLE_BY_ID, TRAILER_SETS, pickPaint, pickVehicle, pickVehicle as pickVehicleAll, type VehicleSpec } from './catalog';
import { closingSpeed, collidePair, collideStatic, kick, stepBody, stepVertical, type Box, type Impact, type Surface } from './physics';
import { Vehicle, type HitResult } from './Vehicle';
import { Driver, type TrafficView } from './Driver';
import { randomAppearance } from '@/data/appearance';

export interface VehicleEvents {
  /** Any damaging hit on a vehicle (the player's car included). */
  impact?(v: Vehicle, hit: HitResult, other: Vehicle | null, impact: Impact): void;
  explode?(v: Vehicle, x: number, z: number): void;
  sink?(v: Vehicle): void;
  fuelEmpty?(v: Vehicle): void;
  /** A car knocked over a prop or fence segment at `speed`. */
  broke?(c: Collider, v: Vehicle, speed: number): void;
}

/** What a parking space holds while nobody is looking at it. */
interface SpotRecord {
  spec: string;
  paint: { primary: number; secondary: number };
  fuel: number;
  health: number;
  lastHit: number;
  present: boolean;
  owner: number;
  flat?: boolean[];
  windows?: Partial<Record<WindowId, boolean>>;
}

const SPAWN_R = 92;
const DESPAWN_R = 125;
const TRAFFIC_MIN = 62;
const TRAFFIC_MAX = 120;

const EVERYDAY = (s: VehicleSpec) => ['moto', 'compact', 'hatch', 'sedan', 'wagon', 'coupe', 'suv', 'pickup', 'minivan', 'muscle', 'luxury', 'sports', 'super', 'taxi'].includes(s.cls);

/**
 * Every vehicle in the world. Parked cars live on parking spaces and are
 * materialised near the focus; ambient traffic is spawned on lanes out of
 * sight; all of them drive through the same physics, collide, take damage,
 * burn, explode and sink.
 */
/** Game minutes before a car the player took is replaced by its owner (three days). */
const REPLACE_AFTER = 3 * 1440;

export class VehicleSystem {
  readonly vehicles: Vehicle[] = [];
  readonly group = new THREE.Group();
  readonly skids = new Skidmarks();
  readonly fx = new Particles();
  events: VehicleEvents = {};
  /** The show of a vehicle blowing up (set by the game; scale ~1 for a car). */
  blastHook: ((x: number, y: number, z: number, scale: number) => void) | null = null;
  /** Signal clock (seconds) and world clock (minutes). */
  time = 0;
  now = 0;
  night = 0;
  wet = 0;
  gloom = 0;
  /** Player's vehicle (driven or last driven). */
  player: Vehicle | null = null;
  /** Things the camera follows in menus. */
  readonly drivers = new Map<Vehicle, Driver>();
  /** Pedestrian positions supplied by the population (for AI braking). */
  walkers: (x: number, z: number, r: number) => { x: number; z: number }[] = () => [];
  trafficDensity = 1;
  private spotGrid = new SpatialGrid<number>(48, HALF + 600);
  private records = new Map<number, SpotRecord>();
  private spotVehicle = new Map<number, Vehicle>();
  private rng = new Rng(4242);
  private blink = 0;
  private sirenPhase = 0;
  private focus = new THREE.Vector3();
  private listener = new THREE.Vector3();
  private engines = new Map<Vehicle, EngineVoice>();
  private loops = new Map<string, LoopVoice>();
  private spawnTimer = 0;
  private tmpBox: Box = { x: 0, z: 0, hw: 0, hd: 0, rot: 0 };
  private deckBuf: (Box & { y: number })[] = [];
  private lastTick = false;
  readonly view: TrafficView;
  private grid = new Map<number, Vehicle[]>();

  constructor(
    readonly city: CityData,
    readonly query: CityQuery,
    readonly net: RoadNet,
    readonly audio: AudioEngine,
  ) {
    city.parking.forEach((s, i) => this.spotGrid.insert(i, { x0: s.x, z0: s.z, x1: s.x, z1: s.z }));
    this.group.add(this.skids.mesh, this.fx.group);
    this.view = {
      net,
      time: 0,
      near: (x, z, r) => this.near(x, z, r),
      walkers: (x, z, r) => this.walkers(x, z, r),
    };
  }

  // ---------------------------------------------------------------- records

  /**
   * Spaces whose car the player drove off with (space → world minute), from
   * the save. The car stays gone through loads, deaths and arrests, until
   * the owner gets a new one a few days later.
   */
  taken: Record<number, number> = {};

  /** The space's car was taken by the player and hasn't been replaced yet. */
  isTaken(i: number): boolean {
    const t = this.taken[i];
    if (t === undefined) return false;
    if (this.now - t < REPLACE_AFTER) return true;
    delete this.taken[i];
    return false;
  }

  /** Remembers that the player took this space's car. */
  markTaken(i: number): void {
    if (i >= 0) this.taken[i] = this.now;
  }

  private record(i: number): SpotRecord {
    let r = this.records.get(i);
    if (r) {
      if (r.present && !this.spotVehicle.has(i) && this.isTaken(i)) r.present = false;
      return r;
    }
    const s = this.city.parking[i];
    const rnd = new Rng(this.city.seed * 31 + i * 7919);
    const rand = () => rnd.next();
    const spec = this.specFor(s, rand);
    r = { spec: spec.id, paint: pickPaint(spec, rand), fuel: 0.25 + rand() * 0.7, health: 100, lastHit: -Infinity, present: s.filled && !this.isTaken(i), owner: -1 };
    this.records.set(i, r);
    return r;
  }

  private specFor(s: ParkSpot, rand: () => number): VehicleSpec {
    // Parking spaces are car-sized: long vehicles only appear in traffic.
    const fits = (f: (v: VehicleSpec) => boolean) => (v: VehicleSpec) => v.length <= 5.5 && f(v);
    const pickVehicle = (r: () => number, f: (v: VehicleSpec) => boolean) => pickVehicleAll(r, fits(f));
    switch (s.kind) {
      case 'police':
        return rand() < 0.5 ? VEHICLE_BY_ID.marshal : VEHICLE_BY_ID.sentinel;
      case 'dealer':
        return pickVehicle(rand, (v) => EVERYDAY(v) || v.cls === 'sports');
      case 'work':
        return pickVehicle(rand, (v) => ['pickup', 'van', 'boxtruck', 'suv', 'sedan', 'wagon', 'icecream'].includes(v.cls));
      case 'home':
      case 'garage': {
        const h = this.city.structures[s.home];
        if (h?.kind === 'mansion') return pickVehicle(rand, (v) => ['luxury', 'sports', 'super', 'suv', 'limo', 'muscle'].includes(v.cls));
        return pickVehicle(rand, (v) => EVERYDAY(v) && v.cls !== 'taxi');
      }
      default:
        return pickVehicle(rand, EVERYDAY);
    }
  }

  /** Lets the population claim a home space's car for a resident. */
  claimSpot(i: number, owner: number, spec?: VehicleSpec): SpotRecord {
    const r = this.record(i);
    r.owner = owner;
    if (spec && r.spec !== spec.id) {
      r.spec = spec.id;
      r.paint = pickPaint(spec, () => this.rng.next());
    }
    r.present = !this.isTaken(i);
    return r;
  }

  /** Keeps a space free (a resident's spot at work). */
  reserveSpot(i: number): void {
    const r = this.record(i);
    if (!this.spotVehicle.has(i)) r.present = false;
  }

  /** Puts a resident's car on a space (copying it from their home space), or takes it away. */
  setSpotCar(i: number, present: boolean, from: number): void {
    const r = this.record(i);
    if (present && from >= 0 && from !== i) {
      const src = this.record(from);
      r.spec = src.spec;
      r.paint = src.paint;
      r.fuel = src.fuel;
      r.health = src.health;
      r.owner = src.owner;
    }
    r.present = present && !(i === from && this.isTaken(i));
  }

  spotHasCar(i: number): boolean {
    return this.record(i).present || this.spotVehicle.has(i);
  }

  vehicleAtSpot(i: number): Vehicle | null {
    return this.spotVehicle.get(i) ?? null;
  }

  // --------------------------------------------------------------- spawning

  add(v: Vehicle): Vehicle {
    this.vehicles.push(v);
    v.view = new VehicleView(v.spec, v.paint);
    v.view.applyDamage(v.damage.flat, v.damage.windows);
    this.group.add(v.view.root);
    this.syncView(v, 0);
    return v;
  }

  /** Replaces a vehicle's model (new paint, wheels, engine bay…). */
  rebuildView(v: Vehicle): void {
    if (!v.view) return;
    this.group.remove(v.view.root);
    v.view.dispose();
    v.view = new VehicleView(v.spec, v.paint);
    v.view.applyDamage(v.damage.flat, v.damage.windows);
    this.group.add(v.view.root);
    this.syncView(v, 0);
  }

  /** Drops a car's engine voice so the next frame re-creates it (after an engine swap). */
  resetEngineVoice(v: Vehicle): void {
    this.engines.get(v)?.stop();
    this.engines.delete(v);
  }

  remove(v: Vehicle): void {
    const i = this.vehicles.indexOf(v);
    if (i >= 0) this.vehicles.splice(i, 1);
    v.view?.dispose();
    v.view = null;
    this.drivers.delete(v);
    this.engines.get(v)?.stop();
    this.engines.delete(v);
    if (v.spot >= 0) this.spotVehicle.delete(v.spot);
    if (v.trailer && v.trailer.tractor === v) {
      v.trailer.tractor = null;
      if (!v.trailer.playerOwned) this.remove(v.trailer);
    }
    for (let k = 0; k < 4; k++) this.skids.wheel(`${v.id}:${k}`, 0, 0, 0, 0, 0);
  }

  private spawnParked(i: number): void {
    const s = this.city.parking[i];
    const r = this.record(i);
    if (!r.present || this.spotVehicle.has(i)) return;
    // Something else (the player's car, a crash) is in the way.
    for (const o of this.near(s.x, s.z, 3)) if (Math.hypot(o.body.x - s.x, o.body.z - s.z) < 2.2) return;
    const spec = VEHICLE_BY_ID[r.spec] ?? VEHICLES[0];
    const v = new Vehicle(spec, r.paint, s.x, s.z, s.yaw, r.fuel);
    v.health = r.health;
    v.lastHit = r.lastHit;
    if (r.flat && r.flat.length === v.damage.flat.length) v.damage.flat = [...r.flat];
    if (r.windows) v.damage.windows = { ...r.windows };
    v.refreshHandling();
    v.spot = i;
    v.owner = r.owner;
    v.body.y = this.query.groundY(s.x, s.z);
    this.add(v);
    this.spotVehicle.set(i, v);
  }

  /** Puts a parked car back into its record when it leaves view. */
  private stow(v: Vehicle): void {
    const r = this.records.get(v.spot);
    if (r) {
      r.fuel = v.fuelFraction;
      r.health = v.health;
      r.lastHit = v.lastHit;
      r.flat = [...v.damage.flat];
      r.windows = { ...v.damage.windows };
      r.present = v.condition === 'ok';
    }
    this.remove(v);
  }

  /** Detaches a vehicle from its parking space (it has been moved/stolen). */
  release(v: Vehicle): void {
    if (v.spot < 0) return;
    const r = this.records.get(v.spot);
    if (r) r.present = false;
    this.spotVehicle.delete(v.spot);
    v.spot = -1;
  }

  /** Parks a vehicle on a space (used by residents at the end of a trip). */
  parkOn(v: Vehicle, i: number): void {
    const r = this.record(i);
    r.spec = v.spec.id;
    r.paint = v.paint;
    r.present = true;
    r.owner = v.owner;
    v.spot = i;
    this.spotVehicle.set(i, v);
  }

  private spawnTraffic(): void {
    const ambient = this.vehicles.filter((v) => this.drivers.has(v) && v.owner < 0).length;
    const target = Math.round((14 + 10 * (1 - this.night)) * this.trafficDensity);
    if (ambient >= target) return;
    // A random lane point in the spawn ring, out of the camera's sight.
    for (let tries = 0; tries < 6; tries++) {
      const a = this.rng.next() * Math.PI * 2;
      const d = TRAFFIC_MIN + this.rng.next() * (TRAFFIC_MAX - TRAFFIC_MIN);
      const x = this.focus.x + Math.cos(a) * d;
      const z = this.focus.z + Math.sin(a) * d;
      const near = this.net.nearestLane(x, z, 30);
      if (!near || near.lane.len < 20) continue;
      const lane = near.lane;
      const s = Math.min(lane.len - 8, Math.max(6, near.s));
      const q = pointAt(lane, s);
      if (Math.hypot(q.x - this.focus.x, q.z - this.focus.z) < TRAFFIC_MIN - 5) continue;
      if (this.near(q.x, q.z, 14).length) continue;
      this.spawnOnLane(lane, s);
      return;
    }
  }

  /** A new AI car cruising from a lane position. */
  spawnOnLane(lane: Lane, s: number, spec?: VehicleSpec): Vehicle {
    const rand = () => this.rng.next();
    const big = lane.type === 'highway' || lane.type === 'rural';
    spec ??= pickVehicle(rand, (v) => v.cls !== 'police' && v.cls !== 'trailer' && (big || v.cls !== 'semi'));
    const q = pointAt(lane, s);
    const yaw = Math.atan2(q.tx, q.tz);
    const v = new Vehicle(spec, pickPaint(spec, rand), q.x, q.z, yaw, 0.3 + rand() * 0.7);
    v.occupant = 'ai';
    v.engineOn = true;
    v.body.vx = Math.sin(yaw) * lane.speed * 0.6;
    v.body.vz = Math.cos(yaw) * lane.speed * 0.6;
    if (spec.cls === 'ambulance' && rand() < 0.35) v.siren = rand() < 0.5 ? 1 : 2;
    this.add(v);
    const d = new Driver(this.net, rand);
    d.joinNearest(v);
    this.drivers.set(v, d);
    if (spec.cls === 'semi') this.hitch(v, TRAILER_SETS[Math.floor(rand() * TRAILER_SETS.length)]);
    return v;
  }

  /** Hooks one or two trailers behind a tractor unit. */
  hitch(tractor: Vehicle, ids: string[]): void {
    let front = tractor;
    for (const id of ids) {
      const spec = VEHICLE_BY_ID[id];
      if (!spec) continue;
      const b = front.body;
      const hz = front.spec.hitch ?? -front.spec.length / 2;
      const kp = spec.kingpin ?? spec.length / 2 - 0.8;
      const sn = Math.sin(b.yaw);
      const cs = Math.cos(b.yaw);
      const t = new Vehicle(spec, pickPaint(spec, () => this.rng.next()), b.x + sn * (hz - kp), b.z + cs * (hz - kp), b.yaw, 0);
      t.tractor = front;
      front.trailer = t;
      this.add(t);
      front = t;
    }
  }

  // ----------------------------------------------------------------- queries

  near(x: number, z: number, r: number): Vehicle[] {
    const out: Vehicle[] = [];
    const c = 24;
    const i0 = Math.floor((x - r) / c);
    const i1 = Math.floor((x + r) / c);
    const j0 = Math.floor((z - r) / c);
    const j1 = Math.floor((z + r) / c);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const list = this.grid.get(j * 8192 + i);
        if (!list) continue;
        for (const v of list) if (Math.abs(v.body.x - x) < r + v.body.hd && Math.abs(v.body.z - z) < r + v.body.hd) out.push(v);
      }
    return out;
  }

  private rebuildGrid(): void {
    this.grid.clear();
    const c = 24;
    for (const v of this.vehicles) {
      const k = Math.floor(v.body.z / c) * 8192 + Math.floor(v.body.x / c);
      let l = this.grid.get(k);
      if (!l) this.grid.set(k, (l = []));
      l.push(v);
    }
  }

  /** The closest vehicle to a point within r, matching a filter. */
  closest(x: number, z: number, r: number, f: (v: Vehicle) => boolean = () => true): Vehicle | null {
    let best: Vehicle | null = null;
    let bd = r;
    for (const v of this.near(x, z, r)) {
      if (!f(v)) continue;
      const d = Math.hypot(v.body.x - x, v.body.z - z);
      if (d < bd) {
        bd = d;
        best = v;
      }
    }
    return best;
  }

  // ----------------------------------------------------------------- update

  update(dt: number, focus: THREE.Vector3, listener: THREE.Vector3, menu = false): void {
    this.focus.copy(focus);
    this.listener.copy(listener);
    this.time += dt;
    this.view.time = this.time;
    this.blink = (this.blink + dt) % 0.8;
    this.sirenPhase = (this.sirenPhase + dt * 1.6) % 1;
    const blinkOn = this.blink < 0.4;
    if (blinkOn !== this.lastTick && this.player?.occupant === 'player' && (this.player.indicator !== 0 || this.player.hazard)) this.audio.play(blinkOn ? 'tick' : 'tock', { volume: 0.7 });
    this.lastTick = blinkOn;
    this.rebuildGrid();

    // Materialise / stow parked cars around the focus.
    for (const i of this.spotGrid.query({ x0: focus.x - SPAWN_R, z0: focus.z - SPAWN_R, x1: focus.x + SPAWN_R, z1: focus.z + SPAWN_R })) {
      const s = this.city.parking[i];
      if (Math.hypot(s.x - focus.x, s.z - focus.z) < SPAWN_R) this.spawnParked(i);
    }
    for (const v of [...this.vehicles]) {
      const d = Math.hypot(v.body.x - focus.x, v.body.z - focus.z);
      if (d < (v.parked ? DESPAWN_R : 165) || v.playerOwned || v.mission || v === this.player) continue;
      if (v.tractor || v.service) continue;
      if (v.spot >= 0 && this.spotVehicle.get(v.spot) === v && v.parked) this.stow(v);
      else if (v.owner < 0 || v.condition !== 'ok') this.remove(v);
    }
    if (dt > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawnTimer = 0.35;
        this.spawnTraffic();
      }
    }
    if (dt <= 0) {
      // Paused: keep the loops quiet too, or they play on through the pause.
      this.silence();
      for (const v of this.vehicles) this.syncView(v, 0);
      return;
    }

    // Drive.
    for (const v of this.vehicles) {
      if (v.isTrailer) continue;
      const drv = this.drivers.get(v);
      if (drv && v.occupant === 'ai' && v.alive) v.controls = drv.update(v, this.view, dt);
      else if (v.driverDead && v.occupant !== 'player') {
        // Nobody left at the wheel: it holds its line (steering as it was) and
        // coasts on without braking until it hits something.
        v.controls.throttle = Math.min(v.controls.throttle, 0.3);
        v.controls.brake = 0;
        v.controls.handbrake = false;
        v.engineOn = v.engineOn && v.alive;
      } else if (v.occupant === null) {
        // Nobody at the wheel: brakes on but no locked wheels, so a shove from
        // another car carries it along (it skids to a stop instead of acting
        // like a wall).
        v.controls.throttle = 0;
        v.controls.brake = v.engineOn ? 0 : 0.35;
        v.controls.steer = 0;
        v.controls.handbrake = false;
      }
      if (!v.engineOn || !v.alive) v.controls.throttle = 0;
      if (v.health < 20 && v.engineOn) v.controls.throttle *= 0.6;
      if (v.consume(dt)) {
        this.audio.play('sputter', { volume: this.vol(v) });
        this.events.fuelEmpty?.(v);
      }
      const surf = this.surface(v);
      const asleep = v.parked && v.speed < 0.02 && Math.abs(v.body.w) < 0.01;
      if (!asleep) stepBody(v.body, v.spec, v.controls, surf, dt, v.occupant === 'player' ? 1 : v.assist);
      else {
        v.body.vx = v.body.vz = v.body.w = 0;
        v.body.ax *= 0.9;
        v.body.ay *= 0.9;
      }
      v.updateLights(dt, this.night, this.gloom, v.occupant === 'player');
      if (v.spot >= 0 && Math.hypot(v.body.x - this.city.parking[v.spot].x, v.body.z - this.city.parking[v.spot].z) > 2.5) this.release(v);
      if (v.maybeRepair(this.now) && v.view) {
        // A fresh body (dents gone) for a repaired NPC car.
        this.group.remove(v.view.root);
        v.view.dispose();
        v.view = new VehicleView(v.spec, v.paint);
        this.group.add(v.view.root);
      }
    }
    this.followTrailers(dt);
    this.collide(dt);
    this.ground(dt);
    this.damageFx(dt);
    this.exhaustFx(dt);
    for (const v of this.vehicles) this.syncView(v, dt);
    this.skids.update(dt);
    this.fx.update(dt);
    if (!menu) this.sounds(dt);
    else this.silence();
  }

  /** Overrides the ground grip somewhere (the rally stage): null = the usual. */
  surfaceHook: ((x: number, z: number) => Surface | null) | null = null;

  private surface(v: Vehicle): Surface {
    const b = v.body;
    const hooked = this.surfaceHook?.(b.x, b.z);
    if (hooked) return { grip: hooked.grip * (1 - this.wet * 0.18), drag: hooked.drag };
    const d = Math.hypot(b.x - this.focus.x, b.z - this.focus.z);
    const wetGrip = 1 - this.wet * 0.18;
    if (d > 70) return { grip: wetGrip, drag: 0 };
    const s = this.net.surfaceAt(b.x, b.z);
    if (s === 'off') return { grip: 0.8 * wetGrip, drag: 0.9 };
    return { grip: wetGrip, drag: 0 };
  }

  private followTrailers(dt: number): void {
    for (const t of this.vehicles) {
      const f = t.tractor;
      if (!f) continue;
      const fb = f.body;
      const tb = t.body;
      const hz = f.spec.hitch ?? -f.spec.length / 2;
      const hx = fb.x + Math.sin(fb.yaw) * hz;
      const hzz = fb.z + Math.cos(fb.yaw) * hz;
      const kp = t.spec.kingpin ?? t.spec.length / 2 - 0.8;
      // The rear axle trails the hitch.
      const ax = tb.x + Math.sin(tb.yaw) * tb.zr;
      const az = tb.z + Math.cos(tb.yaw) * tb.zr;
      const yaw = Math.atan2(hx - ax, hzz - az);
      const px = tb.x;
      const pz = tb.z;
      const pyaw = tb.yaw;
      tb.yaw = yaw;
      tb.x = hx - Math.sin(yaw) * kp;
      tb.z = hzz - Math.cos(yaw) * kp;
      if (dt > 0) {
        tb.vx = (tb.x - px) / dt;
        tb.vz = (tb.z - pz) / dt;
        let dy = tb.yaw - pyaw;
        while (dy > Math.PI) dy -= Math.PI * 2;
        while (dy < -Math.PI) dy += Math.PI * 2;
        tb.w = dy / dt;
      }
      tb.ax = fb.ax;
      tb.ay = fb.ay * 0.6;
      const fw = Math.sin(tb.yaw) * tb.vx + Math.cos(tb.yaw) * tb.vz;
      for (const w of tb.wheels) {
        w.omega = fw / w.r;
        w.spin += w.omega * dt;
        w.slip = 0;
      }
      tb.pitchV += (tb.ax * 0.005 - tb.pitch) * dt * 20;
      tb.rollV += (tb.ay * 0.008 - tb.roll) * dt * 20;
      tb.pitch += tb.pitchV * dt;
      tb.roll += tb.rollV * dt;
      tb.pitchV *= 0.9;
      tb.rollV *= 0.9;
      t.engineOn = f.engineOn;
      t.brakeLight = f.brakeLight;
      t.headOn = f.headOn;
      t.indicator = f.indicator;
      t.hazard = f.hazard;
      t.reverseLight = f.reverseLight;
    }
  }

  // -------------------------------------------------------------- collisions

  private collide(dt: number): void {
    const vs = this.vehicles;
    // Statics.
    for (const v of vs) {
      const b = v.body;
      if (v.parked && v.speed < 0.02) continue;
      if (v.condition === 'sunk') continue;
      const r = b.hd + 1;
      for (const c of this.query.collidersNear(b.x - r, b.z - r, b.x + r, b.z + r)) {
        if (c.h < 0.45) continue;
        if ((c.y0 ?? 0) > b.y + 1.4 || (c.y0 ?? 0) + c.h < b.y + 0.2) continue;
        if (c.brk !== undefined) {
          const vn = closingSpeed(b, c);
          if (vn === null) continue;
          const eff = vn * Math.sqrt(b.mass / 1400);
          if (eff > c.brk) {
            // Knocked over: the car ploughs through, losing a little speed.
            c.dead = true;
            const loss = Math.min(0.35, (c.brk * 0.03 + 0.02) * (1400 / b.mass));
            b.vx *= 1 - loss;
            b.vz *= 1 - loss;
            if (c.brk >= 6) {
              const hit = v.hit({ normal: Math.min(6, 2.3 + c.brk * 0.25), tangent: 0, lx: 0, lz: b.hd, nlx: 0, nlz: -1 }, this.now);
              if (hit.damage > 0) this.events.impact?.(v, hit, null, { normal: 3, tangent: 0, lx: 0, lz: b.hd, nlx: 0, nlz: -1 });
            }
            this.events.broke?.(c, v, vn);
            continue;
          }
        }
        const imp = collideStatic(b, c);
        if (imp) this.onImpact(v, null, imp, dt);
      }
      // Decks too high to drive onto are walls.
      for (const d of this.query.decksNear(b.x - r, b.z - r, b.x + r, b.z + r, this.deckBuf as never) as (Box & { y: number })[]) {
        if (d.y - b.y <= 0.45) continue;
        const imp = collideStatic(b, d);
        if (imp) this.onImpact(v, null, imp, dt);
      }
    }
    // Pairs.
    for (let i = 0; i < vs.length; i++) {
      const a = vs[i];
      for (let j = i + 1; j < vs.length; j++) {
        const b = vs[j];
        if (a.tractor === b || b.tractor === a || a.trailer === b) continue;
        const dx = a.body.x - b.body.x;
        const dz = a.body.z - b.body.z;
        const rr = a.body.hd + b.body.hd;
        if (dx * dx + dz * dz > rr * rr) continue;
        if (Math.abs(a.body.y - b.body.y) > 1.2) continue;
        // Trailers are heavy and pinned to their tractor: treat as walls for the other car.
        if (a.isTrailer || b.isTrailer) {
          const t = a.isTrailer ? a : b;
          const o = a.isTrailer ? b : a;
          this.tmpBox.x = t.body.x;
          this.tmpBox.z = t.body.z;
          this.tmpBox.hw = t.body.hw;
          this.tmpBox.hd = t.body.hd;
          this.tmpBox.rot = t.body.yaw;
          const imp = collideStatic(o.body, this.tmpBox);
          if (imp) this.onImpact(o, t, imp, dt);
          continue;
        }
        const res = collidePair(a.body, b.body);
        if (!res) continue;
        // Head-on: both fronts in the contact and facing each other.
        const fa = Math.sin(a.body.yaw) * Math.sin(b.body.yaw) + Math.cos(a.body.yaw) * Math.cos(b.body.yaw);
        const headOn = fa < -0.6 && res[0].lz > a.body.hd * 0.5 && res[1].lz > b.body.hd * 0.5;
        this.onImpact(a, b, res[0], dt, headOn);
        this.onImpact(b, a, res[1], dt, headOn);
      }
    }
  }

  private onImpact(v: Vehicle, other: Vehicle | null, imp: Impact, dt: number, headOn = false): void {
    const b = v.body;
    // Wake a sleeping parked car.
    const ratio = other ? other.body.mass / b.mass : 1;
    const hit = v.hit(imp, this.now, headOn, ratio);
    const vol = this.vol(v);
    if (imp.normal > 2.2) {
      const k = Math.min(1, imp.normal / 16);
      kick(b, imp.lx, imp.lz, -imp.normal * 0.12);
      b.pitchV += imp.nlz * imp.normal * 0.05;
      b.rollV -= imp.nlx * imp.normal * 0.05;
      if (vol > 0.02 && hit.damage > 0) this.audio.play(imp.normal > 7 ? 'crash' : 'bump', { volume: vol * (0.4 + k), pitch: 0.9 + Math.random() * 0.2 });
      const wx = b.x + imp.lx * Math.cos(b.yaw) + imp.lz * Math.sin(b.yaw);
      const wz = b.z - imp.lx * Math.sin(b.yaw) + imp.lz * Math.cos(b.yaw);
      if (imp.normal > 5) this.fx.burst('spark', wx, b.y + 0.6, wz, Math.round(4 + k * 14), 4 + k * 6, 3);
      if (imp.normal > 9) this.fx.burst('debris', wx, b.y + 0.7, wz, Math.round(3 + k * 6), 3 + k * 4, 4);
      if (v.view && hit.damage > 0.5) {
        const sev = imp.normal;
        const local = new THREE.Vector3(imp.lx, v.spec.body.rideY + (v.spec.body.beltY - v.spec.body.rideY) * 0.7, imp.lz);
        const dir = new THREE.Vector3(imp.nlx, -0.08, imp.nlz).normalize();
        v.view.dent(local, dir, Math.min(0.38, 0.03 + sev * 0.02), 0.55 + Math.min(0.9, sev * 0.04));
      }
    } else if (imp.tangent > 3 && dt > 0) {
      const wx = b.x + imp.lx * Math.cos(b.yaw) + imp.lz * Math.sin(b.yaw);
      const wz = b.z - imp.lx * Math.sin(b.yaw) + imp.lz * Math.cos(b.yaw);
      if (Math.random() < 0.5) this.fx.burst('spark', wx, b.y + 0.4, wz, 2, 3, 1.5);
      if (vol > 0.05 && Math.random() < dt * 8) this.audio.play('scrape', { volume: vol * 0.7, pitch: 0.8 + Math.random() * 0.4 });
    }
    if (hit.outcome === 'exploded') this.explode(v);
    if (hit.damage > 0 || imp.normal > 2.2) this.events.impact?.(v, hit, other, imp);
  }

  // ------------------------------------------------------------- vertical

  private ground(dt: number): void {
    for (const v of this.vehicles) {
      const b = v.body;
      if (v.condition === 'sunk') {
        b.y = Math.max(-1.7, b.y - dt * 0.6);
        v.submerged = Math.min(1, v.submerged + dt / 3);
        b.vx *= Math.exp(-dt * 2);
        b.vz *= Math.exp(-dt * 2);
        b.w *= Math.exp(-dt * 2);
        continue;
      }
      // Highest walkable surface under the car (decks you can drive onto).
      let g = 0;
      let onDeck = false;
      for (const d of this.query.decksNear(b.x - 0.5, b.z - 0.5, b.x + 0.5, b.z + 0.5, this.deckBuf as never) as (Box & { y: number })[]) {
        const c = Math.cos(d.rot);
        const s = Math.sin(d.rot);
        const dx = b.x - d.x;
        const dz = b.z - d.z;
        if (Math.abs(dx * c - dz * s) <= d.hw && Math.abs(dx * s + dz * c) <= d.hd && d.y - b.y <= 0.45) {
          g = Math.max(g, d.y);
          onDeck = true;
        }
      }
      const landed = stepVertical(b, g, dt);
      if (landed > 2 && this.vol(v) > 0.02) this.audio.play('land', { volume: this.vol(v) * Math.min(1, landed / 6) });
      if (landed > 9) v.hit({ normal: landed * 0.8, tangent: 0, lx: 0, lz: 0, nlx: 0, nlz: 0 }, this.now);
      // Into the sea.
      if (!onDeck && b.y < 0.3 && !this.query.isLand(b.x, b.z) && !this.query.walkable(b.x, b.z)) {
        v.setCondition('sunk');
        v.engineOn = false;
        this.audio.play('splash', { volume: this.vol(v) });
        this.fx.burst('steam', b.x, 0.2, b.z, 18, 3, 1.5, 1.4);
        this.events.sink?.(v);
      }
      // Curbs and verges: a bump through the suspension when a wheel changes surface.
      if (Math.hypot(b.x - this.focus.x, b.z - this.focus.z) < 45 && v.speed > 2) {
        const sn = Math.sin(b.yaw);
        const cs = Math.cos(b.yaw);
        b.wheels.forEach((w, k) => {
          if (k > 3) return;
          const wx = b.x + w.x * cs + w.z * sn;
          const wz = b.z - w.x * sn + w.z * cs;
          const surf = this.net.surfaceAt(wx, wz);
          const key = `${v.id}:${k}`;
          const prev = this.curb.get(key);
          if (prev && prev !== surf && (prev === 'road' || surf === 'road')) kick(b, w.x, w.z, Math.min(1.6, v.speed * 0.09) * (surf === 'road' ? -1 : 1));
          this.curb.set(key, surf);
        });
      }
    }
  }
  private curb = new Map<string, string>();

  // ----------------------------------------------------------- fire & boom

  /** Pops and flames from the exhaust when a tuned or sporty car lifts off the throttle. */
  private exhaustFx(dt: number): void {
    for (const v of this.vehicles) {
      const th = v.controls.throttle;
      const lifted = v.lastThrottle > 0.55 && th < 0.15;
      v.lastThrottle = th;
      if (!v.engineOn || v.condition !== 'ok' || v.view === null) continue;
      const lvl = popsOf(v.spec);
      if (lvl === 0) continue;
      if (lifted && v.body.rpm > 0.5 && v.speed > 5 && v.popQ === 0) {
        v.popQ = 2 + Math.floor(Math.random() * (lvl === 2 ? 4 : 2));
        v.popT = 0.02;
      }
      if (v.popQ <= 0) continue;
      v.popT -= dt;
      if (v.popT > 0) continue;
      v.popQ--;
      v.popT = 0.05 + Math.random() * 0.14;
      const b = v.body;
      const sn = Math.sin(b.yaw);
      const cs = Math.cos(b.yaw);
      const near = this.vol(v, 60);
      if (near > 0.01) this.audio.play('pop', { volume: near * (v === this.player ? 1 : 0.7) * Math.min(1.3, loudness(v.spec)), pitch: 0.85 + Math.random() * 0.4 });
      for (const t of exhaustTips(v.spec)) {
        const wx = b.x + t.x * cs + t.z * sn;
        const wz = b.z - t.x * sn + t.z * cs;
        if (lvl === 2) {
          this.fx.emit('fire', wx, b.y + t.y, wz, -sn * 4 + (Math.random() - 0.5), 0.3, -cs * 4 + (Math.random() - 0.5), 0.55);
          this.fx.emit('fire', wx - sn * 0.35, b.y + t.y, wz - cs * 0.35, -sn * 5, 0.2, -cs * 5, 0.4);
        }
        this.fx.burst('spark', wx, b.y + t.y, wz, lvl === 2 ? 3 : 1, 3, 1);
      }
    }
  }

  private damageFx(dt: number): void {
    for (const v of this.vehicles) {
      const b = v.body;
      const sn = Math.sin(b.yaw);
      const cs = Math.cos(b.yaw);
      const ez = v.spec.engine === 'rear' || v.spec.engine === 'mid' ? -b.hd * 0.6 : b.hd * 0.65;
      const ex = b.x + sn * ez;
      const ezz = b.z + cs * ez;
      const top = b.y + v.spec.body.hoodY + 0.1;
      if (v.condition === 'burning') {
        v.burnTime -= dt;
        if (Math.random() < dt * 30) this.fx.emit('fire', ex + (Math.random() - 0.5) * 0.8, top, ezz + (Math.random() - 0.5) * 0.8, 0, 0.5, 0, 1.2);
        if (Math.random() < dt * 10) this.fx.emit('darkSmoke', ex, top + 0.6, ezz, 0, 0.5, 0, 1.3);
        if (v.burnTime <= 0) this.explode(v);
      } else if (v.condition === 'exploded' || v.condition === 'wrecked') {
        if (Math.random() < dt * (v.condition === 'exploded' ? 5 : 3)) this.fx.emit('darkSmoke', ex, top + 0.3, ezz, 0, 0.3, 0, 1);
        if (v.condition === 'exploded' && Math.random() < dt * 6) this.fx.emit('fire', ex + (Math.random() - 0.5), b.y + 0.6, ezz + (Math.random() - 0.5), 0, 0.2, 0, 0.7);
      } else if (v.health < 45 && v.condition === 'ok') {
        const rate = v.health < 20 ? 8 : 3;
        if (Math.random() < dt * rate) this.fx.emit(v.health < 20 ? 'darkSmoke' : 'smoke', ex, top, ezz, 0, 0.4, 0, 0.8);
      }
      // Tyre smoke while sliding hard.
      if (v.condition === 'ok' && v.speed > 3 && Math.hypot(b.x - this.focus.x, b.z - this.focus.z) < 70)
        b.wheels.forEach((w) => {
          if (w.slip < 0.55 || Math.random() > dt * 22 * w.slip) return;
          const wx = b.x + w.x * cs + w.z * sn;
          const wz = b.z - w.x * sn + w.z * cs;
          this.fx.emit(this.net.surfaceAt(wx, wz) === 'off' ? 'dust' : 'smoke', wx, b.y + 0.25, wz, -b.vx * 0.15, 0.2, -b.vz * 0.15, 0.9 + w.slip * 0.5);
        });
    }
  }

  /** Blows a vehicle up: fireball, shockwave, damage around it. */
  explode(v: Vehicle): void {
    if (v.condition === 'exploded' && v.burnTime === -1) return;
    v.setCondition('exploded');
    v.burnTime = -1;
    const b = v.body;
    if (!this.blastHook) {
      this.fx.emit('flash', b.x, b.y + 1, b.z, 0, 0, 0, 1);
      this.fx.burst('fire', b.x, b.y + 0.8, b.z, 40, 7, 3, 1.6);
      this.fx.burst('darkSmoke', b.x, b.y + 1.2, b.z, 18, 3, 2, 1.8);
      this.fx.burst('debris', b.x, b.y + 1, b.z, 22, 9, 8);
      this.fx.burst('spark', b.x, b.y + 1, b.z, 30, 12, 6);
      this.audio.play('explosion', { volume: Math.max(0.15, this.vol(v, 160)) });
    }
    b.vy = 4.5;
    b.y += 0.05;
    b.air = 0.1;
    b.w += (Math.random() - 0.5) * 3;
    b.heaveV += 3;
    b.rollV += (Math.random() - 0.5) * 4;
    v.view?.setBurn(1);
    if (v.view) {
      v.view.doors.forEach((_, i) => Math.random() < 0.5 && v.view!.openDoor(i, true));
      if (v.view.hasHood) v.view.openLid('hood', true);
    }
    // Shockwave.
    for (const o of this.near(b.x, b.z, 12)) {
      if (o === v) continue;
      const dx = o.body.x - b.x;
      const dz = o.body.z - b.z;
      const d = Math.max(1, Math.hypot(dx, dz));
      const k = Math.max(0, 1 - d / 12);
      o.body.vx += (dx / d) * k * 9 * (1500 / o.body.mass);
      o.body.vz += (dz / d) * k * 9 * (1500 / o.body.mass);
      o.body.heaveV += k * 3;
      const hit = o.hit({ normal: k * 26, tangent: 0, lx: 0, lz: 0, nlx: -dx / d, nlz: -dz / d }, this.now);
      if (hit.outcome === 'exploded') setTimeout(() => this.explode(o), 250 + Math.random() * 500);
    }
    this.events.explode?.(v, b.x, b.z);
    const big = v.spec.cls === 'semi' || v.spec.cls === 'bus' || v.spec.cls === 'boxtruck' ? 1.8 : v.spec.cls === 'moto' ? 0.55 : 1;
    this.blastHook?.(b.x, b.y, b.z, big * (0.8 + Math.min(1, v.spec.fuel.cap / 70) * 0.5));
  }

  // ------------------------------------------------------------------ views

  private syncView(v: Vehicle, dt: number): void {
    const view = v.view;
    if (!view) return;
    const b = v.body;
    view.setPose(b.x, b.y, b.z, b.yaw, b.heave, b.pitch, b.roll);
    view.steer = b.steer;
    // Wheels stay on the ground under a moving body (limited droop).
    const sp = Math.sin(b.pitch);
    const sr = Math.sin(b.roll);
    b.wheels.forEach((w, i) => {
      const lift = b.heave + w.z * sp + w.x * sr;
      view.wheelY[i] = b.air > 0.05 ? -0.12 : Math.max(-0.02, Math.min(0.16, lift - 0.04));
    });
    const L = v.lightLevels(this.blink < 0.4, this.sirenPhase);
    for (const k in L) view.setLight(k as never, L[k]);
    if (view.cargoRev !== v.trunkRev) view.setCargo(v.trunk, v.trunkRev);
    view.update(dt, b.wheels.map((w) => w.spin));
    view.root.visible = v.submerged < 0.98;
    if (view.bike) {
      // Traffic riders sit on their bikes; the player is drawn by the sandbox.
      b.wheels.forEach((_, i) => (view.wheelY[i] = -b.heave));
      const want = v.occupant === 'ai';
      if (want && !view.rider) {
        const r = new Rng(v.id * 7919 + 17);
        view.setRider(randomAppearance(() => r.next()));
      } else if (!want && view.rider) view.setRider(null);
      view.rider?.update(dt, 0);
    }
    // Skid marks.
    if (dt > 0 && v.condition !== 'sunk') {
      const sn = Math.sin(b.yaw);
      const cs = Math.cos(b.yaw);
      b.wheels.forEach((w, k) => {
        if (k > 3) return;
        const wx = b.x + w.x * cs + w.z * sn;
        const wz = b.z - w.x * sn + w.z * cs;
        this.skids.wheel(`${v.id}:${k}`, wx, wz, b.y, Math.max(0.32, v.spec.wheelW * 1.3), b.air > 0.05 ? 0 : Math.min(1, w.slip * 1.4));
      });
    }
  }

  // ------------------------------------------------------------------ sound

  private vol(v: Vehicle, range = 70): number {
    const d = Math.hypot(v.body.x - this.listener.x, v.body.z - this.listener.z);
    return Math.max(0, 1 - d / range) ** 1.5;
  }

  private loop(key: string, kind: Parameters<AudioEngine['loop']>[0]): LoopVoice {
    let l = this.loops.get(key);
    if (!l) this.loops.set(key, (l = this.audio.loop(kind)));
    return l;
  }

  private sounds(_dt: number): void {
    if (!this.audio.unlocked) return;
    // Engines: the player's and the two closest running cars.
    const running = this.vehicles.filter((v) => v.engineOn && !v.isTrailer).sort((a, b) => this.vol(b) - this.vol(a) + (b === this.player ? 10 : 0) - (a === this.player ? 10 : 0));
    const keep = new Set(running.slice(0, 3).filter((v) => this.vol(v) > 0.02 || v === this.player));
    for (const [v, e] of this.engines)
      if (!keep.has(v)) {
        e.stop();
        this.engines.delete(v);
      }
    for (const v of keep) {
      let e = this.engines.get(v);
      if (!e) {
        const c = v.spec.cls;
        const kind = c === 'super' || c === 'sports' ? 'super' : c === 'muscle' || c === 'luxury' || c === 'limo' ? 'muscle' : c === 'compact' || c === 'hatch' ? 'small' : ['semi', 'boxtruck', 'ambulance', 'icecream'].includes(c) ? 'truck' : 'car';
        this.engines.set(v, (e = this.audio.engine(soundKind(v.spec, kind))));
      }
      const mine = v === this.player && v.occupant === 'player';
      e.set(v.body.rpm, v.controls.throttle, (mine ? 1 : 0.6) * Math.min(1.4, loudness(v.spec)) * Math.max(mine ? 0.5 : 0, this.vol(v, 50)));
    }
    // Tyres: loudest slide within earshot.
    let skid = 0;
    let skidP = 0;
    for (const v of this.vehicles) {
      const s = v.body.wheels.reduce((a, w) => Math.max(a, w.slip), 0) * this.vol(v, 45);
      if (s > skid) {
        skid = s;
        skidP = Math.min(1, v.speed / 25);
      }
    }
    this.loop('skid', 'skid').set(skid > 0.35 ? skid : 0, skidP);
    // Sirens, horns, ice cream chimes and fires.
    let siren: Vehicle | null = null;
    let horn: Vehicle | null = null;
    let jingle: Vehicle | null = null;
    let fire: Vehicle | null = null;
    for (const v of this.vehicles) {
      if (v.siren === 2 && (!siren || this.vol(v, 160) > this.vol(siren, 160))) siren = v;
      if (v.horn && (!horn || this.vol(v) > this.vol(horn))) horn = v;
      if (v.spec.cls === 'icecream' && v.engineOn && v.speed < 9 && (!jingle || this.vol(v) > this.vol(jingle))) jingle = v;
      if ((v.condition === 'burning' || v.condition === 'exploded') && (!fire || this.vol(v) > this.vol(fire))) fire = v;
    }
    const sk = siren?.spec.siren === 'ambulance' ? 'ambulance' : 'police';
    this.loop('police', 'police').set(siren && sk === 'police' ? this.vol(siren, 160) : 0, siren && siren === this.player ? 1 : 0);
    this.loop('ambulance', 'ambulance').set(siren && sk === 'ambulance' ? this.vol(siren, 160) : 0);
    const hornPitch = horn ? (horn.spec.perf.mass > 3000 ? 0.62 : horn.spec.cls === 'compact' || horn.spec.cls === 'hatch' ? 1.25 : 1) : 1;
    this.loop('horn', 'horn').set(horn ? Math.max(0.3, this.vol(horn)) : 0, hornPitch);
    this.loop('jingle', 'jingle').set(jingle ? this.vol(jingle, 60) : 0);
    this.loop('fire', 'fire').set(fire ? this.vol(fire, 50) : 0);
  }

  /** Mutes every running vehicle sound (menus, pause). */
  silence(): void {
    for (const e of this.engines.values()) e.stop();
    this.engines.clear();
    for (const l of this.loops.values()) l.set(0);
  }

  /** Removes everything except player-owned vehicles (new game / load). */
  reset(): void {
    for (const v of [...this.vehicles]) this.remove(v);
    this.records.clear();
    this.spotVehicle.clear();
    this.skids.clear();
    this.player = null;
  }
}

import * as THREE from 'three';
import type { Actor } from '@/world/people/Population';
import type { App } from '@/App';
import type { GameSession, SavedVehicle } from './GameSession';
import type { Interactable } from './Sandbox';
import { Vehicle, LOW_FUEL, LOW_HEALTH } from './vehicles/Vehicle';
import { VEHICLE_BY_ID, vehicleName, vehicleTier, type VehicleSpec } from './vehicles/catalog';
import type { CrimeKind } from './crime/Wanted';
import type { VehicleSystem } from './vehicles/VehicleSystem';
import type { HitResult } from './vehicles/Vehicle';
import { hasGlass, type WindowId } from './vehicles/damage';
import { clamp } from '@/core/math';
import { trunkSlots } from '@/data/trunk';

const newUid = (): string => Math.random().toString(36).slice(2, 10);

/** What the driving controller needs from the on-foot player. */
export interface DriverHost {
  readonly pos: THREE.Vector3;
  heading: number;
  setVisible(v: boolean): void;
  hurt(amount: number, cause: string): void;
  /** A free spot on foot near a point (out of buildings and water). */
  freeSpot(x: number, z: number): THREE.Vector3;
  shake(amount: number): void;
  /** Opens the pump attendant's conversation for this car. */
  refuel(car: Vehicle): void;
  /** Runs the lock minigame for a locked car; `done` when it opens. */
  lockpick(v: Vehicle, done: () => void): void;
  crime(kind: CrimeKind, x: number, z: number, bonus?: number, victim?: Actor): void;
  /** Plays a one-shot move on the player's character. */
  act(kind: 'grab'): void;
  /** Opens the trunk screen for this car; `done` when it closes. */
  openTrunk(v: Vehicle, done: () => void): void;
  /** Where the cursor points on the ground (for leaning out to shoot). */
  aimAt?(): { x: number; z: number } | null;
  /** Weapon in hand is a one-handed gun (usable from a window). */
  canDriveby?(): boolean;
}

/** Most a car can be moving and still be carjacked (m/s). */
export const JACK_SPEED = 2.2;

type Phase = 'foot' | 'enter' | 'drive' | 'exit' | 'walk' | 'ride';

/** Owned vehicles kept in the world at once. */
const MAX_OWNED = 3;
const EXIT_SPEED = 3.2;

const local = (v: Vehicle, lx: number, lz: number, out = new THREE.Vector3()): THREE.Vector3 => {
  const b = v.body;
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  return out.set(b.x + lx * c + lz * s, b.y, b.z - lx * s + lz * c);
};

/**
 * The player's side of driving: stealing and entering parked cars (door
 * animations included), car-relative controls, engine, lights, horn and siren,
 * hood and trunk, fuel and damage warnings, and the cars the player keeps.
 */
export class PlayerVehicle {
  phase: Phase = 'foot';
  car: Vehicle | null = null;
  private t = 0;
  private door = 0;
  private from = new THREE.Vector3();
  private stand = new THREE.Vector3();
  private steer = 0;
  private hintTimer = 0;
  private enterIt: Interactable;
  private hoodIt: Interactable;
  private trunkIt: Interactable;
  private near: Vehicle | null = null;
  private pumpIt: Interactable;
  private pumps: { x: number; z: number }[];
  private offs: (() => void)[] = [];
  private healthWarned = false;
  /** Cars whose lock the player has beaten. */
  private unlocked = new WeakSet<Vehicle>();
  /** The current entry is a carjacking. */
  private jacking = false;
  /** A scripted walk to or from a door (boarding and leaving a bus or taxi). */
  private walkT = 0;
  private walkDur = 1;
  private walkFrom = new THREE.Vector3();
  private walkTo = new THREE.Vector3();
  private walkDone: (() => void) | null = null;

  constructor(
    private app: App,
    private session: GameSession,
    private host: DriverHost,
  ) {
    const sys = this.sys;
    this.enterIt = {
      id: 'veh:enter',
      position: new THREE.Vector3(),
      radius: 2.2,
      verb: 'Steal',
      label: '',
      enabled: () => this.phase === 'foot' && !!this.near,
      onInteract: () => {
        const v = this.near;
        if (!v) return;
        if (v.occupant === 'ai') this.enter(v, true);
        else if (v.playerOwned || this.unlocked.has(v) || !v.drivable) this.enter(v);
        else
          this.host.lockpick(v, () => {
            this.unlocked.add(v);
            if (this.near === v || Math.hypot(v.body.x - this.host.pos.x, v.body.z - this.host.pos.z) < 4) this.enter(v);
          });
      },
    };
    this.hoodIt = {
      id: 'veh:hood',
      position: new THREE.Vector3(),
      radius: 1.5,
      verb: 'Open',
      label: 'Hood',
      enabled: () => this.phase === 'foot' && !!this.near?.view?.hasHood,
      onInteract: () => this.toggleLid('hood'),
    };
    this.trunkIt = {
      id: 'veh:trunk',
      position: new THREE.Vector3(),
      radius: 1.5,
      verb: 'Open',
      label: 'Trunk',
      enabled: () => this.phase === 'foot' && !!this.near?.view?.hasTrunk,
      onInteract: () => this.useTrunk(),
    };
    this.pumps = app.city.parking.filter((p) => p.kind === 'fuel').map((p) => ({ x: p.x, z: p.z }));
    this.pumpIt = {
      id: 'veh:pump',
      position: new THREE.Vector3(),
      radius: 3.2,
      verb: 'Talk',
      label: 'Pump Attendant',
      enabled: () => this.phase === 'foot' && !!this.pumpCar(),
      onInteract: () => {
        const car = this.pumpCar();
        if (car) host.refuel(car);
      },
    };
    sys.events = {
      impact: (v, hit, other) => this.onImpact(v, hit, other),
      explode: (v, x, z) => this.onExplosion(v, x, z),
      sink: (v) => v === this.car && this.phase === 'drive' && this.bail(true),
      fuelEmpty: (v) => v === this.car && this.app.notify.toast({ kind: 'warning', title: 'Out of fuel', body: 'The engine sputters and dies. Find a gas station.', icon: 'fuel' }),
    };
    app.world.playerOnFoot = () => (this.phase === 'foot' ? host.pos : null);
    this.restore();
  }

  get sys(): VehicleSystem {
    return this.app.world.vehicles;
  }
  /** 0 standing beside a bike … 1 in the saddle (mount and dismount animation). */
  mountK = 0;

  /** Where the player steps off a bike to. */
  get dismountAt(): THREE.Vector3 {
    return this.from;
  }

  /** The bike the player is on, getting on or getting off. */
  get bike(): Vehicle | null {
    return this.phase !== 'foot' && this.car?.spec.cls === 'moto' ? this.car : null;
  }

  /** Drive-by mode: the player leans out of the window and can shoot while driving. */
  drivebyOn = false;
  /** Which side the player leans out of (+1 left, −1 right). */
  drivebySide: 1 | -1 = 1;
  private leanK = 0;

  /** The car the player shoots from, in drive-by mode. */
  get drivebyCar(): Vehicle | null {
    return this.drivebyOn && this.phase === 'drive' ? this.car : null;
  }

  get driving(): boolean {
    return this.phase === 'drive' && !!this.car;
  }
  get inVehicle(): boolean {
    return this.phase !== 'foot';
  }
  /** Sitting in a bus or taxi someone else drives. */
  get riding(): boolean {
    return this.phase === 'ride' && !!this.car;
  }
  /** Walking to or from a door under script. */
  get walking(): boolean {
    return this.phase === 'walk';
  }

  /** Door point of a vehicle (where a person stands to use it). */
  doorSpot(v: Vehicle, i: number, out = new THREE.Vector3()): THREE.Vector3 {
    return this.doorPoint(v, i, out);
  }

  /** Walks from where the player stands to a door, then sits inside as a passenger. */
  board(v: Vehicle, door: number, done?: () => void): void {
    if (this.phase !== 'foot') return;
    this.car = v;
    this.phase = 'walk';
    this.walkFrom.copy(this.host.pos);
    this.doorPoint(v, door, this.walkTo);
    this.walkDur = Math.max(0.5, Math.min(1.6, this.walkFrom.distanceTo(this.walkTo) / 3.2));
    this.walkT = 0;
    this.walkDone = () => {
      this.host.setVisible(false);
      this.phase = 'ride';
      done?.();
    };
  }

  /** Steps out of a passenger seat through a door and walks to `to`. */
  alight(v: Vehicle, door: number, to: THREE.Vector3, done?: () => void): void {
    if (!this.car) this.car = v;
    this.phase = 'walk';
    this.doorPoint(v, door, this.walkFrom);
    this.host.pos.copy(this.walkFrom);
    this.host.setVisible(true);
    this.walkTo.copy(to);
    this.walkDur = Math.max(0.6, Math.min(1.8, this.walkFrom.distanceTo(this.walkTo) / 3));
    this.walkT = 0;
    this.walkDone = () => {
      this.phase = 'foot';
      this.car = null;
      done?.();
    };
  }

  private updateWalk(dt: number): void {
    this.walkT += dt;
    const k = clamp(this.walkT / this.walkDur, 0, 1);
    this.host.pos.lerpVectors(this.walkFrom, this.walkTo, k);
    const dx = this.walkTo.x - this.walkFrom.x;
    const dz = this.walkTo.z - this.walkFrom.z;
    if (Math.hypot(dx, dz) > 0.01) this.host.heading = Math.atan2(dx, dz);
    if (k >= 1) {
      const f = this.walkDone;
      this.walkDone = null;
      f?.();
    }
  }

  /** Thrown out of a bus or taxi (it blew up, sank, or the player was arrested). */
  private ejectRide(): void {
    const v = this.car;
    this.walkDone = null;
    if (v) {
      const out = this.exitSpot(v);
      this.host.pos.set(out.x, 0, out.z);
    }
    this.host.setVisible(true);
    this.phase = 'foot';
    this.car = null;
  }

  /** The player's car, if it is parked at the pump the player stands by. */
  private pumpCar(): Vehicle | null {
    const car = this.sys.player;
    if (!car?.view || car.condition !== 'ok' || car.spec.fuel.cap <= 0) return null;
    const p = this.pumpIt.position;
    return Math.hypot(car.body.x - p.x, car.body.z - p.z) < 6.5 ? car : null;
  }

  /** Context prompts for the vehicle next to the player. */
  interactables(): Interactable[] {
    if (this.phase !== 'foot') return [];
    const p = this.host.pos;
    const out: Interactable[] = [];
    let bp = 3.2;
    for (const q of this.pumps) {
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d < bp) {
        bp = d;
        this.pumpIt.position.set(q.x, 0, q.z);
      }
    }
    if (bp < 3.2 && this.pumpCar()) out.push(this.pumpIt);
    const jackable = (o: Vehicle) => o.occupant === 'ai' && !o.service && o.speed < JACK_SPEED && o.condition === 'ok' && !o.tractor && !o.isTrailer && o.spec.cls !== 'semi';
    const v = this.sys.closest(p.x, p.z, 7, (o) => !o.isTrailer && (o.occupant === null || jackable(o)) && o.view !== null && o.condition !== 'exploded' && o.condition !== 'sunk');
    this.near = v;
    if (!v) return out;
    const jack = v.occupant === 'ai';
    const enterable = v.drivable && (!v.engineOn || v.playerOwned || jack) && (v.spec.doors.length > 0 || v.spec.cls === 'moto');
    if (enterable) {
      const d = jack ? 0 : this.nearestDoor(v);
      this.doorPoint(v, d, this.enterIt.position);
      const bike = v.spec.cls === 'moto';
      this.enterIt.verb = jack ? (bike ? 'Knock off' : 'Carjack') : v.playerOwned || this.unlocked.has(v) ? (bike ? 'Ride' : 'Get in') : 'Steal';
      this.enterIt.label = vehicleName(v.spec);
      out.push(this.enterIt);
    }
    if (v.view?.hasHood) {
      const z = v.spec.engine === 'rear' || v.spec.engine === 'mid' ? -v.body.hd - 0.6 : v.body.hd + 0.6;
      local(v, 0, z, this.hoodIt.position);
      this.hoodIt.verb = v.view.lidOpen('hood') ? 'Close' : 'Open';
      this.hoodIt.label = v.spec.engine === 'rear' || v.spec.engine === 'mid' ? 'Engine Cover' : 'Hood';
      out.push(this.hoodIt);
    }
    if (v.view?.hasTrunk) {
      const z = v.spec.engine === 'rear' || v.spec.engine === 'mid' ? v.body.hd + 0.6 : -v.body.hd - 0.6;
      local(v, 0, z, this.trunkIt.position);
      this.trunkIt.verb = v.playerOwned && trunkSlots(v.spec) > 0 ? 'Store' : v.view.lidOpen('trunk') ? 'Close' : 'Open';
      this.trunkIt.label = v.spec.engine === 'rear' || v.spec.engine === 'mid' ? 'Front Trunk' : 'Trunk';
      out.push(this.trunkIt);
    }
    return out;
  }

  /** Your own car's trunk opens a storage screen; anyone else's just pops the lid. */
  private useTrunk(): void {
    const v = this.near;
    if (!v?.view) return;
    if (!v.playerOwned || trunkSlots(v.spec) <= 0) return this.toggleLid('trunk');
    v.view.openLid('trunk', true);
    this.app.audio.play('hatch');
    this.host.openTrunk(v, () => {
      v.view?.openLid('trunk', false);
      this.app.audio.play('hatch', { pitch: 0.85 });
    });
  }

  private toggleLid(kind: 'hood' | 'trunk'): void {
    const v = this.near;
    if (!v?.view) return;
    const open = !v.view.lidOpen(kind);
    v.view.openLid(kind, open);
    this.app.audio.play('hatch', { pitch: open ? 1 : 0.85 });
  }

  private nearestDoor(v: Vehicle): number {
    let best = 0;
    let bd = Infinity;
    const p = this.host.pos;
    const tmp = new THREE.Vector3();
    v.spec.doors.forEach((_, i) => {
      this.doorPoint(v, i, tmp);
      const d = Math.hypot(tmp.x - p.x, tmp.z - p.z);
      // The driver's door wins ties.
      const bias = v.spec.doors[i].side > 0 && i === 0 ? -0.6 : 0;
      if (d + bias < bd) {
        bd = d + bias;
        best = i;
      }
    });
    return best;
  }

  /** Where a person stands to use a door. */
  private doorPoint(v: Vehicle, i: number, out: THREE.Vector3): THREE.Vector3 {
    const d = v.spec.doors[i];
    if (!d) return local(v, v.body.hw + 0.6, 0, out);
    return local(v, d.side * (v.body.hw + 0.55), d.kind === 'slide' ? d.z1 + 0.2 : (d.z0 + d.z1) / 2 - 0.15, out);
  }

  // ------------------------------------------------------------ enter/exit

  enter(v: Vehicle, jack = false): void {
    if (this.phase !== 'foot') return;
    this.car = v;
    this.phase = 'enter';
    this.t = 0;
    this.jacking = jack;
    // Carjackers go for the driver's door.
    this.door = jack ? 0 : this.nearestDoor(v);
    this.from.copy(this.host.pos);
    this.doorPoint(v, this.door, this.stand);
    v.controls.handbrake = true;
    if (!v.playerOwned) {
      this.session.data.stats.stolen++;
      this.app.bus.emit('vehicle:stolen', v.spec.id);
      const bonus = vehicleTier(v.spec) >= 3 ? 1 : 0;
      // Carjacking is always reported (the driver calls it in); quiet theft only if seen.
      if (!jack) this.host.crime('theft', v.body.x, v.body.z, bonus);
    }
  }

  /** Gets out (if slow enough). */
  exit(): void {
    const v = this.car;
    if (!v || this.phase !== 'drive') return;
    if (v.speed > EXIT_SPEED) {
      if (this.hintTimer <= 0) {
        this.app.notify.toast({ kind: 'info', title: 'Slow down to get out', silent: true, duration: 2 });
        this.hintTimer = 3;
      }
      return;
    }
    this.phase = 'exit';
    this.drivebyOn = false;
    this.t = 0;
    this.door = v.spec.doors.findIndex((d) => d.side > 0);
    if (this.door < 0) this.door = 0;
    v.view?.openDoor(this.door, true);
    this.app.audio.play('doorOpen');
    if (v.engineOn) {
      v.setEngine(false);
      this.app.audio.play('engineStop', { volume: 0.7 });
    }
    v.horn = false;
    v.indicator = 0;
    v.controls = { throttle: 0, brake: 1, steer: 0, handbrake: true };
  }

  /** Thrown out of the car (sinking, fire): no door animation. */
  private bail(water: boolean): void {
    const v = this.car;
    if (!v) return;
    v.occupant = null;
    v.horn = false;
    const out = this.exitSpot(v);
    const spot = water ? this.host.freeSpot(out.x, out.z) : out;
    this.host.pos.set(spot.x, 0, spot.z);
    this.host.setVisible(true);
    this.phase = 'foot';
    this.car = null;
    this.mountK = 0;
    if (water) {
      this.host.hurt(8, 'water');
      this.app.notify.toast({ kind: 'warning', title: 'The car went under', body: 'You swam back to shore.' });
    }
  }

  /** Out of the car at once (blacked out). */
  forceOut(): void {
    if (this.phase === 'ride' || this.phase === 'walk') {
      this.ejectRide();
      return;
    }
    if (this.car && this.phase !== 'foot') {
      this.car.view?.openDoor(this.door, false);
      this.bail(false);
    }
  }

  private exitSpot(v: Vehicle): THREE.Vector3 {
    const q = this.app.cityQuery;
    for (const side of [1, -1]) {
      const p = local(v, side * (v.body.hw + 0.7), v.body.zf * 0.3);
      if (q.walkable(p.x, p.z) && !q.buildingAt(p.x, p.z, 0.4) && !this.sys.near(p.x, p.z, 1).some((o) => o !== v && this.inside(o, p.x, p.z, 0.3))) return p;
    }
    return local(v, 0, -v.body.hd - 1);
  }

  private inside(v: Vehicle, x: number, z: number, pad: number): boolean {
    const b = v.body;
    const dx = x - b.x;
    const dz = z - b.z;
    const c = Math.cos(b.yaw);
    const s = Math.sin(b.yaw);
    return Math.abs(dx * c - dz * s) < b.hw + pad && Math.abs(dx * s + dz * c) < b.hd + pad;
  }

  // ----------------------------------------------------------------- input

  onPress(game: string[]): boolean {
    const v = this.car;
    if (this.phase === 'drive' && v) {
      if (game.includes('interact')) {
        this.exit();
        return true;
      }
      if (game.includes('engine')) {
        const on = !v.engineOn;
        if (v.setEngine(on)) this.app.audio.play(on ? 'engineStart' : 'engineStop');
        else {
          this.app.audio.play('sputter');
          if (v.fuel <= 0) this.app.notify.toast({ kind: 'warning', title: 'The tank is empty', silent: true, duration: 2.5 });
        }
      }
      if (game.includes('headlights')) {
        v.headMode = v.headMode === 'auto' ? 'on' : v.headMode === 'on' ? 'off' : 'auto';
        this.app.audio.play('tab', { volume: 0.5 });
        this.app.notify.toast({ kind: 'info', title: `Headlights: ${v.headMode === 'auto' ? 'Auto' : v.headMode === 'on' ? 'On' : 'Off'}`, silent: true, duration: 1.6 });
      }
      if (game.includes('siren')) {
        if (v.spec.siren) {
          v.siren = (v.siren + 1) % 3;
          this.app.audio.play('tab', { volume: 0.5 });
        } else {
          v.hazard = !v.hazard;
          this.app.audio.play('tick');
        }
      }
      return game.some((g) => g === 'engine' || g === 'headlights' || g === 'siren');
    }
    return false;
  }

  // ---------------------------------------------------------------- update

  update(dt: number): void {
    this.hintTimer -= dt;
    const v = this.car;
    if (!v) return;
    if (this.phase === 'walk') {
      this.updateWalk(dt);
      return;
    }
    if (this.phase === 'ride') {
      if (!v.view || v.condition !== 'ok' || !this.sys.vehicles.includes(v)) this.ejectRide();
      else this.host.pos.set(v.body.x, 0, v.body.z);
      return;
    }
    if (!v.view && this.phase !== 'drive') {
      this.phase = 'foot';
      this.car = null;
      this.host.setVisible(true);
      return;
    }
    if (this.phase === 'enter') this.updateEnter(dt, v);
    else if (this.phase === 'exit') this.updateExit(dt, v);
    else if (this.phase === 'drive') this.updateDrive(dt, v);
  }

  private updateEnter(dt: number, v: Vehicle): void {
    this.t += dt;
    const p = this.host.pos;
    this.doorPoint(v, this.door, this.stand);
    const walkT = clamp(this.from.distanceTo(this.stand) / 4.6, 0.05, 0.9);
    if (this.t < walkT) {
      const k = this.t / walkT;
      p.x = this.from.x + (this.stand.x - this.from.x) * k;
      p.z = this.from.z + (this.stand.z - this.from.z) * k;
      this.host.heading = Math.atan2(this.stand.x - this.from.x, this.stand.z - this.from.z);
      return;
    }
    const t = this.t - walkT;
    p.x = this.stand.x;
    p.z = this.stand.z;
    this.host.heading = Math.atan2(v.body.x - p.x, v.body.z - p.z);
    if (t < dt * 1.5) {
      v.view?.openDoor(this.door, true);
      this.app.audio.play('doorOpen');
      if (this.jacking) {
        v.controls = { throttle: 0, brake: 1, steer: 0, handbrake: true };
        this.sys.drivers.delete(v);
        this.host.act('grab');
      }
    }
    // Carjacking: drag the driver out, throw them down, then get in.
    if (this.jacking) {
      v.controls.brake = 1;
      if (t > 0.3 && v.occupant === 'ai') {
        const victim = this.app.world.population.ejectDriver(v, p);
        this.app.audio.play('grunt', { volume: 0.7 });
        this.app.audio.play('thud', { volume: 0.5 });
        this.host.crime('carjack', v.body.x, v.body.z, vehicleTier(v.spec) >= 3 ? 1 : 0, victim);
      }
      if (t < 0.75) return;
      if (t < 0.75 + dt * 1.5) {
        this.jacking = false;
        this.t -= 0.75 - dt * 2;
      }
      return;
    }
    const bike = v.spec.cls === 'moto';
    if (bike) {
      // Swing a leg over: up onto the saddle in half a second.
      this.mountK = clamp(t / 0.5, 0, 1);
      if (t > 0.3 && v.occupant !== 'player') {
        v.occupant = 'player';
        this.claim(v);
      }
      if (t > 0.55) {
        this.mountK = 1;
        this.phase = 'drive';
        if (!v.engineOn && v.setEngine(true)) this.app.audio.play('engineStart', { pitch: 1.4 });
        this.app.bus.emit('vehicle:enter', v.spec.id);
      }
      return;
    }
    if (t > 0.42 && v.occupant !== 'player') {
      v.occupant = 'player';
      this.host.setVisible(false);
      this.claim(v);
    }
    if (t > 0.62 && v.view?.doors[this.door]?.target) {
      v.view.openDoor(this.door, false);
      this.app.audio.play('doorClose');
    }
    if (t > 0.85) {
      this.phase = 'drive';
      if (!v.engineOn && v.setEngine(true)) this.app.audio.play('engineStart');
      else if (!v.engineOn && v.fuel <= 0) this.app.notify.toast({ kind: 'warning', title: 'The tank is empty', body: 'Push it to a gas station, or find another ride.', icon: 'fuel' });
      this.app.bus.emit('vehicle:enter', v.spec.id);
    }
  }

  private updateExit(dt: number, v: Vehicle): void {
    this.t += dt;
    if (v.spec.cls === 'moto') {
      // Kickstand down, leg over, step off.
      if (this.t < dt * 1.5) {
        const out = this.exitSpot(v);
        this.from.set(out.x, 0, out.z);
      }
      this.mountK = clamp(1 - this.t / 0.45, 0, 1);
      if (this.t > 0.45) {
        v.occupant = null;
        this.host.pos.set(this.from.x, 0, this.from.z);
        this.host.heading = v.body.yaw;
        this.mountK = 0;
        this.phase = 'foot';
        this.car = null;
        this.app.bus.emit('vehicle:exit', v.spec.id);
      }
      return;
    }
    if (this.t > 0.3 && v.occupant === 'player') {
      v.occupant = null;
      const out = this.exitSpot(v);
      this.host.pos.set(out.x, 0, out.z);
      this.host.heading = Math.atan2(out.x - v.body.x, out.z - v.body.z);
      this.host.setVisible(true);
    }
    if (this.t > 0.7) {
      v.view?.openDoor(this.door, false);
      this.app.audio.play('doorClose');
      this.phase = 'foot';
      this.car = null;
      this.app.bus.emit('vehicle:exit', v.spec.id);
    }
  }

  private updateDrive(dt: number, v: Vehicle): void {
    const input = this.app.input;
    const blocked = this.app.screens.top?.pausesGame === true;
    const pad = input.padTriggers;
    const up = blocked ? 0 : Math.max(input.isDown('moveUp') ? 1 : 0, pad.r);
    const down = blocked ? 0 : Math.max(input.isDown('moveDown') ? 1 : 0, pad.l);
    let steerIn = 0;
    if (!blocked) {
      if (input.isDown('moveLeft')) steerIn += 1;
      if (input.isDown('moveRight')) steerIn -= 1;
      if (Math.abs(input.padAxes.lx) > 0.05) steerIn = -input.padAxes.lx;
    }
    // Keyboard steering eases in so taps are corrections and holds are turns.
    const rate = Math.abs(steerIn) > Math.abs(this.steer) ? 5 : 9;
    this.steer += clamp(steerIn - this.steer, -rate * dt, rate * dt);
    const fwd = v.forward;
    const c = v.controls;
    c.steer = this.steer;
    c.handbrake = !blocked && input.isDown('handbrake');
    c.throttle = 0;
    c.brake = 0;
    if (up > 0.05) {
      if (v.body.gear < 0 && fwd < -0.8) c.brake = up;
      else {
        v.body.gear = 1;
        c.throttle = up;
      }
    }
    if (down > 0.05) {
      if (v.body.gear > 0 && fwd > 0.8) c.brake = Math.max(c.brake, down);
      else {
        v.body.gear = -1;
        c.throttle = Math.max(c.throttle, down);
      }
    }
    if (!v.engineOn) {
      if (c.throttle > 0 && this.hintTimer <= 0 && v.drivable) {
        this.hintTimer = 4;
        this.app.notify.toast({ kind: 'info', title: v.fuel > 0 ? 'Engine off' : 'No fuel', body: v.fuel > 0 ? 'Press the engine key to start it.' : 'Find a gas station.', silent: true, duration: 2.5 });
      }
      c.brake = Math.max(c.brake, c.throttle * 0.2);
      c.throttle = 0;
    }
    v.horn = !blocked && input.isDown('horn') && v.condition === 'ok';
    // Fuel and condition warnings.
    if (v.fuelFraction < LOW_FUEL && v.fuel > 0 && !v.lowFuelWarned) {
      v.lowFuelWarned = true;
      this.app.audio.play('alarm', { volume: 0.6 });
      this.app.notify.toast({ kind: 'warning', title: 'Low fuel', body: 'The fuel light is on. Fill up at a gas station.', icon: 'fuel' });
    } else if (v.fuelFraction > LOW_FUEL + 0.05) v.lowFuelWarned = false;
    if (v.health < LOW_HEALTH && v.condition === 'ok' && !this.healthWarned) {
      this.healthWarned = true;
      this.app.notify.toast({ kind: 'warning', title: 'Vehicle badly damaged', body: 'One more big hit could finish it.', icon: 'car' });
    }
    if (v.condition === 'burning' && v.burnTime < 5 && this.hintTimer <= 0) {
      this.hintTimer = 6;
      this.app.notify.toast({ kind: 'error', title: 'Your car is on fire!', body: 'Get out before it blows.', icon: 'car' });
    }
    this.updateDriveby(dt, v, blocked);
    this.session.data.stats.driven += v.speed * dt;
  }

  /** Toggle and pose for the lean-out-of-the-window shooting mode. */
  private updateDriveby(dt: number, v: Vehicle, blocked: boolean): void {
    const can = v.spec.cls !== 'moto' && v.spec.cls !== 'bus' && !v.isTrailer && v.condition === 'ok' && hasGlass(v.spec);
    if (!blocked && this.app.input.pressed('driveby')) {
      if (this.drivebyOn) this.drivebyOn = false;
      else if (can) {
        if (this.host.canDriveby && !this.host.canDriveby()) {
          this.app.notify.toast({ kind: 'info', title: 'Drive-by', body: 'Only one-handed guns (pistol, revolver, SMG) work from a window.', silent: true, duration: 2.5 });
        } else {
          this.drivebyOn = true;
          this.app.audio.play('doorOpen', { volume: 0.4 });
        }
      }
    }
    if (!can) this.drivebyOn = false;
    const b = v.body;
    if (!this.drivebyOn) {
      this.leanK = Math.max(0, this.leanK - dt * 5);
      if (this.leanK <= 0) this.host.setVisible(false);
      this.host.pos.set(b.x, 0, b.z);
      this.host.heading = b.yaw;
      return;
    }
    const aim = this.host.aimAt?.() ?? null;
    if (aim) {
      const c = Math.cos(b.yaw);
      const s = Math.sin(b.yaw);
      const lx = (aim.x - b.x) * c - (aim.z - b.z) * s;
      this.drivebySide = lx >= 0 ? 1 : -1;
    }
    this.leanK = Math.min(1, this.leanK + dt * 5);
    // The torso sits in the window frame, on the side the cursor is on.
    const seatZ = Math.max(-b.hd * 0.3, v.spec.body.zA - 0.7);
    local(v, this.drivebySide * (b.hw - 0.12) * this.leanK, seatZ, this.host.pos);
    this.host.pos.y = b.y - 0.55;
    this.host.setVisible(true);
    this.host.heading = aim ? Math.atan2(aim.x - this.host.pos.x, aim.z - this.host.pos.z) : b.yaw + (this.drivebySide > 0 ? Math.PI / 2 : -Math.PI / 2);
  }

  /** Straight into the driver's seat (a mission restarting with you at the wheel). */
  seat(v: Vehicle): void {
    if (this.phase !== 'foot') return;
    this.car = v;
    this.door = 0;
    v.occupant = 'player';
    this.claim(v);
    if (v.spec.cls === 'moto') this.mountK = 1;
    else this.host.setVisible(false);
    this.phase = 'drive';
    if (!v.engineOn) v.setEngine(true);
    this.host.pos.set(v.body.x, 0, v.body.z);
    this.app.bus.emit('vehicle:enter', v.spec.id);
  }

  /** A vehicle bought at the lot: parked where it's handed over, full tank, yours. */
  deliver(spec: VehicleSpec, paint: { primary: number; secondary: number }, x: number, z: number, yaw: number): Vehicle {
    const v = new Vehicle(spec, paint, x, z, yaw, 1);
    v.body.y = this.app.cityQuery.groundY(x, z);
    this.sys.add(v);
    this.makeRoom(v);
    v.playerOwned = true;
    v.uid ||= newUid();
    return v;
  }

  /** Marks a car as the player's, keeping only the most recent few. */
  private claim(v: Vehicle): void {
    if (v.spot >= 0 && !v.playerOwned) this.sys.markTaken(v.spot);
    this.sys.release(v);
    this.sys.player = v;
    v.driverDead = false;
    this.healthWarned = v.health < LOW_HEALTH;
    if (v.playerOwned) return;
    v.playerOwned = true;
    v.uid ||= newUid();
    this.app.world.population.carTaken(v);
    v.owner = -1;
    this.sys.drivers.delete(v);
    this.makeRoom(v);
  }

  /** Keeps only the newest few cars; the one dropped is the oldest with the emptiest trunk. */
  private makeRoom(keep: Vehicle): void {
    const owned = this.sys.vehicles.filter((o) => o.playerOwned && !o.titled && o !== keep);
    while (owned.length >= MAX_OWNED) {
      owned.sort((a, b) => a.trunk.length - b.trunk.length);
      const old = owned.shift()!;
      if (old.trunk.length) this.app.notify.toast({ kind: 'warning', title: 'You lost a car', body: 'Whatever was in its trunk went with it.', icon: 'car' });
      old.playerOwned = false;
      old.trunk = [];
      old.trunkRev++;
    }
  }

  // --------------------------------------------------------------- damage

  private onImpact(v: Vehicle, hit: HitResult, other: Vehicle | null): void {
    const mine = v === this.car && this.phase === 'drive';
    if (!mine) return;
    const shake = this.app.settings.accessibility.screenShake;
    if (hit.severity > 4) this.host.shake(Math.min(1, hit.severity / 18) * shake);
    if (hit.severity > 8) this.session.data.stats.crashes++;
    if (hit.injury > 0) this.host.hurt(hit.injury, 'crash');
    if (hit.outcome === 'burning') this.app.notify.toast({ kind: 'error', title: 'Your car is on fire!', body: 'Get out before it blows.', icon: 'car' });
    else if (hit.outcome === 'wrecked') {
      this.app.audio.play('engineStop');
      this.app.notify.toast({ kind: 'warning', title: 'Vehicle wrecked', body: 'It won\'t be going anywhere now.', icon: 'car' });
    }
    void other;
  }

  private onExplosion(v: Vehicle, x: number, z: number): void {
    if (v.playerOwned && v.trunk.length) {
      v.trunk = [];
      v.trunkRev++;
      this.app.notify.toast({ kind: 'error', title: 'Your car blew up', body: 'Everything in the trunk is gone.', icon: 'car' });
    }
    const inside = v === this.car && this.phase !== 'foot';
    if (inside) {
      this.host.hurt(999, 'explosion');
      this.bail(false);
      return;
    }
    const p = this.host.pos;
    const d = Math.hypot(p.x - x, p.z - z);
    const R = 11;
    if (d >= R) return;
    const k = 1 - d / R;
    const shelter = this.phase === 'drive' ? 0.4 : 1;
    this.host.hurt(Math.round(95 * k * k * shelter), 'explosion');
    this.host.shake(k * this.app.settings.accessibility.screenShake);
  }

  /** Keeps the walking player out of cars, and knocks them over when hit. */
  footCollide(dt: number): void {
    if (this.phase !== 'foot') return;
    const p = this.host.pos;
    for (const v of this.sys.near(p.x, p.z, 4)) {
      const b = v.body;
      const c = Math.cos(b.yaw);
      const s = Math.sin(b.yaw);
      const dx = p.x - b.x;
      const dz = p.z - b.z;
      const lx = dx * c - dz * s;
      const lz = dx * s + dz * c;
      const r = 0.42;
      const ox = b.hw + r - Math.abs(lx);
      const oz = b.hd + r - Math.abs(lz);
      if (ox <= 0 || oz <= 0) continue;
      let nlx = 0;
      let nlz = 0;
      if (ox < oz) nlx = Math.sign(lx) || 1;
      else nlz = Math.sign(lz) || 1;
      const push = Math.min(ox, oz);
      const wx = nlx * c + nlz * s;
      const wz = -nlx * s + nlz * c;
      p.x += wx * push;
      p.z += wz * push;
      // Moving into the player: damage and a shove.
      const rel = b.vx * -wx + b.vz * -wz;
      if (rel < -3.5) {
        const sp = -rel;
        this.host.hurt(Math.round((sp - 3) * 4), 'vehicle');
        p.x += wx * Math.min(3, sp * 0.18);
        p.z += wz * Math.min(3, sp * 0.18);
        this.app.audio.play('bump', { volume: 0.8 });
      }
    }
    void dt;
  }

  // ----------------------------------------------------------------- saves

  private restore(): void {
    for (const sv of this.session.data.vehicles) {
      const spec = VEHICLE_BY_ID[sv.spec];
      if (!spec || sv.condition === 'sunk') continue;
      const v = new Vehicle(spec, sv.paint, sv.x, sv.z, sv.yaw, 0);
      v.fuel = sv.fuel * spec.fuel.cap;
      v.health = sv.health;
      if (sv.flat && sv.flat.length === v.damage.flat.length) v.damage.flat = [...sv.flat];
      for (const id of sv.windows ?? []) v.damage.windows[id as WindowId] = true;
      v.refreshHandling();
      v.view?.applyDamage(v.damage.flat, v.damage.windows);
      v.playerOwned = true;
      v.titled = sv.titled === true;
      v.uid = sv.uid || newUid();
      if (sv.tune) v.retune(sv.tune);
      // After an arrest the snapshot is authoritative: a car missing from it has an empty trunk.
      v.trunk = this.app.arrestCarry ? (this.app.arrestCarry.trunks[v.uid] ?? []) : (sv.trunk ?? []);
      v.trunkRev++;
      if (sv.condition !== 'ok') v.setCondition(sv.condition);
      v.body.y = this.app.cityQuery.groundY(sv.x, sv.z);
      this.sys.add(v);
      if (sv.condition === 'exploded') v.view?.setBurn(1);
      if (sv.driving && v.drivable) {
        this.car = v;
        this.phase = 'drive';
        v.occupant = 'player';
        v.controls.handbrake = false;
        v.setEngine(true);
        this.sys.player = v;
        this.host.setVisible(false);
        this.host.pos.set(v.body.x, 0, v.body.z);
      }
    }
  }

  save(): SavedVehicle[] {
    return this.sys.vehicles
      .filter((v) => v.playerOwned && v.condition !== 'sunk')
      .map((v) => ({
        spec: v.spec.id,
        paint: { ...v.paint },
        x: v.body.x,
        z: v.body.z,
        yaw: v.body.yaw,
        fuel: v.fuelFraction,
        health: v.health,
        flat: v.damage.flat.some(Boolean) ? [...v.damage.flat] : undefined,
        windows: Object.keys(v.damage.windows).filter((k) => v.damage.windows[k as WindowId]),
        condition: v.condition,
        driving: v === this.car && this.phase === 'drive',
        uid: v.uid || (v.uid = newUid()),
        trunk: v.trunk.map((s) => ({ ...s })),
        tune: { ...v.tune },
        titled: v.titled,
      }));
  }

  /** What every car of yours is carrying, by id (kept through an arrest). */
  trunkSnapshot(): Record<string, { id: string; qty: number }[]> {
    const out: Record<string, { id: string; qty: number }[]> = {};
    for (const v of this.sys.vehicles) if (v.playerOwned && v.uid && v.trunk.length && v.condition !== 'exploded' && v.condition !== 'sunk') out[v.uid] = v.trunk.map((s) => ({ ...s }));
    return out;
  }

  dispose(): void {
    this.offs.forEach((f) => f());
    this.sys.events = {};
    this.app.world.playerOnFoot = () => null;
    for (const v of [...this.sys.vehicles]) if (v.playerOwned) this.sys.remove(v);
    this.sys.player = null;
  }
}

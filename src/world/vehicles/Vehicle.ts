import type { VehicleSpec } from './catalog';
import { makeBody, NO_CONTROLS, forwardSpeed, speedOf, type Body, type Controls, type Impact } from './physics';
import { modelWheels } from './wheels';
import type { VehicleView } from '@/render/vehicles/VehicleView';
import type { ItemStack } from '@/data/items';
import { applyTune, stockOf, type Tune } from '@/data/tuning';
import { handlingOf, newDamage, veerSide, hasWindow, type DamageState, type WindowId, type Zone } from './damage';

/** Lifecycle of a damaged vehicle. */
export type Condition = 'ok' | 'wrecked' | 'burning' | 'exploded' | 'sunk';

export type Occupant = 'player' | 'ai' | null;

export interface HitResult {
  /** Health taken from the vehicle. */
  damage: number;
  /** Health the driver should lose (serious crashes only). */
  injury: number;
  severity: number;
  /** The hit finished the vehicle off and this is what happened to it. */
  outcome: Condition | null;
}

/** What a bullet did to a vehicle (for sound, particles and the people inside). */
export interface ShotResult {
  zone: Zone['kind'];
  /** Wheel that went flat, or window that shattered. */
  tire?: number;
  window?: WindowId;
  /** The round got through a broken window to the seat behind it. */
  driverHit?: boolean;
  hit: HitResult | null;
}

export const HEALTH_MAX = 100;
/** Below this, scrapes and small knocks stop counting. */
export const LOW_HEALTH = 25;
export const LOW_FUEL = 0.12;
/** Game minutes after the last hit before an NPC's car is repaired. */
export const REPAIR_AFTER = 24 * 60;

let nextId = 1;

/**
 * One vehicle in the world: physics body, condition, fuel, lights and who is
 * driving it. Rendering lives in an optional VehicleView owned by the system.
 */
export class Vehicle {
  readonly id = nextId++;
  readonly body: Body;
  view: VehicleView | null = null;
  controls: Controls = { ...NO_CONTROLS, handbrake: true };
  occupant: Occupant = null;
  health = HEALTH_MAX;
  fuel: number;
  engineOn = false;
  condition: Condition = 'ok';
  /** Seconds left before a burning car goes up. */
  burnTime = 0;
  /** World minute of the last damaging hit. */
  lastHit = -Infinity;
  /** Owned by the player (kept in the world and in saves). */
  /** Held by a mission: never cleared away for being far from the player. */
  mission = false;
  playerOwned = false;
  /** Officially the player's (bought or garaged): kept forever, exactly where it was left. */
  titled = false;
  /** Stable id of a player's car, so a trunk survives a reload. */
  uid = '';
  /** What the player left in the trunk. */
  trunk: ItemStack[] = [];
  /** Bumped whenever the trunk changes, so the view knows to redraw its load. */
  trunkRev = 0;
  /** Workshop upgrades (the spec already includes their effect). */
  tune: Tune = {};
  /** Exhaust backfire bookkeeping: last throttle, pops still to come, time to the next. */
  lastThrottle = 0;
  popQ = 0;
  popT = 0;
  /** Run by a transit service (bus, taxi): the traffic system leaves it alone. */
  service = false;
  /** Resident who owns the car, or −1. */
  owner = -1;
  /** Parking space it was spawned on (−1 once it has moved away). */
  spot = -1;
  /** Turn signals: −1 right, 1 left; hazards blink both. */
  indicator: -1 | 0 | 1 = 0;
  hazard = false;
  /** 0 off, 1 lights, 2 lights + siren. */
  siren = 0;
  /** Stability help for AI (police at five stars drive like the player can). */
  assist = 0;
  horn = false;
  /** Headlights: auto follows the time of day, or forced on/off by the player. */
  headMode: 'auto' | 'on' | 'off' = 'auto';
  headOn = false;
  brakeLight = 0;
  reverseLight = 0;
  trailer: Vehicle | null = null;
  tractor: Vehicle | null = null;
  /** 0..1 how far the vehicle has sunk. */
  submerged = 0;
  /** Seconds since the engine was cut by an empty tank (sputter). */
  stalled = 0;
  private scrapeBudget = 0;
  /** Player turn-signal tracking. */
  private turnYaw = 0;
  private turnHeld = 0;
  private centreTime = 0;
  lowFuelWarned = false;
  /** Seconds the vehicle has been nearly stopped while trying to move (AI recovery). */
  stuck = 0;
  /** Shot-out tyres and windows. */
  damage: DamageState;
  /** The driver's health, and whether they are dead at the wheel (the car coasts on). */
  driverHp = 100;
  driverDead = false;

  constructor(
    public spec: VehicleSpec,
    public paint: { primary: number; secondary: number },
    x: number,
    z: number,
    yaw: number,
    fuelFraction = 0.6,
  ) {
    this.body = makeBody(spec, x, z, yaw, modelWheels(spec));
    this.fuel = spec.fuel.cap * fuelFraction;
    this.damage = newDamage(this.body.wheels.length);
  }

  /** Recomputes the handling penalty after a tyre or window changed. */
  refreshHandling(): void {
    const d = this.damage;
    const any = d.flat.some(Boolean) || Object.values(d.windows).some(Boolean);
    this.body.dmg = any ? handlingOf(d, this.body.wheels) : null;
  }

  get flatCount(): number {
    return this.damage.flat.filter(Boolean).length;
  }

  /** Back to factory condition: tyres, glass and driver. */
  repairAll(): void {
    this.damage = newDamage(this.body.wheels.length);
    this.driverHp = 100;
    this.driverDead = false;
    this.refreshHandling();
  }

  /**
   * A bullet in a given zone. `dmg` is the weapon damage; `heavy` marks shells,
   * cannons and the like that hurt the shell more. A window absorbs the first
   * round and breaks; afterwards rounds reach the seat behind it.
   */
  shoot(zone: Zone, dmg: number, now: number, heavy = false): ShotResult {
    if (this.condition === 'exploded' || this.condition === 'sunk') return { zone: zone.kind, hit: null };
    if (zone.kind === 'tire') {
      const i = zone.i;
      if (!this.damage.flat[i] && Math.random() < 0.9) {
        this.damage.flat[i] = true;
        this.refreshHandling();
        return { zone: 'tire', tire: i, hit: null };
      }
      return { zone: 'tire', tire: this.damage.flat[i] ? undefined : -1, hit: this.bodyShot(dmg * 0.3, now, heavy) };
    }
    if (zone.kind === 'window') {
      const id = zone.id;
      if (!hasWindow(this.spec, id)) return { zone: 'body', hit: this.bodyShot(dmg, now, heavy) };
      if (!this.damage.windows[id]) {
        this.damage.windows[id] = true;
        this.refreshHandling();
        return { zone: 'window', window: id, hit: null };
      }
      // Broken glass: the round carries on to whoever sits there.
      const driverSeat = id === 'fl' || (id === 'wind' && Math.random() < 0.55);
      return { zone: 'window', driverHit: driverSeat && this.occupant !== null, hit: this.bodyShot(dmg * 0.15, now, heavy) };
    }
    if (zone.kind === 'rider') return { zone: 'rider', driverHit: this.occupant !== null, hit: null };
    return { zone: 'body', hit: this.bodyShot(dmg, now, heavy) };
  }

  /** Plain bodywork damage from gunfire; a low car may catch fire. */
  private bodyShot(dmg: number, now: number, heavy: boolean): HitResult {
    const res: HitResult = { damage: 0, injury: 0, severity: 0, outcome: null };
    if (this.condition !== 'ok') return res;
    // Pistols tickle a car; heavy rounds and explosions are what wreck one.
    const k = heavy ? 0.9 : 0.16;
    res.damage = Math.min(this.health, dmg * k);
    this.health -= res.damage;
    this.lastHit = now;
    const hot = this.health < 35 && Math.random() < 0.08 + dmg / 900;
    if (this.health <= 0) {
      this.health = 0;
      res.outcome = heavy ? 'exploded' : this.fuel > 0.05 ? 'burning' : 'wrecked';
      this.setCondition(res.outcome);
    } else if (hot && this.fuel > 0.05) {
      res.outcome = 'burning';
      this.setCondition('burning');
    }
    return res;
  }

  /** True when two tyres on the same side are gone (the car swings and rolls). */
  get veering(): -1 | 0 | 1 {
    return veerSide(this.damage, this.body.wheels);
  }

  /** Fits a workshop tune: new numbers for the physics, a fresh look for the view. */
  retune(tune: Tune): void {
    this.tune = { ...tune };
    this.spec = applyTune(stockOf(this.spec), this.tune);
    this.body.mass = this.spec.perf.mass;
    this.body.inertia = (this.body.mass * (this.spec.length ** 2 + this.spec.width ** 2)) / 14;
  }

  get speed(): number {
    return speedOf(this.body);
  }
  get forward(): number {
    return forwardSpeed(this.body);
  }
  get fuelFraction(): number {
    return this.spec.fuel.cap > 0 ? this.fuel / this.spec.fuel.cap : 1;
  }
  get alive(): boolean {
    return this.condition === 'ok';
  }
  get drivable(): boolean {
    return this.condition === 'ok' && this.spec.perf.power > 0;
  }
  /** Parked: nobody in it and the engine off. */
  get parked(): boolean {
    return this.occupant === null && !this.engineOn && this.spec.cls !== 'trailer';
  }
  get isTrailer(): boolean {
    return this.spec.cls === 'trailer';
  }

  /** Starts or stops the engine. Returns false if it won't start. */
  setEngine(on: boolean): boolean {
    if (on && (!this.drivable || this.fuel <= 0 || this.submerged > 0.2)) return false;
    this.engineOn = on;
    if (on) this.stalled = 0;
    return true;
  }

  /** Burns fuel for dt seconds; returns true when the tank just ran dry. */
  consume(dt: number): boolean {
    if (!this.engineOn || this.spec.fuel.cap <= 0) return false;
    const p = this.spec.perf.power;
    const rate = this.spec.fuel.use * (0.0028 + 0.05 * this.controls.throttle * Math.sqrt(Math.max(10, p) / 150));
    this.fuel = Math.max(0, this.fuel - rate * dt);
    if (this.fuel <= 0) {
      this.engineOn = false;
      this.stalled = 1.2;
      return true;
    }
    return false;
  }

  /**
   * Applies a collision. `headOn` doubles up for two fronts meeting; `massRatio`
   * is the other mass over ours (1 for walls).
   */
  hit(impact: Impact, now: number, headOn = false, massRatio = 1): HitResult {
    const sev = impact.normal;
    const res: HitResult = { damage: 0, injury: 0, severity: sev, outcome: null };
    if (this.condition === 'exploded' || this.condition === 'sunk') return res;
    let dmg = 0;
    if (sev < 2.2) {
      // A scrape: a little paint off, rate-limited.
      if (impact.tangent > 2.5) dmg = Math.min(this.scrapeBudget, impact.tangent * 0.012);
      this.scrapeBudget -= dmg;
    } else {
      dmg = Math.pow(sev - 1.8, 1.45) * 0.9 * Math.sqrt(Math.min(2.5, Math.max(0.35, massRatio)));
      if (headOn) dmg *= 1.6;
    }
    // Once the car is in a bad way, only real crashes count.
    if (this.health < LOW_HEALTH && dmg < 6) dmg = 0;
    if (dmg <= 0) return res;
    this.lastHit = now;
    res.damage = Math.min(this.health, dmg);
    if (sev > 11) res.injury = (sev - 11) * 2.2 * (headOn ? 1.4 : 1);
    if (this.condition !== 'ok') return res;
    this.health -= res.damage;
    if (this.health <= 0) {
      this.health = 0;
      res.outcome = this.fuel <= 0.05 ? 'wrecked' : sev > 22 ? 'exploded' : sev > 12 ? 'burning' : 'wrecked';
    } else if (this.veering !== 0 && sev > 4 && this.fuel > 0.05) {
      // A car swung round on two flat tyres and hitting something goes up.
      res.outcome = 'exploded';
      this.health = 0;
    }
    if (res.outcome) {
      this.setCondition(res.outcome);
    }
    return res;
  }

  setCondition(c: Condition): void {
    this.condition = c;
    if (c !== 'ok') {
      this.engineOn = false;
      this.siren = 0;
      this.horn = false;
    }
    if (c === 'burning') this.burnTime = 7 + Math.random() * 5;
    if (c === 'exploded') {
      this.health = 0;
      this.fuel = 0;
    }
  }

  /** NPC cars get fixed up a full game day after their last knock. */
  maybeRepair(now: number): boolean {
    if (this.playerOwned || this.condition !== 'ok' || this.health >= HEALTH_MAX) return false;
    if (now - this.lastHit < REPAIR_AFTER) return false;
    this.health = HEALTH_MAX;
    this.repairAll();
    return true;
  }

  /**
   * Lights that run themselves: brake, reverse, headlights at night and turn
   * signals. `steer` is the driver's steering input for the player's signals.
   */
  updateLights(dt: number, night: number, gloom: number, auto: boolean): void {
    const c = this.controls;
    const v = this.forward;
    this.scrapeBudget = Math.min(1.5, this.scrapeBudget + dt * 1.5);
    const running = this.engineOn;
    this.brakeLight = running && (c.brake > 0.05 || (Math.abs(v) < 0.3 && c.throttle < 0.05)) ? 1 : 0;
    this.reverseLight = running && this.body.gear < 0 ? 1 : 0;
    const wantHead = this.headMode === 'on' || (this.headMode === 'auto' && (night > 0.35 || gloom > 0.55));
    this.headOn = running && wantHead;
    if (!auto) return;
    // Player turn signals: on for a clear, held turn; off once it straightens.
    const s = c.steer;
    const speed = Math.abs(v);
    if (Math.abs(s) > 0.45 && speed > 1 && speed < 24) {
      const dir: -1 | 1 = s > 0 ? 1 : -1;
      if (this.turnHeld === 0 || Math.sign(this.turnHeld) !== dir) {
        this.turnHeld = dir * 0.001;
        this.turnYaw = this.body.yaw;
      }
      this.turnHeld += dir * dt;
      this.centreTime = 0;
      const turned = Math.abs(this.body.yaw - this.turnYaw);
      if (Math.abs(this.turnHeld) > 0.35 && turned > 0.3) this.indicator = dir;
    } else {
      this.centreTime += dt;
      if (this.centreTime > 0.45) {
        this.indicator = 0;
        this.turnHeld = 0;
      }
    }
  }

  /** Light slot values for the view (0..1). `blink` is the shared indicator phase. */
  lightLevels(blink: boolean, sirenPhase: number): Record<string, number> {
    const on = this.engineOn;
    const ind = blink ? 1 : 0;
    const left = this.hazard || this.indicator === 1 ? ind : 0;
    const right = this.hazard || this.indicator === -1 ? ind : 0;
    const siren = this.siren > 0 && this.condition === 'ok';
    const a = Math.sin(sirenPhase * Math.PI * 2) > 0;
    return {
      head: this.headOn ? 1 : 0,
      tail: on ? 0.55 : 0,
      brake: this.brakeLight,
      indL: left,
      indR: right,
      reverse: this.reverseLight,
      sirenR: siren ? (a ? 1 : 0.1) : 0,
      sirenB: siren ? (a ? 0.1 : 1) : 0,
      beacon: siren || (this.spec.cls === 'icecream' && on) ? (Math.sin(sirenPhase * Math.PI * 4) > 0 ? 1 : 0.15) : 0,
      cab: on ? 0.8 : 0,
    };
  }
}

import * as THREE from 'three';
import type { App } from '@/App';
import { Vehicle } from '@/world/vehicles/Vehicle';
import { Driver } from '@/world/vehicles/Driver';
import { VEHICLE_BY_ID, pickPaint } from '@/world/vehicles/catalog';
import { pointAt } from '@/world/roads/RoadNet';
import type { Actor } from '@/world/people/Population';
import type { Wanted } from '@/world/crime/Wanted';
import { WEAPONS } from '@/data/weapons';
import { weaponMesh } from '@/render/WeaponModels';
import { randomAppearance, type Appearance } from '@/data/appearance';
import { angleLerp, clamp } from '@/core/math';
import { Pursuer } from '@/world/nav';

/** Owner id for police cars (keeps the traffic system from tidying them away). */
export const POLICE_OWNER = 1_000_000_000;

/** Units on the road for each star level. */
export const UNITS = [0, 2, 3, 5, 7, 10];

/** Units come on from this far away (out of sight): it takes them a while, but they keep coming. */
export const SPAWN_RANGE = [170, 260] as const;

/** How each wanted level drives. */
export const TACTICS = [
  { boost: 1, reckless: false, lead: 0, ram: false, block: 0, assist: 0, siren: 0, sight: 0 },
  { boost: 1, reckless: false, lead: 0, ram: false, block: 0, assist: 0, siren: 1, sight: 60 },
  { boost: 1.3, reckless: true, lead: 0.5, ram: false, block: 0, assist: 0, siren: 2, sight: 70 },
  { boost: 1.55, reckless: true, lead: 0.8, ram: true, block: 1, assist: 0.4, siren: 2, sight: 80 },
  { boost: 1.75, reckless: true, lead: 1.1, ram: true, block: 2, assist: 0.7, siren: 2, sight: 90 },
  { boost: 2, reckless: true, lead: 1.4, ram: true, block: 3, assist: 1, siren: 2, sight: 100 },
];

interface Unit {
  /** Seconds until the driver can shoot from the window again. */
  fireCd?: number;
  car: Vehicle;
  driver: Driver;
  officers: Actor[];
  mode: 'route' | 'pursue' | 'block' | 'stop' | 'leave';
  repath: number;
  /** Lateral offset of this unit's target (surrounding). */
  flank: number;
  stuck: number;
  reverse: number;
  /** Roadblock lifetime. */
  life: number;
  /** Where this unit is searching once the trail goes cold. */
  search: { x: number; z: number } | null;
}

export interface PoliceHost {
  readonly pos: THREE.Vector3;
  /** The player's car while driving (null on foot). */
  car(): Vehicle | null;
  /** Indoors or otherwise out of sight. */
  hidden(): boolean;
  /** An officer caught the player. */
  bust(): void;
  /** NPC gunfire at the player. */
  fire(from: THREE.Vector3, yaw: number, weapon: string): void;
  /** The shut front door of the home the player is hiding in, if any: officers force it. */
  homeDoor?(): { x: number; z: number; breach(): void } | null;
  /** Flying: nobody can grab you, but everyone can see you. */
  airborne?(): boolean;
}

const COP_LOOK = (rand: () => number): Appearance => ({
  ...randomAppearance(rand),
  top: 5,
  topColor: 8,
  bottom: 5,
  bottomColor: 1,
  shoes: 1,
  shoesColor: 1,
  hat: rand() < 0.6 ? 1 : 0,
  glasses: rand() < 0.4 ? 1 : 0,
  chain: false,
});

/**
 * The Solmera Bay police. Units are spawned out of sight according to the
 * wanted level and come after the player: lawfully at one star, faster and
 * running lights at two, ramming and setting roadblocks at three and four,
 * and with five stars every trick (perfect drifts, cutting in front,
 * surrounding). Officers bail out when the player stops or runs on foot, and a
 * touch is an arrest.
 */
export class Police {
  readonly units: Unit[] = [];
  private spawnT = 0;
  private sightT = 0;
  private blockT = 12;
  private rand = Math.random;
  private stoppedT = 0;
  private busted = false;
  /** Officers on foot find their way round walls and in through doors. */
  private nav = new WeakMap<Actor, Pursuer>();

  constructor(
    private app: App,
    private wanted: Wanted,
    private host: PoliceHost,
  ) {
    wanted.copSees = (x, z) => this.anyCopSees(x, z, 45);
  }

  get stars(): number {
    return this.wanted.stars;
  }

  update(dt: number): void {
    const stars = this.wanted.stars;
    const t = TACTICS[stars];
    const p = this.host.pos;
    const pc = this.host.car();
    // Tidy up: gone, stolen, wrecked or far behind.
    for (let i = this.units.length - 1; i >= 0; i--) {
      const u = this.units[i];
      const far = Math.hypot(u.car.body.x - p.x, u.car.body.z - p.z);
      if (!u.car.view || u.car.playerOwned || far > (u.mode === 'leave' ? 170 : 320) || (u.mode === 'route' && far > 120 && (u.driver.state === 'lost' || u.driver.remaining > far * 2.6 + 140)) || (u.car.condition !== 'ok' && far > 120)) this.drop(i);
    }
    if (!stars) {
      for (const u of this.units) this.leave(u);
      this.stoppedT = 0;
    } else {
      // Bring in units.
      this.spawnT -= dt;
      const active = this.units.filter((u) => u.mode !== 'leave' && u.mode !== 'block').length;
      if (this.spawnT <= 0 && active < UNITS[stars]) {
        this.spawnT = stars >= 4 ? 1.2 : 3;
        this.spawnUnit();
      }
      // Roadblocks ahead of a fleeing driver.
      this.blockT -= dt;
      if (t.block && pc && pc.speed > 12 && this.blockT <= 0) {
        this.blockT = 30 / t.block;
        this.roadblock(pc);
      }
    }
    // Who can see the player.
    this.sightT -= dt;
    if (stars && this.sightT <= 0) {
      this.sightT = 0.25;
      if (this.canSeePlayer()) this.wanted.spotted(p.x, p.z, pc);
    }
    // Stopped driver with a unit close by: they're out of the car.
    const close = this.units.some((u) => u.mode !== 'leave' && Math.hypot(u.car.body.x - p.x, u.car.body.z - p.z) < 16);
    this.stoppedT = stars && (!pc || pc.speed < 1.5) && close ? this.stoppedT + dt : 0;
    for (const u of this.units) this.drive(u, dt, stars);
  }

  // ------------------------------------------------------------- spawning

  private spec() {
    return VEHICLE_BY_ID[this.rand() < 0.65 ? 'marshal' : 'sentinel'] ?? VEHICLE_BY_ID.marshal;
  }

  /** A car on a lane in the ring around the player, preferably out of view. */
  private spawnUnit(): void {
    const sys = this.app.world.vehicles;
    const net = this.app.world.roads;
    const p = this.host.pos;
    const pc = this.host.car();
    for (let k = 0; k < 10; k++) {
      // At five stars they also come from ahead.
      const a = this.rand() * Math.PI * 2;
      const d = SPAWN_RANGE[0] + this.rand() * (SPAWN_RANGE[1] - SPAWN_RANGE[0]);
      const x = p.x + Math.cos(a) * d;
      const z = p.z + Math.sin(a) * d;
      const near = net.nearestLane(x, z, 30);
      if (!near || near.lane.len < 16) continue;
      const s = clamp(near.s, 4, near.lane.len - 4);
      const q = pointAt(near.lane, s);
      if (sys.near(q.x, q.z, 7).length) continue;
      // Facing the wrong way down a one-way road means a detour: try elsewhere.
      const r = net.routeDrive(q.x, q.z, p.x, p.z, q.tx, q.tz);
      if (!r || r.steps.reduce((a, st) => a + st.s1 - st.s0, 0) > d * 1.9 + 60) continue;
      const spec = this.spec();
      const v = sys.spawnOnLane(near.lane, s, spec);
      this.equipCar(v);
      const drv = new Driver(net, this.rand);
      sys.drivers.set(v, drv);
      const u: Unit = { car: v, driver: drv, officers: [], mode: 'route', repath: 0, flank: (this.units.length % 3) - 1, stuck: 0, reverse: 0, life: 0, search: null };
      this.units.push(u);
      this.route(u, pc);
      return;
    }
  }

  private equipCar(v: Vehicle): void {
    v.owner = POLICE_OWNER;
    v.engineOn = true;
    v.siren = TACTICS[this.wanted.stars].siren;
    v.headMode = 'on';
  }

  /** Two cars across the road ahead of where the player is going, officers behind them. */
  private roadblock(pc: Vehicle): void {
    const net = this.app.world.roads;
    const sys = this.app.world.vehicles;
    const b = pc.body;
    const ahead = 90 + pc.speed * 2.5;
    const x = b.x + (b.vx / Math.max(1, pc.speed)) * ahead;
    const z = b.z + (b.vz / Math.max(1, pc.speed)) * ahead;
    const near = net.nearestLane(x, z, 35);
    if (!near) return;
    const q = pointAt(near.lane, clamp(near.s, 2, near.lane.len - 2));
    const yaw = Math.atan2(q.tx, q.tz);
    if (sys.near(q.x, q.z, 8).length) return;
    const across = yaw + Math.PI / 2;
    for (const side of [-1, 1]) {
      const cx = q.x + Math.cos(yaw) * side * 2.6;
      const cz = q.z - Math.sin(yaw) * side * 2.6;
      const spec = this.spec();
      const v = new Vehicle(spec, pickPaint(spec, this.rand), cx, cz, across + (side > 0 ? 0.25 : -0.25), 0.8);
      v.occupant = null;
      sys.add(v);
      this.equipCar(v);
      v.siren = 1;
      const u: Unit = { car: v, driver: new Driver(net, this.rand), officers: [], mode: 'block', repath: 0, flank: side, stuck: 0, reverse: 0, life: 45, search: null };
      // An officer behind each car, gun drawn.
      const ox = cx - q.tx * 3.5;
      const oz = cz - q.tz * 3.5;
      u.officers.push(this.officer(ox, oz, u, Math.atan2(q.tx * -1, q.tz * -1) + Math.PI));
      this.units.push(u);
    }
    this.app.audio.play('radio', { volume: 0.4 });
  }

  private officer(x: number, z: number, u: Unit, face: number): Actor {
    const pop = this.app.world.population;
    const look = COP_LOOK(this.rand);
    const a = pop.spawnPerson(x, z, 'cop', look);
    a.heading = face;
    a.weapon = this.wanted.stars >= 3 && this.rand() < 0.35 ? 'shotgun' : 'pistol';
    a.model.hold(weaponMesh(a.weapon));
    a.maxHp = a.hp = 120;
    a.brave = 1;
    a.atkCd = 1 + this.rand();
    a.ctl = (act, dt) => this.officerStep(act, u, dt);
    return a;
  }

  private drop(i: number): void {
    const u = this.units[i];
    const sys = this.app.world.vehicles;
    sys.drivers.delete(u.car);
    for (const o of u.officers) this.release(o);
    if (!u.car.playerOwned) {
      if (Math.hypot(u.car.body.x - this.host.pos.x, u.car.body.z - this.host.pos.z) > 90) sys.remove(u.car);
      else {
        // Too close to vanish: it becomes an ordinary parked car.
        u.car.owner = -1;
        u.car.siren = 0;
      }
    }
    this.units.splice(i, 1);
  }

  /** An officer goes back to being a passer-by. */
  private release(o: Actor): void {
    o.ctl = null;
    o.model.pose = 'none';
    if (o.mood !== 'dead') {
      o.mood = 'calm';
      o.path = [];
      o.then = 'vanish';
    }
  }

  private leave(u: Unit): void {
    if (u.mode === 'leave') return;
    u.mode = 'leave';
    u.car.siren = 0;
    // Officers on foot walk back and drive off.
    for (const o of u.officers) this.release(o);
    u.officers = [];
    if (u.car.condition === 'ok') {
      u.car.occupant = 'ai';
      u.driver.boost = 1;
      u.driver.reckless = false;
      u.driver.dest = null;
      u.driver.joinNearest(u.car);
      this.app.world.vehicles.drivers.set(u.car, u.driver);
    }
  }

  // ------------------------------------------------------------------ sight

  private anyCopSees(x: number, z: number, r: number, sky = false): boolean {
    const pop = this.app.world.population;
    // Something in the sky isn't hidden by the buildings in between.
    const see = sky ? () => true : (ax: number, az: number, bx: number, bz: number) => pop.canSee(ax, az, bx, bz);
    for (const u of this.units) {
      if (u.mode === 'leave') continue;
      const b = u.car.body;
      if (u.car.occupant === 'ai' && Math.hypot(b.x - x, b.z - z) < r && see(b.x, b.z, x, z)) return true;
      for (const o of u.officers) if (o.mood !== 'dead' && Math.hypot(o.pos.x - x, o.pos.z - z) < r && see(o.pos.x, o.pos.z, x, z)) return true;
    }
    // Officers on foot anywhere (beat cops).
    for (const a of pop.people()) if (a.role === 'cop' && Math.hypot(a.pos.x - x, a.pos.z - z) < r && see(a.pos.x, a.pos.z, x, z)) return true;
    return false;
  }

  /**
   * Seen from far off in the car they know; once you're in a car they didn't
   * see you take (or on foot), they need to be close — closer still if you
   * drive calmly.
   */
  private canSeePlayer(): boolean {
    const p = this.host.pos;
    const pc = this.host.car();
    const t = TACTICS[this.wanted.stars];
    let range = t.sight;
    const known = pc ? this.wanted.knownCar === pc : this.wanted.knownCar === null;
    if (!known) range = pc && pc.speed > 16 ? 40 : 24;
    if (this.host.hidden()) range = 5;
    // An aircraft overhead is hard to miss.
    if (this.host.airborne?.()) return this.anyCopSees(p.x, p.z, Math.max(range, 150), true);
    return this.anyCopSees(p.x, p.z, range);
  }

  // ---------------------------------------------------------------- driving

  /** Long range: follow the roads to the player (or where they were last seen). */
  private route(u: Unit, pc: Vehicle | null): void {
    const t = TACTICS[this.wanted.stars];
    const fresh = this.wanted.seen || this.wanted.unseen < 3;
    if (fresh) u.search = null;
    const tgt = fresh ? this.host.pos : (u.search ?? this.wanted.lkp);
    const lead = pc && t.lead ? t.lead * 2 : 0;
    const tx = tgt.x + (pc ? pc.body.vx * lead : 0);
    const tz = tgt.z + (pc ? pc.body.vz * lead : 0);
    u.driver.boost = t.boost;
    u.driver.reckless = t.reckless;
    u.driver.goTo(u.car, { x: tx, z: tz });
    this.app.world.vehicles.drivers.set(u.car, u.driver);
    u.mode = 'route';
    u.repath = 2.5;
  }

  private drive(u: Unit, dt: number, stars: number): void {
    const v = u.car;
    if (u.mode === 'leave') return;
    const t = TACTICS[stars];
    v.siren = u.mode === 'block' ? 1 : t.siren;
    v.assist = t.assist;
    const p = this.host.pos;
    const pc = this.host.car();
    const b = v.body;
    const d = Math.hypot(p.x - b.x, p.z - b.z);
    // Officers.
    const wantOut = v.condition !== 'ok' || (d < 22 && (!pc || this.stoppedT > 1.2)) || (u.mode === 'block' && d < 40);
    if (wantOut && u.officers.length === 0 && (v.speed < 2 || v.condition !== 'ok')) this.bailOut(u);
    if (u.mode === 'block') {
      u.life -= dt;
      v.controls = { throttle: 0, brake: 1, steer: 0, handbrake: true };
      if (u.life <= 0 && d > 60) {
        u.mode = 'route';
        u.officers.forEach((o) => this.release(o));
        u.officers = [];
        v.occupant = 'ai';
      }
      return;
    }
    if (v.condition !== 'ok') return;
    if (u.officers.length) {
      // Parked while the officers are out; back in when the player drives off.
      v.occupant = 'ai';
      this.app.world.vehicles.drivers.delete(v);
      v.controls = { throttle: 0, brake: 1, steer: 0, handbrake: true };
      const back = pc && pc.speed > 5 && d > 26;
      if (back && u.officers.every((o) => o.mood === 'dead' || Math.hypot(o.pos.x - b.x, o.pos.z - b.z) < 3 || Math.hypot(o.pos.x - p.x, o.pos.z - p.z) > 40)) {
        for (const o of u.officers) if (o.mood !== 'dead') this.app.world.population.remove(o);
        u.officers = [];
        this.route(u, pc);
      } else if (back) for (const o of u.officers) if (o.mood !== 'dead') this.goBack(o, u);
      return;
    }
    // Close and allowed to get aggressive: drive straight at them.
    const close = stars >= 2 && d < (stars >= 4 ? 70 : 50) && this.wanted.recentlySeen;
    if (close) {
      if (u.mode !== 'pursue') {
        u.mode = 'pursue';
        this.app.world.vehicles.drivers.delete(v);
        v.occupant = 'ai';
      }
      this.pursue(u, dt, stars);
      return;
    }
    if (u.mode === 'pursue' || u.mode === 'stop') this.route(u, pc);
    // Trail gone cold: comb the streets around where they last saw you, wider as time goes on.
    if (!this.wanted.recentlySeen && this.wanted.unseen > 3) {
      const at = u.search ?? this.wanted.lkp;
      if (u.driver.state === 'arrived' || u.driver.state === 'lost' || Math.hypot(at.x - b.x, at.z - b.z) < 18) {
        const r = 25 + Math.min(140, this.wanted.unseen * 3);
        const a = this.rand() * Math.PI * 2;
        const near = this.app.world.roads.nearestLane(this.wanted.lkp.x + Math.cos(a) * r, this.wanted.lkp.z + Math.sin(a) * r, 40);
        if (near) {
          const q = pointAt(near.lane, clamp(near.s, 2, near.lane.len - 2));
          u.search = { x: q.x, z: q.z };
          u.repath = 0;
        }
      }
    }
    u.repath -= dt;
    if (u.repath <= 0) this.route(u, pc);
    // At one star, close by: just tail them at a distance.
    if (stars === 1 && d < 25 && u.driver.state !== 'drive') {
      v.controls.throttle = 0;
      v.controls.brake = 0.6;
    }
  }

  /** Officers shoot out of the window at a fleeing car once things are serious. */
  private windowFire(u: Unit, dt: number, stars: number): void {
    const v = u.car;
    u.fireCd = (u.fireCd ?? 1 + this.rand()) - dt;
    const pc = this.host.car();
    if (stars < 3 || !pc || u.fireCd > 0 || v.driverDead || v.occupant !== 'ai' || v.condition !== 'ok') return;
    const b = v.body;
    const pb = pc.body;
    const d = Math.hypot(pb.x - b.x, pb.z - b.z);
    if (d > 30 || d < 4 || !this.app.world.population.canSee(b.x, b.z, pb.x, pb.z)) return;
    u.fireCd = 0.5 + this.rand() * 0.9 + (stars >= 5 ? 0 : 0.6);
    const yaw = Math.atan2(pb.x - b.x, pb.z - b.z);
    const from = new THREE.Vector3(b.x + Math.cos(b.yaw) * b.hw * 0.8, b.y + 1.2, b.z - Math.sin(b.yaw) * b.hw * 0.8);
    this.host.fire(from, yaw, 'pistol');
  }

  /** Direct chase: aims for an intercept point beside or ahead of the player. */
  private pursue(u: Unit, dt: number, stars: number): void {
    const v = u.car;
    const b = v.body;
    this.windowFire(u, dt, stars);
    const t = TACTICS[stars];
    const p = this.host.pos;
    const pc = this.host.car();
    const pvx = pc ? pc.body.vx : 0;
    const pvz = pc ? pc.body.vz : 0;
    const psp = Math.hypot(pvx, pvz);
    // Intercept: lead the target; flankers aim to the sides to box them in.
    let tx = p.x + pvx * t.lead;
    let tz = p.z + pvz * t.lead;
    if (psp > 3 && stars >= 4) {
      const ux = pvx / psp;
      const uz = pvz / psp;
      tx += -uz * u.flank * 4 + ux * (u.flank === 0 ? 8 : 0);
      tz += ux * u.flank * 4 + uz * (u.flank === 0 ? 8 : 0);
    }
    const c = Math.cos(b.yaw);
    const s = Math.sin(b.yaw);
    const dx = tx - b.x;
    const dz = tz - b.z;
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    const dist = Math.hypot(dx, dz);
    let ang = Math.atan2(lx, lz);
    // Avoid other cars ahead.
    for (const o of this.app.world.vehicles.near(b.x, b.z, 16)) {
      if (o === v || o === pc) continue;
      const ox = (o.body.x - b.x) * c - (o.body.z - b.z) * s;
      const oz = (o.body.x - b.x) * s + (o.body.z - b.z) * c;
      if (oz > 1 && oz < 6 + v.speed * 0.5 && Math.abs(ox) < 2.6) ang += (ox >= 0 ? -1 : 1) * (stars >= 5 ? 0.7 : 0.45);
    }
    // Avoid walls.
    const probe = (a: number, r: number) => {
      const wx = b.x + Math.sin(b.yaw + a) * r;
      const wz = b.z + Math.cos(b.yaw + a) * r;
      return !!this.app.cityQuery.buildingAt(wx, wz, 0.4);
    };
    const look = 5 + v.speed * 0.45;
    if (probe(clamp(ang, -0.6, 0.6), look)) ang += probe(0.5, look) ? -0.8 : 0.8;
    const steerMax = v.spec.perf.steer;
    const ctl = v.controls;
    ctl.steer = clamp((ang * 1.6) / steerMax, -1, 1);
    // Speed: catch up, then match; ram at higher levels.
    const want = t.ram && dist < 12 ? psp + 6 : dist > 30 ? 99 : psp + clamp(dist * 0.5, 0, 10);
    const sp = v.forward;
    const behind = lz < -2 && dist < 10;
    if (behind) {
      // Target behind: back up and swing round.
      b.gear = -1;
      ctl.throttle = 0.7;
      ctl.brake = 0;
      ctl.steer = -Math.sign(lx || 1);
    } else {
      b.gear = 1;
      if (sp < want) {
        ctl.throttle = clamp((want - sp) / 6, 0.25, 1) * (Math.abs(ang) > 1 ? 0.6 : 1);
        ctl.brake = 0;
      } else {
        ctl.throttle = 0;
        ctl.brake = clamp((sp - want) / 8, 0, 1);
      }
    }
    // Drift through sharp turns at speed (they're good at it at five stars).
    ctl.handbrake = stars >= 4 && Math.abs(ang) > 0.9 && sp > 13;
    // Stopped next to a stopped player: park it.
    if (dist < 9 && psp < 1.5) {
      ctl.throttle = 0;
      ctl.brake = 1;
    }
    // Unstick.
    if (u.reverse > 0) {
      u.reverse -= dt;
      b.gear = -1;
      ctl.throttle = 0.7;
      ctl.brake = 0;
      ctl.steer = -ctl.steer;
    } else if (ctl.throttle > 0.3 && Math.abs(sp) < 0.6) {
      u.stuck += dt;
      if (u.stuck > 1.6) {
        u.stuck = 0;
        u.reverse = 1.1;
      }
    } else u.stuck = Math.max(0, u.stuck - dt);
  }

  private bailOut(u: Unit): void {
    const v = u.car;
    const b = v.body;
    const n = this.wanted.stars >= 3 ? 2 : 1;
    for (let i = 0; i < n && i < Math.max(1, v.spec.doors.length); i++) {
      const side = i === 0 ? 1 : -1;
      const x = b.x + Math.cos(b.yaw) * side * (b.hw + 0.7);
      const z = b.z - Math.sin(b.yaw) * side * (b.hw + 0.7);
      v.view?.openDoor(i, true);
      u.officers.push(this.officer(x, z, u, b.yaw));
    }
    this.app.audio.play('doorOpen', { volume: 0.5 });
    setTimeout(() => v.view && v.spec.doors.forEach((_, i) => v.view?.openDoor(i, false)), 1400);
    v.controls = { throttle: 0, brake: 1, steer: 0, handbrake: true };
    this.app.world.vehicles.drivers.delete(v);
  }

  private goBack(o: Actor, u: Unit): void {
    o.model.pose = 'none';
    void u;
  }

  // ----------------------------------------------------------------- officers

  /** On foot: run the player down (long stamina), shoot back at higher levels, a touch is an arrest. */
  private officerStep(a: Actor, u: Unit, dt: number): void {
    const pop = this.app.world.population;
    const p = this.host.pos;
    const pc = this.host.car();
    const stars = this.wanted.stars;
    if (!stars || this.busted) {
      a.speed = Math.max(0, a.speed - dt * 6);
      a.model.pose = 'none';
      return;
    }
    a.atkCd -= dt;
    // Back to the car when the player drives off.
    const b = u.car.body;
    const drivingOff = pc && pc.speed > 5 && Math.hypot(p.x - a.pos.x, p.z - a.pos.z) > 20;
    let tx = p.x;
    let tz = p.z;
    if (drivingOff && u.mode !== 'block') {
      tx = b.x + Math.cos(b.yaw) * (b.hw + 0.6);
      tz = b.z - Math.sin(b.yaw) * (b.hw + 0.6);
    } else if (pc) {
      // Go for the driver's door.
      const cb = pc.body;
      tx = cb.x + Math.cos(cb.yaw) * (cb.hw + 0.5);
      tz = cb.z - Math.sin(cb.yaw) * (cb.hw + 0.5);
    }
    const dx = tx - a.pos.x;
    const dz = tz - a.pos.z;
    const d = Math.hypot(dx, dz);
    const sees = pop.canSee(a.pos.x, a.pos.z, p.x, p.z);
    const pd = Math.hypot(p.x - a.pos.x, p.z - a.pos.z);
    // Shoot when it's serious and the player is armed or far, or they're blocking.
    const shoots = stars >= 3 && sees && pd < 30 && pd > 3 && (u.mode === 'block' || pd > 9 || stars >= 4);
    if (shoots && a.weapon) {
      const w = WEAPONS[a.weapon];
      a.model.pose = w.twoHanded ? 'aim2' : 'aim';
      a.heading = angleLerp(a.heading, Math.atan2(p.x - a.pos.x, p.z - a.pos.z), Math.min(1, dt * 10));
      if (a.atkCd <= 0) {
        a.atkCd = w.rate * 3 + 0.6 + this.rand() * 0.8;
        const from = new THREE.Vector3(a.pos.x + Math.sin(a.heading) * 0.8, a.pos.y + 1.35, a.pos.z + Math.cos(a.heading) * 0.8);
        a.model.play('shoot');
        this.host.fire(from, a.heading, a.weapon);
      }
      // Hold position behind a roadblock; otherwise keep closing in.
      if (u.mode === 'block') {
        a.speed = 0;
        return;
      }
    } else a.model.pose = 'none';
    if (d > 0.9) {
      a.speed = Math.min(drivingOff ? 4.5 : 6.3, a.speed + dt * 7);
      // Round walls and in through doorways, not into them.
      let goal = { x: tx, z: tz };
      const door = !drivingOff ? this.host.homeDoor?.() : null;
      if (door) {
        const dd = Math.hypot(door.x - a.pos.x, door.z - a.pos.z);
        if (dd < 1.3) door.breach();
        else goal = door;
      }
      let pur = this.nav.get(a);
      if (!pur) this.nav.set(a, (pur = new Pursuer()));
      const way = pur.steer(this.app.cityQuery, a.pos, goal, dt);
      const wx = way.x - a.pos.x;
      const wz = way.z - a.pos.z;
      const wd = Math.hypot(wx, wz) || 1;
      pop.move(a, wx / wd, wz / wd, Math.min(Math.max(0, d - 0.5), wd, a.speed * dt));
    } else {
      a.speed = Math.max(0, a.speed - dt * 8);
      if (drivingOff && u.mode !== 'block') {
        // Back at the car.
        return;
      }
    }
    // Arrest: a hand on the player (or on a stopped car's door).
    const reach = pc ? 1.2 : 1.05;
    if (!this.busted && d < reach && (!pc || pc.speed < 2) && !this.host.airborne?.()) {
      this.busted = true;
      a.model.play('grab');
      this.host.bust();
    }
  }

  /** Every unit gone (new game, after an arrest). */
  reset(): void {
    while (this.units.length) this.drop(this.units.length - 1);
    this.busted = false;
    this.stoppedT = 0;
  }

  dispose(): void {
    this.reset();
  }
}


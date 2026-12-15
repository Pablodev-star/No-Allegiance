import * as THREE from 'three';
import type { App } from '@/App';
import type { GameSession } from '@/world/GameSession';
import type { Interactable, Sandbox } from '@/world/Sandbox';
import type { PlaceRef, StepDef } from '@/data/missions';
import { SPEAKERS } from '@/data/dialogues';
import { WEAPONS } from '@/data/weapons';
import { ITEMS } from '@/data/items';
import { randomAppearance, type Appearance } from '@/data/appearance';
import { angleLerp, formatMoney } from '@/core/math';
import { VEHICLE_BY_ID, vehicleName } from '@/world/vehicles/catalog';
import { Vehicle } from '@/world/vehicles/Vehicle';
import { Driver } from '@/world/vehicles/Driver';
import { pointAt, project, type RoadNet } from '@/world/roads/RoadNet';
import type { Actor } from '@/world/people/Population';
import type { Craft } from '@/world/air/AirSystem';
import { aircraftName } from '@/world/air/aircraft';
import { weaponMesh } from '@/render/WeaponModels';
import { FX_LAYER } from '@/render/PixelRenderer';
import type { Spot } from './places';
import { lapTime } from '@/world/rally/track';
import { clockText, isOpenAt } from '@/world/interiors/shops';
import { PrisonLevel, VaultLevel, type LevelHost, type PocketLevel } from './levels';

export type StepResult = 'done' | { fail: string } | null;

export interface ObjectiveView {
  text: string;
  target?: { x: number; z: number };
  /** Second line: timers, positions, counts. */
  extra?: string;
}

/** What steps can reach. */
export interface MissionCtx {
  readonly app: App;
  readonly s: GameSession;
  readonly sb: Sandbox;
  readonly cars: Map<string, Vehicle>;
  spot(ref: PlaceRef): Spot;
  /** A walkable point at a place. */
  footSpot(ref: PlaceRef): THREE.Vector3;
  npc(id: string): THREE.Object3D | null;
  showNpc(id: string, at: { x: number; z: number }, face?: number): void;
  hideNpc(id: string): void;
  /** Builds and places a story car. */
  spawnCar(spec: string, at: Spot, paint?: [number, number], onRoad?: boolean | 'exact'): Vehicle;
  /** Who a speaker is (for prompts). */
  name(id: string): string;
}

export abstract class Step {
  constructor(
    protected c: MissionCtx,
    readonly def: StepDef,
  ) {}
  /** Runs once when the step begins. */
  start(): void {}
  abstract update(dt: number): StepResult;
  objective(): ObjectiveView {
    return { text: this.def.text ?? '' };
  }
  interactables(): Interactable[] {
    return [];
  }
  dispose(): void {}
  /** Steps that finish at once (spawning, giving, paying). */
  get instant(): boolean {
    return false;
  }
}

const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

// ------------------------------------------------------------------ simple

class GotoStep extends Step {
  private at!: THREE.Vector3;
  private wp: { x: number; z: number } | null = null;
  override start(): void {
    const d = this.def as Extract<StepDef, { kind: 'goto' }>;
    this.at = d.by === 'car' ? new THREE.Vector3(this.c.spot(d.at).x, 0, this.c.spot(d.at).z) : this.c.footSpot(d.at);
    if (dist(this.at, this.c.sb.position) > 70) {
      this.wp = { x: this.at.x, z: this.at.z };
      this.c.s.setWaypoint(this.wp);
    }
  }
  private car(): Vehicle | null {
    const d = this.def as Extract<StepDef, { kind: 'goto' }>;
    return d.tag ? (this.c.cars.get(d.tag) ?? null) : null;
  }
  private inRightCar(): boolean {
    const d = this.def as Extract<StepDef, { kind: 'goto' }>;
    const dr = this.c.sb.drive;
    if (d.by === 'foot') return !dr.inVehicle && !this.c.sb.air.flying;
    if (d.by === 'car') return dr.driving && (!d.tag || dr.car === this.car());
    return true;
  }
  update(): StepResult {
    const d = this.def as Extract<StepDef, { kind: 'goto' }>;
    const p = this.c.sb.position;
    if (!this.inRightCar()) return null;
    const car = this.c.sb.drive.car;
    if (d.by === 'car' && car && car.speed > 7) return null;
    return dist(p, this.at) < (d.r ?? 4) ? 'done' : null;
  }
  override objective(): ObjectiveView {
    const d = this.def as Extract<StepDef, { kind: 'goto' }>;
    const car = this.car();
    if (d.by === 'car' && car && this.c.sb.drive.car !== car) return { text: `Get back in the ${vehicleName(car.spec)}`, target: { x: car.body.x, z: car.body.z } };
    if (d.by === 'car' && !d.tag && !this.c.sb.drive.driving) return { text: `${d.text ?? 'Drive there'} (you need a vehicle)`, target: this.at };
    if (d.by === 'foot' && this.c.sb.drive.inVehicle) return { text: `${d.text ?? 'Go there'} on foot`, target: this.at };
    return { text: d.text ?? '', target: this.at };
  }
  override dispose(): void {
    const wp = this.c.s.data.waypoint;
    if (this.wp && wp && wp.x === this.wp.x && wp.z === this.wp.z) this.c.s.setWaypoint(null);
  }
}

class TalkStep extends Step {
  private done = false;
  private it: Interactable;
  constructor(c: MissionCtx, def: StepDef) {
    super(c, def);
    const d = def as Extract<StepDef, { kind: 'talk' }>;
    this.it = {
      id: `talk:${d.npc}`,
      position: new THREE.Vector3(),
      radius: 2.8,
      verb: 'Talk',
      label: c.name(d.npc),
      enabled: () => !this.done,
      onInteract: () =>
        this.c.sb.openDialogue(d.dialogue, () => {
          this.done = true;
        }),
    };
  }
  override start(): void {
    const d = this.def as Extract<StepDef, { kind: 'talk' }>;
    if (!this.c.npc(d.npc)) {
      const p = this.c.sb.position;
      const at = this.c.sb.freeSpot(p.x + 2, p.z + 2);
      this.c.showNpc(d.npc, at);
    }
  }
  update(): StepResult {
    const d = this.def as Extract<StepDef, { kind: 'talk' }>;
    const n = this.c.npc(d.npc);
    if (n) this.it.position.set(n.position.x, 0, n.position.z);
    return this.done ? 'done' : null;
  }
  override objective(): ObjectiveView {
    return { text: this.def.text ?? 'Talk', target: { x: this.it.position.x, z: this.it.position.z } };
  }
  override interactables(): Interactable[] {
    return this.c.sb.drive.inVehicle ? [] : [this.it];
  }
}

class CallStep extends Step {
  private open = false;
  private done = false;
  private wait = 0.6;
  update(dt: number): StepResult {
    if (this.done) return 'done';
    if (this.open) return null;
    const sb = this.c.sb;
    const car = sb.drive.car;
    // Calls wait for a calm moment (no screen up, not mid-crash).
    if (sb.dialogueOpen || this.c.app.screens.top?.pausesGame === true || (car && sb.drive.driving && car.speed > 25)) return null;
    this.wait -= dt;
    if (this.wait > 0) return null;
    this.open = true;
    const d = this.def as Extract<StepDef, { kind: 'call' }>;
    this.c.app.audio.play('notify');
    sb.openDialogue(d.dialogue, () => (this.done = true));
    return null;
  }
  override objective(): ObjectiveView {
    return { text: this.def.text ?? 'Incoming call…' };
  }
}

class WaitStep extends Step {
  private t = 0;
  update(dt: number): StepResult {
    this.t += dt;
    return this.t >= (this.def as Extract<StepDef, { kind: 'wait' }>).secs ? 'done' : null;
  }
}

class CarStep extends Step {
  override get instant(): boolean {
    return true;
  }
  override start(): void {
    const d = this.def as Extract<StepDef, { kind: 'car' }>;
    const old = this.c.cars.get(d.tag);
    if (old && old.view && old.alive && old !== this.c.sb.drive.car) this.c.app.world.vehicles.remove(old);
    const v = this.c.spawnCar(d.car, this.c.spot(d.at), d.paint);
    if (d.yaw !== undefined) v.body.yaw = d.yaw;
    if (d.mine || d.title) {
      v.playerOwned = true;
      v.uid ||= Math.random().toString(36).slice(2, 10);
    }
    // A car that is officially yours: it stays wherever you leave it.
    if (d.title) v.titled = true;
    this.c.cars.set(d.tag, v);
  }
  update(): StepResult {
    return 'done';
  }
}

class EnterStep extends Step {
  update(): StepResult {
    const d = this.def as Extract<StepDef, { kind: 'enter' }>;
    const v = this.c.cars.get(d.tag);
    const dr = this.c.sb.drive;
    return v && dr.car === v && dr.driving ? 'done' : null;
  }
  override objective(): ObjectiveView {
    const d = this.def as Extract<StepDef, { kind: 'enter' }>;
    const v = this.c.cars.get(d.tag);
    return { text: this.def.text ?? 'Get in', target: v ? { x: v.body.x, z: v.body.z } : undefined };
  }
}

class PayStep extends Step {
  private ok = false;
  override get instant(): boolean {
    return true;
  }
  override start(): void {
    const n = (this.def as Extract<StepDef, { kind: 'pay' }>).amount;
    if (this.c.s.data.money < n) return;
    this.c.s.addMoney(-n);
    this.ok = true;
    this.c.app.notify.toast({ kind: 'money', title: `-${formatMoney(n)}`, icon: 'money', silent: true });
  }
  update(): StepResult {
    const n = (this.def as Extract<StepDef, { kind: 'pay' }>).amount;
    return this.ok ? 'done' : { fail: `You need ${formatMoney(n)} for this.` };
  }
}

class GiveStep extends Step {
  override get instant(): boolean {
    return true;
  }
  override start(): void {
    const d = this.def as Extract<StepDef, { kind: 'give' }>;
    const s = this.c.s;
    const app = this.c.app;
    if (d.money) {
      s.addMoney(d.money);
      app.notify.toast({ kind: 'money', title: `+${formatMoney(d.money)}`, icon: 'money', silent: true });
    }
    if (d.item && s.addItem(d.item)) app.notify.toast({ kind: 'item', title: ITEMS[d.item]?.name ?? d.item, body: 'Added to inventory', icon: ITEMS[d.item]?.icon });
    if (d.weapon) {
      const w = WEAPONS[d.weapon];
      if (w) {
        if (!s.hasItem(w.item)) {
          s.addItem(w.item);
          if (w.clip) s.data.clips[w.id] = w.clip;
        }
        if (w.ammo && d.ammo) s.addItem(w.ammo, d.ammo);
        app.notify.toast({ kind: 'item', title: w.name, body: 'Hold the weapon wheel key to draw it', icon: 'gun' });
      }
    }
  }
  update(): StepResult {
    return 'done';
  }
}

class StarsStep extends Step {
  override get instant(): boolean {
    return true;
  }
  override start(): void {
    const p = this.c.sb.position;
    this.c.sb.wanted.force((this.def as Extract<StepDef, { kind: 'stars' }>).n, p.x, p.z);
  }
  update(): StepResult {
    return 'done';
  }
}

class NpcStep extends Step {
  override get instant(): boolean {
    return true;
  }
  override start(): void {
    const d = this.def as Extract<StepDef, { kind: 'npc' }>;
    if (!d.show) this.c.hideNpc(d.npc);
  }
  update(): StepResult {
    return 'done';
  }
}

class LoseStep extends Step {
  private t = 0;
  override start(): void {
    const d = this.def as Extract<StepDef, { kind: 'lose' }>;
    const w = this.c.sb.wanted;
    const p = this.c.sb.position;
    if (d.min && w.stars < d.min) w.force(d.min, p.x, p.z);
  }
  update(dt: number): StepResult {
    this.t += dt;
    const w = this.c.sb.wanted;
    return this.t > 0.5 && w.stars === 0 && !w.callPending ? 'done' : null;
  }
  override objective(): ObjectiveView {
    const w = this.c.sb.wanted;
    return { text: this.def.text ?? 'Lose the police', extra: w.stars ? `${'★'.repeat(w.stars)} · get out of sight and lie low` : w.callIn !== null ? 'Someone is calling the police…' : w.callPending ? 'Get away before anyone calls the police' : undefined };
  }
}

// ------------------------------------------------------------------ crime

class RobStep extends Step {
  private done = false;
  private off: (() => void) | null = null;
  private at: { x: number; z: number } | undefined;
  private why = '';
  private scan = 0;
  override start(): void {
    const d = this.def as Extract<StepDef, { kind: 'rob' }>;
    this.pick();
    this.off = this.c.app.bus.on('crime:robbed', (e) => {
      const ev = e as { cat: string; got: number };
      if (ev.cat === d.cat && ev.got > 0) this.done = true;
    });
  }
  /**
   * Points at the nearest store of the kind that is open now and has cash in
   * the till. A closed store's door is locked and an emptied till pays
   * nothing, so sending the player to either would block the mission.
   */
  private pick(): void {
    const d = this.def as Extract<StepDef, { kind: 'rob' }>;
    const sb = this.c.sb;
    const p = sb.position;
    const minutes = this.c.app.world.minutes;
    let best = Infinity;
    let open = 0;
    let soonest = Infinity;
    this.at = undefined;
    for (const sh of sb.interiors.shops) {
      if (sh.prof.category !== d.cat) continue;
      if (!isOpenAt(sh.prof, minutes)) {
        soonest = Math.min(soonest, sh.prof.open);
        continue;
      }
      open++;
      if (!sb.robbery.canRob(sh)) continue;
      const o = sb.interiors.doorOutside(sh);
      const dd = dist(o, p);
      if (dd < best) {
        best = dd;
        this.at = o;
      }
    }
    this.why = this.at ? '' : open ? 'Every till nearby was emptied recently. Try again tomorrow.' : `The stores are closed. They open at ${clockText(soonest)}.`;
  }
  update(dt: number): StepResult {
    this.scan -= dt;
    if (this.scan <= 0 && !this.c.sb.robbery.active) {
      this.scan = 3;
      this.pick();
    }
    return this.done ? 'done' : null;
  }
  override objective(): ObjectiveView {
    const extra = this.c.sb.robbery.active ? 'Keep the gun on the clerk' : this.why || 'Walk in, draw a gun, hold the interact key at the counter';
    return { text: this.def.text ?? 'Rob the store', target: this.at, extra };
  }
  override dispose(): void {
    this.off?.();
  }
}

class BurgleStep extends Step {
  private done = false;
  private off: (() => void) | null = null;
  private at!: THREE.Vector3;
  override start(): void {
    const d = this.def as Extract<StepDef, { kind: 'burgle' }>;
    this.at = this.c.footSpot(d.near);
    this.off = this.c.app.bus.on('crime:burgled', (e) => {
      const ev = e as { total: number };
      if (ev.total > 0) this.done = true;
    });
  }
  update(): StepResult {
    return this.done ? 'done' : null;
  }
  override objective(): ObjectiveView {
    const j = this.c.sb.burglary.job;
    return { text: this.def.text ?? 'Burgle the house', target: j ? undefined : this.at, extra: j ? 'Grab what you can, then leave by the front door' : 'Pick the front door lock (night is quieter)' };
  }
  override dispose(): void {
    this.off?.();
  }
}

/** Hostile people that come for the player. */
const THUG_LOOK = (rand: () => number): Appearance => ({ ...randomAppearance(rand), top: 3, topColor: 1, bottom: 1, bottomColor: 1, hat: rand() < 0.5 ? 2 : 0, glasses: rand() < 0.4 ? 1 : 0, chain: true });

class FightStep extends Step {
  private thugs: Actor[] = [];
  private at!: THREE.Vector3;
  private killed = 0;
  private counted = new Set<Actor>();
  override start(): void {
    const d = this.def as Extract<StepDef, { kind: 'fight' }>;
    this.at = this.c.footSpot(d.at);
  }
  /** Thugs only exist near the player (the crowd retires anyone far away), so they turn up as you arrive. */
  private spawn(n: number): void {
    const d = this.def as Extract<StepDef, { kind: 'fight' }>;
    const pop = this.c.app.world.population;
    for (let i = 0; i < n; i++) {
      const a0 = (i / Math.max(1, n)) * Math.PI * 2 + Math.random() * 0.4;
      const p = this.c.sb.freeSpot(this.at.x + Math.sin(a0) * 6, this.at.z + Math.cos(a0) * 6);
      const a = pop.spawnPerson(p.x, p.z, 'stroller', THUG_LOOK(Math.random));
      a.weapon = (this.thugs.length + i) % 2 === 0 || !d.weapon ? null : d.weapon;
      if (a.weapon) a.model.hold(weaponMesh(a.weapon));
      a.maxHp = a.hp = 95;
      a.brave = 1;
      a.atkCd = 1 + Math.random() * 1.5;
      a.ctl = (act, dt) => this.think(act, dt);
      this.thugs.push(a);
    }
  }
  private think(a: Actor, dt: number): void {
    const sb = this.c.sb;
    const p = sb.position;
    const pop = this.c.app.world.population;
    a.atkCd -= dt;
    const dx = p.x - a.pos.x;
    const dz = p.z - a.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    if (a.weapon && d < 24 && d > 3 && pop.canSee(a.pos.x, a.pos.z, p.x, p.z)) {
      const w = WEAPONS[a.weapon];
      a.model.pose = w.twoHanded ? 'aim2' : 'aim';
      a.heading = angleLerp(a.heading, Math.atan2(dx, dz), Math.min(1, dt * 8));
      a.speed = 0;
      if (a.atkCd <= 0) {
        a.atkCd = w.rate * 3 + 0.9 + Math.random() * 0.9;
        const from = new THREE.Vector3(a.pos.x + Math.sin(a.heading) * 0.8, a.pos.y + 1.35, a.pos.z + Math.cos(a.heading) * 0.8);
        a.model.play('shoot');
        sb.combat.npcFire(w, from, a.heading);
      }
      return;
    }
    a.model.pose = a.weapon ? 'none' : 'brace';
    if (d > 1.2) {
      a.speed = Math.min(4.6, a.speed + dt * 6);
      a.heading = angleLerp(a.heading, Math.atan2(dx, dz), Math.min(1, dt * 8));
      pop.move(a, dx / d, dz / d, Math.min(d - 1, a.speed * dt));
    } else if (a.atkCd <= 0 && !sb.drive.inVehicle) {
      a.speed = 0;
      a.atkCd = 0.9 + Math.random() * 0.6;
      a.model.play(Math.random() < 0.5 ? 'punch' : 'kick');
      setTimeout(() => {
        if (a.mood !== 'dead' && Math.hypot(sb.position.x - a.pos.x, sb.position.z - a.pos.z) < 1.8) sb.hurt(7, 'fight');
      }, 170);
    }
  }
  private alive(): Actor[] {
    const pop = this.c.app.world.population;
    const all = new Set(pop.all());
    return this.thugs.filter((a) => a.mood !== 'dead' && all.has(a));
  }
  update(): StepResult {
    const d = this.def as Extract<StepDef, { kind: 'fight' }>;
    const pop = this.c.app.world.population;
    const all = new Set(pop.all());
    for (const a of this.thugs) {
      if (a.mood === 'dead' && !this.counted.has(a)) {
        this.counted.add(a);
        this.killed++;
      }
    }
    // Drop anyone the crowd let go of (too far away) without being beaten.
    this.thugs = this.thugs.filter((a) => all.has(a) && a.mood !== 'dead');
    if (this.killed >= d.count) return 'done';
    const need = d.count - this.killed - this.thugs.length;
    if (need > 0 && dist(this.c.sb.position, this.at) < 70) this.spawn(need);
    return null;
  }
  override objective(): ObjectiveView {
    const left = this.alive();
    let x = 0;
    let z = 0;
    for (const a of left) {
      x += a.pos.x / left.length;
      z += a.pos.z / left.length;
    }
    const d = this.def as Extract<StepDef, { kind: 'fight' }>;
    return { text: this.def.text ?? 'Take them out', target: left.length ? { x, z } : { x: this.at.x, z: this.at.z }, extra: `${d.count - this.killed} left` };
  }
  override dispose(): void {
    const pop = this.c.app.world.population;
    for (const a of this.alive()) pop.remove(a);
  }
}

class CollectStep extends Step {
  private done = false;
  private it: Interactable;
  private mesh: THREE.Mesh;
  constructor(c: MissionCtx, def: StepDef) {
    super(c, def);
    const d = def as Extract<StepDef, { kind: 'collect' }>;
    this.mesh = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.4, 0.4), new THREE.MeshBasicMaterial({ color: 0xffd24a }));
    this.it = {
      id: `collect:${d.label}`,
      position: new THREE.Vector3(),
      radius: 1.9,
      verb: 'Search',
      label: d.label,
      hold: d.hold ?? 0.8,
      enabled: () => !this.done,
      onInteract: () => {
        this.done = true;
        this.mesh.visible = false;
        if (d.item) {
          this.c.s.addItem(d.item);
          this.c.app.notify.toast({ kind: 'item', title: ITEMS[d.item]?.name ?? d.label, body: 'Added to inventory', icon: ITEMS[d.item]?.icon });
        }
        this.c.app.audio.play('pickup');
        this.c.app.bus.emit('item:pickup', d.item ?? d.label);
      },
    };
  }
  override start(): void {
    const d = this.def as Extract<StepDef, { kind: 'collect' }>;
    const at = this.c.footSpot(d.at);
    this.it.position.copy(at);
    this.mesh.position.set(at.x, 0.9, at.z);
    this.c.sb.group.add(this.mesh);
  }
  update(dt: number): StepResult {
    this.mesh.rotation.y += dt * 2;
    return this.done ? 'done' : null;
  }
  override objective(): ObjectiveView {
    return { text: this.def.text ?? 'Pick it up', target: { x: this.it.position.x, z: this.it.position.z } };
  }
  override interactables(): Interactable[] {
    return [this.it];
  }
  override dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

// ------------------------------------------------------------------ vehicles

/** Somebody running in a car: ram it until it stops. */
class ChaseStep extends Step {
  private v!: Vehicle;
  private drv!: Driver;
  private far = 0;
  private stuck = 0;
  private stopped = false;
  private replan = 0;
  private goals: { x: number; z: number }[] = [];
  override start(): void {
    const d = this.def as Extract<StepDef, { kind: 'chase' }>;
    this.v = this.c.spawnCar(d.car, this.c.spot(d.at), d.paint, true);
    this.v.occupant = 'ai';
    this.v.engineOn = true;
    this.drv = new Driver(this.c.app.world.roads, Math.random);
    this.drv.reckless = true;
    this.drv.boost = 1.3;
    this.c.app.world.vehicles.drivers.set(this.v, this.drv);
    this.c.cars.set(d.tag, this.v);
    const L = this.c.app.city.landmarks;
    const esc = d.escape;
    this.goals = esc ? [this.c.spot(esc)] : [L.harbor, L.townHall, L.school, L.farm, L.mall, { x: L.runway.x0 + 60, z: L.runway.z + 70 }, L.mansion, L.motel].map((p) => ({ x: p.x, z: p.z }));
    this.next();
  }
  private next(): void {
    const p = this.c.sb.position;
    const b = this.v.body;
    // Somewhere far from the player and not where it is now.
    const pick = this.goals.length === 1 ? this.goals[0] : this.goals.filter((g) => dist(g, b) > 150).sort((a, c) => dist(c, p) - dist(a, p) + (Math.random() - 0.5) * 200)[0] ?? this.goals[0];
    this.drv.goTo(this.v, { x: pick.x, z: pick.z });
  }
  update(dt: number): StepResult {
    const d = this.def as Extract<StepDef, { kind: 'chase' }>;
    const v = this.v;
    const who = this.c.name(d.driver);
    if (!v.alive || !v.view) return { fail: `${who} didn't survive. Nobody is answering questions now.` };
    const p = this.c.sb.position;
    const dd = dist(p, v.body);
    const esc = d.escape;
    if (esc && dist(v.body, this.goals[0]) < 28) return { fail: `${who} got away.` };
    this.far = dd > (d.lose ?? 250) ? this.far + dt : 0;
    if (this.far > 4) return { fail: `${who} got away.` };
    this.replan -= dt;
    if ((this.drv.state === 'arrived' || this.drv.state === 'lost') && this.replan <= 0) {
      this.replan = 1.2;
      this.next();
    }
    // Keep the getaway fast but catchable.
    this.drv.boost = dd > 90 ? 1.05 : 1.32;
    this.stuck = v.speed < 1.5 && dd < 18 ? this.stuck + dt : 0;
    const ram = d.ram ?? 0.55;
    if (v.health <= 100 * (1 - ram) || this.stuck > 3) this.stop();
    return this.stopped ? 'done' : null;
  }
  private stop(): void {
    const d = this.def as Extract<StepDef, { kind: 'chase' }>;
    const v = this.v;
    this.stopped = true;
    this.c.app.world.vehicles.drivers.delete(v);
    v.occupant = null;
    v.controls = { throttle: 0, brake: 1, steer: 0, handbrake: true };
    v.engineOn = false;
    const b = v.body;
    const side = this.c.sb.freeSpot(b.x + Math.cos(b.yaw) * (b.hw + 1), b.z - Math.sin(b.yaw) * (b.hw + 1));
    this.c.showNpc(d.driver, side);
    this.c.app.audio.play('thud');
    this.c.app.notify.toast({ kind: 'mission', title: `${this.c.name(d.driver)} gives up`, icon: 'hand', duration: 2.5 });
  }
  override objective(): ObjectiveView {
    const d = this.def as Extract<StepDef, { kind: 'chase' }>;
    const v = this.v;
    const k = Math.min(1, Math.max(0, (100 - v.health) / (100 * (d.ram ?? 0.55))));
    return { text: this.def.text ?? 'Stop the car', target: { x: v.body.x, z: v.body.z }, extra: `Ram it · ${Math.round(k * 100)}%` };
  }
}

/** A race (or a timed run) at the Gravel Point rally park, in any car you bring or find there. */
class RallyStep extends Step {
  private state: 'drive' | 'racing' | 'won' | 'lost' = 'drive';
  private why = '';
  update(): StepResult {
    const d = this.def as Extract<StepDef, { kind: 'rally' }>;
    const sb = this.c.sb;
    const park = sb.rally;
    if (this.state === 'won') return 'done';
    if (this.state === 'lost') return { fail: this.why };
    if (this.state === 'drive') {
      const car = sb.drive.driving ? sb.drive.car : null;
      if (car && !park.racing && dist(car.body, park.pad) < 5.5 && car.speed < 1.5) {
        const boss = d.boss ? { name: SPEAKERS[d.boss.who]?.name ?? d.boss.who, car: d.boss.car, paint: d.boss.paint ? { primary: d.boss.paint[0], secondary: d.boss.paint[1] } : undefined } : undefined;
        const ok = park.startStory({ boss, laps: d.laps, rivals: d.rivals, target: d.target }, (r) => {
          if (!r) {
            this.state = 'lost';
            this.why = 'You walked away from the race.';
          } else if (d.target ? r.total > 0 && r.total <= d.target : r.place === 1) this.state = 'won';
          else {
            this.state = 'lost';
            this.why = d.target ? 'Not fast enough.' : 'You lost the race.';
          }
        });
        if (ok) this.state = 'racing';
      }
    }
    return null;
  }
  override objective(): ObjectiveView {
    const d = this.def as Extract<StepDef, { kind: 'rally' }>;
    const park = this.c.sb.rally;
    if (this.state === 'drive') {
      const inCar = this.c.sb.drive.driving;
      return { text: inCar ? 'Drive onto the start pad at Gravel Point and stop' : 'Get a car (there are some by Cinder Strip) and drive to the Gravel Point start pad', target: park.pad };
    }
    return { text: this.def.text ?? (d.target ? `Beat ${lapTime(d.target)}` : 'Win the race') };
  }
  override dispose(): void {
    if (this.state === 'racing') this.c.sb.rally.abort(null);
  }
}

/** A street race: gates along roads, rivals who want it more. */
class RaceStep extends Step {
  private gates: { x: number; z: number; yaw: number }[] = [];
  private rings: THREE.Mesh[] = [];
  private rivals: { v: Vehicle; d: Driver; gate: number; done: boolean; replan: number }[] = [];
  private gate = 0;
  private phase: 'grid' | 'count' | 'race' = 'grid';
  private t = 0;
  private lost = false;
  private ringGeo = new THREE.TorusGeometry(5.5, 0.35, 6, 24);
  private ringMat = new THREE.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0.85 });
  private ringDim = new THREE.MeshBasicMaterial({ color: 0xffd24a, transparent: true, opacity: 0.25 });
  private grid!: { x: number; z: number; yaw: number };
  private gridLane: ReturnType<RoadNet['nearestLane']> = null;
  override start(): void {
    const d = this.def as Extract<StepDef, { kind: 'race' }>;
    const roads = this.c.app.world.roads;
    for (const ref of d.route) {
      const sp = this.c.spot(ref);
      const n = roads.nearestLane(sp.x, sp.z, 80);
      if (n) {
        const q = pointAt(n.lane, n.s);
        this.gates.push({ x: q.x, z: q.z, yaw: Math.atan2(q.tx, q.tz) });
      } else this.gates.push({ x: sp.x, z: sp.z, yaw: 0 });
    }
    for (const g of this.gates) {
      const m = new THREE.Mesh(this.ringGeo, this.ringDim);
      m.position.set(g.x, 4.2, g.z);
      m.rotation.y = g.yaw;
      m.layers.set(FX_LAYER);
      this.c.sb.group.add(m);
      this.rings.push(m);
    }
    // The grid is on the road nearest the race car (it may be waiting in a car park).
    const car = d.car ? this.c.cars.get(d.car) : null;
    const base = car ? car.body : this.gates[0];
    // Pick the side of the road that heads towards the first gate.
    const g0 = this.gates[0];
    const hl = Math.hypot(g0.x - base.x, g0.z - base.z) || 1;
    const hx = (g0.x - base.x) / hl;
    const hz = (g0.z - base.z) / hl;
    let n = roads.nearestLane(base.x, base.z, 150, hx, hz);
    if (n) {
      // The nearest lane may run the wrong way: use the same road's lane that runs towards the gate.
      const t = pointAt(n.lane, n.s);
      if (t.tx * hx + t.tz * hz < 0) {
        for (const l of roads.lanesOf(n.lane.seg)) {
          const pr = project(l, base.x, base.z);
          const q = pointAt(l, pr.s);
          if (q.tx * hx + q.tz * hz > 0) {
            n = { lane: l, s: pr.s, d: pr.d };
            break;
          }
        }
      }
    }
    this.gridLane = n;
    if (n) {
      const q = pointAt(n.lane, Math.max(0, Math.min(n.lane.len - 30, n.s)));
      this.grid = { x: q.x, z: q.z, yaw: Math.atan2(q.tx, q.tz) };
    } else this.grid = { ...this.gates[0] };
  }
  private progress(gate: number, x: number, z: number): number {
    const g = this.gates[Math.min(gate, this.gates.length - 1)];
    return gate * 10000 - Math.hypot(g.x - x, g.z - z);
  }
  private startRace(): void {
    const d = this.def as Extract<StepDef, { kind: 'race' }>;
    const roads = this.c.app.world.roads;
    const sys = this.c.app.world.vehicles;
    const pc = this.c.sb.drive.car!;
    // Rivals line up ahead on the grid's side of the road: you start at the back.
    const gl = this.gridLane;
    const n = gl ? { lane: gl.lane, s: project(gl.lane, pc.body.x, pc.body.z).s } : roads.nearestLane(pc.body.x, pc.body.z, 40);
    for (let i = 0; i < d.rivals; i++) {
      const id = d.rivalCars?.[i % (d.rivalCars.length || 1)] ?? 'ryu';
      let at: { x: number; z: number; yaw: number };
      if (n) {
        const q = pointAt(n.lane, n.s + 9 + i * 9);
        at = { x: q.x, z: q.z, yaw: Math.atan2(q.tx, q.tz) };
      } else at = { x: pc.body.x + Math.sin(pc.body.yaw) * (9 + i * 9), z: pc.body.z + Math.cos(pc.body.yaw) * (9 + i * 9), yaw: pc.body.yaw };
      for (const o of sys.near(at.x, at.z, 4)) if (!o.playerOwned && !o.mission && o !== pc) sys.remove(o);
      const v = this.c.spawnCar(id, { x: at.x, z: at.z, yaw: at.yaw }, undefined, 'exact');
      v.body.yaw = at.yaw;
      v.occupant = 'ai';
      v.engineOn = true;
      v.controls = { throttle: 0, brake: 1, steer: 0, handbrake: true };
      const drv = new Driver(roads, Math.random);
      drv.reckless = true;
      drv.boost = 1.3;
      this.rivals.push({ v, d: drv, gate: 0, done: false, replan: 0 });
    }
    this.phase = 'count';
    this.t = 3.2;
  }
  update(dt: number): StepResult {
    const d = this.def as Extract<StepDef, { kind: 'race' }>;
    const sb = this.c.sb;
    const app = this.c.app;
    const pc = sb.drive.driving ? sb.drive.car : null;
    const tagged = d.car ? this.c.cars.get(d.car) : null;
    this.rings.forEach((r, i) => {
      r.material = i === this.gate ? this.ringMat : this.ringDim;
      r.visible = i >= this.gate && i <= this.gate + 1;
      r.rotation.z += dt * (i === this.gate ? 0.8 : 0);
    });
    if (this.phase === 'grid') {
      this.rings.forEach((r) => (r.visible = false));
      if (pc && (!tagged || pc === tagged) && dist(pc.body, this.grid) < 16 && pc.speed < 3) this.startRace();
      return null;
    }
    const sys = app.world.vehicles;
    if (this.phase === 'count') {
      const before = Math.ceil(this.t);
      this.t -= dt;
      const now = Math.ceil(this.t);
      if (pc) {
        pc.body.vx = pc.body.vz = pc.body.w = 0;
      }
      if (now !== before) {
        app.audio.play(now > 0 ? 'tick' : 'success', { volume: 0.8 });
        app.notify.banner('mission-start', now > 0 ? String(now) : 'GO!', '');
      }
      if (this.t <= 0) {
        this.phase = 'race';
        for (const r of this.rivals) {
          sys.drivers.set(r.v, r.d);
          r.d.goTo(r.v, this.gates[0]);
        }
      }
      return null;
    }
    // Racing.
    if (!pc) {
      this.t += dt;
      if (this.t > 15) return { fail: 'You left the race.' };
    } else this.t = 0;
    const g = this.gates[this.gate];
    if (pc && dist(pc.body, g) < 14) {
      this.gate++;
      app.audio.play('tick', { pitch: 1.4 });
      if (this.gate >= this.gates.length) return this.lost ? { fail: 'You lost the race.' } : 'done';
    }
    const me = pc ? this.progress(this.gate, pc.body.x, pc.body.z) : -Infinity;
    for (const r of this.rivals) {
      if (r.done || !r.v.alive || !r.v.view) continue;
      const rg = this.gates[r.gate];
      if (dist(r.v.body, rg) < 15 || r.d.state === 'arrived') {
        r.gate++;
        if (r.gate >= this.gates.length) {
          r.done = true;
          this.lost = true;
          sys.drivers.delete(r.v);
          r.v.occupant = null;
          continue;
        }
        r.d.goTo(r.v, this.gates[r.gate]);
      } else if (r.d.state === 'lost' && (r.replan -= dt) <= 0) {
        r.replan = 1;
        r.d.goTo(r.v, rg);
      }
      // Rubber band: rivals push harder when behind, ease off when well ahead.
      const theirs = this.progress(r.gate, r.v.body.x, r.v.body.z);
      r.d.boost = theirs < me - 60 ? 1.5 : theirs > me + 120 ? 1.08 : 1.3;
    }
    if (this.lost) return { fail: 'You lost the race.' };
    return null;
  }
  private position(): number {
    const pc = this.c.sb.drive.car;
    if (!pc) return this.rivals.length + 1;
    const me = this.progress(this.gate, pc.body.x, pc.body.z);
    return 1 + this.rivals.filter((r) => r.done || this.progress(r.gate, r.v.body.x, r.v.body.z) > me).length;
  }
  override objective(): ObjectiveView {
    const d = this.def as Extract<StepDef, { kind: 'race' }>;
    if (this.phase === 'grid') {
      const tagged = d.car ? this.c.cars.get(d.car) : null;
      if (tagged && this.c.sb.drive.car !== tagged) return { text: `Get in the ${vehicleName(tagged.spec)}`, target: { x: tagged.body.x, z: tagged.body.z } };
      return { text: tagged ? 'Stop on the grid to start' : 'Get a car and stop at the start line', target: this.grid };
    }
    const g = this.gates[Math.min(this.gate, this.gates.length - 1)];
    return { text: this.def.text ?? 'Win the race', target: g, extra: this.phase === 'count' ? 'Get ready…' : `Position ${this.position()}/${this.rivals.length + 1} · Gate ${this.gate + 1}/${this.gates.length}` };
  }
  override dispose(): void {
    const sys = this.c.app.world.vehicles;
    for (const r of this.rivals) if (r.v.view && r.v !== this.c.sb.drive.car) sys.remove(r.v);
    for (const m of this.rings) m.removeFromParent();
    this.ringGeo.dispose();
    this.ringMat.dispose();
    this.ringDim.dispose();
  }
}

// ------------------------------------------------------------------ flying

class FlyStep extends Step {
  private craft: Craft | null = null;
  private ring = 0;
  private boarded = false;
  private rings: THREE.Mesh[] = [];
  private geo = new THREE.TorusGeometry(9, 0.6, 6, 28);
  private on = new THREE.MeshBasicMaterial({ color: 0x2ee6c9, transparent: true, opacity: 0.85 });
  private off = new THREE.MeshBasicMaterial({ color: 0x2ee6c9, transparent: true, opacity: 0.22 });
  private landAt: { x: number; z: number } | null = null;
  private outT = 0;
  override start(): void {
    const d = this.def as Extract<StepDef, { kind: 'fly' }>;
    const air = this.c.sb.air;
    this.craft = air.stage(d.craft, d.spawn ?? null, d.craft !== 'vantage');
    const pts = d.rings;
    pts.forEach((p, i) => {
      const m = new THREE.Mesh(this.geo, this.off);
      m.position.set(p.x, p.y, p.z);
      const nx = pts[i + 1] ?? p;
      const pv = pts[i - 1] ?? p;
      m.rotation.y = Math.atan2(nx.x - pv.x, nx.z - pv.z);
      m.scale.setScalar((d.r ?? 12) / 9);
      m.layers.set(FX_LAYER);
      this.c.sb.group.add(m);
      this.rings.push(m);
    });
    if (d.land) this.landAt = this.c.spot(d.land);
  }
  update(dt: number): StepResult {
    const d = this.def as Extract<StepDef, { kind: 'fly' }>;
    const air = this.c.sb.air;
    const c = this.craft;
    if (!c || c.wreckT >= 0 || c.st.crashed) return { fail: `The ${c ? aircraftName(c.spec) : 'plane'} was wrecked.` };
    this.rings.forEach((m, i) => {
      m.material = i === this.ring ? this.on : this.off;
      m.visible = i >= this.ring && i <= this.ring + 2;
      if (i === this.ring) m.rotation.z += dt;
    });
    const mine = air.mine === c && air.phase === 'flying';
    if (mine) this.boarded = true;
    if (this.boarded && air.mine !== c) {
      this.outT += dt;
      // Climbing out before the job is done.
      if (this.ring < d.rings.length || (this.landAt && dist(c.st, this.landAt) > 70)) {
        if (this.outT > 0.5) return { fail: `You abandoned the ${aircraftName(c.spec)}.` };
      }
    } else this.outT = 0;
    if (!mine) return this.boarded && this.ring >= d.rings.length && (!this.landAt || dist(c.st, this.landAt) < 70) ? 'done' : null;
    const r = d.rings[this.ring];
    if (r && Math.hypot(c.st.x - r.x, c.st.z - r.z, (c.st.y - r.y) * 1.3) < (d.r ?? 12)) {
      this.ring++;
      this.c.app.audio.play('tick', { pitch: 1.5 });
    }
    if (this.ring < d.rings.length) return null;
    if (!this.landAt) return 'done';
    const st = c.st;
    if ((st.ground || st.afloat) && st.speed < 4 && dist(st, this.landAt) < 70) return 'done';
    return null;
  }
  override objective(): ObjectiveView {
    const d = this.def as Extract<StepDef, { kind: 'fly' }>;
    const c = this.craft;
    const air = this.c.sb.air;
    if (!c) return { text: '' };
    if (air.mine !== c) return { text: `Board the ${aircraftName(c.spec)}`, target: { x: c.st.x, z: c.st.z } };
    if (this.ring < d.rings.length) {
      const r = d.rings[this.ring];
      return { text: this.def.text ?? 'Fly through the rings', target: r, extra: `Ring ${this.ring + 1}/${d.rings.length} · ${Math.round(r.y * 3.28)} ft` };
    }
    return { text: this.landAt ? 'Land and come to a stop' : 'Keep going', target: this.landAt ?? undefined };
  }
  override dispose(): void {
    for (const m of this.rings) m.removeFromParent();
    this.geo.dispose();
    this.on.dispose();
    this.off.dispose();
  }
}

// ------------------------------------------------------------------ story beats

class ArrestStep extends Step {
  private t = 0;
  override start(): void {
    const sb = this.c.sb;
    if (sb.drive.inVehicle) sb.drive.forceOut();
    sb.air.forceOut();
    sb.wanted.clear();
    sb.police.reset();
    sb.freeze = true;
    sb.player.pose = 'cuffed';
    this.c.app.audio.play('cuffs');
    setTimeout(() => this.c.app.audio.play('busted'), 300);
    this.c.app.notify.banner('down', 'Busted', 'Detective Marsh');
  }
  update(dt: number): StepResult {
    this.t += dt;
    return this.t > 4 ? 'done' : null;
  }
  override dispose(): void {
    this.c.sb.freeze = false;
    this.c.sb.player.pose = 'none';
  }
}

/** Fade to black with a line or two of text, optionally moving the player. */
class FadeStep extends Step {
  private t = 0;
  private el: HTMLElement | null = null;
  private moved = false;
  override start(): void {
    const d = this.def as Extract<StepDef, { kind: 'fade' }>;
    this.el = fadeCard(this.c.app, d.title, d.body ?? '');
  }
  update(dt: number): StepResult {
    const d = this.def as Extract<StepDef, { kind: 'fade' }>;
    this.t += dt;
    if (!this.moved && this.t > 1) {
      this.moved = true;
      if (d.to) {
        const at = this.c.footSpot(d.to);
        this.c.sb.teleport(at.x, at.z);
      }
    }
    if (this.t > (d.secs ?? 4)) {
      this.el?.classList.add('is-out');
      return 'done';
    }
    return null;
  }
  override dispose(): void {
    const el = this.el;
    this.el = null;
    if (el) {
      el.classList.add('is-out');
      setTimeout(() => el.remove(), 900);
    }
  }
}

export function fadeCard(app: App, title: string, body: string): HTMLElement {
  const el = document.createElement('div');
  el.className = 'story-fade';
  const t = document.createElement('div');
  t.className = 'story-fade__title';
  t.textContent = title;
  const b = document.createElement('p');
  b.className = 'story-fade__body';
  b.textContent = body;
  el.append(t, b);
  app.layers.hud.append(el);
  return el;
}

/** Shared by the prison and the bank: a stealth level the player is put into. */
abstract class LevelStep extends Step {
  protected level: PocketLevel | null = null;
  protected fade: HTMLElement | null = null;
  private fadeT = 0;
  private caughtT = 0;
  private done = false;
  protected abstract make(host: LevelHost): PocketLevel;
  /** Leaving the level: where the player comes out. */
  protected abstract exit(): void;
  protected caughtFails = false;

  protected host(): LevelHost {
    const c = this.c;
    return {
      toast: (title, body, icon) => c.app.notify.toast({ kind: 'info', title, body, icon, duration: 2.6 }),
      sound: (id, volume) => c.app.audio.play(id as never, { volume: volume ?? 1 }),
      pickLock: (tier, name, at, done, passes) =>
        c.sb.pickLock({ tier, name, passes, title: name, at, valid: () => Math.hypot(at.x - c.sb.position.x, at.z - c.sb.position.z) < 3, done, failed: () => {} }),
      give: (item) => c.s.addItem(item),
      has: (item) => c.s.hasItem(item),
      hideIn: (x, z, hidden) => {
        c.sb.stealthHidden = hidden;
        c.sb.player.root.visible = !hidden;
        if (hidden) c.sb.teleport(x, z, undefined, true);
      },
      hidden: () => c.sb.stealthHidden,
      returnBelongings: () => c.sb.returnStash(),
      money: (n) => c.s.addMoney(n),
    };
  }

  override start(): void {
    const sb = this.c.sb;
    if (sb.drive.inVehicle) sb.drive.forceOut();
    sb.air.forceOut();
    sb.wanted.clear();
    sb.police.reset();
    this.level = this.make(this.host());
    sb.group.add(this.level.area.group);
    sb.level = this.level;
    const s = this.level.spawn;
    sb.teleport(s.x, s.z, s.heading, true);
    this.fade = fadeCard(this.c.app, this.level.title, this.level.subtitle);
    this.fadeT = 3;
  }

  update(dt: number): StepResult {
    const lv = this.level;
    if (!lv) return null;
    if (this.fade && (this.fadeT -= dt) <= 0) {
      const el = this.fade;
      el.classList.add('is-out');
      setTimeout(() => el.remove(), 900);
      this.fade = null;
    }
    if (this.done) return 'done';
    const sb = this.c.sb;
    const j = (lv as PrisonLevel | VaultLevel).takeJump();
    if (j) sb.teleport(j.x, j.z, j.heading, true);
    if (this.caughtT > 0) {
      this.caughtT -= dt;
      if (this.caughtT <= 0) {
        if (this.caughtFails) return { fail: 'A guard saw you.' };
        lv.restart();
        const s = lv.spawn;
        sb.stealthHidden = false;
        sb.player.root.visible = true;
        sb.player.pose = 'none';
        sb.freeze = false;
        sb.teleport(s.x, s.z, s.heading, true);
      }
      return null;
    }
    const p = sb.position;
    const loud = sb.isSprinting ? 1 : this.c.app.input.isDown('walk') || sb.speedNow < 0.5 ? 0 : 0.35;
    const caught = lv.area.update(dt, { x: p.x, z: p.z, loud, hidden: sb.stealthHidden }, this.c.app.env.state.night);
    if (caught) {
      this.caughtT = 2.2;
      sb.freeze = true;
      sb.player.pose = 'cuffed';
      this.c.app.audio.play('alarm', { volume: 0.5 });
      this.c.app.notify.banner('down', 'Spotted', this.caughtFails ? 'The alarm is ringing' : 'Back to the last checkpoint');
      return null;
    }
    if (lv.update(dt, { x: p.x, z: p.z, loud, hidden: sb.stealthHidden }) === 'done') {
      this.done = true;
      this.exit();
    }
    return null;
  }

  override objective(): ObjectiveView {
    const lv = this.level;
    if (!lv) return { text: '' };
    const o = lv.objective();
    const m = lv.area.meter;
    const bars = Math.round(m * 8);
    return { text: o.text, target: o.target, extra: m > 0.02 ? `Detection ${'▮'.repeat(bars)}${'▯'.repeat(8 - bars)}` : this.c.sb.stealthHidden ? 'Hidden' : lv.area.camsOff > 0 ? `Cameras looped · ${Math.ceil(lv.area.camsOff)} s` : 'Unseen' };
  }

  override interactables(): Interactable[] {
    return this.level && this.caughtT <= 0 ? this.level.interactables() : [];
  }

  protected teardown(): void {
    const sb = this.c.sb;
    if (this.level) {
      sb.level = null;
      sb.stealthHidden = false;
      sb.player.root.visible = true;
      sb.freeze = false;
      sb.player.pose = 'none';
      this.level.dispose();
      this.level = null;
    }
    if (this.fade) {
      this.fade.remove();
      this.fade = null;
    }
  }

  /** Where the player is put back if the mission ends while they are still inside. */
  protected abstract bailOut(): void;

  override dispose(): void {
    const inside = !!this.level;
    this.teardown();
    if (inside) this.bailOut();
  }
}

class PrisonStep extends LevelStep {
  protected make(host: LevelHost): PocketLevel {
    const c = this.c;
    // Everything you carried went into a property bag at booking.
    c.sb.stashBelongings();
    // The escape happens in the small hours.
    const now = c.s.data.clock % 1440;
    const want = 100;
    c.s.data.clock += (want - now + 1440) % 1440;
    c.app.world.minutes = c.s.data.clock;
    c.app.env.hour = (c.s.data.clock / 60) % 24;
    const nico = c.sb.makeCastModel('nico');
    return new PrisonLevel(host, -474, 760, nico);
  }
  override start(): void {
    super.start();
    setTimeout(() => {
      if (this.level) this.c.sb.openDialogue('c3_cell');
    }, 3200);
  }
  protected bailOut(): void {
    const at = this.c.footSpot({ x: 470, z: -150 });
    this.c.sb.teleport(at.x, at.z);
    this.c.sb.returnStash();
  }
  protected exit(): void {
    const c = this.c;
    this.teardown();
    const at = c.footSpot({ x: 470, z: -150 });
    c.sb.teleport(at.x, at.z);
    c.sb.returnStash();
    this.fade = fadeCard(c.app, 'Out', 'The laundry van crosses the causeway at 2:10 a.m. You and Nico roll out at the first red light, into a storm drain by the harbor.');
    const el = this.fade;
    setTimeout(() => {
      el.classList.add('is-out');
      setTimeout(() => el.remove(), 900);
    }, 4500);
    this.fade = null;
  }
}

class HeistStep extends LevelStep {
  private phase: 'approach' | 'inside' = 'approach';
  private door!: THREE.Vector3;
  private it: Interactable;
  private vault: VaultLevel | null = null;
  constructor(c: MissionCtx, def: StepDef) {
    super(c, def);
    this.caughtFails = true;
    this.it = {
      id: 'heist:door',
      position: new THREE.Vector3(),
      radius: 2.2,
      verb: 'Pick lock',
      label: 'Alley door',
      enabled: () => this.phase === 'approach',
      onInteract: () =>
        this.c.sb.pickLock({
          tier: 3,
          name: 'Alley door',
          title: 'Alley door',
          at: { x: this.door.x, z: this.door.z },
          valid: () => dist(this.c.sb.position, this.door) < 3,
          done: () => this.enter(),
          failed: () => {},
        }),
    };
  }
  override start(): void {
    this.door = this.c.footSpot('bankBack');
    this.it.position.copy(this.door);
  }
  private enter(): void {
    this.phase = 'inside';
    super.start();
  }
  protected make(host: LevelHost): PocketLevel {
    this.vault = new VaultLevel(host, -170, 806);
    return this.vault;
  }
  override update(dt: number): StepResult {
    if (this.phase === 'approach') return null;
    return super.update(dt);
  }
  protected bailOut(): void {
    this.c.sb.teleport(this.door.x, this.door.z);
  }
  protected exit(): void {
    const c = this.c;
    const haul = this.vault?.haul ?? 0;
    this.teardown();
    c.sb.teleport(this.door.x, this.door.z);
    if (haul) {
      c.s.addMoney(haul);
      c.app.notify.toast({ kind: 'money', title: `+${formatMoney(haul)}`, body: 'The Bluefin vault', icon: 'money' });
    }
    c.app.audio.play('alarm', { volume: 0.8 });
    c.sb.wanted.force(4, this.door.x, this.door.z);
  }
  override objective(): ObjectiveView {
    if (this.phase === 'approach') {
      const night = this.c.app.env.state.night > 0.4;
      return { text: this.def.text ?? 'Rob the vault', target: { x: this.door.x, z: this.door.z }, extra: night ? 'Pick the alley door behind the bank' : 'Wait for dark: the back rooms empty at night' };
    }
    return super.objective();
  }
  override interactables(): Interactable[] {
    return this.phase === 'approach' ? (this.c.sb.drive.inVehicle ? [] : [this.it]) : super.interactables();
  }
}

// ------------------------------------------------------------------ factory

export function makeStep(c: MissionCtx, def: StepDef): Step {
  switch (def.kind) {
    case 'goto':
      return new GotoStep(c, def);
    case 'talk':
      return new TalkStep(c, def);
    case 'call':
      return new CallStep(c, def);
    case 'wait':
      return new WaitStep(c, def);
    case 'car':
      return new CarStep(c, def);
    case 'enter':
      return new EnterStep(c, def);
    case 'chase':
      return new ChaseStep(c, def);
    case 'race':
      return new RaceStep(c, def);
    case 'rally':
      return new RallyStep(c, def);
    case 'rob':
      return new RobStep(c, def);
    case 'burgle':
      return new BurgleStep(c, def);
    case 'lose':
      return new LoseStep(c, def);
    case 'fight':
      return new FightStep(c, def);
    case 'collect':
      return new CollectStep(c, def);
    case 'fly':
      return new FlyStep(c, def);
    case 'arrest':
      return new ArrestStep(c, def);
    case 'prison':
      return new PrisonStep(c, def);
    case 'heist':
      return new HeistStep(c, def);
    case 'pay':
      return new PayStep(c, def);
    case 'give':
      return new GiveStep(c, def);
    case 'fade':
      return new FadeStep(c, def);
    case 'stars':
      return new StarsStep(c, def);
    case 'npc':
      return new NpcStep(c, def);
  }
}

export const speakerName = (id: string): string => SPEAKERS[id]?.name ?? id;
export const carName = (id: string): string => (VEHICLE_BY_ID[id] ? vehicleName(VEHICLE_BY_ID[id]) : id);

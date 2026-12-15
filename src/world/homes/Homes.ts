import * as THREE from 'three';
import type { App } from '@/App';
import type { GameSession } from '@/world/GameSession';
import type { Collider } from '@/world/CityData';
import type { Structure } from '@/world/map/types';
import type { Interactable } from '@/world/Sandbox';
import type { LockRequest } from '@/world/crime/Burglary';
import type { CrimeKind } from '@/world/crime/Wanted';
import type { HomeInteriors, Home } from '@/world/interiors/HomeInteriors';
import { Vehicle } from '@/world/vehicles/Vehicle';
import { vehicleName, type VehicleSpec } from '@/world/vehicles/catalog';
import { homeLock } from '@/world/interiors/homes';
import { toon } from '@/render/Materials';
import { MeshBuilder, hex } from '@/render/MeshBuilder';
import { formatMoney } from '@/core/math';
import { GARAGE_DOOR_H, garageBays, garageWorld, isHomeGarage, type Bay } from './garageGeom';
import { homeLabel, listings, type Listing } from './realEstate';
import { resaleValue } from './resale';

export interface HomesHost {
  pos: THREE.Vector3;
  /** The vehicle the player is driving (null on foot). */
  car(): Vehicle | null;
  pickLock(r: LockRequest & { at?: { x: number; z: number } }): void;
  crime(kind: CrimeKind, x: number, z: number): void;
  /** Puts the player in the driver's seat. */
  seat(v: Vehicle): void;
  openGarage(home: number): void;
  openHomesApp(): void;
}

interface GarageRt {
  gi: number;
  s: Structure;
  home: number;
  bays: Bay[];
  doors: Collider[];
  /** 0 shut … 1 fully up, per bay. */
  k: number[];
  want: boolean[];
  /** Forced open by the player (someone else's garage). */
  forced: boolean[];
  group: THREE.Group | null;
  panels: THREE.Object3D[];
}

const OPEN_SPEED = 0.7;
const VIEW_R = 150;

/**
 * Homes you can buy and the garages that go with them. Every house garage
 * and mansion garage has roller doors: someone else's is shut until you force
 * it (the lock minigame), yours opens as you drive up. A car left inside your
 * garage becomes officially yours, and stays exactly where and how you left
 * it. Bought homes open without a lock, hold nothing to steal and never
 * bring the police.
 */
export class Homes {
  readonly listings: Listing[];
  private garages: GarageRt[] = [];
  private byHome = new Map<number, GarageRt>();
  private signs = new THREE.Group();
  private signOf = new Map<number, THREE.Object3D>();
  private items: Interactable[] = [];
  private doorMat = toon({ vertexColors: true });
  private doorGeo = new Map<number, THREE.BufferGeometry>();
  private its = new Map<string, Interactable>();
  /** Homes whose front door the player opened (built interiors). */
  private openHomes = new Set<Home>();
  private noticed = new WeakSet<Vehicle>();

  constructor(
    private app: App,
    private session: GameSession,
    private homes: HomeInteriors,
    private host: HomesHost,
    private group: THREE.Group,
  ) {
    this.listings = listings(app.city);
    const q = app.cityQuery;
    app.city.structures.forEach((s, gi) => {
      if (!isHomeGarage(s)) return;
      const doors = q.garageDoors.get(s) ?? [];
      const bays = garageBays(s);
      const g: GarageRt = { gi, s, home: s.home!, bays, doors, k: bays.map(() => 0), want: bays.map(() => false), forced: bays.map(() => false), group: null, panels: [] };
      for (const d of doors) d.off = false;
      this.garages.push(g);
      this.byHome.set(g.home, g);
    });
    for (const l of this.listings) this.makeSign(l);
    group.add(this.signs);
    this.refreshSigns();
  }

  // ------------------------------------------------------------ ownership

  owns(home: number): boolean {
    return this.session.data.homes.includes(home);
  }

  forSale(home: number): Listing | null {
    if (this.owns(home)) return null;
    return this.listings.find((l) => l.si === home) ?? null;
  }

  /** A home's front door is off limits to burglary (for sale, or yours). */
  protected(home: number): boolean {
    return this.owns(home) || this.listings.some((l) => l.si === home);
  }

  ownedListings(): Listing[] {
    return this.listings.filter((l) => this.owns(l.si));
  }

  buy(l: Listing): string | null {
    const d = this.session.data;
    if (this.owns(l.si)) return 'Already yours';
    if (d.money < l.price) return 'Not enough money';
    this.session.addMoney(-l.price);
    d.homes.push(l.si);
    this.refreshSigns();
    this.app.audio.play('buy');
    this.app.notify.toast({ kind: 'money', title: `-${formatMoney(l.price)}`, body: `${homeLabel(this.app.city.structures[l.si])} is yours. The keys and the garage remote are in your pocket.`, icon: 'home', duration: 5 });
    return null;
  }

  homeName(home: number): string {
    return homeLabel(this.app.city.structures[home]);
  }

  /** Where to stand for a home (its garage door, or the front step). */
  spotOf(home: number): { x: number; z: number } {
    const g = this.byHome.get(home);
    if (g) return garageWorld(g.s, 0, g.s.d / 2 + 3);
    const s = this.app.city.structures[home];
    return garageWorld(s, 0, s.d / 2 + 2);
  }

  // ------------------------------------------------------------ signs

  private makeSign(l: Listing): void {
    const s = this.app.city.structures[l.si];
    const mb = new MeshBuilder();
    const post = hex(0xf4f1ea);
    const red = hex(0xd94848);
    mb.box(-0.06, 0, -0.06, 0.06, 1.5, 0.06, { color: post, uvMode: 'none' });
    mb.box(-0.06, 1.3, -0.06, 0.7, 1.38, 0.06, { color: post, uvMode: 'none' });
    mb.box(0.05, 0.62, -0.03, 0.68, 1.26, 0.03, { color: red, uvMode: 'none' });
    mb.box(0.12, 0.86, -0.045, 0.61, 1.02, 0.045, { color: hex(0xffffff), uvMode: 'none' });
    mb.box(0.12, 0.7, -0.045, 0.45, 0.78, 0.045, { color: hex(0xffffff), uvMode: 'none' });
    const m = new THREE.Mesh(mb.build(), toon({ vertexColors: true }));
    m.castShadow = true;
    const p = garageWorld(s, -s.w / 2 + 1.2, s.d / 2 + 3.2);
    m.position.set(p.x, 0, p.z);
    m.rotation.y = s.rot;
    this.signs.add(m);
    this.signOf.set(l.si, m);
  }

  private refreshSigns(): void {
    for (const [si, m] of this.signOf) m.visible = !this.owns(si);
  }

  // ------------------------------------------------------------ garages

  garageOf(home: number): Structure | null {
    return this.byHome.get(home)?.s ?? null;
  }

  private bayAt(g: GarageRt, x: number, z: number, pad = 0): number {
    const c = Math.cos(g.s.rot);
    const n = Math.sin(g.s.rot);
    const dx = x - g.s.x;
    const dz = z - g.s.z;
    const lx = dx * c - dz * n;
    const lz = dx * n + dz * c;
    if (Math.abs(lz) > g.s.d / 2 + pad) return -1;
    return g.bays.findIndex((b) => Math.abs(lx - b.u) < b.w / 2 + pad);
  }

  /** Your vehicles parked inside a home's garage, by bay. */
  carsIn(home: number): (Vehicle | null)[] {
    const g = this.byHome.get(home);
    if (!g) return [];
    const out: (Vehicle | null)[] = g.bays.map(() => null);
    for (const v of this.app.world.vehicles.near(g.s.x, g.s.z, g.s.w)) {
      const b = this.bayAt(g, v.body.x, v.body.z);
      if (b >= 0 && !out[b]) out[b] = v;
    }
    return out;
  }

  /** Every vehicle that is officially yours, wherever it is. */
  titled(): Vehicle[] {
    return this.app.world.vehicles.vehicles.filter((v) => v.titled && v.playerOwned && v.condition !== 'sunk');
  }

  /** The home whose garage holds this vehicle (null if it is out). */
  homeOf(v: Vehicle): number | null {
    for (const home of this.session.data.homes) {
      const g = this.byHome.get(home);
      if (g && this.bayAt(g, v.body.x, v.body.z) >= 0) return home;
    }
    return null;
  }

  /** A new vehicle goes straight into a free bay of one of your garages (null: none free). */
  deliver(spec: VehicleSpec, paint: { primary: number; secondary: number }, near: { x: number; z: number }): { v: Vehicle; home: number } | null {
    const homes = [...this.session.data.homes].sort((a, b) => {
      const pa = this.app.city.structures[a];
      const pb = this.app.city.structures[b];
      return Math.hypot(pa.x - near.x, pa.z - near.z) - Math.hypot(pb.x - near.x, pb.z - near.z);
    });
    for (const home of homes) {
      const g = this.byHome.get(home);
      if (!g) continue;
      const cars = this.carsIn(home);
      const free = cars.findIndex((c) => !c);
      if (free < 0) continue;
      const b = g.bays[free];
      const at = garageWorld(g.s, b.u, -0.2);
      const v = new Vehicle(spec, paint, at.x, at.z, g.s.rot, 1);
      v.body.y = 0;
      v.playerOwned = true;
      v.titled = true;
      v.uid = Math.random().toString(36).slice(2, 10);
      this.app.world.vehicles.add(v);
      this.noticed.add(v);
      return { v, home };
    }
    return null;
  }

  sell(v: Vehicle): number {
    const price = resaleValue(v.spec, v.tune, v.health, v.condition);
    this.session.addMoney(price);
    if (this.host.car() === v) return 0;
    this.app.world.vehicles.remove(v);
    this.app.audio.play('money');
    this.app.notify.toast({ kind: 'money', title: `+${formatMoney(price)}`, body: `Sold the ${vehicleName(v.spec)}`, icon: 'car' });
    return price;
  }

  /** Climb in and roll out: the door goes up as the car is yours and inside. */
  takeOut(v: Vehicle): void {
    this.host.seat(v);
  }

  // ------------------------------------------------------------ door meshes

  private doorGeometry(w: number): THREE.BufferGeometry {
    const key = Math.round(w * 100);
    const hit = this.doorGeo.get(key);
    if (hit) return hit;
    const mb = new MeshBuilder();
    const H = GARAGE_DOOR_H;
    const base = hex(0xe8e6e0);
    const groove = hex(0xbdbab3);
    // Pivot at the top: the door rolls up into the header.
    mb.box(-w / 2, -H, -0.035, w / 2, 0, 0.035, { color: base, uvMode: 'none' });
    const slats = 9;
    for (let i = 1; i < slats; i++) {
      const y = -H + (H * i) / slats;
      mb.box(-w / 2 + 0.02, y - 0.02, 0.03, w / 2 - 0.02, y + 0.02, 0.05, { color: groove, uvMode: 'none' });
    }
    mb.box(-0.25, -H + 0.25, 0.03, 0.25, -H + 0.32, 0.07, { color: hex(0x5a5c62), uvMode: 'none' });
    const geo = mb.build();
    this.doorGeo.set(key, geo);
    return geo;
  }

  private build(g: GarageRt): void {
    const grp = new THREE.Group();
    grp.position.set(g.s.x, 0, g.s.z);
    grp.rotation.y = g.s.rot;
    g.panels = g.bays.map((b) => {
      const m = new THREE.Mesh(this.doorGeometry(b.w - 0.02), this.doorMat);
      m.position.set(b.u, GARAGE_DOOR_H, g.s.d / 2 - 0.12);
      m.castShadow = true;
      grp.add(m);
      return m;
    });
    g.group = grp;
    this.group.add(grp);
    this.pose(g);
  }

  private pose(g: GarageRt): void {
    g.panels.forEach((m, i) => {
      m.scale.y = Math.max(0.04, 1 - g.k[i] * 0.96);
    });
  }

  private drop(g: GarageRt): void {
    if (!g.group) return;
    g.group.removeFromParent();
    g.group = null;
    g.panels = [];
  }

  // ------------------------------------------------------------ prompts

  private it(id: string, make: () => Interactable): Interactable {
    let it = this.its.get(id);
    if (!it) {
      it = make();
      this.its.set(id, it);
    }
    return it;
  }

  interactables(): Interactable[] {
    this.items.length = 0;
    const p = this.host.pos;
    if (this.host.car()) return this.items;
    // Front doors of homes for sale and your own.
    const h = this.homes.doorNear(p.x, p.z, 2.2);
    if (h) {
      const sale = this.forSale(h.si);
      if (sale) {
        const it = this.it(`sale:${h.si}`, () => ({ id: `sale:${h.si}`, position: new THREE.Vector3(h.step.x, 0, h.step.z), radius: 2, verb: 'For sale', label: `${formatMoney(sale.price)} · Homes app`, enabled: () => true, onInteract: () => this.host.openHomesApp() }));
        this.items.push(it);
      } else if (this.owns(h.si)) {
        const open = this.homes.doorOpen(h);
        const it = this.it(`own:${h.si}`, () => ({ id: `own:${h.si}`, position: new THREE.Vector3(h.step.x, 0, h.step.z), radius: 2, verb: 'Open', label: 'Your home', enabled: () => true, onInteract: () => this.toggleFront(h) }));
        it.verb = open ? 'Close door' : 'Unlock';
        it.label = open ? 'Your home' : 'Your home · no key needed';
        this.items.push(it);
      }
    }
    // Garage doors.
    for (const g of this.garages) {
      if (Math.abs(g.s.x - p.x) > 14 || Math.abs(g.s.z - p.z) > 14) continue;
      g.bays.forEach((b, i) => {
        const front = garageWorld(g.s, b.u, g.s.d / 2 + 1.1);
        if (Math.hypot(front.x - p.x, front.z - p.z) > 2.2) return;
        const id = `gar:${g.gi}:${i}`;
        if (this.owns(g.home)) {
          this.items.push(this.it(id, () => ({ id, position: new THREE.Vector3(front.x, 0, front.z), radius: 2.2, verb: 'Garage', label: 'Your cars', enabled: () => true, onInteract: () => this.host.openGarage(g.home) })));
          return;
        }
        if (this.forSale(g.home)) return;
        if (g.k[i] > 0.1) return;
        this.items.push(
          this.it(id, () => ({
            id,
            position: new THREE.Vector3(front.x, 0, front.z),
            radius: 2.2,
            verb: 'Force',
            label: 'Garage door',
            hold: 0.4,
            enabled: () => g.k[i] < 0.1,
            onInteract: () => this.force(g, i, front),
          })),
        );
      });
    }
    return this.items;
  }

  private force(g: GarageRt, i: number, at: { x: number; z: number }): void {
    const home = this.app.city.structures[g.home];
    const lock = homeLock(home);
    this.host.pickLock({
      tier: Math.max(1, lock.tier),
      name: 'garage door',
      passes: lock.passes,
      title: 'Forcing the garage door',
      at: { x: at.x, z: at.z - 0 },
      valid: () => Math.hypot(this.host.pos.x - at.x, this.host.pos.z - at.z) < 2.8,
      tick: () => this.host.crime('burglaryAttempt', at.x, at.z),
      done: () => {
        g.forced[i] = true;
        this.app.audio.play('doorOpen', { volume: 0.8, pitch: 0.7 });
        this.host.crime('burglaryAttempt', at.x, at.z);
      },
      failed: () => {},
    });
  }

  private toggleFront(h: Home): void {
    if (this.homes.doorOpen(h)) {
      this.homes.setDoor(h, false);
      this.app.audio.play('doorClose' as never, { volume: 0.7 });
      return;
    }
    const layout = this.homes.open(h);
    // Your own place: nothing to steal.
    for (const l of layout.loot) {
      l.taken = true;
      l.mesh.visible = false;
    }
    this.homes.setDoor(h, true);
    this.openHomes.add(h);
    this.app.audio.play('doorOpen', { volume: 0.8 });
  }

  // ------------------------------------------------------------ update

  update(dt: number): void {
    const p = this.host.pos;
    const car = this.host.car();
    const sys = this.app.world.vehicles;
    for (const g of this.garages) {
      const d = Math.hypot(g.s.x - p.x, g.s.z - p.z);
      if (d < VIEW_R && !g.group) this.build(g);
      else if (d > VIEW_R + 40 && g.group) this.drop(g);
      const mine = this.owns(g.home);
      let moved = false;
      g.bays.forEach((b, i) => {
        let want = g.forced[i];
        if (mine && d < 30) {
          const front = garageWorld(g.s, b.u, g.s.d / 2 + 2);
          // Your car coming up the drive, you (or your car) inside: up it goes.
          if (car && Math.hypot(car.body.x - front.x, car.body.z - front.z) < 9) want = true;
          if (this.bayAt(g, p.x, p.z, 0.4) === i) want = true;
        }
        // Never close on something standing in the doorway.
        if (!want && g.k[i] > 0) {
          const dw = garageWorld(g.s, b.u, g.s.d / 2);
          for (const v of sys.near(dw.x, dw.z, 4)) {
            const c = Math.cos(g.s.rot);
            const n = Math.sin(g.s.rot);
            const lz = (v.body.x - g.s.x) * n + (v.body.z - g.s.z) * c;
            const lx = (v.body.x - g.s.x) * c - (v.body.z - g.s.z) * n;
            if (Math.abs(lx - b.u) < b.w / 2 + v.body.hw && Math.abs(lz - g.s.d / 2) < v.body.hd + 0.3) want = true;
          }
          if (Math.hypot(p.x - dw.x, p.z - dw.z) < 0.9) want = true;
        }
        g.want[i] = want;
        const k0 = g.k[i];
        g.k[i] = Math.max(0, Math.min(1, k0 + (want ? 1 : -1) * OPEN_SPEED * dt));
        if (g.k[i] !== k0) {
          moved = true;
          if (k0 === 0 || k0 === 1) this.app.audio.play('engineStop', { volume: Math.max(0, 0.25 - d / 200), pitch: 0.6 });
        }
        const door = g.doors[i];
        if (door) door.off = g.k[i] > 0.75;
      });
      if (moved && g.group) this.pose(g);
      // Someone else's garage shuts again once you're long gone.
      if (!mine && d > 90 && g.forced.some(Boolean)) g.forced.fill(false);
    }
    // A car of yours left in your garage is officially yours.
    for (const home of this.session.data.homes) {
      const g = this.byHome.get(home);
      if (!g || Math.hypot(g.s.x - p.x, g.s.z - p.z) > 40) continue;
      for (const v of sys.near(g.s.x, g.s.z, g.s.w)) {
        if (!v.playerOwned || v.titled || v === car || v.condition !== 'ok') continue;
        if (this.bayAt(g, v.body.x, v.body.z) < 0 || v.speed > 0.5) continue;
        v.titled = true;
        if (!this.noticed.has(v)) {
          this.noticed.add(v);
          this.app.notify.toast({ kind: 'item', title: 'Stored in your garage', body: `The ${vehicleName(v.spec)} is registered to you now. It stays where you leave it.`, icon: 'car', duration: 4 });
        }
      }
    }
    // Close up your house once you have walked away.
    for (const h of [...this.openHomes]) {
      if (this.homes.current === h) continue;
      if (Math.hypot(h.step.x - p.x, h.step.z - p.z) > 40) {
        this.homes.close(h);
        this.openHomes.delete(h);
      }
    }
  }

  /** Puts every door back (a new session, or loading a save). */
  reset(): void {
    for (const g of this.garages) {
      g.k.fill(0);
      g.forced.fill(false);
      for (const d of g.doors) d.off = false;
      if (g.group) this.pose(g);
    }
    for (const h of this.openHomes) this.homes.close(h);
    this.openHomes.clear();
    this.refreshSigns();
  }

  dispose(): void {
    for (const g of this.garages) {
      this.drop(g);
      for (const d of g.doors) d.off = false;
    }
    this.signs.removeFromParent();
    for (const geo of this.doorGeo.values()) geo.dispose();
  }
}

import * as THREE from 'three';
import type { App } from '@/App';
import type { GameSession } from '@/world/GameSession';
import type { Interactable } from '@/world/Sandbox';
import type { PlayerVehicle } from '@/world/PlayerVehicle';
import { Vehicle } from '@/world/vehicles/Vehicle';
import { Driver } from '@/world/vehicles/Driver';
import { VEHICLE_BY_ID } from '@/world/vehicles/catalog';
import { pointAt } from '@/world/roads/RoadNet';
import { CharacterModel } from '@/render/CharacterModel';
import { randomAppearance } from '@/data/appearance';
import { activeWindow, BUS_FARE, clockLabel } from '@/data/transit';
import { formatMoney } from '@/core/math';
import { ConfirmScreen } from '@/ui/screens/ConfirmScreen';
import { h } from '@/ui/core/dom';
import { toon } from '@/render/Materials';
import type { BusLine, BusStop, TransitNet } from './TransitNet';

/** Most buses of one line alive near the player at once. */
const MAX_PER_LINE = 2;
const SPAWN_MIN = 110;
const SPAWN_MAX = 260;
const CROWD_R = 90;
const WALK = 1.5;

interface Ped {
  model: CharacterModel;
  x: number;
  z: number;
  tx: number;
  tz: number;
  walking: boolean;
  then: (() => void) | null;
  /** Leaves the scene when it gets there. */
  leave: boolean;
}

interface Bus {
  line: BusLine;
  v: Vehicle;
  rear: Vehicle | null;
  drv: Driver;
  /** Index (in line.stops) of the stop it is heading to or standing at. */
  idx: number;
  state: 'run' | 'dwell';
  phase: 'alight' | 'board' | 'done';
  /** Seconds left at the stop (counts down once the exchange is over). */
  t: number;
  riders: number;
  doors: boolean;
  /** Keeps the doors open (the player is stepping in or out). */
  hold: number;
  player: boolean;
  left: number;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

/**
 * Public buses: they run the lines of the TransitNet by the clock, stop at
 * every stop with their doors open, and let the player on and off. People
 * wait at the stops and board and alight.
 */
export class BusService {
  readonly group = new THREE.Group();
  private buses: Bus[] = [];
  private peds: Ped[] = [];
  private crowds = new Map<number, Ped[]>();
  private meshes = new Map<number, THREE.Group>();
  private spawnCool = new Map<number, number>();
  private scanT = 0;
  private bar: HTMLElement | null = null;
  private barText: HTMLElement | null = null;
  private boardIt: Interactable;
  private ridden: Bus | null = null;
  private lastIdx = -1;
  private mats = {
    post: toon({ color: 0x3a3f4a }),
    roof: toon({ color: 0x2a2d35 }),
    glass: toon({ color: 0x8fc8e0, transparent: true, opacity: 0.35 }),
    bench: toon({ color: 0x8a6a45 }),
    sign: toon({ color: 0xf2f0ea }),
  };
  private boxGeo = new THREE.BoxGeometry(1, 1, 1);
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();

  constructor(
    private app: App,
    private session: GameSession,
    private net: TransitNet,
    private drive: PlayerVehicle,
  ) {
    app.scene.add(this.group);
    this.boardIt = {
      id: 'bus:board',
      position: new THREE.Vector3(),
      radius: 3.4,
      verb: 'Ride',
      label: '',
      enabled: () => !!this.boardable(),
      onInteract: () => this.askFare(),
    };
  }

  get sys() {
    return this.app.world.vehicles;
  }

  /** The bus the player is on, if any. */
  get riding(): Bus | null {
    return this.drive.riding ? this.ridden : null;
  }

  // ------------------------------------------------------------- interaction

  /** Prompts around buses and stops. */
  interactables(): Interactable[] {
    const b = this.boardable();
    if (b) {
      this.drive.doorSpot(b.v, 0, this.boardIt.position);
      this.boardIt.label = `Line ${b.line.code} · ${b.line.name}`;
      this.boardIt.verb = `Ride · ${formatMoney(BUS_FARE)}`;
    }
    return [this.boardIt];
  }

  private boardable(): Bus | null {
    if (this.drive.phase !== 'foot') return null;
    const p = this.app.sandbox?.position;
    if (!p) return null;
    for (const b of this.buses) {
      if (b.state !== 'dwell' || !b.doors || b.t < 2.2 || b.player) continue;
      this.drive.doorSpot(b.v, 0, this.tmp);
      if (Math.hypot(this.tmp.x - p.x, this.tmp.z - p.z) < 3.4) return b;
    }
    return null;
  }

  private askFare(): void {
    const b = this.boardable();
    if (!b) return;
    const s = this.session;
    b.hold = 30;
    const release = () => (b.hold = Math.min(b.hold, 0.5));
    this.app.screens.push(
      new ConfirmScreen({
        title: `Line ${b.line.code} · ${b.line.name}`,
        body: `Fare ${formatMoney(BUS_FARE)} for a ride. You can only get off at a stop.`,
        confirm: `Pay ${formatMoney(BUS_FARE)}`,
        cancel: 'Not now',
        icon: 'car',
        onConfirm: () => {
          if (s.data.money < BUS_FARE) {
            this.app.notify.toast({ kind: 'warning', title: 'Not enough cash', body: `The fare is ${formatMoney(BUS_FARE)}.`, icon: 'lock' });
            this.app.audio.play('error');
            release();
            return;
          }
          if (b.t < 1 || !this.buses.includes(b)) {
            release();
            return;
          }
          s.addMoney(-BUS_FARE);
          this.app.audio.play('money');
          b.hold = 6;
          this.drive.board(b.v, 0, () => {
            b.player = true;
            this.ridden = b;
            this.lastIdx = -1;
            this.showBar(b);
          });
        },
        onCancel: release,
      }),
      'zoom',
    );
  }

  /** Interact while riding: get off at a stop. */
  onPress(game: string[]): boolean {
    if (!this.drive.riding || !this.ridden) return false;
    if (!game.includes('interact')) return false;
    const b = this.ridden;
    if (b.state === 'dwell' && b.doors && b.t > 0.8) {
      this.alight(b);
    } else if (this.session) {
      this.app.notify.toast({ kind: 'info', title: 'Doors are closed', body: 'You can only get off when the bus is at a stop.', silent: true, duration: 2 });
    }
    return true;
  }

  private alight(b: Bus): void {
    const stop = this.net.stop(b.line.stops[b.idx]);
    const door = b.rear ?? b.v;
    const di = b.rear ? 0 : 1;
    const to = this.tmp2.set(stop.wx + stop.outx * 0.4, 0, stop.wz + stop.outz * 0.4);
    const spot = this.app.sandbox ? this.app.sandbox.freeSpot(to.x, to.z) : to;
    b.hold = 3;
    b.player = false;
    this.ridden = null;
    this.hideBar();
    door.view?.openDoor(di, true);
    this.drive.alight(door, di, new THREE.Vector3(spot.x, 0, spot.z), () => {
      b.hold = 0.4;
    });
  }

  // ------------------------------------------------------------------- bar

  private showBar(b: Bus): void {
    this.hideBar();
    this.barText = h('span.ride__text');
    this.bar = h(
      'div.ride',
      null,
      h('span.ride__chip', { text: b.line.code, style: { background: `#${b.line.color.toString(16).padStart(6, '0')}` } }),
      h('span.ride__name', { text: b.line.name }),
      this.barText,
    );
    this.app.layers.hud.append(this.bar);
  }

  private hideBar(): void {
    this.bar?.remove();
    this.bar = null;
    this.barText = null;
  }

  private updateBar(): void {
    const b = this.ridden;
    if (!b || !this.barText) return;
    const key = b.idx * 4 + (b.state === 'dwell' ? 1 : 0) + (b.doors ? 2 : 0);
    if (key === this.lastIdx) return;
    this.lastIdx = key;
    const stop = this.net.stop(b.line.stops[b.idx]);
    this.barText.textContent = b.state === 'dwell' && b.doors ? `${stop.name} — press E to get off` : `Next stop: ${stop.name}`;
  }

  // ----------------------------------------------------------------- update

  update(dt: number, focus: THREE.Vector3, minutesOfDay: number): void {
    this.scanT -= dt;
    if (this.scanT <= 0) {
      this.scanT = 1;
      this.spawn(focus, minutesOfDay);
      this.crowdsNear(focus, minutesOfDay);
      this.shelters(focus);
    }
    for (const [k, v] of this.spawnCool) if (v > 0) this.spawnCool.set(k, v - dt);
    for (const b of [...this.buses]) this.updateBus(b, dt, focus, minutesOfDay);
    this.updatePeds(dt);
    this.updateBar();
  }

  private lineBuses(line: BusLine): Bus[] {
    return this.buses.filter((b) => b.line === line);
  }

  private spawn(focus: THREE.Vector3, minutesOfDay: number): void {
    for (const line of this.net.lines) {
      const w = activeWindow(line, minutesOfDay);
      if (!w) continue;
      const mine = this.lineBuses(line);
      if (mine.length >= MAX_PER_LINE) continue;
      if ((this.spawnCool.get(line.id) ?? 0) > 0) continue;
      // A stop of this line at a distance the player can't see it appear.
      const opts: number[] = [];
      line.stops.forEach((sid, i) => {
        const s = this.net.stop(sid);
        const d = Math.hypot(s.px - focus.x, s.pz - focus.z);
        if (d > SPAWN_MIN && d < SPAWN_MAX) opts.push(i);
      });
      if (!opts.length) continue;
      const i = opts[Math.floor(Math.random() * opts.length)];
      const stop = this.net.stop(line.stops[i]);
      if (this.sys.near(stop.px, stop.pz, 16).length) continue;
      // Buses of the same line keep apart.
      if (mine.some((b) => Math.hypot(b.v.body.x - stop.px, b.v.body.z - stop.pz) < 70)) continue;
      this.spawnCool.set(line.id, w.headway * 5);
      this.launch(line, i, w.art);
    }
  }

  private launch(line: BusLine, i: number, art: boolean): void {
    const sys = this.sys;
    const stop = this.net.stop(line.stops[i]);
    const spec = VEHICLE_BY_ID[art ? 'citybus_art' : 'citybus'];
    const paint = { primary: line.color, secondary: 0xf2f0ea };
    const v = new Vehicle(spec, paint, stop.px, stop.pz, stop.yaw, 0.9);
    v.occupant = 'ai';
    v.engineOn = true;
    v.owner = -1;
    v.service = true;
    sys.add(v);
    let rear: Vehicle | null = null;
    if (art) {
      const rs = VEHICLE_BY_ID.citybus_art_rear;
      const hz = spec.hitch ?? -spec.length / 2;
      const kp = rs.kingpin ?? rs.length / 2 - 0.8;
      rear = new Vehicle(rs, paint, stop.px + Math.sin(stop.yaw) * (hz - kp), stop.pz + Math.cos(stop.yaw) * (hz - kp), stop.yaw, 0);
      rear.service = true;
      rear.tractor = v;
      v.trailer = rear;
      sys.add(rear);
    }
    const drv = new Driver(sys.view.net, Math.random);
    sys.drivers.set(v, drv);
    const bus: Bus = { line, v, rear, drv, idx: (i + 1) % line.stops.length, state: 'run', phase: 'done', t: 0, riders: Math.floor(rand(3, 14)), doors: false, hold: 0, player: false, left: 0 };
    this.buses.push(bus);
    this.head(bus);
  }

  /** Sets the driver off for the bus's next stop. */
  private head(b: Bus): void {
    const stop = this.net.stop(b.line.stops[b.idx]);
    b.state = 'run';
    b.drv.goTo(b.v, { x: stop.px, z: stop.pz, lane: stop.lane });
  }

  private doors(b: Bus, open: boolean): void {
    b.doors = open;
    for (const [v, n] of [[b.v, b.v.spec.doors.length], [b.rear, b.rear?.spec.doors.length ?? 0]] as const) {
      for (let i = 0; i < n; i++) v?.view?.openDoor(i, open);
    }
    this.app.audio.play(open ? 'doorOpen' : 'doorClose', { volume: 0.5 });
  }

  private updateBus(b: Bus, dt: number, focus: THREE.Vector3, minutesOfDay: number): void {
    const sys = this.sys;
    if (!sys.vehicles.includes(b.v) || b.v.condition !== 'ok') {
      this.buses.splice(this.buses.indexOf(b), 1);
      if (this.ridden === b) this.hideBar(), (this.ridden = null);
      return;
    }
    // Far from the player and not carrying them: gone.
    if (!b.player && Math.hypot(b.v.body.x - focus.x, b.v.body.z - focus.z) > 420) {
      this.buses.splice(this.buses.indexOf(b), 1);
      sys.remove(b.v);
      return;
    }
    if (b.state === 'run') {
      if (b.drv.state === 'arrived' && b.v.speed < 0.8) this.arrive(b);
      return;
    }
    // Standing at a stop.
    b.v.controls.brake = 1;
    b.v.controls.handbrake = true;
    b.hold = Math.max(0, b.hold - dt);
    b.left -= dt;
    const stop = this.net.stop(b.line.stops[b.idx]);
    if (b.phase === 'alight' && b.left <= 0) {
      b.phase = 'board';
      b.left = 2.2;
      this.boardCrowd(b, stop);
    } else if (b.phase === 'board' && b.left <= 0) {
      b.phase = 'done';
      b.t = 4.5;
    } else if (b.phase === 'done') {
      b.t -= dt;
      if (b.t <= 0 && b.hold <= 0) {
        this.doors(b, false);
        b.state = 'run';
        b.left = 1.4;
        b.t = 0;
        b.idx = (b.idx + 1) % b.line.stops.length;
        b.drv.state = 'drive';
        // A beat for the doors to close, then off.
        setTimeout(() => this.sys.vehicles.includes(b.v) && this.head(b), 900);
        // A line that stopped running tidies its last buses away at the next stop.
        if (!activeWindow(b.line, minutesOfDay) && Math.hypot(b.v.body.x - focus.x, b.v.body.z - focus.z) > 40 && !b.player) {
          setTimeout(() => sys.vehicles.includes(b.v) && !b.player && sys.remove(b.v), 8000);
        }
      }
    }
  }

  private arrive(b: Bus): void {
    const stop = this.net.stop(b.line.stops[b.idx]);
    b.state = 'dwell';
    b.v.controls.handbrake = true;
    this.doors(b, true);
    const crowd = this.crowds.get(stop.id);
    const out = Math.min(b.riders, Math.floor(rand(0, 4)));
    b.phase = 'alight';
    b.left = crowd ? 0.8 + out * 0.9 : 1.2;
    b.t = 6;
    if (crowd) this.alightPeds(b, stop, out);
    b.riders -= out;
  }

  private alightPeds(b: Bus, stop: BusStop, n: number): void {
    const door = b.rear ?? b.v;
    const di = b.rear ? 0 : 1;
    for (let i = 0; i < n; i++) {
      setTimeout(() => {
        if (!this.buses.includes(b)) return;
        this.drive.doorSpot(door, di, this.tmp);
        const p = this.makePed(this.tmp.x, this.tmp.z);
        // Out of the door, over the kerb, then off along the pavement.
        p.tx = stop.wx + stop.outx * 0.5 + (Math.random() - 0.5) * 1.5;
        p.tz = stop.wz + stop.outz * 0.5 + (Math.random() - 0.5) * 1.5;
        p.walking = true;
        const dir = Math.random() < 0.5 ? 1 : -1;
        p.then = () => {
          p.tx += Math.sin(stop.yaw) * 18 * dir;
          p.tz += Math.cos(stop.yaw) * 18 * dir;
          p.walking = true;
          p.leave = true;
        };
      }, 300 + i * 800);
    }
  }

  private boardCrowd(b: Bus, stop: BusStop): void {
    const crowd = this.crowds.get(stop.id);
    if (!crowd?.length) {
      b.left = 0.6;
      return;
    }
    const n = Math.min(crowd.length, 1 + Math.floor(Math.random() * 3));
    b.left = 1.4 + n * 0.9;
    for (let i = 0; i < n; i++) {
      const p = crowd.shift()!;
      setTimeout(() => {
        if (!this.buses.includes(b)) return;
        this.drive.doorSpot(b.v, 0, this.tmp);
        p.tx = this.tmp.x;
        p.tz = this.tmp.z;
        p.walking = true;
        p.leave = true;
        b.riders++;
      }, i * 700);
    }
  }

  // ------------------------------------------------------------------ peds

  private makePed(x: number, z: number): Ped {
    const a = randomAppearance();
    const model = new CharacterModel(a);
    const p: Ped = { model, x, z, tx: x, tz: z, walking: false, then: null, leave: false };
    model.root.position.set(x, this.app.cityQuery.groundY(x, z), z);
    this.group.add(model.root);
    this.peds.push(p);
    return p;
  }

  private updatePeds(dt: number): void {
    for (const p of [...this.peds]) {
      let speed = 0;
      if (p.walking) {
        const dx = p.tx - p.x;
        const dz = p.tz - p.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.15) {
          p.walking = false;
          const f = p.then;
          p.then = null;
          if (f) f();
          else if (p.leave) this.killPed(p);
        } else {
          const step = Math.min(d, WALK * dt);
          p.x += (dx / d) * step;
          p.z += (dz / d) * step;
          p.model.root.rotation.y = Math.atan2(dx, dz);
          speed = WALK;
        }
      }
      p.model.root.position.set(p.x, this.app.cityQuery.groundY(p.x, p.z), p.z);
      p.model.update(dt, speed);
    }
  }

  private killPed(p: Ped): void {
    const i = this.peds.indexOf(p);
    if (i >= 0) this.peds.splice(i, 1);
    this.group.remove(p.model.root);
    p.model.dispose();
    for (const c of this.crowds.values()) {
      const k = c.indexOf(p);
      if (k >= 0) c.splice(k, 1);
    }
  }

  /** Keeps a handful of people at the stops near the player while their lines run. */
  private crowdsNear(focus: THREE.Vector3, minutesOfDay: number): void {
    for (const stop of this.net.stops) {
      const d = Math.hypot(stop.x - focus.x, stop.z - focus.z);
      const live = stop.lines.some((l) => activeWindow(this.net.line(l), minutesOfDay));
      let crowd = this.crowds.get(stop.id);
      if (d > CROWD_R + 30 || !live) {
        if (crowd) {
          for (const p of [...crowd]) this.killPed(p);
          this.crowds.delete(stop.id);
        }
        continue;
      }
      if (d > CROWD_R) continue;
      if (!crowd) {
        crowd = [];
        this.crowds.set(stop.id, crowd);
      }
      // Top up gently (people drift in), up to five.
      const want = 5;
      if (crowd.length < want && Math.random() < 0.6) {
        const k = crowd.length;
        const along = (k - (want - 1) / 2) * 0.95 + (Math.random() - 0.5) * 0.3;
        const x = stop.wx + Math.sin(stop.yaw) * along;
        const z = stop.wz + Math.cos(stop.yaw) * along;
        if (!this.app.cityQuery.walkable(x, z)) continue;
        const p = this.makePed(x, z);
        p.model.root.rotation.y = Math.atan2(-stop.outx, -stop.outz);
        crowd.push(p);
      }
    }
  }

  // ---------------------------------------------------------------- shelters

  private shelters(focus: THREE.Vector3): void {
    for (const s of this.net.stops) {
      const d = Math.hypot(s.x - focus.x, s.z - focus.z);
      const have = this.meshes.get(s.id);
      if (d < 230 && !have) {
        const g = this.buildShelter(s);
        this.meshes.set(s.id, g);
        this.group.add(g);
      } else if (d > 300 && have) {
        this.group.remove(have);
        have.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh && m.userData.own) (m.material as THREE.Material).dispose();
        });
        this.meshes.delete(s.id);
      }
    }
  }

  private box(g: THREE.Group, mat: THREE.Material, w: number, hgt: number, d: number, x: number, y: number, z: number): THREE.Mesh {
    const m = new THREE.Mesh(this.boxGeo, mat);
    m.scale.set(w, hgt, d);
    m.position.set(x, y + hgt / 2, z);
    g.add(m);
    return m;
  }

  private buildShelter(s: BusStop): THREE.Group {
    const g = new THREE.Group();
    const y = this.app.cityQuery.groundY(s.x, s.z);
    g.position.set(s.x, y, s.z);
    // Local frame: +z along the road, +x towards the kerb side's right (out).
    const along = new THREE.Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw));
    g.rotation.y = Math.atan2(along.x, along.z);
    // After this rotation local +z runs along the road and local +x is to its right-hand side;
    // the shelter sits behind the pole, further from the road.
    const side = Math.sign(s.outx * Math.cos(s.yaw) - s.outz * Math.sin(s.yaw)) || 1;
    const back = 1.1 * side;
    this.box(g, this.mats.post, 0.1, 2.7, 0.1, 0, 0, -1.6);
    this.box(g, this.mats.sign, 0.12, 0.5, 0.5, 0, 2.3, -1.6);
    s.lines.forEach((li, i) => {
      const line = this.net.line(li);
      const m = toon({ color: line.color });
      const chip = this.box(g, m, 0.14, 0.2, 0.2, 0, 2.62 + 0.0, -1.6 + (i - (s.lines.length - 1) / 2) * 0.24);
      chip.position.y = 2.75;
      chip.userData.own = true;
    });
    // Shelter: roof, glass back and a bench.
    this.box(g, this.mats.roof, 1.5, 0.1, 3, back, 2.4, 0.4);
    for (const z of [-1, 1.8]) this.box(g, this.mats.post, 0.08, 2.4, 0.08, back - 0.6 * side, 0, z);
    this.box(g, this.mats.glass, 0.05, 1.9, 2.7, back + 0.65 * side, 0.3, 0.4);
    this.box(g, this.mats.bench, 0.4, 0.08, 1.7, back + 0.35 * side, 0.45, 0.4);
    return g;
  }

  // ----------------------------------------------------------------- places

  /** Next buses and timetable of a stop as text rows (map and shelter panels). */
  timetable(stopId: number, minutesOfDay: number): string[] {
    const stop = this.net.stop(stopId);
    return stop.lines.map((id) => {
      const l = this.net.line(id);
      const w = activeWindow(l, minutesOfDay);
      const hrs = l.service.map((x) => `${clockLabel(x.from)}–${clockLabel(x.to)}`);
      return `${l.code} ${l.name}: ${w ? `every ${w.headway} min` : 'not running now'} (${hrs[0]}${hrs.length > 1 ? '…' : ''})`;
    });
  }

  /** The bus the player rides, for the HUD and the map. */
  get ridingBus(): { line: BusLine; next: BusStop } | null {
    const b = this.ridden;
    if (!b || !this.drive.riding) return null;
    return { line: b.line, next: this.net.stop(b.line.stops[b.idx]) };
  }

  /** Where the live buses are (map markers). */
  positions(): { line: BusLine; x: number; z: number }[] {
    return this.buses.map((b) => ({ line: b.line, x: b.v.body.x, z: b.v.body.z }));
  }

  dispose(): void {
    this.hideBar();
    for (const p of [...this.peds]) this.killPed(p);
    for (const b of this.buses) {
      if (b.v && this.sys.vehicles.includes(b.v) && !b.player) this.sys.remove(b.v);
    }
    this.buses = [];
    for (const g of this.meshes.values()) this.group.remove(g);
    this.meshes.clear();
    this.app.scene.remove(this.group);
    this.boxGeo.dispose();
  }
}

void pointAt;

import * as THREE from 'three';
import type { App } from '@/App';
import type { GameSession } from '@/world/GameSession';
import type { Interactable } from '@/world/Sandbox';
import type { PlayerVehicle } from '@/world/PlayerVehicle';
import { Vehicle } from '@/world/vehicles/Vehicle';
import { Driver } from '@/world/vehicles/Driver';
import { VEHICLE_BY_ID } from '@/world/vehicles/catalog';
import { pointAt, type Lane } from '@/world/roads/RoadNet';
import { taxiFare, TAXI_WAIT_MIN } from '@/data/transit';
import { DestinationScreen, type DestProbe } from '@/ui/screens/DestinationScreen';

/** Rear door on the kerb side (right-hand traffic). */
const DOOR = 3;
/** Seconds a cab waits at the kerb before giving up on you. */
export const TAXI_BOARD_LIMIT = 45;
/** Seconds you get to choose a destination once inside. */
export const TAXI_CHOOSE_LIMIT = 40;

export type TaxiState = 'idle' | 'coming' | 'waiting' | 'choosing' | 'trip' | 'dropping' | 'leaving';

/**
 * The taxi app's service: a cab drives to the player, lets them in, takes
 * them where they choose on the map (and be paid for), drops them at the kerb
 * and leaves. The bot driver follows the traffic rules like any other car.
 */
export class TaxiService {
  state: TaxiState = 'idle';
  v: Vehicle | null = null;
  private drv: Driver | null = null;
  private fare = 0;
  private wait = 0;
  private timer = 0;
  private hornT = 0;
  private enterIt: Interactable;

  constructor(
    private app: App,
    private session: GameSession,
    private drive: PlayerVehicle,
  ) {
    this.enterIt = {
      id: 'taxi:enter',
      position: new THREE.Vector3(),
      radius: 3.6,
      verb: 'Get in',
      label: 'Your taxi',
      enabled: () => this.state === 'waiting' && this.drive.phase === 'foot' && !!this.v,
      onInteract: () => this.getIn(),
    };
  }

  private get sys() {
    return this.app.world.vehicles;
  }
  private get net() {
    return this.app.world.roads;
  }

  /** Seconds until the cab arrives (rough), or null when none is coming. */
  get eta(): number | null {
    if (this.state !== 'coming' || !this.drv) return null;
    return Math.max(5, Math.round(this.drv.remaining / 9));
  }

  interactables(): Interactable[] {
    if (this.v && this.state === 'waiting') {
      this.drive.doorSpot(this.v, DOOR, this.enterIt.position);
      this.enterIt.label = `Your taxi · leaves in ${Math.max(0, Math.ceil(TAXI_BOARD_LIMIT - this.wait))} s`;
    }
    return [this.enterIt];
  }

  /** Calls a cab to the nearest road. Returns an error message, or null when it is on its way. */
  call(): string | null {
    if (this.state !== 'idle') return 'You already have a taxi on the way.';
    if (this.drive.phase !== 'foot') return 'Get out of the vehicle first.';
    const sb = this.app.sandbox;
    if (!sb) return 'No signal.';
    const p = sb.position;
    const near = this.net.nearestLane(p.x, p.z, 45);
    if (!near) return 'No road nearby. Walk to a street and try again.';
    const q = pointAt(near.lane, Math.min(near.lane.len - 6, Math.max(6, near.s)));
    // A cab somewhere out of sight on the road network.
    let spawn: { lane: { lane: Lane; s: number } } | null = null;
    for (let i = 0; i < 40 && !spawn; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = 260 + Math.random() * 180;
      const c = this.net.nearestLane(p.x + Math.cos(a) * d, p.z + Math.sin(a) * d, 50);
      if (!c || c.lane.len < 40) continue;
      const sp = pointAt(c.lane, Math.min(c.lane.len - 10, Math.max(10, c.s)));
      if (Math.hypot(sp.x - p.x, sp.z - p.z) < 200 || this.sys.near(sp.x, sp.z, 12).length) continue;
      if (!this.net.routeDrive(sp.x, sp.z, q.x, q.z, sp.tx, sp.tz, near.lane.id)) continue;
      spawn = { lane: c };
    }
    if (!spawn?.lane) return 'No taxis are free right now. Try again in a moment.';
    const lane = spawn.lane.lane;
    const s0 = pointAt(lane, Math.min(lane.len - 10, Math.max(10, spawn.lane.s)));
    const spec = VEHICLE_BY_ID.cab;
    const v = new Vehicle(spec, { primary: spec.palette[0], secondary: spec.palette[0] }, s0.x, s0.z, Math.atan2(s0.tx, s0.tz), 0.8);
    v.occupant = 'ai';
    v.service = true;
    v.engineOn = true;
    v.body.vx = s0.tx * lane.speed * 0.5;
    v.body.vz = s0.tz * lane.speed * 0.5;
    this.sys.add(v);
    const drv = new Driver(this.net, Math.random);
    this.sys.drivers.set(v, drv);
    if (!drv.goTo(v, { x: q.x, z: q.z, lane: near.lane.id }) || drv.state === 'lost') {
      this.sys.remove(v);
      return 'No taxis are free right now. Try again in a moment.';
    }
    this.v = v;
    this.drv = drv;
    this.state = 'coming';
    this.wait = 0;
    const mins = Math.max(TAXI_WAIT_MIN, Math.round(drv.remaining / 9 / 6));
    this.app.notify.toast({ kind: 'success', title: 'Taxi on the way', body: `Bay Cabs: about ${mins} min. Wait by the road.`, icon: 'car' });
    return null;
  }

  /** Calls the cab off. */
  cancel(): void {
    if (this.state === 'coming' || this.state === 'waiting') {
      this.app.notify.toast({ kind: 'info', title: 'Taxi cancelled', silent: true });
      this.leave();
    }
  }

  private getIn(): void {
    const v = this.v;
    if (!v || this.state !== 'waiting') return;
    this.state = 'choosing';
    v.view?.openDoor(DOOR, true);
    this.app.audio.play('doorOpen');
    this.drive.board(v, DOOR, () => {
      v.view?.openDoor(DOOR, false);
      this.app.audio.play('doorClose');
      this.pickDestination();
    });
  }

  /** Where would the cab stop for this map point, and what would it cost? */
  private probe(x: number, z: number): DestProbe | null {
    const v = this.v;
    if (!v) return null;
    const near = this.net.nearestLane(x, z, 22);
    if (!near || near.lane.type === 'dirt') return null;
    const q = pointAt(near.lane, Math.min(near.lane.len - 6, Math.max(6, near.s)));
    const b = v.body;
    const r = this.net.routeDrive(b.x, b.z, q.x, q.z, Math.sin(b.yaw), Math.cos(b.yaw), near.lane.id);
    if (!r) return null;
    const seg = this.app.city.roads[near.lane.seg];
    return { x: q.x, z: q.z, name: `${seg.name} · ${this.app.cityQuery.district(q.x, q.z).name}`, distance: r.length, price: taxiFare(r.length), eta: r.eta };
  }

  private pickDestination(): void {
    const v = this.v;
    if (!v) return;
    this.app.screens.push(
      new DestinationScreen({
        title: 'Where to?',
        from: { x: v.body.x, z: v.body.z },
        probe: (x, z) => this.probe(x, z),
        money: () => this.session.data.money,
        limit: TAXI_CHOOSE_LIMIT,
        onConfirm: (d) => this.go(d),
        onCancel: (timedOut) => {
          if (timedOut) this.app.notify.toast({ kind: 'info', title: 'The driver lost patience', body: 'You took too long to choose. Out you get.', icon: 'car' });
          this.dropOff(false);
        },
      }),
      'zoom',
    );
  }

  private go(d: DestProbe): void {
    const v = this.v;
    const drv = this.drv;
    if (!v || !drv) return;
    if (this.session.data.money < d.price) return this.dropOff(false);
    this.session.addMoney(-d.price);
    this.fare = d.price;
    this.app.audio.play('money');
    const near = this.net.nearestLane(d.x, d.z, 22);
    drv.goTo(v, { x: d.x, z: d.z, lane: near?.lane.id });
    this.state = 'trip';
    this.app.notify.toast({ kind: 'info', title: 'On our way', body: `${d.name} · fare paid`, icon: 'car', duration: 3 });
  }

  /** Stops, lets the player out at the kerb, and leaves. */
  private dropOff(arrived: boolean): void {
    const v = this.v;
    if (!v) return;
    this.state = 'dropping';
    const b = v.body;
    const rx = -Math.cos(b.yaw);
    const rz = Math.sin(b.yaw);
    const spot = this.app.sandbox!.freeSpot(b.x + rx * (b.hw + 2.4), b.z + rz * (b.hw + 2.4));
    v.view?.openDoor(DOOR, true);
    this.app.audio.play('doorOpen');
    this.drive.alight(v, DOOR, new THREE.Vector3(spot.x, 0, spot.z), () => {
      v.view?.openDoor(DOOR, false);
      this.app.audio.play('doorClose');
      this.timer = 2.5;
      if (arrived) this.app.notify.toast({ kind: 'success', title: 'You have arrived', body: `Fare ${this.fare} paid. Thanks for riding with Bay Cabs.`, icon: 'pin' });
    });
  }

  private leave(): void {
    const v = this.v;
    const drv = this.drv;
    this.state = 'leaving';
    this.timer = 0;
    if (v && drv) {
      drv.state = 'drive';
      drv.dest = null;
      drv.joinNearest(v);
    }
  }

  update(dt: number, focus: THREE.Vector3): void {
    const v = this.v;
    if (!v) return;
    if (this.state === 'idle') return;
    if (!this.sys.vehicles.includes(v) || v.condition !== 'ok') {
      if (this.drive.riding) this.drive.forceOut();
      this.v = null;
      this.drv = null;
      this.state = 'idle';
      if (v.condition !== 'ok') this.app.notify.toast({ kind: 'warning', title: 'The taxi broke down', body: 'No charge. Call another one.', icon: 'car' });
      return;
    }
    // A stopped taxi always flashes its hazards.
    v.hazard = v.speed < 0.5 && this.state !== 'leaving' ? true : this.state === 'leaving' && v.speed < 0.5;
    const drv = this.drv!;
    if (this.hornT > 0) {
      this.hornT -= dt;
      v.horn = this.hornT > 0;
    }
    switch (this.state) {
      case 'coming':
        if (drv.state === 'arrived' && v.speed < 1) {
          this.state = 'waiting';
          this.wait = 0;
          this.app.audio.play('notify');
          this.app.notify.toast({ kind: 'success', title: 'Your taxi is here', body: 'Walk up to the rear door and get in.', icon: 'car' });
        }
        break;
      case 'waiting': {
        this.wait += dt;
        v.controls.brake = 1;
        v.controls.handbrake = true;
        if (this.wait > TAXI_BOARD_LIMIT - 10 && this.wait - dt <= TAXI_BOARD_LIMIT - 10) {
          this.hornT = 0.6;
          this.app.notify.toast({ kind: 'warning', title: 'Your taxi is about to leave', body: '10 seconds to get in.', icon: 'car', duration: 3 });
        }
        if (this.wait > TAXI_BOARD_LIMIT) {
          this.app.notify.toast({ kind: 'info', title: 'The taxi left', body: 'You took too long. Traffic was piling up behind it.', icon: 'car' });
          this.leave();
        }
        break;
      }
      case 'choosing':
        v.controls.brake = 1;
        v.controls.handbrake = true;
        break;
      case 'trip':
        if (!this.drive.riding) {
          this.leave();
          break;
        }
        if (drv.state === 'arrived' && v.speed < 0.8) this.dropOff(true);
        break;
      case 'dropping':
        v.controls.brake = 1;
        v.controls.handbrake = true;
        if (!this.drive.walking && this.drive.phase === 'foot') {
          this.timer -= dt;
          if (this.timer <= 0) this.leave();
        }
        break;
      case 'leaving':
        if (Math.hypot(v.body.x - focus.x, v.body.z - focus.z) > 140) {
          this.sys.remove(v);
          this.v = null;
          this.drv = null;
          this.state = 'idle';
        }
        break;
    }
  }

  /** Interact while seated: the cab is on its way. */
  onPress(game: string[]): boolean {
    if (!this.drive.riding || this.state !== 'trip') return false;
    if (game.includes('interact')) {
      this.app.notify.toast({ kind: 'info', title: 'Please stay seated', body: 'The taxi will stop at your destination.', silent: true, duration: 2 });
      return true;
    }
    return false;
  }

  dispose(): void {
    if (this.v && this.sys.vehicles.includes(this.v)) this.sys.remove(this.v);
    this.v = null;
  }
}

void pointAt;

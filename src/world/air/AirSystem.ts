import * as THREE from 'three';
import type { App } from '@/App';
import type { Interactable } from '@/world/Sandbox';
import type { CrimeKind, Wanted } from '@/world/crime/Wanted';
import type { EngineVoice } from '@/core/Audio';
import { AIRCRAFT_BY_ID, aircraftName, type AircraftSpec } from './aircraft';
import { newFlight, stepFlight, type FlightEnv, type FlightEvent, type FlightInput, type FlightState } from './flight';
import { AircraftView } from '@/render/air/AircraftView';
import { HALF } from '@/world/map/layout';
import { makeGlowTexture } from '@/render/Textures';

let glow: THREE.Texture | null = null;
const glowTex = (): THREE.Texture => (glow ??= makeGlowTexture(4));

export interface AirHost {
  readonly pos: THREE.Vector3;
  heading: number;
  setVisible(v: boolean): void;
  /** On foot and free to act. */
  canBoard(): boolean;
  crime(kind: CrimeKind, x: number, z: number, bonus: number): void;
  hurt(n: number, cause: string): void;
  explode(x: number, y: number, z: number, damage: number, radius: number): void;
  shake(k: number): void;
  readonly wanted: Wanted;
}

export type Role = 'parked' | 'player' | 'police' | 'flyover' | 'airline' | 'fighter';

let nextCraft = 1;

/** What counts as an engine on an aircraft: its jets, or its propellers. */
export function engineSlots(c: Craft): { x: number; y: number; z: number; len?: number }[] {
  return c.spec.jets.length ? c.spec.jets : c.spec.props;
}

/** One aircraft in the world. */
export class Craft {
  readonly view: AircraftView;
  readonly st: FlightState;
  stolen = false;
  /** Seconds since it burned out (removed later). */
  wreckT = -1;
  voice: EngineVoice | null = null;
  stick = { roll: 0, pitch: 0, yaw: 0, flaps: 0 };
  siren = false;
  spot = false;
  /** AI target (police and flyovers). */
  goal = new THREE.Vector3();
  /** What a police helicopter faces and lights up once it is on station. */
  look = new THREE.Vector3();
  hasLook = false;
  life = 0;
  readonly boardIt: Interactable;
  /** Moved by someone else (an airline's autopilot): no physics here. */
  driven = false;
  /** AI pilot (fighters): gives the stick input each frame. */
  pilot: ((c: Craft, dt: number) => FlightInput) | null = null;
  /** Health of each jet engine (0 = gone), for aircraft that can lose them. */
  engines: number[] | null = null;
  /** On fire (seconds burning; -1 = not). */
  fire = -1;
  /** Called once when it crashes. */
  onCrash: (() => void) | null = null;
  /** Shot down and falling: horizontal velocity, spin and the seconds since it began. */
  fall: { vx: number; vz: number; spin: number; t: number; explode: boolean } | null = null;
  /** Rotor health, seconds since it bent (−1 = straight), tail rotor shot out. */
  rotorHp = 100;
  bentT = -1;
  tailOut = false;
  tailT = 0;
  readonly id = nextCraft++;

  constructor(
    readonly spec: AircraftSpec,
    public role: Role,
    x: number,
    y: number,
    z: number,
    yaw: number,
    livery: [number, number],
    /** Where it lives (parked craft return here). */
    readonly home: { x: number; z: number; yaw: number } | null,
  ) {
    this.view = new AircraftView(spec, livery);
    this.st = newFlight(x, y, z, yaw);
    this.boardIt = {
      id: `air:${spec.id}:${Math.round(x)}:${Math.round(z)}`,
      position: new THREE.Vector3(),
      radius: 3.2,
      verb: 'Board',
      label: aircraftName(spec),
      enabled: () => false,
      onInteract: () => {},
    };
  }

  /** The boarding door's step in world space. */
  doorSpot(out: THREE.Vector3): THREE.Vector3 {
    const d = this.spec.doors.find((x) => x.boarding) ?? this.spec.doors[0];
    const lx = d.kind === 'canopy' ? 2.2 : d.side * (this.spec.cls === 'heavy' ? 4.2 : this.spec.cls === 'airliner' ? 2.8 : this.spec.cls === 'bizjet' ? 2.6 : 1.9);
    const lz = d.kind === 'stair' ? (d.z0 + d.z1) / 2 : (d.z0 + d.z1) / 2;
    const s = this.st;
    const c = Math.cos(s.yaw);
    const n = Math.sin(s.yaw);
    return out.set(s.x + lx * c + lz * n, s.y, s.z - lx * n + lz * c);
  }

  dispose(): void {
    this.voice?.stop();
    this.view.dispose();
  }
}

/** Parked aircraft at Cutter Field and in the marina. */
const PARKED: { id: string; x: number; z: number; yaw: number; water?: boolean }[] = [
  { id: 'skylark', x: 236, z: -628, yaw: Math.PI },
  { id: 'arrowhawk', x: 268, z: -628, yaw: Math.PI },
  { id: 'arrowhawk', x: 300, z: -628, yaw: Math.PI },
  { id: 'vantage', x: 342, z: -626, yaw: Math.PI },
  { id: 'hawkeye', x: 404, z: -630, yaw: Math.PI },
  { id: 'pelican', x: 560, z: 660, yaw: 5.11, water: true },
];

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/**
 * Aircraft: parked planes you can steal, the one you fly, the police
 * helicopter that joins big pursuits, and airliners passing overhead.
 */
export class AirSystem {
  readonly crafts: Craft[] = [];
  /** The aircraft the player is in (boarding, flying or leaving). */
  mine: Craft | null = null;
  phase: 'foot' | 'boarding' | 'flying' | 'leaving' = 'foot';
  private phaseT = 0;
  private group = new THREE.Group();
  private shadow: THREE.Mesh;
  private env: FlightEnv;
  private flyoverT = 40 + Math.random() * 60;
  private heliT = 0;
  private lastP = new THREE.Vector3();
  private chase = { x: 0, z: 1 };
  private aim = new THREE.Vector3();
  /** Seconds the pursuit has been at four stars or more (air support takes a while). */
  private bigT = 0;
  private pool: THREE.Mesh;
  private gearSaid = true;
  private hinted = false;
  private tmp = new THREE.Vector3();
  /** Extra star for the next theft (set by missions that want a quiet getaway: 0 = default). */
  theftBonus = 0;

  constructor(
    private app: App,
    private host: AirHost,
  ) {
    const q = app.cityQuery;
    this.env = {
      groundY: (x, z) => q.groundY(x, z),
      isWater: (x, z) => !q.walkable(x, z),
      solidTop: (x, z, r) => {
        const c = q.buildingAt(x, z, r);
        return c ? (c.h ?? 6) : null;
      },
      half: HALF,
    };
    const sg = new THREE.CircleGeometry(1, 20);
    sg.rotateX(-Math.PI / 2);
    this.shadow = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.28, depthWrite: false }));
    this.shadow.renderOrder = 2;
    this.group.add(this.shadow);
    const pg = new THREE.CircleGeometry(6, 24);
    pg.rotateX(-Math.PI / 2);
    this.pool = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ map: glowTex(), color: 0xfff1c8, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.pool.visible = false;
    this.pool.renderOrder = 3;
    this.group.add(this.pool);
    app.scene.add(this.group);
    for (const p of PARKED) this.spawnParked(p);
  }

  private spawnParked(p: (typeof PARKED)[number]): Craft {
    const spec = AIRCRAFT_BY_ID[p.id];
    const livery = spec.liveries[(Math.abs(Math.round(p.x * 7 + p.z)) % spec.liveries.length) | 0];
    const c = new Craft(spec, 'parked', p.x, 0, p.z, p.yaw, livery, { x: p.x, z: p.z, yaw: p.yaw });
    if (p.water) c.st.afloat = true;
    c.boardIt.enabled = () => this.phase === 'foot' && c.wreckT < 0 && c.st.ground && c.st.speed < 1 && c.role !== 'police' && c.role !== 'flyover' && this.host.canBoard();
    c.boardIt.onInteract = () => this.board(c);
    this.add(c);
    return c;
  }

  /**
   * A mission needs this aircraft type ready: the nearest parked one (or a
   * new one) is reset where it belongs, or at `at`. `lent`: taking it isn't theft.
   */
  stage(id: string, at: { x: number; z: number; yaw: number; water?: boolean } | null, lent: boolean): Craft | null {
    const spec = AIRCRAFT_BY_ID[id];
    if (!spec) return null;
    const near = at ?? PARKED.find((p) => p.id === id) ?? null;
    let c = this.crafts.filter((x) => x.spec.id === id && x.role === 'parked' && x !== this.mine).sort((a, b) => (near ? Math.hypot(a.st.x - near.x, a.st.z - near.z) - Math.hypot(b.st.x - near.x, b.st.z - near.z) : 0))[0];
    const home = at ?? c?.home ?? near;
    if (!c || c.wreckT >= 0) {
      if (!home) return null;
      if (c) this.remove(c);
      c = this.spawnParked({ id, x: home.x, z: home.z, yaw: home.yaw, water: at?.water ?? PARKED.find((p) => p.id === id && Math.hypot(p.x - home.x, p.z - home.z) < 5)?.water });
    } else if (home) {
      const st = newFlight(home.x, 0, home.z, home.yaw);
      Object.assign(c.st, st);
      if (at?.water ?? PARKED.find((p) => p.id === id && Math.hypot(p.x - home.x, p.z - home.z) < 5)?.water) c.st.afloat = true;
    }
    c.stolen = lent;
    c.wreckT = -1;
    return c;
  }

  /** Puts an aircraft in the world (airliners, fighters). */
  addCraft(c: Craft): void {
    this.add(c);
  }

  /** Takes one away for good. */
  removeCraft(c: Craft): void {
    if (c === this.mine) this.forceOut();
    this.remove(c);
  }

  /** The player sits in it as a passenger: hidden, carried along, no controls. */
  ride(c: Craft): void {
    if (this.phase !== 'foot') return;
    this.mine = c;
    this.phase = 'flying';
    this.host.setVisible(false);
  }

  /** Stepping off at the end of a flight (or out of a jetway). */
  disembark(x: number, z: number, heading: number): void {
    if (!this.mine) return;
    this.mine = null;
    this.phase = 'foot';
    this.host.pos.set(x, 0, z);
    this.host.heading = heading;
    this.host.setVisible(true);
  }

  /** The aircraft the player is in becomes theirs to fly. */
  takeControl(c: Craft): void {
    this.mine = c;
    this.phase = 'flying';
    c.role = 'player';
    c.driven = false;
    c.stolen = true;
    c.st.engineOn = true;
    this.gearSaid = c.st.gearDown;
    this.host.setVisible(false);
  }

  /** Riding along, not flying. */
  get passenger(): boolean {
    return !!this.mine && this.mine.role === 'airline' && this.phase === 'flying';
  }

  private add(c: Craft): void {
    this.crafts.push(c);
    this.group.add(c.view.root);
  }

  private remove(c: Craft): void {
    const i = this.crafts.indexOf(c);
    if (i >= 0) this.crafts.splice(i, 1);
    c.dispose();
  }

  get flying(): boolean {
    return this.phase === 'flying' || this.phase === 'boarding' || this.phase === 'leaving';
  }

  /** In the air (not just sat in a cockpit on the ground). */
  get airborne(): boolean {
    return !!this.mine && this.phase === 'flying' && !this.mine.st.ground;
  }

  /** Height above the ground of the player's aircraft. */
  get altitude(): number {
    const m = this.mine;
    return m ? Math.max(0, m.st.y - this.env.groundY(m.st.x, m.st.z)) : 0;
  }

  interactables(): Interactable[] {
    const out: Interactable[] = [];
    for (const c of this.crafts) {
      if (c.role !== 'parked' && c.role !== 'player') continue;
      if (c === this.mine) continue;
      c.doorSpot(c.boardIt.position);
      c.boardIt.label = `${aircraftName(c.spec)}${c.stolen ? '' : ' · theft: ' + '★'.repeat(Math.min(5, 4 + c.spec.heat + this.theftBonus))}`;
      out.push(c.boardIt);
    }
    return out;
  }

  // ------------------------------------------------------------ boarding

  private board(c: Craft): void {
    if (this.phase !== 'foot') return;
    this.mine = c;
    this.phase = 'boarding';
    this.phaseT = 0;
    c.role = 'player';
    c.view.openDoor(c.view.boardingDoor, true);
    this.app.audio.play('doorOpen');
    const d = c.doorSpot(this.tmp);
    this.host.heading = Math.atan2(d.x - this.host.pos.x, d.z - this.host.pos.z);
    if (!c.stolen) {
      c.stolen = true;
      // The tower sees everything on the apron: this always gets called in.
      this.host.crime('planeTheft', c.st.x, c.st.z, c.spec.heat + this.theftBonus);
    }
  }

  /** Climb out (on the ground or on a jetty, stopped). */
  private leave(): void {
    const c = this.mine;
    if (!c || this.phase !== 'flying') return;
    const s = c.st;
    if (!s.ground || s.speed > 2.5) {
      this.app.notify.toast({ kind: 'warning', title: 'Not now', body: 'Stop on the ground first.', icon: 'plane' });
      return;
    }
    const spot = c.doorSpot(this.tmp);
    if (!this.app.cityQuery.walkable(spot.x, spot.z)) {
      this.app.notify.toast({ kind: 'warning', title: 'Nowhere to step', body: 'Taxi up to a dock or a beach first.', icon: 'plane' });
      return;
    }
    this.phase = 'leaving';
    this.phaseT = 0;
    s.engineOn = false;
    c.view.openDoor(c.view.boardingDoor, true);
    this.app.audio.play('doorOpen');
  }

  /** Thrown out by a blackout, an arrest or a respawn. */
  forceOut(): void {
    const c = this.mine;
    if (!c) return;
    c.view.openDoor('all', false);
    if (c.wreckT < 0 && c.role !== 'airline') {
      c.st.engineOn = false;
      c.role = 'parked';
    }
    this.mine = null;
    this.phase = 'foot';
    this.host.setVisible(true);
  }

  onPress(game: string[]): boolean {
    const c = this.mine;
    if (!c || this.phase !== 'flying') return false;
    if (c.role === 'airline') {
      if (game.includes('interact')) this.app.notify.toast({ kind: 'info', title: 'Seat belt sign is on', body: 'Stay in your seat until the aircraft is at the gate.', icon: 'plane', duration: 3 });
      return true;
    }
    if (game.includes('interact')) {
      this.leave();
      return true;
    }
    if (game.includes('siren')) {
      if (c.spec.vtol) {
        c.siren = !c.siren;
        c.spot = c.siren;
      } else if (c.spec.retract) {
        if (c.st.ground) this.app.notify.toast({ kind: 'warning', title: 'Weight on wheels', body: 'The gear only comes up in the air.', icon: 'plane' });
        else {
          c.st.gearDown = !c.st.gearDown;
          this.app.audio.play('tick', { pitch: 0.7 });
        }
      }
      return true;
    }
    if (game.includes('engine')) {
      c.st.engineOn = !c.st.engineOn;
      this.app.audio.play(c.st.engineOn ? 'start' : 'tick');
      return true;
    }
    return game.includes('handbrake') || game.includes('sprint');
  }

  // ------------------------------------------------------------ update

  update(dt: number, focus: THREE.Vector3, blocked: boolean): void {
    const app = this.app;
    const listener = focus;
    const mine = this.mine;
    // Boarding: the door opens, you climb in, it shuts behind you.
    if (mine && this.phase === 'boarding') {
      this.phaseT += dt;
      const d = mine.doorSpot(this.tmp);
      const k = Math.min(1, dt * 3);
      this.host.pos.x += (d.x - this.host.pos.x) * k;
      this.host.pos.z += (d.z - this.host.pos.z) * k;
      if (this.phaseT > 1.1) {
        this.host.setVisible(false);
        mine.view.openDoor('all', false);
        app.audio.play('doorClose');
        mine.st.engineOn = true;
        app.audio.play('start');
        this.phase = 'flying';
        this.gearSaid = mine.st.gearDown;
        if (!this.hinted) {
          this.hinted = true;
          app.notify.toast({
            kind: 'info',
            title: aircraftName(mine.spec),
            body: mine.spec.vtol ? 'W/S tilt · A/D turn · Space climb · Shift descend · G lights · E get out' : 'W/S throttle · A/D bank · Space pull up · Shift push down · G gear · E get out',
            icon: 'plane',
            duration: 9,
          });
        }
      }
    } else if (mine && this.phase === 'leaving') {
      this.phaseT += dt;
      if (this.phaseT > 0.8 && this.phaseT - dt <= 0.8) {
        const d = mine.doorSpot(this.tmp);
        this.host.pos.set(d.x, 0, d.z);
        this.host.heading = mine.st.yaw + Math.PI / 2;
        this.host.setVisible(true);
      }
      if (this.phaseT > 1.6) {
        mine.view.openDoor('all', false);
        app.audio.play('doorClose');
        mine.role = 'parked';
        this.mine = null;
        this.phase = 'foot';
      }
    }

    // Police helicopter in big pursuits.
    this.updatePoliceHeli(dt, focus);
    // Airliners passing high overhead now and then.
    this.flyoverT -= dt;
    if (this.flyoverT <= 0) {
      this.flyoverT = 120 + Math.random() * 160;
      this.spawnFlyover(focus);
    }

    for (const c of [...this.crafts]) {
      const s = c.st;
      let input: FlightInput = { throttle: 0, roll: 0, pitch: 0, lift: 0, brake: true };
      if (c === mine && this.phase === 'flying' && !blocked && !c.driven) input = this.playerInput(c);
      else if (c.pilot && c.wreckT < 0) input = c.pilot(c, dt);
      else if (c.role === 'police' || c.role === 'flyover') input = this.aiInput(c, dt);
      if (c.engines && c.wreckT < 0 && !c.driven) this.engineTrouble(c, input, dt);
      if (c.spec.vtol && c.wreckT < 0 && !c.driven && !c.fall) this.rotorTrouble(c, input, dt);
      if (c.wreckT >= 0) {
        c.wreckT += dt;
        if (c.wreckT > 90 && c !== mine && Math.hypot(s.x - focus.x, s.z - focus.z) > 160) {
          this.remove(c);
          const home = c.home;
          const p = home && PARKED.find((q) => Math.hypot(q.x - home.x, q.z - home.z) < 1);
          if (p) this.spawnParked(p);
          continue;
        }
      } else if (c.driven) {
        // Flown by the airline: the autopilot has already placed it.
      } else if (c.fall) {
        this.stepFall(c, dt);
      } else {
        const before = s.ground;
        const ev = stepFlight(c.spec, s, input, dt, this.env);
        if (c === mine) this.playerEvents(c, ev, before);
        else if (ev.includes('crash')) this.wreck(c);
      }
      // Stick and surfaces follow the input smoothly.
      const k = Math.min(1, dt * 6);
      c.stick.roll += (input.roll - c.stick.roll) * k;
      c.stick.pitch += (input.pitch - c.stick.pitch) * k;
      c.stick.yaw += ((s.ground ? input.roll : input.roll * 0.4) - c.stick.yaw) * k;
      const wantFlaps = !c.spec.vtol && s.gearDown && (s.ground ? s.speed < c.spec.flight.rotate * 1.05 : s.speed < c.spec.flight.stall * 1.6) ? 1 : 0;
      c.stick.flaps += (wantFlaps - c.stick.flaps) * Math.min(1, dt * 0.8);
      // Belly on the ground when the gear is up.
      const legs = c.spec.gear.reduce((a, g) => Math.max(a, g.r + g.len), 0);
      const heave = s.ground && !s.afloat ? -(1 - s.gearK) * legs * 0.92 : s.afloat ? -0.25 : 0;
      const bob = s.afloat ? Math.sin(performance.now() / 700 + s.x) * 0.06 : 0;
      c.view.update(dt, {
        x: s.x,
        y: s.y,
        z: s.z,
        yaw: s.yaw,
        pitch: s.pitch,
        roll: s.roll + bob,
        heave,
        rpm: s.rpm,
        throttle: c.spec.vtol ? Math.abs(input.lift) * 0.5 + 0.5 : c.engines ? s.throttle * this.thrustLeft(c) : s.throttle,
        gearK: s.gearK,
        roll_speed: s.ground && !s.afloat ? s.speed : 0,
        stick: c.stick,
        engineOn: s.engineOn,
        siren: c.siren,
        spot: c.spot,
        aim: c.spot && c.hasLook ? this.aim : null,
      });
      // Smoke from a hurt airframe.
      if (c.wreckT < 0 && s.health < 55 && Math.random() < dt * (60 - s.health) * 0.3) app.world.vehicles.fx.emit('darkSmoke', s.x, s.y + c.spec.height * 0.6, s.z, -Math.sin(s.yaw) * 2, 1, -Math.cos(s.yaw) * 2, 1.2);
      if (c.wreckT >= 0 && c.wreckT < 40 && Math.random() < dt * 8) app.world.vehicles.fx.emit('darkSmoke', s.x + (Math.random() - 0.5) * 3, s.y + 1.5, s.z + (Math.random() - 0.5) * 3, 0, 2.5, 0, 2);
      if (c.engines && c.wreckT < 0) this.engineSmoke(c, dt);
      // Show only what's near enough to see.
      c.view.root.visible = Math.hypot(s.x - focus.x, s.z - focus.z) < (c.spec.length > 30 ? 1100 : 650) || c.role === 'flyover';
      this.sound(c, listener, input);
    }

    // The ground shadow tells you how high you are.
    const m = this.mine;
    if (m && this.phase === 'flying' && !m.st.ground) {
      const gy = this.env.groundY(m.st.x, m.st.z);
      const alt = m.st.y - gy;
      this.shadow.visible = alt < 260;
      this.shadow.position.set(m.st.x, gy + 0.08, m.st.z);
      this.shadow.scale.setScalar(Math.max(1, m.spec.span * 0.42) * (1 + alt / 300));
      (this.shadow.material as THREE.MeshBasicMaterial).opacity = 0.3 * (1 - alt / 280);
    } else this.shadow.visible = false;

    if (mine && this.phase === 'flying') {
      this.host.pos.set(mine.st.x, 0, mine.st.z);
      this.host.heading = mine.st.yaw;
    }
  }

  private playerInput(c: Craft): FlightInput {
    const input = this.app.input;
    const pad = input.padTriggers;
    const up = Math.max(input.isDown('moveUp') ? 1 : 0, pad.r);
    const down = Math.max(input.isDown('moveDown') ? 1 : 0, pad.l);
    let roll = 0;
    if (input.isDown('moveLeft')) roll += 1;
    if (input.isDown('moveRight')) roll -= 1;
    if (input.device === 'gamepad') roll = clamp(roll - input.padAxes.lx, -1, 1);
    const pull = input.isDown('handbrake') ? 1 : 0;
    const push = input.isDown('sprint') ? 1 : 0;
    const ry = input.device === 'gamepad' ? -input.padAxes.ry : 0;
    const pitch = clamp(pull - push + ry, -1, 1);
    const s = c.st;
    if (c.spec.vtol) return { throttle: up - down, roll, pitch: 0, lift: pitch, brake: false };
    // On the ground with the throttle closed, S is the wheel brake.
    const brake = s.ground && down > 0 && s.throttle < 0.05;
    return { throttle: up - down, roll, pitch, lift: 0, brake };
  }

  private playerEvents(c: Craft, ev: FlightEvent[], wasGround: boolean): void {
    const app = this.app;
    const s = c.st;
    for (const e of ev) {
      if (e === 'takeoff') app.audio.play('whoosh', { volume: 0.5, pitch: 0.6 });
      if (e === 'land') {
        app.audio.play('land', { volume: 0.8 });
        this.host.shake(0.25);
      }
      if (e === 'splashdown') app.audio.play('splash');
      if (e === 'belly') {
        app.audio.play('crash', { volume: 0.8 });
        this.host.shake(0.8);
        app.notify.toast({ kind: 'warning', title: 'Belly landing', body: 'Forgot something? The gear was up.', icon: 'plane' });
      }
      if (e === 'stall') {
        app.audio.play('alarm', { volume: 0.5 });
        app.notify.toast({ kind: 'warning', title: 'Stall!', body: 'Nose down and open the throttle to get your speed back.', icon: 'plane', duration: 3 });
      }
      if (e === 'gear') app.audio.play('thud', { volume: 0.4, pitch: 0.7 });
      if (e === 'edge' && Math.random() < 0.02) app.notify.toast({ kind: 'info', title: 'Tower', body: 'Turn back, you are leaving the bay.', icon: 'plane', duration: 3 });
      if (e === 'crash') this.wreck(c);
    }
    if (!wasGround && !s.ground && s.gearDown !== this.gearSaid) {
      this.gearSaid = s.gearDown;
      app.notify.toast({ kind: 'info', title: s.gearDown ? 'Gear down' : 'Gear up', icon: 'plane', duration: 1.6, silent: true });
    }
  }

  /** Share of thrust the engines still give (1 = all fine). */
  thrustLeft(c: Craft): number {
    const e = c.engines;
    if (!e || !e.length) return 1;
    return e.reduce((a, h) => a + (h > 0 ? Math.min(1, 0.35 + h / 150) : 0), 0) / e.length;
  }

  /**
   * Hit engines: less thrust, a pull towards the dead side, and once one is
   * burning the airframe weakens and the controls go soft until it comes down.
   */
  private engineTrouble(c: Craft, input: FlightInput, dt: number): void {
    const s = c.st;
    const e = c.engines!;
    const eng = engineSlots(c);
    const left = this.thrustLeft(c);
    if (s.throttle > left) s.throttle = left;
    if (left <= 0.01) s.engineOn = false;
    // Asymmetric thrust swings the nose towards the dead engine.
    let pull = 0;
    eng.forEach((j, i) => {
      const dead = (e[i] ?? 100) <= 0 ? 1 : 0;
      pull += dead * Math.sign(j.x);
    });
    if (!s.ground && pull) input.roll = clamp(input.roll + pull * 0.45, -1, 1);
    if (c.fire >= 0) {
      c.fire += dt;
      const wob = Math.sin(c.fire * 2.3) * 0.5 + Math.sin(c.fire * 5.1 + 1) * 0.3;
      const lose = Math.min(1, c.fire / 30);
      input.roll = clamp(input.roll * (1 - lose * 0.7) + wob * lose, -1, 1);
      input.pitch = clamp(input.pitch * (1 - lose * 0.6) - lose * 0.5, -1, 1);
      s.health = Math.max(0, s.health - dt * (e.filter((h) => h <= 0).length >= e.length ? 2.6 : 1.1));
      if (s.health <= 0 && !s.crashed) {
        if (!s.ground) this.startFall(c, true);
        else {
          s.crashed = true;
          this.wreck(c);
        }
      }
    }
  }

  /** Smoke from a hurt engine, flames from a dead one. */
  private engineSmoke(c: Craft, dt: number): void {
    const s = c.st;
    const fx = this.app.world.vehicles.fx;
    const cy = Math.cos(s.yaw);
    const sy = Math.sin(s.yaw);
    engineSlots(c).forEach((j, i) => {
      const h = c.engines![i] ?? 100;
      if (h >= 70) return;
      const lz = j.z - (j.len ?? 0.6) * 0.5;
      const x = s.x + j.x * cy + lz * sy;
      const z = s.z - j.x * sy + lz * cy;
      const y = s.y + j.y + j.x * Math.sin(s.roll) * 0.3;
      const back = -s.speed * 0.25;
      if (Math.random() < dt * (h <= 0 ? 26 : 10)) fx.emit('darkSmoke', x, y, z, sy * back, 0.6, cy * back, h <= 0 ? 2.2 : 1.3);
      if (h <= 0 && Math.random() < dt * 30) fx.emit('fire', x, y, z, sy * back * 0.5, 0.4, cy * back * 0.5, 1.6);
    });
  }

  /** A cannon round strikes an engine (or the airframe). */
  hitEngine(c: Craft, i: number, dmg: number): void {
    if (!c.engines) c.engines = engineSlots(c).map(() => 100);
    const e = c.engines;
    if (i < 0 || i >= e.length) {
      c.st.health = Math.max(1, c.st.health - dmg * 0.2);
      return;
    }
    const was = e[i];
    e[i] = Math.max(0, e[i] - dmg);
    if (was > 0 && e[i] <= 0) {
      this.app.audio.play('explosion', { volume: 0.6 });
      this.host.shake(0.6);
      if (c.fire < 0) c.fire = 0;
      // Two engines gone and it drops out of the sky (whatever the aerodynamics say).
      if (e.filter((h) => h <= 0).length >= 2 && !c.st.ground) this.startFall(c, true);
    }
  }

  /**
   * A bullet reached an aircraft. `zone` says where (engine index, rotor, tail
   * rotor or the body). Returns true when this shot brought it down.
   */
  hitCraft(c: Craft, zone: { kind: 'engine'; i: number } | { kind: 'rotor' } | { kind: 'tail' } | { kind: 'body' }, dmg: number): boolean {
    if (c.wreckT >= 0 || c.driven || c.fall) return false;
    const s = c.st;
    const airborne = !s.ground;
    const fx = this.app.world.vehicles.fx;
    const cy = Math.cos(s.yaw);
    const sy = Math.sin(s.yaw);
    const sparkAt = (lx: number, ly: number, lz: number) => fx.burst('spark', s.x + lx * cy + lz * sy, s.y + ly, s.z - lx * sy + lz * cy, 6, 3, 2);
    if (zone.kind === 'engine') {
      sparkAt(0, c.spec.height * 0.5, 0);
      this.app.audio.play('metalTear', { volume: 0.5 });
      if (c.spec.vtol) s.health -= dmg * 0.5;
      else this.hitEngine(c, zone.i, dmg * 1.1);
    } else if (zone.kind === 'rotor' && c.spec.vtol) {
      c.rotorHp -= dmg;
      sparkAt(0, c.spec.height * 0.95, 0);
      this.app.audio.play('metalTear', { volume: 0.7, pitch: 1.3 });
      if (c.rotorHp <= 0 && c.view.hasRotor) {
        const snap = Math.random() < 0.5 || c.bentT >= 0;
        if (snap && c.view.breakRotor('snap')) {
          this.app.audio.play('crash', { volume: 0.9 });
          this.host.shake(0.7);
          this.startFall(c, false);
        } else if (c.view.breakRotor('bend')) {
          c.bentT = 0;
          c.rotorHp = 35;
          this.app.audio.play('metalTear', { volume: 0.9, pitch: 0.7 });
        }
      }
    } else if (zone.kind === 'tail' && c.spec.vtol) {
      s.health -= dmg * 0.25;
      c.rotorHp -= dmg * 0.2;
      if (!c.tailOut && Math.random() < 0.25 + dmg / 150) {
        c.tailOut = true;
        c.view.breakRotor('snap', true);
        this.app.audio.play('metalTear', { volume: 0.7 });
      }
    } else {
      sparkAt(0, c.spec.height * 0.45, 0);
      s.health -= dmg * (c.spec.vtol ? 0.45 : 0.3);
    }
    if (s.health < 35 && c.fire < 0 && Math.random() < 0.3) c.fire = 0;
    if (s.health <= 0) {
      s.health = 0;
      if (airborne) this.startFall(c, true);
      else this.wreck(c);
      return true;
    }
    return c.fall !== null;
  }

  /** Control lost: it comes down. `blow` = it already exploded in the air. */
  private startFall(c: Craft, blow: boolean): void {
    if (c.fall || c.st.ground) return;
    const s = c.st;
    c.fall = { vx: Math.sin(s.yaw) * s.speed * 0.8, vz: Math.cos(s.yaw) * s.speed * 0.8, spin: (Math.random() < 0.5 ? -1 : 1) * (1.5 + Math.random() * 2.5), t: 0, explode: blow };
    s.engineOn = false;
    c.siren = false;
    c.spot = false;
    c.view.setBurn(1);
    if (blow) {
      const big = c.spec.length > 14 ? 1.6 : 1;
      this.host.explode(s.x, s.y, s.z, 60 * big, 6 * big);
    }
    if (c === this.mine) this.host.hurt(40, 'crash');
  }

  /** Falling wreck: gravity, spin and a trail of fire until it hits the ground. */
  private stepFall(c: Craft, dt: number): void {
    const f = c.fall!;
    const s = c.st;
    f.t += dt;
    s.vy -= 20 * dt;
    s.x += f.vx * dt;
    s.z += f.vz * dt;
    s.y += s.vy * dt;
    s.yaw += f.spin * dt;
    s.roll += f.spin * 0.45 * dt;
    s.pitch = Math.max(-1.1, s.pitch - dt * 0.5);
    const fx = this.app.world.vehicles.fx;
    if (Math.random() < dt * 40) fx.emit('fire', s.x, s.y + 1, s.z, 0, 0.5, 0, 1.4);
    if (Math.random() < dt * 40) fx.emit('darkSmoke', s.x, s.y + 1.4, s.z, 0, 1, 0, 2);
    const gy = Math.max(this.env.groundY(s.x, s.z), 0);
    if (s.y <= gy + 0.4) {
      const fast = -s.vy;
      s.y = gy;
      s.vy = 0;
      s.speed = 0;
      c.fall = null;
      s.ground = true;
      // Hard impacts (or a burning wreck) blow up; a short drop just wrecks it.
      const big = c.spec.length > 14 ? 1.6 : 1;
      if (fast > 9 || c.fire >= 0 || f.explode) this.host.explode(s.x, gy, s.z, 140 * big, 9 * big);
      else {
        this.app.audio.play('crash', { volume: 0.9 });
        this.host.shake(0.7);
      }
      this.wreck(c, false);
    }
  }

  /** A bent rotor: the helicopter shakes, loses lift and eventually comes apart. */
  private rotorTrouble(c: Craft, input: FlightInput, dt: number): void {
    if (c.bentT < 0 && !c.tailOut) return;
    if (c.bentT >= 0) {
      c.bentT += dt;
      const k = Math.min(1, c.bentT / 8);
      const t = c.bentT;
      input.roll = clamp(input.roll * (1 - k) + Math.sin(t * 2.1) * 0.8 * k, -1, 1);
      input.throttle = clamp(input.throttle * (1 - k * 0.8) + Math.sin(t * 1.3 + 1) * 0.6 * k, -1, 1);
      input.lift = clamp(input.lift * (1 - k * 0.6) - 0.25 * k + Math.sin(t * 0.9) * 0.3 * k, -1, 1);
      if (c.bentT > 9 + (c.id % 5) && !c.st.ground) this.startFall(c, Math.random() < 0.5);
    }
    if (c.tailOut) {
      // No anti-torque: the fuselage spins.
      input.roll = 1;
      c.tailT += dt;
      if (c.tailT > 5 && !c.st.ground) this.startFall(c, false);
    }
  }

  /** Burns, explodes and (if it's yours) takes you with it. */
  private wreck(c: Craft, blow = true): void {
    c.onCrash?.();
    c.onCrash = null;
    const s = c.st;
    s.crashed = true;
    s.engineOn = false;
    c.wreckT = 0;
    c.siren = false;
    c.spot = false;
    c.view.setBurn(1);
    c.view.openDoor('all', false);
    const big = c.spec.length > 14 ? 1.6 : 1;
    if (blow) this.host.explode(s.x, s.y, s.z, 140 * big, 9 * big);
    if (c === this.mine) {
      this.host.hurt(500, 'crash');
      this.host.setVisible(false);
    }
  }

  // ------------------------------------------------------------ AI

  private aiInput(c: Craft, dt: number): FlightInput {
    const s = c.st;
    c.life += dt;
    if (c.role === 'flyover') {
      // Straight and level across the map, high up.
      if (c.life > 70) this.remove(c);
      return { throttle: 0.2, roll: 0, pitch: (c.goal.y - s.y) * 0.02, lift: 0, brake: false };
    }
    // Police helicopter: fly to the spot behind the target, then face it.
    const g = c.goal;
    const dx = g.x - s.x;
    const dz = g.z - s.z;
    const d = Math.hypot(dx, dz);
    // Far from the spot: head for it. On station: turn to the target.
    const tx = c.hasLook && d < 45 ? c.look.x - s.x : dx;
    const tz = c.hasLook && d < 45 ? c.look.z - s.z : dz;
    const want = Math.atan2(tx, tz);
    let dy = want - s.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    const alt = s.y - this.env.groundY(s.x, s.z);
    const wantAlt = g.y;
    // Throttle only while the spot is ahead of the nose.
    const toGoal = Math.atan2(dx, dz) - s.yaw;
    const ahead = Math.max(0, Math.cos(toGoal));
    const fwd = clamp((d - 5) / 30, 0, 1);
    return { throttle: fwd * ahead, roll: clamp(dy * 2, -1, 1), pitch: 0, lift: clamp((wantAlt - alt) * 0.15, -1, 1), brake: false };
  }

  private updatePoliceHeli(dt: number, focus: THREE.Vector3): void {
    const w = this.host.wanted;
    let heli = this.crafts.find((c) => c.role === 'police');
    this.heliT -= dt;
    this.bigT = w.stars >= 3 ? this.bigT + dt : 0;
    this.pool.visible = false;
    if (!heli && this.bigT > 10 && this.heliT <= 0) {
      // Comes in from the edge of view, high.
      const a = Math.random() * Math.PI * 2;
      const spec = AIRCRAFT_BY_ID.hawkeye;
      heli = new Craft(spec, 'police', focus.x + Math.sin(a) * 320, 70, focus.z + Math.cos(a) * 320, a + Math.PI, spec.liveries[0], null);
      heli.st.ground = false;
      heli.st.engineOn = true;
      heli.st.rpm = 1;
      heli.st.gearDown = true;
      heli.siren = true;
      heli.spot = true;
      this.add(heli);
      this.app.notify.toast({ kind: 'warning', title: 'Air support', body: 'A police helicopter has joined the chase.', icon: 'star' });
    }
    if (!heli || heli.wreckT >= 0) return;
    const s = heli.st;
    // Where the player is heading (smoothed), so the helicopter can sit behind.
    const p = this.host.pos;
    const mdx = p.x - this.lastP.x;
    const mdz = p.z - this.lastP.z;
    this.lastP.set(p.x, 0, p.z);
    if (dt > 0 && Math.hypot(mdx, mdz) / dt > 2) {
      const l = Math.hypot(mdx, mdz);
      this.chase.x += (mdx / l - this.chase.x) * Math.min(1, dt * 1.5);
      this.chase.z += (mdz / l - this.chase.z) * Math.min(1, dt * 1.5);
      const n = Math.hypot(this.chase.x, this.chase.z) || 1;
      this.chase.x /= n;
      this.chase.z /= n;
    }
    // The light is always on whoever they are after: the player when seen, otherwise the last place they were.
    const t = w.seen || w.unseen < 3 ? p : w.lkp;
    if (heli.spot) {
      const ty = this.env.groundY(t.x, t.z) + 0.1;
      heli.look.set(t.x, ty, t.z);
      heli.hasLook = true;
      this.aim.set(t.x, ty + 0.9, t.z);
      this.pool.visible = true;
      this.pool.position.set(t.x, ty, t.z);
      (this.pool.material as THREE.MeshBasicMaterial).opacity = 0.35 + (this.app.env.state.night ?? 0) * 0.4;
    }
    if (w.stars < 3) {
      // Called off: climb away and leave.
      heli.spot = false;
      heli.hasLook = false;
      heli.siren = false;
      heli.goal.set(s.x + Math.sin(s.yaw) * 600, 120, s.z + Math.cos(s.yaw) * 600);
      if (Math.hypot(s.x - focus.x, s.z - focus.z) > 520) {
        this.remove(heli);
        this.heliT = 30;
      }
      return;
    }
    // Hold station behind the target, a little off to one side so the light isn't dead ahead.
    const alt = this.airborne ? Math.max(35, this.altitude + 15) : 34;
    const side = Math.sin(performance.now() / 5000) * 8;
    heli.goal.set(t.x - this.chase.x * 32 - this.chase.z * side, alt, t.z - this.chase.z * 32 + this.chase.x * side);
    // The eye in the sky: a clear view down keeps the pursuit hot.
    const near = Math.hypot(p.x - s.x, p.z - s.z) < 110;
    if (near && !this.hiddenFromAir()) w.spotted(p.x, p.z, null);
  }

  /** Indoors, under a roof or in a tunnel the helicopter can't see you. */
  hiddenFrom: (() => boolean) | null = null;
  private hiddenFromAir(): boolean {
    return this.hiddenFrom?.() ?? false;
  }

  private spawnFlyover(focus: THREE.Vector3): void {
    const spec = AIRCRAFT_BY_ID[Math.random() < 0.7 ? 'aeris22' : 'atlas74'];
    const a = Math.random() * Math.PI * 2;
    const x = focus.x - Math.sin(a) * 700;
    const z = focus.z - Math.cos(a) * 700;
    const c = new Craft(spec, 'flyover', x, 260, z, a, spec.liveries[Math.floor(Math.random() * spec.liveries.length)], null);
    c.st.ground = false;
    c.st.engineOn = true;
    c.st.rpm = 1;
    c.st.throttle = 0.7;
    c.st.speed = spec.flight.max * 0.8;
    c.st.gearDown = false;
    c.st.gearK = 0;
    c.goal.set(0, 260, 0);
    this.add(c);
  }

  // ------------------------------------------------------------ sound

  private sound(c: Craft, listener: THREE.Vector3, input: FlightInput): void {
    const s = c.st;
    const d = Math.hypot(s.x - listener.x, s.z - listener.z, (s.y - listener.y) * 0.5);
    const range = c.role === 'flyover' ? 900 : c.spec.length > 14 ? 420 : 240;
    const vol = c === this.mine ? 1 : Math.max(0, 1 - d / range) * (c.role === 'flyover' ? 0.5 : 1);
    if (s.rpm < 0.02 || vol < 0.01 || c.wreckT >= 0) {
      c.voice?.stop();
      c.voice = null;
      return;
    }
    if (!c.voice) c.voice = this.app.audio.aircraft(c.spec.vtol ? 'rotor' : c.spec.jets.length ? 'jet' : 'prop');
    const load = c.spec.vtol ? 0.5 + Math.abs(input.lift) * 0.5 : s.throttle;
    c.voice.set(s.rpm, load, vol * (c.spec.jets.length ? 1.3 : 1));
  }

  /** Where the camera should look (the aircraft you're in). */
  focusOf(out: THREE.Vector3): THREE.Vector3 | null {
    const m = this.mine;
    if (!m) return null;
    return out.set(m.st.x, m.st.y, m.st.z);
  }

  /** Keeps people on foot out of parked fuselages. */
  pushOut(p: THREE.Vector3): void {
    for (const c of this.crafts) {
      if (c === this.mine || c.role === 'flyover' || c.role === 'police') continue;
      const s = c.st;
      const dx = p.x - s.x;
      const dz = p.z - s.z;
      if (Math.abs(dx) > c.spec.length && Math.abs(dz) > c.spec.length) continue;
      const cs = Math.cos(s.yaw);
      const sn = Math.sin(s.yaw);
      const lx = dx * cs - dz * sn;
      const lz = dx * sn + dz * cs;
      const hw = Math.max(0.7, c.spec.height * (c.spec.cls === 'heli' ? 0.32 : 0.28)) + 0.35;
      const hl = c.spec.length * 0.46;
      if (Math.abs(lx) >= hw || Math.abs(lz) >= hl) continue;
      const px = hw - Math.abs(lx);
      const pz = hl - Math.abs(lz);
      let nx = lx;
      let nz = lz;
      if (px < pz) nx = Math.sign(lx || 1) * hw;
      else nz = Math.sign(lz || 1) * hl;
      p.x = s.x + nx * cs + nz * sn;
      p.z = s.z - nx * sn + nz * cs;
    }
  }

  dispose(): void {
    for (const c of this.crafts) c.dispose();
    this.crafts.length = 0;
    this.shadow.geometry.dispose();
    this.pool.geometry.dispose();
    (this.pool.material as THREE.Material).dispose();
    (this.shadow.material as THREE.Material).dispose();
    this.group.removeFromParent();
  }
}

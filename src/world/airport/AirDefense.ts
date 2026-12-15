import * as THREE from 'three';
import type { App } from '@/App';
import type { AirSystem } from '@/world/air/AirSystem';
import type { FlightInput } from '@/world/air/flight';
import { Craft } from '@/world/air/AirSystem';
import { AIRCRAFT_BY_ID } from '@/world/air/aircraft';
import { wrap } from './route';

/** Where the interceptors sit: the east end of Cutter Field, facing down the runway. */
const BASE = { x: -150, z: -706 };

type Phase = 'climb' | 'join' | 'escort' | 'attack' | 'hold' | 'rtb';

interface Jet {
  c: Craft;
  /** Which side it flies on (and which engine it goes for). */
  side: 1 | -1;
  gunT: number;
  burst: number;
}

/** Seconds flying in formation before the guns come out. */
export const WARN_TIME = 24;
/** Seconds below this height (metres above the ground) and the radar loses you. */
export const LOW_AGL = 40;
export const LOW_TIME = 18;
/** The fighters can't stay up for ever. */
export const BINGO = 170;

/** Chance a round from a fighter lined up behind you finds the engine it's aimed at. */
export function hitChance(targetRoll: number, targetTurn: number, agl: number, dist: number): number {
  const jink = Math.min(1, Math.abs(targetRoll) / 0.9 + Math.abs(targetTurn) / 0.35);
  const clutter = agl < LOW_AGL ? 0.25 : agl < 90 ? 0.6 : 1;
  const range = Math.max(0, 1 - dist / 420);
  return 0.42 * (1 - jink * 0.8) * clutter * range;
}

/**
 * The air force answers a hijacking: two fighters scramble from Cutter Field,
 * close in and take station off each wing, call on the radio for you to land,
 * and if you don't, drop behind and shoot out one engine each. Fly low enough
 * for long enough and their radar loses you; hold out long enough and they
 * run short of fuel and go home. Either way it isn't easy.
 */
export class AirDefense {
  private jets: Jet[] = [];
  private target: Craft | null = null;
  private phase: Phase = 'climb';
  private t = 0;
  private phaseT = 0;
  private lowT = 0;
  private contactT = 0;
  private lastYaw = 0;
  private turn = 0;
  private said = new Set<string>();
  private tracers: { line: THREE.Line; t: number }[] = [];
  private group = new THREE.Group();
  private tracerMat = new THREE.LineBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending });
  /** Escaped or beaten: the plane is yours. */
  escaped = false;

  constructor(
    private app: App,
    private air: AirSystem,
    /** True while the player is in the target and in the air. */
    private flying: () => boolean,
  ) {
    app.scene.add(this.group);
  }

  get active(): boolean {
    return this.jets.length > 0;
  }

  /** Scramble. */
  start(target: Craft): void {
    this.stop(true);
    this.target = target;
    this.escaped = false;
    this.phase = 'climb';
    this.t = 0;
    this.phaseT = 0;
    this.lowT = 0;
    this.contactT = 0;
    this.said.clear();
    this.lastYaw = target.st.yaw;
    const spec = AIRCRAFT_BY_ID.vector9;
    for (const side of [1, -1] as const) {
      const c = new Craft(spec, 'fighter', BASE.x - (side > 0 ? 0 : 40), 0, BASE.z + side * 6, Math.PI / 2, spec.liveries[0], null);
      c.st.engineOn = true;
      c.st.rpm = 0.6;
      c.stolen = true;
      const j: Jet = { c, side, gunT: 0, burst: 0 };
      c.pilot = (_c, dt) => this.pilot(j, dt);
      this.air.addCraft(c);
      this.jets.push(j);
    }
    this.radio('scramble', 'Air defence', 'Two interceptors are scrambling from Cutter Field.');
  }

  private radio(key: string, title: string, body: string, dur = 6): void {
    if (this.said.has(key)) return;
    this.said.add(key);
    this.app.audio.play('radio', { volume: 0.6 });
    this.app.notify.toast({ kind: 'warning', title, body, icon: 'plane', duration: dur });
  }

  /** Stick and throttle for one fighter. */
  private pilot(j: Jet, dt: number): FlightInput {
    const c = j.c;
    const s = c.st;
    const tg = this.target;
    j.gunT -= dt;
    const q = this.app.cityQuery;
    const ground = q.groundY(s.x, s.z);
    // Takeoff roll: full power, straight, rotate when fast.
    if (s.ground) {
      const dy = wrap(Math.PI / 2 - s.yaw);
      return { throttle: 1, roll: Math.max(-1, Math.min(1, dy * 3)), pitch: s.speed > c.spec.flight.rotate ? 1 : 0, lift: 0, brake: false };
    }
    if (!s.gearDown && s.y - ground < 20) s.gearDown = true;
    if (s.gearDown && s.y - ground > 40) s.gearDown = false;
    let goal = { x: s.x + Math.sin(s.yaw) * 500, y: 260, z: s.z + Math.cos(s.yaw) * 500 };
    let vWant = 220;
    if (tg && this.phase !== 'rtb') {
      const ts = tg.st;
      const h = ts.yaw;
      const fx = Math.sin(h);
      const fz = Math.cos(h);
      const rx = Math.cos(h);
      const rz = -Math.sin(h);
      const tAlt = Math.max(ts.y, q.groundY(ts.x, ts.z) + 70);
      const lead = Math.min(3, Math.max(0.5, Math.hypot(ts.x - s.x, ts.z - s.z) / 200));
      const vx = fx * ts.speed * lead;
      const vz = fz * ts.speed * lead;
      if (this.phase === 'escort' || this.phase === 'join' || this.phase === 'climb') {
        // Station off the wing, a little behind.
        goal = { x: ts.x + vx + rx * 30 * j.side - fx * 8, y: tAlt + 4, z: ts.z + vz + rz * 30 * j.side - fz * 8 };
      } else if (this.phase === 'attack') {
        // In behind, offset towards its engine.
        const back = 150 + j.side * 30;
        goal = { x: ts.x + vx * 0.5 - fx * back + rx * 7 * j.side, y: tAlt, z: ts.z + vz * 0.5 - fz * back + rz * 7 * j.side };
      } else if (this.phase === 'hold') {
        // Circle overhead while you sit on the ground.
        const a = this.t * 0.25 + (j.side > 0 ? 0 : Math.PI);
        goal = { x: ts.x + Math.sin(a) * 600, y: q.groundY(ts.x, ts.z) + 260, z: ts.z + Math.cos(a) * 600 };
      }
      const d = Math.hypot(goal.x - s.x, goal.z - s.z);
      // Along-track: ahead of the slot means ease off, behind means push.
      const ahead = (goal.x - s.x) * Math.sin(s.yaw) + (goal.z - s.z) * Math.cos(s.yaw);
      vWant = this.phase === 'hold' ? 160 : d > 500 ? 260 : Math.max(c.spec.flight.stall * 1.25, ts.speed + Math.max(-30, Math.min(90, ahead * 0.35)));
    }
    if (this.phase === 'rtb') goal = { x: BASE.x, y: 300, z: BASE.z - 2400 };
    const dx = goal.x - s.x;
    const dz = goal.z - s.z;
    const dist = Math.hypot(dx, dz);
    const dy = wrap(Math.atan2(dx, dz) - s.yaw);
    const roll = Math.max(-1, Math.min(1, dy * (dist < 200 ? 1.6 : 2.6)));
    const minY = ground + 60;
    const wantY = Math.max(goal.y, minY);
    const climb = Math.atan2(wantY - s.y, Math.max(120, dist));
    const pitch = Math.max(-1, Math.min(1, (climb * 1.6) / 0.5 + (s.y < minY ? 0.6 : 0)));
    const throttle = Math.max(-1, Math.min(1, (vWant - s.speed) * 0.08));
    // Guns.
    if (tg && this.phase === 'attack' && j.gunT <= 0) this.guns(j, dt);
    return { throttle, roll, pitch, lift: 0, brake: false };
  }

  /** Lined up behind: a burst at the engine. */
  private guns(j: Jet, dt: number): void {
    const tg = this.target!;
    const ts = tg.st;
    const s = j.c.st;
    const dx = ts.x - s.x;
    const dz = ts.z - s.z;
    const dist = Math.hypot(dx, dz, ts.y - s.y);
    const off = Math.abs(wrap(Math.atan2(dx, dz) - s.yaw));
    if (dist > 450 || off > 0.16) return;
    // Bursts of rounds with a pause between.
    j.burst += dt;
    if (j.burst > 1.4) {
      j.burst = 0;
      j.gunT = 1.6 + Math.random() * 1.2;
      return;
    }
    j.gunT = 0.08;
    const engine = tg.spec.jets.findIndex((e) => Math.sign(e.x) === j.side);
    const e = tg.spec.jets[engine] ?? tg.spec.jets[0];
    const cy = Math.cos(ts.yaw);
    const sy = Math.sin(ts.yaw);
    const ex = ts.x + e.x * cy + e.z * sy;
    const ez = ts.z - e.x * sy + e.z * cy;
    const ey = ts.y + e.y;
    const agl = ts.y - this.app.cityQuery.groundY(ts.x, ts.z);
    const hit = Math.random() < hitChance(ts.roll, this.turn, agl, dist);
    const miss = hit ? 0 : 6 + Math.random() * 14;
    const a = Math.random() * Math.PI * 2;
    this.tracer(new THREE.Vector3(s.x + Math.sin(s.yaw) * 6, s.y + 1.4, s.z + Math.cos(s.yaw) * 6), new THREE.Vector3(ex + Math.cos(a) * miss, ey + Math.sin(a) * miss * 0.5, ez + Math.sin(a) * miss));
    const near = Math.hypot(this.air.mine ? this.air.mine.st.x - s.x : 1e9, this.air.mine ? this.air.mine.st.z - s.z : 0);
    if (Math.random() < 0.35) this.app.audio.play('rifle', { volume: Math.max(0.15, 0.7 - near / 900), pitch: 1.5 });
    if (hit) {
      this.air.hitEngine(tg, engine, 7 + Math.random() * 5);
      if (Math.random() < 0.3) this.app.world.vehicles.fx.burst('spark', ex, ey, ez, 4, 3, 1);
    }
  }

  private tracer(a: THREE.Vector3, b: THREE.Vector3): void {
    const g = new THREE.BufferGeometry().setFromPoints([a, b]);
    const line = new THREE.Line(g, this.tracerMat);
    this.group.add(line);
    this.tracers.push({ line, t: 0.09 });
  }

  update(dt: number): void {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.t -= dt;
      if (tr.t <= 0) {
        this.group.remove(tr.line);
        tr.line.geometry.dispose();
        this.tracers.splice(i, 1);
      }
    }
    if (!this.jets.length) return;
    this.t += dt;
    this.phaseT += dt;
    // Lost jets (crashed into the sea chasing you) are gone.
    this.jets = this.jets.filter((j) => {
      if (j.c.wreckT >= 0 && j.c.wreckT > 30) {
        this.air.removeCraft(j.c);
        return false;
      }
      return true;
    });
    const tg = this.target;
    if (this.phase === 'rtb') {
      if (this.phaseT > 45) this.stop(false);
      return;
    }
    if (!tg || tg.wreckT >= 0 || this.air.mine !== tg) {
      // Shot down, crashed, or you got out: job done.
      if (tg && tg.wreckT >= 0) this.radio('splash', 'Air defence', 'Target is down. Returning to base.');
      this.set('rtb');
      return;
    }
    const ts = tg.st;
    this.turn = Math.abs(wrap(ts.yaw - this.lastYaw)) / Math.max(dt, 1e-3);
    this.lastYaw = ts.yaw;
    const agl = ts.y - this.app.cityQuery.groundY(ts.x, ts.z);
    const airborne = !ts.ground && this.flying();
    if (!airborne && this.phase !== 'climb' && this.phase !== 'hold' && this.phase !== 'join') {
      this.set('hold');
      this.radio('hold', 'Air defence', 'You are on the ground. Stay there. Shut down the engines and step out.');
    }
    if (this.phase === 'hold' && airborne) {
      this.set('attack');
      this.radio('again', 'Air defence', 'Target is airborne again. Weapons free.');
    }
    if (this.phase === 'hold' && this.phaseT > 90) this.set('rtb');
    // Under the radar.
    if (this.phase !== 'climb' && airborne) {
      if (agl < LOW_AGL) this.lowT += dt;
      else this.lowT = Math.max(0, this.lowT - dt * 0.5);
      if (this.lowT > LOW_TIME * 0.5) this.radio('low', 'Air defence', 'Lost him in the clutter... keep looking!', 3);
      if (this.lowT > LOW_TIME) return this.escape('Radar contact lost. Interceptors returning to base.');
    }
    if (this.phase !== 'climb') {
      this.contactT += dt;
      if (this.contactT > BINGO) return this.escape('Bingo fuel. Breaking off and returning to base.');
    }
    const lead = this.jets[0]?.c.st;
    const d = lead ? Math.hypot(lead.x - ts.x, lead.z - ts.z) : 1e9;
    if (this.phase === 'climb' && this.jets.every((j) => !j.c.st.ground)) this.set('join');
    if (this.phase === 'join' && d < 160) {
      this.set('escort');
      this.radio('warn', 'Air defence', 'Hijacked airliner, you are intercepted. Land at Solmera International now or you will be fired upon.', 8);
    }
    if (this.phase === 'escort' && this.phaseT > WARN_TIME) {
      this.set('attack');
      this.radio('fire', 'Air defence', 'No compliance. Weapons free. Take out the engines.', 5);
    }
  }

  private set(p: Phase): void {
    if (this.phase === p) return;
    this.phase = p;
    this.phaseT = 0;
  }

  private escape(msg: string): void {
    this.escaped = true;
    this.radio('gone', 'Air defence', msg, 6);
    this.app.notify.toast({ kind: 'success', title: 'You lost the fighters', body: 'The aircraft is yours to fly. The police still want you.', icon: 'plane', duration: 7 });
    this.set('rtb');
  }

  /** Call off (and clear away) the fighters. */
  stop(now = true): void {
    for (const j of this.jets) {
      if (!now && Math.hypot(j.c.st.x - (this.air.mine?.st.x ?? 0), j.c.st.z - (this.air.mine?.st.z ?? 0)) < 300 && this.phaseT < 120) continue;
      this.air.removeCraft(j.c);
    }
    this.jets = now ? [] : this.jets.filter((j) => this.air.crafts.includes(j.c));
    if (!this.jets.length) this.target = null;
  }

  dispose(): void {
    this.stop(true);
    for (const tr of this.tracers) tr.line.geometry.dispose();
    this.tracers = [];
    this.tracerMat.dispose();
    this.group.removeFromParent();
  }
}

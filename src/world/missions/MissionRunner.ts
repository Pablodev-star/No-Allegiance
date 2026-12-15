import * as THREE from 'three';
import type { App } from '@/App';
import type { GameSession } from '@/world/GameSession';
import type { Interactable, Sandbox } from '@/world/Sandbox';
import { CHAPTERS, MISSIONS, chapterName, missionById, type MissionDef, type PlaceRef } from '@/data/missions';
import { formatMoney } from '@/core/math';
import { collectIncome } from '@/data/businesses';
import { VEHICLE_BY_ID, pickPaint, vehicleName } from '@/world/vehicles/catalog';
import { Vehicle } from '@/world/vehicles/Vehicle';
import { pointAt } from '@/world/roads/RoadNet';
import { ConfirmScreen } from '@/ui/screens/ConfirmScreen';
import { placeSpot, type Spot } from './places';
import { makeStep, speakerName, type MissionCtx, type ObjectiveView, type Step } from './steps';

interface CarSnap {
  tag: string;
  spec: string;
  paint: { primary: number; secondary: number };
  x: number;
  z: number;
  yaw: number;
  mine: boolean;
}

interface Checkpoint {
  step: number;
  x: number;
  z: number;
  heading: number;
  cars: CarSnap[];
  /** Tag of the car the player sat in. */
  inCar: string | null;
  npcs: { id: string; x: number; z: number }[];
}

/** Respect needed for each rank (index = rank). */
export const RANKS = [
  { at: 0, name: 'Nobody' },
  { at: 20, name: 'Errand Runner' },
  { at: 60, name: 'Hustler' },
  { at: 120, name: 'Operator' },
  { at: 200, name: 'Fixer' },
  { at: 320, name: 'Shot Caller' },
  { at: 480, name: 'Legend of the Bay' },
];

export function rankOf(respect: number): { rank: number; name: string; next: number | null } {
  let r = 0;
  for (let i = 0; i < RANKS.length; i++) if (respect >= RANKS[i].at) r = i;
  return { rank: r, name: RANKS[r].name, next: RANKS[r + 1]?.at ?? null };
}

/**
 * Runs the story: start markers for missions you can take, the active
 * mission's steps, failing and retrying from checkpoints, rewards and
 * unlocking what comes next. Free roam is simply "no mission active".
 */
export class MissionRunner implements MissionCtx {
  readonly cars = new Map<string, Vehicle>();
  private npcs = new Map<string, { root: THREE.Object3D; at: THREE.Vector3 }>();
  private castModels = new Map<string, THREE.Object3D>();
  private incomeT = 0;
  private markers = new Map<string, { g: THREE.Group; it: Interactable; at: THREE.Vector3 }>();
  private def: MissionDef | null = null;
  private stepIdx = 0;
  private step: Step | null = null;
  private cp: Checkpoint | null = null;
  private failing = false;
  private timer: number | null = null;
  private phoneT = 0;
  private refresh = 0;
  private stepT = 0;
  private beacon: () => THREE.Group;

  constructor(
    readonly app: App,
    readonly s: GameSession,
    readonly sb: Sandbox,
    beacon: (color: number) => THREE.Group,
  ) {
    this.beacon = () => beacon(0xffd24a);
    // Missions are never saved half-way: a load starts clean.
    s.data.missions.active = null;
    s.data.missions.objective = 0;
    s.objective = null;
  }

  // ------------------------------------------------------------ context

  spot(ref: PlaceRef): Spot {
    return placeSpot(this.app.city, ref);
  }

  footSpot(ref: PlaceRef): THREE.Vector3 {
    const p = this.spot(ref);
    return this.sb.freeSpot(p.x, p.z);
  }

  npc(id: string): THREE.Object3D | null {
    return this.npcs.get(id)?.root ?? null;
  }

  name(id: string): string {
    return speakerName(id);
  }

  showNpc(id: string, at: { x: number; z: number }, face?: number): void {
    this.hideNpc(id);
    const v = this.sb.freeSpot(at.x, at.z);
    const root = this.sb.addCastNpc(id, v, face ?? 0);
    this.npcs.set(id, { root, at: v });
  }

  hideNpc(id: string): void {
    const n = this.npcs.get(id);
    if (!n) return;
    this.sb.removeCastNpc(n.root);
    this.npcs.delete(id);
  }

  spawnCar(spec: string, at: Spot, paint?: [number, number], onRoad: boolean | 'exact' = false): Vehicle {
    const sys = this.app.world.vehicles;
    const sp = VEHICLE_BY_ID[spec] ?? VEHICLE_BY_ID.merit;
    let x = at.x;
    let z = at.z;
    let yaw = at.yaw + Math.PI / 2;
    let placed = onRoad === 'exact';
    if (placed) yaw = at.yaw;
    if (!onRoad) {
      // A free parking space nearby, if there is one.
      let best = 30;
      for (const p of this.app.city.parking) {
        const d = Math.hypot(p.x - at.x, p.z - at.z);
        if (d >= best) continue;
        if (sys.near(p.x, p.z, 3).some((v) => v.playerOwned || v.mission)) continue;
        best = d;
        x = p.x;
        z = p.z;
        yaw = p.yaw;
        placed = true;
      }
    }
    if (!placed) {
      const n = this.app.world.roads.nearestLane(at.x, at.z, 150);
      if (n) {
        const q = pointAt(n.lane, n.s);
        x = q.x;
        z = q.z;
        yaw = Math.atan2(q.tx, q.tz);
      } else {
        const f = this.sb.freeSpot(at.x, at.z);
        x = f.x;
        z = f.z;
      }
    }
    // Clear the space.
    for (const o of sys.near(x, z, 4)) if (!o.playerOwned && !o.mission && o !== this.sb.drive.car && Math.hypot(o.body.x - x, o.body.z - z) < 4) sys.remove(o);
    const p = paint ? { primary: paint[0], secondary: paint[1] } : pickPaint(sp, Math.random);
    const v = new Vehicle(sp, p, x, z, yaw, 0.85);
    v.body.y = this.app.cityQuery.groundY(x, z);
    v.mission = true;
    sys.add(v);
    return v;
  }

  // ------------------------------------------------------------ state

  get active(): MissionDef | null {
    return this.def;
  }

  /** Why the game can't be saved now (null = it can). */
  get blocksSave(): string | null {
    return this.def ? 'Finish or give up the mission first.' : null;
  }

  private done(id: string): boolean {
    return this.s.data.missions.completed.includes(id);
  }

  private hourOk(m: MissionDef): boolean {
    if (!m.hours) return true;
    const h = ((this.s.data.clock / 60) % 24 + 24) % 24;
    const [a, b] = m.hours;
    return a <= b ? h >= a && h < b : h >= a || h < b;
  }

  /** Missions whose requirements are met (time of day aside). */
  available(): MissionDef[] {
    return MISSIONS.filter((m) => !this.done(m.id) && (m.after ?? []).every((x) => this.done(x)));
  }

  // ------------------------------------------------------------ markers

  private syncMarkers(): void {
    const want = new Set<string>();
    const free = !this.def && !this.failing && !this.sb.level;
    if (free) for (const m of this.available()) if (m.start !== 'phone' && this.hourOk(m)) want.add(m.id);
    for (const [id, mk] of this.markers) {
      if (want.has(id)) continue;
      mk.g.removeFromParent();
      this.markers.delete(id);
      const m = missionById(id);
      if (m && !this.def) for (const c of m.cast ?? []) this.dropCast(c.id);
    }
    for (const id of want) {
      if (this.markers.has(id)) continue;
      const m = missionById(id)!;
      const at = this.footSpot(m.start as PlaceRef);
      for (const c of m.cast ?? []) this.placeCast(c.id, c.at, c.face);
      const g = this.beacon();
      g.position.set(at.x, 0, at.z);
      g.visible = true;
      this.sb.group.add(g);
      const it: Interactable = {
        id: `mission:${id}`,
        position: at,
        radius: 2.4,
        verb: 'Start',
        label: m.title,
        enabled: () => !this.def && this.sb.wanted.stars === 0,
        onInteract: () => this.start(m),
      };
      // The giver stands next to the marker: talk to them to start.
      const giver = m.cast?.find((c) => c.id === m.giver);
      if (giver) {
        const n = this.npcs.get(giver.id);
        if (n) {
          it.position = n.at;
          it.verb = 'Talk';
          it.label = `${this.name(m.giver)} · ${m.title}`;
          g.position.set(n.at.x + 1.6, 0, n.at.z);
        }
      }
      this.markers.set(id, { g, it, at });
    }
  }

  private placeCast(id: string, at: PlaceRef, face?: number): void {
    if (this.npcs.has(id)) return;
    const p = this.footSpot(at);
    const sp = this.spot(at);
    this.showNpc(id, p, face ?? sp.yaw);
  }

  private dropCast(id: string): void {
    // Keep cast who stand for another available mission.
    for (const [mid] of this.markers) if (missionById(mid)?.cast?.some((c) => c.id === id)) return;
    this.hideNpc(id);
  }

  interactables(): Interactable[] {
    const out: Interactable[] = [];
    if (!this.def) for (const mk of this.markers.values()) out.push(mk.it);
    if (this.step && !this.failing) out.push(...this.step.interactables());
    return out;
  }

  // ------------------------------------------------------------ run

  start(m: MissionDef): void {
    if (this.def) return;
    const app = this.app;
    for (const mk of this.markers.values()) mk.g.removeFromParent();
    this.markers.clear();
    this.def = m;
    this.s.data.missions.active = m.id;
    this.s.data.missions.objective = 0;
    for (const c of m.cast ?? []) this.placeCast(c.id, c.at, c.face);
    // A new chapter gets its own title card first.
    const last = [...this.s.data.missions.completed].reverse().map((id) => missionById(id)).find((x) => x?.type === 'main');
    const newChapter = m.type === 'main' && (!last || last.chapter !== m.chapter);
    const ch = CHAPTERS.find((c) => c.n === m.chapter);
    if (newChapter && ch) {
      app.notify.banner('chapter', chapterName(m.chapter) === ch.title ? ch.title : `${chapterName(m.chapter)}: ${ch.title}`, ch.tagline);
      setTimeout(() => this.def === m && app.notify.banner('mission-start', m.title, m.type === 'main' ? chapterName(m.chapter) : 'Side job'), 3600);
    } else app.notify.banner('mission-start', m.title, m.type === 'main' ? chapterName(m.chapter) : 'Side job');
    app.audio.play('success', { volume: 0.5 });
    this.cp = this.snapshot(0);
    this.begin(0);
  }

  private begin(i: number): void {
    this.step?.dispose();
    this.step = null;
    const m = this.def!;
    this.stepIdx = i;
    this.s.data.missions.objective = i;
    if (i >= m.steps.length) {
      this.pass();
      return;
    }
    const def = m.steps[i];
    if (def.checkpoint && i > 0) this.cp = this.snapshot(i);
    this.step = makeStep(this, def);
    this.timer = def.timer ?? null;
    this.stepT = 0;
    this.step.start();
  }

  update(dt: number): void {
    this.refresh -= dt;
    // Businesses pay out every morning.
    this.incomeT -= dt;
    if (this.incomeT <= 0) {
      this.incomeT = 1;
      const got = collectIncome(this.s.data.businesses, this.s.data.clock);
      if (got > 0) {
        this.s.addMoney(got);
        this.app.notify.toast({ kind: 'money', title: `+${formatMoney(got)}`, body: "Your businesses' takings", icon: 'home', duration: 4 });
      }
    }
    if (this.refresh <= 0) {
      this.refresh = 0.5;
      this.syncMarkers();
    }
    for (const mk of this.markers.values()) {
      const chev = mk.g.getObjectByName('chev');
      if (chev) {
        chev.rotation.y += dt * 2.5;
        chev.position.y = 3.2 + Math.sin(performance.now() / 260) * 0.25;
      }
    }
    if (!this.def) {
      this.s.objective = null;
      this.phoneCalls(dt);
      return;
    }
    if (this.failing || !this.step) return;
    // Up to a few instant steps per frame.
    for (let k = 0; k < 6 && this.step; k++) {
      const st = this.step;
      const def = st.def;
      this.stepT += dt;
      if (def.keep) {
        const v = this.cars.get(def.keep);
        if (v && (!v.alive || !v.view || v.condition !== 'ok')) return this.fail(`The ${speakerCar(v)} is wrecked.`);
      }
      if (def.noCops && this.sb.wanted.stars > 0) return this.fail('The police are onto you.');
      if (this.timer !== null) {
        this.timer -= dt;
        if (this.timer <= 0) return this.fail("Time's up.");
      }
      const r = st.update(dt);
      if (r === null) break;
      if (r !== 'done') return this.fail(r.fail);
      this.begin(this.stepIdx + 1);
      if (!this.def) return;
      dt = 0;
    }
    this.publish();
  }

  private publish(): void {
    const st = this.step;
    if (!st || !this.def) {
      this.s.objective = null;
      return;
    }
    const o: ObjectiveView = st.objective();
    let extra = o.extra;
    if (this.timer !== null) {
      const t = Math.max(0, Math.ceil(this.timer));
      const tt = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
      extra = extra ? `${tt} · ${extra}` : tt;
    }
    this.s.objective = { id: `${this.def.id}:${this.stepIdx}:${o.text}`, text: o.text, target: o.target ? { x: o.target.x, z: o.target.z } : undefined, extra };
  }

  /** 'phone' missions ring once they're unlocked and you're free. */
  private phoneCalls(dt: number): void {
    const sb = this.sb;
    const m = this.available().find((x) => x.start === 'phone' && this.hourOk(x));
    if (!m || this.failing || sb.level || sb.dialogueOpen || sb.isDown || this.app.screens.top?.pausesGame === true) {
      this.phoneT = 0;
      return;
    }
    if (sb.wanted.stars > 0 && !m.chain) {
      this.phoneT = 0;
      return;
    }
    this.phoneT += dt;
    if (this.phoneT < (m.chain ? 1.2 : 18)) return;
    this.phoneT = 0;
    if (!m.chain) this.app.notify.toast({ kind: 'message', title: 'Incoming call', body: this.name(m.giver), icon: 'phone' });
    this.start(m);
  }

  // ------------------------------------------------------------ outcomes

  private pass(): void {
    const m = this.def!;
    const s = this.s;
    const app = this.app;
    this.cleanup(true);
    s.data.missions.completed.push(m.id);
    s.data.missions.active = null;
    s.data.missions.objective = 0;
    if (m.reward) s.addMoney(m.reward);
    const before = rankOf(s.data.respect ?? 0);
    s.data.respect = (s.data.respect ?? 0) + m.respect;
    const after = rankOf(s.data.respect);
    s.events.emit('mission', { progress: s.data.missions });
    app.notify.banner('mission-passed', m.title, m.passText ?? '', m.reward ? `+${formatMoney(m.reward)} · +${m.respect} respect` : `+${m.respect} respect`);
    app.bus.emit('mission:passed', m.id);
    if (after.rank > before.rank) setTimeout(() => app.notify.toast({ kind: 'success', title: `Rank up: ${after.name}`, body: 'People in Solmera Bay are starting to know your name.', icon: 'trophy', duration: 5 }), 4200);
    if (m.outro) {
      const o = m.outro;
      setTimeout(() => {
        s.pushMessage(o.from, o.text);
        app.notify.toast({ kind: 'message', title: o.from, body: o.text.length > 60 ? `${o.text.slice(0, 57)}…` : o.text, icon: 'message' });
      }, 5200);
    }
    // Last story mission: the city is yours.
    if (m.id === 'c5b') setTimeout(() => app.notify.toast({ kind: 'info', title: 'Story complete', body: 'Side jobs, businesses and the whole bay are still out there.', icon: 'star', duration: 7 }), 9000);
    setTimeout(() => {
      if (!this.def && app.canSave && app.settings.gameplay.autosave) app.saveGame('auto', false);
    }, 2500);
  }

  private fail(reason: string): void {
    if (this.failing || !this.def) return;
    const m = this.def;
    const app = this.app;
    this.failing = true;
    this.step?.dispose();
    this.step = null;
    this.s.objective = null;
    app.notify.banner('down', 'Mission Failed', reason);
    app.audio.play('error');
    const ask = () => {
      // Wait out a blackout or an arrest before asking.
      if (this.sb.isDown) {
        setTimeout(ask, 500);
        return;
      }
      if (!this.def) return;
      app.screens.push(
        new ConfirmScreen({
          title: 'Mission failed',
          body: `${reason} Try again from the last checkpoint?`,
          confirm: 'Retry',
          cancel: m.critical ? 'Retry' : 'Give up',
          icon: 'mission',
          onConfirm: () => this.retry(),
          onCancel: () => (m.critical ? this.retry() : this.abandon()),
        }),
      );
    };
    setTimeout(ask, 2600);
  }

  /** Back to the last checkpoint. */
  private retry(): void {
    const cp = this.cp;
    const sb = this.sb;
    this.failing = false;
    if (!cp || !this.def) return;
    sb.wanted.clear();
    sb.police.reset();
    sb.robbery.abort();
    sb.burglary.abort();
    if (sb.drive.inVehicle) sb.drive.forceOut();
    sb.air.forceOut();
    // Mission cars back where they were.
    const sys = this.app.world.vehicles;
    for (const [tag, v] of this.cars) {
      if (!cp.cars.some((c) => c.tag === tag) && v.view) {
        v.mission = false;
        if (!v.playerOwned) sys.remove(v);
        this.cars.delete(tag);
      }
    }
    for (const c of cp.cars) {
      const old = this.cars.get(c.tag);
      if (old?.view) {
        old.mission = false;
        sys.remove(old);
      }
      const v = this.spawnCar(c.spec, { x: c.x, z: c.z, yaw: c.yaw }, [c.paint.primary, c.paint.secondary], 'exact');
      if (c.mine) v.playerOwned = true;
      this.cars.set(c.tag, v);
    }
    for (const id of [...this.npcs.keys()]) if (!cp.npcs.some((n) => n.id === id)) this.hideNpc(id);
    for (const n of cp.npcs) if (!this.npcs.has(n.id)) this.showNpc(n.id, n);
    sb.teleport(cp.x, cp.z, cp.heading);
    sb.restoreHealth();
    const inCar = cp.inCar ? this.cars.get(cp.inCar) : null;
    if (inCar) sb.drive.seat(inCar);
    this.begin(cp.step);
  }

  private abandon(): void {
    const m = this.def;
    this.failing = false;
    this.cleanup(false);
    this.s.data.missions.active = null;
    this.s.data.missions.objective = 0;
    this.s.objective = null;
    if (m) this.app.notify.toast({ kind: 'info', title: 'Mission abandoned', body: `${m.title} is waiting for you whenever you're ready.`, icon: 'mission' });
  }

  /** Lets go of everything the mission placed. */
  private cleanup(passed: boolean): void {
    const m = this.def;
    this.step?.dispose();
    this.step = null;
    this.def = null;
    this.timer = null;
    this.cp = null;
    this.s.objective = null;
    const sys = this.app.world.vehicles;
    for (const v of this.cars.values()) {
      v.mission = false;
      // Abandoned story cars that nobody owns go back to the city.
      if (!passed && !v.playerOwned && v !== this.sb.drive.car && v.view) sys.remove(v);
    }
    this.cars.clear();
    for (const id of [...this.npcs.keys()]) this.hideNpc(id);
    void m;
  }

  private snapshot(step: number): Checkpoint {
    const p = this.sb.position;
    const cars: CarSnap[] = [];
    let inCar: string | null = null;
    for (const [tag, v] of this.cars) {
      if (!v.view || !v.alive) continue;
      cars.push({ tag, spec: v.spec.id, paint: { ...v.paint }, x: v.body.x, z: v.body.z, yaw: v.body.yaw, mine: v.playerOwned });
      if (this.sb.drive.car === v && this.sb.drive.inVehicle) inCar = tag;
    }
    const npcs = [...this.npcs.entries()].map(([id, n]) => ({ id, x: n.at.x, z: n.at.z }));
    // Standing in a car: come back beside it.
    let x = p.x;
    let z = p.z;
    if (this.sb.drive.inVehicle && !inCar) {
      const f = this.sb.freeSpot(p.x + 3, p.z + 3);
      x = f.x;
      z = f.z;
    }
    return { step, x, z, heading: this.sb.facing, cars, inCar, npcs };
  }

  /** The player was knocked out or arrested. */
  onDown(kind: 'dead' | 'busted'): void {
    if (!this.def || this.failing) return;
    this.fail(kind === 'busted' ? 'You were busted.' : 'You blacked out.');
  }

  /** True while an arrest should not reload the last save (a mission handles it). */
  get handlesBust(): boolean {
    return !!this.def;
  }

  dispose(): void {
    this.step?.dispose();
    this.step = null;
    for (const mk of this.markers.values()) mk.g.removeFromParent();
    this.markers.clear();
    for (const id of [...this.npcs.keys()]) this.hideNpc(id);
    for (const v of this.cars.values()) v.mission = false;
    this.cars.clear();
    this.castModels.clear();
    this.s.objective = null;
  }
}

const speakerCar = (v: Vehicle): string => vehicleName(v.spec);

import * as THREE from 'three';
import type { App } from '@/App';
import type { GameSession } from '@/world/GameSession';
import type { Actor, Resident } from '@/world/people/Population';
import type { CrimeKind } from './Wanted';
import type { Interactable } from '@/world/Sandbox';
import type { LootItem } from '@/render/interior/HomeModel';
import { HomeInteriors, type Home } from '@/world/interiors/HomeInteriors';
import { homeLock, LOOT } from '@/world/interiors/homes';
import { HeistPanel } from '@/ui/hud/HeistPanel';
import { formatMoney } from '@/core/math';

export interface LockRequest {
  tier: number;
  name: string;
  passes?: number;
  title?: string;
  /** Still in place to keep picking. */
  valid(): boolean;
  /** Every 1.5 s while picking (someone may notice). */
  tick?(): void;
  done(): void;
  failed(): void;
}

export interface BurglaryHost {
  pos: THREE.Vector3;
  inCar(): boolean;
  pickLock(r: LockRequest): void;
  crime(kind: CrimeKind, x: number, z: number, opts?: { victim?: Actor; certain?: boolean }): void;
  /** Turns the player to face a point. */
  face(x: number, z: number): void;
  act(kind: 'grab'): void;
  /** Homes that can't be broken into (for sale, or the player's own). */
  skip?(si: number): boolean;
}

interface Job {
  home: Home;
  phase: 'picking' | 'open' | 'done';
  haul: LootItem[];
  total: number;
  wasInside: boolean;
  /** A passer-by noticed the open door. */
  spotted: boolean;
  /** Residents home when it started (they always call it in). */
  inside: Resident[];
  occupants: Actor[];
  owner: Actor | null;
  check: number;
  ownerCheck: number;
}

const KIND_NAME: Record<string, string> = { house: 'house', bungalow: 'bungalow', cottage: 'cottage', farmhouse: 'farmhouse', mansion: 'mansion', trailer: 'trailer' };

/**
 * Breaking into homes. Pick the front door lock (harder and longer on pricey
 * places), go in and take what's lying around, then walk out of the front
 * door: the haul is fenced on the spot. Nobody home and nobody watching means
 * no stars; someone home always calls it in; the longer the door stands open
 * the likelier a passer-by notices, and the owner may come back. Saving is
 * off from the moment the lock is touched until you're out.
 */
export class Burglary {
  readonly homes: HomeInteriors;
  readonly panel: HeistPanel;
  job: Job | null = null;
  private byHome = new Map<number, Resident[]>();
  private items: Interactable[] = [];
  private lootIts = new WeakMap<LootItem, Interactable>();
  private breakIn: Interactable;
  private t = 0;

  constructor(
    private app: App,
    private session: GameSession,
    private host: BurglaryHost,
  ) {
    this.homes = new HomeInteriors(app, { pos: host.pos, inCar: host.inCar });
    for (const r of app.world.population.residents) if (r.home.si !== undefined) (this.byHome.get(r.home.si) ?? this.byHome.set(r.home.si, []).get(r.home.si)!).push(r);
    this.panel = new HeistPanel(app.layers.hud);
    this.breakIn = { id: 'breakin', position: new THREE.Vector3(), radius: 1.9, verb: 'Break in', label: 'House', hold: 0.4, enabled: () => true, onInteract: () => {} };
  }

  /** Saving is locked while a burglary is under way. */
  get active(): boolean {
    return !!this.job && this.job.phase !== 'done';
  }

  /** Inside a home (the police lose you faster if they didn't see you go in). */
  get inHome(): boolean {
    return !!this.homes.current;
  }

  private residentsHome(h: Home): Resident[] {
    const pop = this.app.world.population;
    const m = this.app.world.minutes;
    return (this.byHome.get(h.si) ?? []).filter((r) => {
      if (pop.deadUntil.has(r.id) || pop.actorOf(r)) return false;
      const st = pop.stateAt(r, m);
      return st.kind === 'at' && st.stop.place.kind === 'home';
    });
  }

  /** The shut front door of the home the player is in, for the police to force. */
  shutDoor(): { x: number; z: number; breach(): void } | null {
    const h = this.homes.current;
    if (!h || this.homes.doorOpen(h)) return null;
    return {
      x: h.step.x,
      z: h.step.z,
      breach: () => {
        if (this.homes.doorOpen(h)) return;
        this.homes.setDoor(h, true);
        this.app.audio.play('thud', { volume: 0.9 });
        this.app.audio.play('doorOpen', { volume: 0.8, pitch: 0.8 });
        this.app.notify.toast({ kind: 'warning', title: 'Police! Open up!', body: 'They kicked the door in.', icon: 'star', duration: 2.5 });
      },
    };
  }

  occupied(h: Home): boolean {
    return this.residentsHome(h).length > 0;
  }

  // ------------------------------------------------------------ prompts

  interactables(): Interactable[] {
    this.items.length = 0;
    const p = this.host.pos;
    const j = this.job;
    if (!j || j.phase === 'done') {
      const h = this.homes.doorNear(p.x, p.z, 2.2);
      if (h && !this.homes.doorOpen(h) && !this.host.skip?.(h.si)) {
        const it = this.breakIn;
        it.position.set(h.step.x, 0, h.step.z);
        const night = this.app.env.state.night > 0.4;
        const home = this.occupied(h);
        it.label = `${cap(KIND_NAME[h.s.kind] ?? 'house')} · ${home ? (night ? 'lights on' : 'someone\'s home') : 'looks empty'}`;
        it.onInteract = () => this.start(h);
        this.items.push(it);
      }
      return this.items;
    }
    if (j.phase !== 'open' || this.homes.current !== j.home) return this.items;
    const layout = this.homes.layoutOf(j.home);
    if (!layout) return this.items;
    const s = j.home.s;
    const c = Math.cos(s.rot);
    const n = Math.sin(s.rot);
    for (const l of layout.loot) {
      if (l.taken) continue;
      const x = s.x + l.spot.x * c + l.spot.z * n;
      const z = s.z - l.spot.x * n + l.spot.z * c;
      if (Math.abs(x - p.x) > 1.6 || Math.abs(z - p.z) > 1.6) continue;
      const safe = l.spot.kind === 'safe';
      let it = this.lootIts.get(l);
      if (!it) {
        it = {
          id: `loot${l.id}`,
          position: new THREE.Vector3(x, 0, z),
          radius: safe ? 1.4 : 1.25,
          verb: safe ? 'Crack' : 'Steal',
          label: safe ? 'Wall safe' : `${LOOT[l.spot.kind].name} · ${formatMoney(l.spot.value)}`,
          hold: safe ? undefined : LOOT[l.spot.kind].grab,
          enabled: () => !l.taken,
          onInteract: () => (safe ? this.crack(l, x, z) : this.take(l, x, z)),
        };
        this.lootIts.set(l, it);
      }
      this.items.push(it);
    }
    return this.items;
  }

  // ------------------------------------------------------------- flow

  private start(h: Home): void {
    if (this.active) return;
    const lock = homeLock(h.s);
    const inside = this.residentsHome(h);
    // A finished job nearby still holds its house open: put it back first.
    const prev = this.job;
    if (prev && prev.home !== h && this.homes.current !== prev.home) this.homes.close(prev.home);
    const job: Job = { home: h, phase: 'picking', haul: [], total: 0, wasInside: false, spotted: false, inside, occupants: [], owner: null, check: 1, ownerCheck: 6 };
    this.job = job;
    this.panel.show('Burglary', lock.passes > 1 ? `Pick the lock · ${lock.passes} pins` : 'Pick the lock');
    this.host.face(h.step.x - Math.sin(h.s.rot) * 2, h.step.z - Math.cos(h.s.rot) * 2);
    // Someone home hears the door being forced: they call it in.
    if (inside.length) setTimeout(() => this.job === job && this.host.crime('burglary', h.step.x, h.step.z, { certain: true }), 1800);
    this.host.pickLock({
      tier: lock.tier,
      name: KIND_NAME[h.s.kind] ?? 'house',
      passes: lock.passes,
      title: `Picking the ${KIND_NAME[h.s.kind] ?? 'house'} door`,
      valid: () => Math.hypot(this.host.pos.x - h.step.x, this.host.pos.z - h.step.z) < 2.6,
      tick: () => this.host.crime('burglaryAttempt', h.step.x, h.step.z),
      done: () => this.opened(job),
      failed: () => {
        if (this.job === job && job.phase === 'picking') this.end(job, false);
      },
    });
  }

  private opened(job: Job): void {
    if (this.job !== job) return;
    const h = job.home;
    this.homes.open(h);
    this.homes.setDoor(h, true);
    job.phase = 'open';
    this.app.audio.play('doorOpen', { volume: 0.8 });
    this.panel.setHint('Grab what you can · leave by the front door to fence it');
    // Whoever is home is in there.
    const layout = this.homes.layoutOf(h)!;
    const pop = this.app.world.population;
    job.inside.forEach((r, i) => {
      const spot = layout.rest[i % Math.max(1, layout.rest.length)] ?? layout.inside;
      const c = Math.cos(h.s.rot);
      const n = Math.sin(h.s.rot);
      const x = h.s.x + spot.x * c + spot.z * n;
      const z = h.s.z - spot.x * n + spot.z * c;
      const a = pop.spawnResident(r, x, z, h.s.rot + ('face' in spot ? spot.face : 0));
      if (!a) return;
      a.role = 'resident';
      a.site = h.si;
      job.occupants.push(a);
      setTimeout(() => a.mood !== 'dead' && pop.provoke(a, this.host.pos), 600 + i * 300);
    });
  }

  private take(l: LootItem, x: number, z: number): void {
    const j = this.job;
    if (!j || l.taken) return;
    l.taken = true;
    l.mesh.visible = false;
    j.haul.push(l);
    j.total += l.spot.value;
    this.host.face(x, z);
    this.host.act('grab');
    this.panel.setHaul(j.total, j.haul.length);
    this.panel.pop(`+ ${LOOT[l.spot.kind].name} ${formatMoney(l.spot.value)}`);
    this.app.audio.play(l.spot.kind === 'cash' || l.spot.kind === 'wallet' ? 'money' : 'pickup', { volume: 0.7 });
  }

  private crack(l: LootItem, x: number, z: number): void {
    this.host.face(x, z);
    this.host.pickLock({
      tier: 4,
      name: 'safe',
      passes: 2,
      title: 'Cracking the safe',
      valid: () => Math.hypot(this.host.pos.x - x, this.host.pos.z - z) < 2,
      done: () => {
        this.app.audio.play('success');
        this.take(l, x, z);
      },
      failed: () => {},
    });
  }

  update(dt: number): void {
    this.t += dt;
    this.panel.update(dt);
    const night = this.app.env.state.night;
    this.homes.update(dt, night, (h) => this.occupied(h) || (this.job?.home === h && this.job.occupants.some((a) => a.mood !== 'dead')));
    const j = this.job;
    if (!j) return;
    const h = j.home;
    const p = this.host.pos;
    if (j.phase === 'done') {
      // Put the house back once the player is well away.
      if (Math.hypot(p.x - h.s.x, p.z - h.s.z) > 45 && this.homes.current !== h) {
        this.homes.close(h);
        this.job = null;
      }
      return;
    }
    if (j.phase !== 'open') return;
    const inside = this.homes.inside(h, p.x, p.z, -0.1) && !this.host.inCar();
    if (inside) j.wasInside = true;
    // Out of the front door: door shut behind you, haul fenced.
    if (j.wasInside && !inside) {
      this.end(j, true);
      return;
    }
    if (!j.wasInside && Math.hypot(p.x - h.step.x, p.z - h.step.z) > 10) {
      this.end(j, true);
      return;
    }
    // Passers-by notice an open door with someone moving about inside.
    j.check -= dt;
    if (j.check <= 0 && !j.spotted) {
      j.check = 1;
      const pop = this.app.world.population;
      for (const a of pop.people()) {
        if (a.role === 'cop' || a.mood === 'dead' || j.occupants.includes(a) || a === j.owner) continue;
        const d = Math.hypot(a.pos.x - h.step.x, a.pos.z - h.step.z);
        if (d > 16 || !pop.canSee(a.pos.x, a.pos.z, h.step.x, h.step.z)) continue;
        if (Math.random() < 0.35) {
          j.spotted = true;
          this.host.crime('burglary', h.step.x, h.step.z);
          this.panel.setHint('Someone saw the door! Get out');
          break;
        }
      }
    }
    this.ownerHome(j, dt);
  }

  /** The owner may come back while you're at it. */
  private ownerHome(j: Job, dt: number): void {
    const pop = this.app.world.population;
    const h = j.home;
    const s = h.s;
    if (j.owner) {
      const a = j.owner;
      if (!a.ctl) return;
      return;
    }
    j.ownerCheck -= dt;
    if (j.ownerCheck > 0) return;
    j.ownerCheck = 5;
    // Out somewhere: either off-screen, or walking about nearby (then that person turns for home).
    const free = (r: Resident) => {
      const a = pop.actorOf(r);
      return !a || (a.mood === 'calm' && !a.car && !a.ctl && Math.hypot(a.pos.x - h.step.x, a.pos.z - h.step.z) < 70);
    };
    const away = (this.byHome.get(h.si) ?? []).filter((r) => !j.inside.includes(r) && !pop.deadUntil.has(r.id) && free(r));
    if (!away.length) return;
    const m = this.app.world.minutes;
    let r = away.find((x) => {
      const st = pop.stateAt(x, m);
      return st.kind === 'at' && st.stop.place.kind === 'home';
    });
    // Or they forgot something.
    if (!r && Math.random() < 0.06) r = away[Math.floor(Math.random() * away.length)];
    if (!r) return;
    const a = pop.actorOf(r) ?? pop.spawnResident(r, h.step.x + Math.sin(s.rot) * 2.5, h.step.z + Math.cos(s.rot) * 2.5, s.rot + Math.PI);
    if (!a) return;
    a.path = [];
    a.role = 'resident';
    j.owner = a;
    this.app.audio.play('notify', { volume: 0.6 });
    this.app.notify.toast({ kind: 'warning', title: 'Someone\'s coming home', body: 'Hide or get out before they see you.', icon: 'home', duration: 3 });
    const layout = this.homes.layoutOf(h);
    const tgt = layout?.inside ?? { x: 0, z: s.d / 2 - 1 };
    const c = Math.cos(s.rot);
    const n = Math.sin(s.rot);
    const ix = s.x + tgt.x * c + tgt.z * n;
    const iz = s.z - tgt.x * n + tgt.z * c;
    let walked = 0;
    const far = Math.hypot(a.pos.x - h.step.x, a.pos.z - h.step.z);
    a.ctl = (act, dt2) => {
      const p = this.host.pos;
      const sees = Math.hypot(p.x - act.pos.x, p.z - act.pos.z) < 11 && pop.canSee(act.pos.x, act.pos.z, p.x, p.z);
      if (sees || walked > 12 + far) {
        act.ctl = null;
        if (sees) {
          this.host.crime('burglary', act.pos.x, act.pos.z, { victim: act });
          this.panel.setHint('The owner saw you!');
          j.spotted = true;
          pop.provoke(act, p);
        } else {
          act.then = 'idle';
        }
        return;
      }
      // Up the path and in through the door.
      const tx = walked < 2.5 + far ? h.step.x : ix;
      const tz = walked < 2.5 + far ? h.step.z : iz;
      const ex = tx - act.pos.x;
      const ez = tz - act.pos.z;
      const d = Math.hypot(ex, ez);
      act.speed = 1.4;
      if (d > 0.2) {
        const st = Math.min(d, act.speed * dt2);
        pop.move(act, ex / d, ez / d, st);
        walked += st;
      } else walked += dt2;
    };
  }

  /** The door shuts: pay out what's in the bag. */
  private end(j: Job, pay: boolean): void {
    if (j.phase === 'done') return;
    const was = j.phase;
    j.phase = 'done';
    if (was === 'open') this.homes.setDoor(j.home, false);
    else this.job = null;
    this.panel.hide();
    if (!pay || !j.haul.length) {
      if (was === 'open') this.app.notify.toast({ kind: 'info', title: 'Came away empty-handed', icon: 'home', duration: 2.5, silent: true });
      return;
    }
    const s = this.session;
    s.addMoney(j.total);
    s.data.stats.burglaries++;
    this.app.bus.emit('crime:burgled', { si: j.home.si, x: j.home.step.x, z: j.home.step.z, total: j.total });
    this.app.audio.play('money');
    this.app.notify.toast({ kind: 'money', title: `+${formatMoney(j.total)}`, body: `Fenced ${j.haul.length} item${j.haul.length === 1 ? '' : 's'} from the ${KIND_NAME[j.home.s.kind] ?? 'house'}`, icon: 'bag' });
    if (this.app.canSave) setTimeout(() => this.app.saveGame('auto', true), 400);
  }

  /** Busted, knocked out or a new session: the haul is gone. */
  abort(): void {
    const j = this.job;
    if (!j) return;
    j.haul.length = 0;
    j.total = 0;
    this.end(j, false);
    this.homes.reset();
    this.job = null;
  }

  dispose(): void {
    this.homes.dispose();
    this.panel.destroy();
    this.job = null;
  }
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

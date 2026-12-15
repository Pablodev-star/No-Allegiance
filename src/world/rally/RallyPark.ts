import * as THREE from 'three';
import type { App } from '@/App';
import type { GameSession } from '@/world/GameSession';
import type { Interactable } from '@/world/Sandbox';
import type { Vehicle } from '@/world/vehicles/Vehicle';
import { vehicleName } from '@/world/vehicles/catalog';
import { formatMoney } from '@/core/math';
import { RallyHud } from '@/ui/hud/RallyHud';
import { RallyScreen } from '@/ui/screens/RallyScreen';
import { RallyWorld } from './RallyWorld';
import { RallyRace, type RallyLevel, type RallyMode, type RallyOptions, type RallyResult } from './RallyRace';
import { PADDOCK, TRACK_W, lapTime, nearest, onCauseway, onIsland, track } from './track';

export interface RallyHost {
  pos: THREE.Vector3;
  /** The car the player is driving (null on foot). */
  car(): Vehicle | null;
  /** Stars on the player. */
  wanted(): number;
  /** A story mission is running (free races are off). */
  busy(): boolean;
  /** The game is paused or a dialogue is up. */
  frozen(): boolean;
}

const FEE: Record<RallyLevel, number> = { club: 250, pro: 750, story: 0 };

/**
 * Gravel Point: drive your own car (tuning and all) over the causeway, stop
 * on the start pad and race, alone against the clock or against a field.
 * Lap and race records are kept in the save.
 */
export class RallyPark {
  readonly world: RallyWorld;
  race: RallyRace | null = null;
  private hud: RallyHud;
  private padArmed = true;
  private desk: Interactable;
  private story: { done: (r: RallyResult | null) => void; target?: number } | null = null;
  private resultsOpen = false;

  constructor(
    private app: App,
    private session: GameSession,
    private host: RallyHost,
    parent: THREE.Group,
  ) {
    this.world = new RallyWorld(app.cityQuery);
    parent.add(this.world.group);
    this.hud = new RallyHud(app.layers.hud);
    const t = track();
    app.world.vehicles.surfaceHook = (x, z) => {
      if (onCauseway(x, z)) return { grip: 1, drag: 0 };
      if (!onIsland(x, z)) return null;
      if (Math.abs(x - PADDOCK.x) < PADDOCK.w / 2 && Math.abs(z - PADDOCK.z) < PADDOCK.d / 2) return { grip: 0.95, drag: 0.1 };
      const nr = nearest(t, x, z);
      // Loose gravel on the stage, grass and mud off it.
      if (nr.d < TRACK_W / 2 + 0.5) return { grip: 0.88, drag: 0.25 };
      if (nr.d < TRACK_W / 2 + 2.5) return { grip: 0.8, drag: 0.6 };
      return { grip: 0.68, drag: 1.6 };
    };
    const d = this.world.points.desk;
    this.desk = { id: 'rally-desk', position: new THREE.Vector3(d.x, 0, d.z + 1.8), radius: 2.2, verb: 'Race desk', label: 'Records · events', enabled: () => true, onInteract: () => this.openMenu() };
  }

  get racing(): boolean {
    return !!this.race && this.race.phase !== 'done';
  }

  /** Where the start pad is (for the map, missions). */
  get pad(): { x: number; z: number } {
    return this.world.points.pad;
  }

  get shore(): { x: number; z: number } {
    return this.world.points.shore;
  }

  interactables(): Interactable[] {
    if (this.racing || this.host.car()) return [];
    const p = this.host.pos;
    const d = this.world.points.desk;
    return Math.hypot(p.x - d.x, p.z - d.z - 1.8) < 3 ? [this.desk] : [];
  }

  private blockedReason(): string | null {
    const car = this.host.car();
    if (!car) return 'Drive onto the start pad in the car you want to race.';
    if (car.spec.cls === 'bus' || car.spec.cls === 'semi' || car.spec.cls === 'boxtruck') return 'That thing is not going round a rally stage.';
    if (car.condition !== 'ok' || car.health < 15) return 'Your car is in no state to race.';
    if (this.host.wanted() > 0) return 'Lose the police first. Marshals do not like sirens.';
    if (this.host.busy()) return 'Finish what you are doing first.';
    return null;
  }

  private prize(level: RallyLevel, rivals: number): number {
    return level === 'pro' ? 1500 + rivals * 900 : 600 + rivals * 400;
  }

  openMenu(): void {
    if (this.racing) return;
    const car = this.host.car();
    this.app.screens.push(
      new RallyScreen({
        menu: {
          car: car ? vehicleName(car.spec) : null,
          blocked: this.blockedReason(),
          records: this.session.data.rally,
          money: this.session.data.money,
          fee: (mode, level) => (mode === 'race' ? FEE[level] : 0),
          prize: (level, rivals) => this.prize(level, rivals),
          start: (o) => this.start({ mode: o.mode, laps: o.laps, rivals: o.mode === 'race' ? o.rivals : 0, level: o.level }),
        },
      }),
    );
  }

  /**
   * A story event: a race against a named rival (`boss`), or a time trial
   * against a `target` time. `done` gets the result (null if abandoned).
   */
  startStory(o: { boss?: NonNullable<RallyOptions['boss']>; laps: number; rivals: number; target?: number }, done: (r: RallyResult | null) => void): boolean {
    const car = this.host.car();
    if (!car || this.racing) return false;
    this.story = { done, target: o.target };
    if (o.boss || o.rivals > 0) this.begin(car, { mode: 'race', laps: o.laps, rivals: Math.max(1, o.rivals), level: 'story', boss: o.boss });
    else this.begin(car, { mode: 'solo', laps: o.laps, rivals: 0, level: 'story' });
    return true;
  }

  private start(o: { mode: RallyMode; laps: number; rivals: number; level: RallyLevel }): void {
    const car = this.host.car();
    if (!car || this.blockedReason()) return;
    const fee = o.mode === 'race' ? FEE[o.level] : 0;
    if (fee) {
      if (this.session.data.money < fee) return;
      this.session.addMoney(-fee);
    }
    this.begin(car, o);
  }

  private begin(car: Vehicle, o: RallyOptions): void {
    this.race?.dispose();
    const race = new RallyRace(this.app.world.vehicles, car, o, this.session.data.rally.splits);
    race.onEvent = (e, n) => this.event(e, n);
    this.race = race;
    this.hud.show(true);
    document.body.classList.add('is-racing');
    this.app.notify.banner('mission-start', o.level === 'story' ? `vs ${o.boss?.name ?? 'rival'}` : o.mode === 'race' ? 'Rally' : 'Time trial', `${o.laps} lap${o.laps > 1 ? 's' : ''} · Gravel Point`);
  }

  private event(e: 'light' | 'go' | 'lap' | 'sector' | 'finish' | 'best', n?: number): void {
    const app = this.app;
    const r = this.race!;
    switch (e) {
      case 'light':
        app.audio.play('tick', { volume: 0.9, pitch: 0.8 });
        break;
      case 'go':
        app.audio.play('success', { volume: 0.9 });
        break;
      case 'sector':
        this.hud.flash();
        app.audio.play('tick', { pitch: 1.5, volume: 0.6 });
        break;
      case 'lap': {
        this.hud.flash();
        const t = r.lastLap ?? 0;
        const rec = this.session.data.rally;
        const best = rec.bestLap === null || t < rec.bestLap;
        if (best) {
          rec.bestLap = t;
          rec.bestLapCar = vehicleName(r.me.v.spec);
          rec.splits = r.lapSplits();
          app.audio.play('success', { pitch: 1.2 });
        } else app.audio.play('tick', { pitch: 1.2 });
        if ((n ?? 0) < r.laps) app.notify.toast({ kind: best ? 'success' : 'info', title: best ? `Lap record ${lapTime(t)}` : `Lap ${n} · ${lapTime(t)}`, body: n === r.laps - 1 ? 'Final lap!' : '', icon: best ? 'star' : 'flag', duration: 2.5, silent: true });
        break;
      }
      case 'finish':
        if (r.result) this.results();
        break;
      default:
        break;
    }
  }

  private results(): void {
    const r = this.race!;
    const res = r.result!;
    const rec = this.session.data.rally;
    const story = this.story;
    const records: string[] = [];
    if (r.bestLap !== null && rec.bestLap === r.bestLap) records.push(`Lap record ${lapTime(r.bestLap)}`);
    const key = String(res.laps);
    if (res.total > 0 && (rec.bestRace[key] === undefined || res.total < rec.bestRace[key])) {
      rec.bestRace[key] = res.total;
      records.push(`${res.laps}-lap record ${lapTime(res.total)}`);
    }
    let prize = 0;
    if (r.rivals.length) {
      rec.races++;
      if (res.place === 1) rec.wins++;
      if (!story) {
        const full = this.prize(r.opts.level, r.rivals.length);
        prize = res.place === 1 ? full : res.place === 2 ? Math.round(full * 0.3) : res.place === 3 ? Math.round(full * 0.1) : 0;
        if (prize) this.session.addMoney(prize);
      }
    }
    this.hud.show(false);
    this.resultsOpen = true;
    this.app.audio.play(res.place === 1 ? 'success' : 'tick');
    this.app.screens.push(
      new RallyScreen({
        results: {
          result: res,
          records,
          prize,
          title: story ? (story.target ? (res.total <= story.target ? `Under ${lapTime(story.target)}` : `Missed ${lapTime(story.target)}`) : res.place === 1 ? 'You beat them' : 'Beaten') : undefined,
          onClose: () => {
            this.resultsOpen = false;
            this.end();
            if (story) {
              this.story = null;
              story.done(res);
            }
            if (prize) this.app.notify.toast({ kind: 'money', title: `+${formatMoney(prize)}`, body: 'Prize money', icon: 'money', duration: 2.5 });
          },
        },
      }),
    );
  }

  private end(): void {
    this.race?.dispose();
    this.race = null;
    this.hud.show(false);
    document.body.classList.remove('is-racing');
  }

  /** Walks away mid-race (left the car, wrecked it, mission over). */
  abort(why: string | null): void {
    if (!this.race) return;
    const story = this.story;
    this.race.abort();
    this.end();
    if (why) this.app.notify.toast({ kind: 'warning', title: 'Race abandoned', body: why, icon: 'flag', duration: 3 });
    if (story) {
      this.story = null;
      story.done(null);
    }
  }

  update(dt: number): void {
    this.world.update(dt);
    const car = this.host.car();
    const r = this.race;
    if (r && !this.resultsOpen) {
      if (r.phase !== 'done') {
        if (!car || car !== r.me.v) return this.abort('You left your car.');
        if (car.condition !== 'ok') return this.abort('Your car is finished.');
        if (this.app.input.pressed('reload') && r.phase === 'race') r.resetMe();
        else if (r.offTrack > 8) r.resetMe();
      }
      r.update(dt, this.host.frozen());
      this.hud.update(r, dt, this.session.data.rally.bestLap);
      return;
    }
    // Stop on the start pad to bring up the race desk.
    if (!car || this.resultsOpen) return;
    const p = this.world.points.pad;
    const on = Math.hypot(car.body.x - p.x, car.body.z - p.z) < p.r;
    if (!on) this.padArmed = true;
    else if (this.padArmed && car.speed < 1.2 && !this.host.frozen() && !this.host.busy()) {
      this.padArmed = false;
      this.openMenu();
    }
  }

  dispose(): void {
    this.end();
    this.app.world.vehicles.surfaceHook = null;
    this.world.dispose();
    this.hud.dispose();
  }
}

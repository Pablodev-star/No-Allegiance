import type { Actor, Population } from '@/world/people/Population';
import type { Vehicle } from '@/world/vehicles/Vehicle';
import type { PhoneStage } from '@/render/CharacterModel';

export type CrimeKind =
  | 'assault'
  | 'kill'
  | 'assaultCop'
  | 'killCop'
  | 'shots'
  | 'vandal'
  | 'theftAttempt'
  | 'theft'
  | 'carjack'
  | 'explosion'
  | 'runOver'
  | 'burglaryAttempt'
  | 'burglary'
  | 'robbery'
  | 'bankRobbery'
  | 'planeTheft';

interface CrimeDef {
  /** Stars this crime is worth on its own. */
  stars: number;
  /** Repeating it can't push past this. */
  cap: number;
  /** Adds to the running heat (repeat offences escalate). */
  score: number;
  /** How far away people notice: line of sight, or hearing for loud crimes. */
  sight: number;
  hear?: number;
  /** Someone always knows (the victim calls it in). */
  certain?: boolean;
}

export const CRIMES: Record<CrimeKind, CrimeDef> = {
  // One star: small stuff. Two: serious, a person hurt or a place robbed.
  // Three: cops hurt or a big scene. Four and five need a long rampage or
  // something extreme (a stolen aircraft, the bank vault).
  assault: { stars: 1, cap: 2, score: 0.8, sight: 30 },
  runOver: { stars: 1, cap: 2, score: 1, sight: 40 },
  kill: { stars: 2, cap: 3, score: 2.2, sight: 40 },
  assaultCop: { stars: 2, cap: 3, score: 2.2, sight: 0, certain: true },
  killCop: { stars: 3, cap: 5, score: 4.5, sight: 0, certain: true },
  shots: { stars: 1, cap: 1, score: 0.25, sight: 40, hear: 60 },
  vandal: { stars: 1, cap: 1, score: 0.3, sight: 45 },
  theftAttempt: { stars: 1, cap: 1, score: 0.5, sight: 28 },
  theft: { stars: 1, cap: 1, score: 0.6, sight: 28 },
  carjack: { stars: 1, cap: 2, score: 1.2, sight: 30 },
  explosion: { stars: 2, cap: 4, score: 2.5, sight: 60, hear: 160 },
  burglaryAttempt: { stars: 1, cap: 1, score: 0.5, sight: 24 },
  burglary: { stars: 2, cap: 2, score: 1.5, sight: 22 },
  robbery: { stars: 2, cap: 3, score: 2.2, sight: 14 },
  bankRobbery: { stars: 3, cap: 4, score: 5, sight: 0, certain: true },
  /** The tower watches the apron: a stolen aircraft is always called in. */
  planeTheft: { stars: 4, cap: 5, score: 12, sight: 0, certain: true },
};

/** Heat needed for each star (index = stars). */
const SCORE_STARS = [0, 0.5, 3.5, 9, 18, 34];

export function starsForScore(score: number): number {
  let s = 0;
  for (let i = 1; i < SCORE_STARS.length; i++) if (score >= SCORE_STARS[i]) s = i;
  return s;
}

/** Seconds the police must go without seeing you before they give up. */
export function escapeTime(stars: number): number {
  return stars <= 0 ? 0 : 24 + stars * 19;
}

/** How far from the last place they saw you before they give up. */
export function escapeDistance(stars: number): number {
  return stars <= 0 ? 0 : 90 + stars * 45;
}

/** Seconds between a crime and the call reaching the police (nobody dials instantly). */
export function reportDelay(rand: () => number = Math.random): number {
  return 5 + rand() * 5;
}

/** Seconds to get the phone out, and to dial, before the call is ringing. */
export const PHONE_OUT = 0.9;
export const PHONE_DIAL = 2.0;
/** Someone the player hurt or threatened this recently is in no state to call. */
export const CALM_AFTER = 4;
/** A call that nobody manages to make is forgotten after this long. */
const CALL_GIVE_UP = 90;

/** Where a call is at, `t` seconds in (calls of `dur` seconds). */
export function phoneStage(t: number): PhoneStage {
  return t < PHONE_OUT ? 'out' : t < PHONE_OUT + PHONE_DIAL ? 'dial' : 'ear';
}

type Caller = Actor | Vehicle;

interface Pending {
  kind: CrimeKind;
  x: number;
  z: number;
  /** People who saw it (they may call, one at a time). */
  witnesses: Actor[];
  /** Cars and bikes whose drivers saw it. */
  cars: Vehicle[];
  bonus: number;
  /** The police know anyway (cameras, the tower, a radio): no phone call. */
  sure: boolean;
  /** Every offence folded into this call, each scored on its own. */
  kinds: CrimeKind[];
  /** Who is on the phone right now. */
  caller: Caller | null;
  /** Seconds into the current call, and how long it takes to get through. */
  t: number;
  dur: number;
  /** Seconds since the crime. */
  age: number;
}

const isActor = (c: Caller): c is Actor => (c as Actor).r !== undefined;

export interface WantedEvents {
  changed?(stars: number, prev: number): void;
  escaped?(): void;
  reported?(kind: CrimeKind): void;
  /** Someone has started calling the police. */
  calling?(kind: CrimeKind): void;
}

/**
 * The wanted level: 0–5 stars. Crimes only count when somebody sees or hears
 * them (and lives to call it in, a few seconds later) or a cop is watching.
 * Stars go once the police have lost sight of you for long enough, far
 * enough from where they last saw you.
 */
export class Wanted {
  stars = 0;
  /** Running heat; repeat offences escalate. Cools slowly. */
  score = 0;
  /** Police can see the player right now. */
  seen = false;
  /** Seconds since the police last saw the player. */
  unseen = 0;
  /** Last place the police knew the player was. */
  readonly lkp = { x: 0, z: 0 };
  /** Car the police saw the player in (switching cars unseen loses them). */
  knownCar: unknown = null;
  /** Crimes the police can witness directly (set by the police system). */
  copSees: (x: number, z: number) => boolean = () => false;
  events: WantedEvents = {};
  private pending: Pending[] = [];
  /** The worst single crime since the stars came. */
  private cap = 0;

  constructor(private population: Population) {}

  get active(): boolean {
    return this.stars > 0;
  }

  /**
   * A crime at (x, z). `bonus` adds stars (an expensive car). A cop who sees
   * it acts at once. Otherwise a witness has to call it in: they take out a
   * phone, dial and wait for an answer, which takes 5–10 s. Kill them, or
   * keep hurting them, and the call never happens (someone else may try).
   * The victim can call too, once you leave them alone.
   */
  report(kind: CrimeKind, x: number, z: number, opts: { bonus?: number; victim?: Actor; certain?: boolean } = {}): void {
    const def = CRIMES[kind];
    const bonus = opts.bonus ?? 0;
    if (this.copSees(x, z)) {
      this.apply(kind, x, z, bonus, true);
      return;
    }
    const sure = !!(def.certain || opts.certain);
    // Who saw (or heard) it.
    const witnesses: Actor[] = [];
    for (const a of this.population.people()) {
      if (a === opts.victim || a.role === 'cop') continue;
      const d = Math.hypot(a.pos.x - x, a.pos.z - z);
      if ((def.hear && d < def.hear) || (d < def.sight && this.population.canSee(a.pos.x, a.pos.z, x, z))) witnesses.push(a);
    }
    if (opts.victim && opts.victim.mood !== 'dead') witnesses.push(opts.victim);
    const cars = def.sight || def.hear ? this.population.witnessCars(x, z, def.hear ?? def.sight) : [];
    if (!sure && !witnesses.length && !cars.length) return;
    // One call per crime scene is enough: fold repeats into the pending one.
    const same = this.pending.find((p) => Math.hypot(p.x - x, p.z - z) < 25);
    if (same) {
      if (CRIMES[kind].score > CRIMES[same.kind].score) same.kind = kind;
      same.bonus = Math.max(same.bonus, bonus);
      same.sure ||= sure;
      for (const w of witnesses) if (!same.witnesses.includes(w)) same.witnesses.push(w);
      for (const c of cars) if (!same.cars.includes(c)) same.cars.push(c);
      if (!same.kinds.includes(kind)) same.kinds.push(kind);
      return;
    }
    this.pending.push({ kind, x, z, witnesses, cars, bonus, sure, kinds: [kind], caller: null, t: 0, dur: reportDelay(), age: 0 });
  }

  /** Seconds until the first call goes through, once someone is actually on the line (null otherwise). */
  get callIn(): number | null {
    let t: number | null = null;
    for (const p of this.pending) {
      if (!p.sure && (!p.caller || phoneStage(p.t) !== 'ear')) continue;
      const left = p.dur - p.t;
      t = t === null ? left : Math.min(t, left);
    }
    return t;
  }

  /** Somebody may still call the police about something (including people reaching for a phone). */
  get callPending(): boolean {
    return this.pending.length > 0;
  }

  /** Can this witness make a call right now? */
  private canCall(c: Caller): boolean {
    if (isActor(c)) return this.population.present(c) && !c.driver && c.harmT >= CALM_AFTER && c.mood !== 'thrown' && c.mood !== 'dive';
    return c.occupant === 'ai' && c.alive && !!c.view;
  }

  /** Could they call later (alive and still around, maybe just shaken)? */
  private mayCall(c: Caller): boolean {
    if (isActor(c)) return this.population.present(c) && !c.driver;
    return c.occupant === 'ai' && c.alive && !!c.view;
  }

  private busy(c: Caller): boolean {
    return this.pending.some((p) => p.caller === c);
  }

  /** Shows the call on the caller (a rider on a bike too; inside a car nobody sees it). */
  private show(c: Caller, stage: PhoneStage): void {
    if (isActor(c)) {
      c.model.phone = stage;
      c.calling = stage !== 'none';
    } else if (c.view?.rider) c.view.rider.phone = stage;
  }

  private hangUp(p: Pending): void {
    if (p.caller) this.show(p.caller, 'none');
    p.caller = null;
    p.t = 0;
  }

  /** Runs the calls: picks a caller, plays the call, puts the stars on when it gets through. */
  private calls(dt: number): void {
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      p.age += dt;
      if (p.sure) {
        p.t += dt;
        if (p.t >= p.dur) {
          this.pending.splice(i, 1);
          this.hangUp(p);
          this.put(p);
        }
        continue;
      }
      // Caller killed, gone, or being beaten: the call is cut off.
      if (p.caller && !this.canCall(p.caller)) this.hangUp(p);
      if (!p.caller) {
        const pick = this.pickCaller(p);
        if (pick === 'none') {
          this.pending.splice(i, 1);
          continue;
        }
        if (pick) {
          p.caller = pick;
          p.t = 0;
          p.dur = reportDelay();
        }
      }
      if (!p.caller) {
        if (p.age > CALL_GIVE_UP) this.pending.splice(i, 1);
        continue;
      }
      const was = phoneStage(p.t);
      p.t += dt;
      const now = phoneStage(p.t);
      this.show(p.caller, now);
      if (now === 'ear' && was !== 'ear') this.events.calling?.(p.kind);
      if (p.t >= p.dur) {
        this.pending.splice(i, 1);
        this.hangUp(p);
        this.put(p);
      }
    }
  }

  /** The next person to try calling: null = nobody yet (wait), 'none' = nobody ever will. */
  private pickCaller(p: Pending): Caller | null | 'none' {
    let best: Caller | null = null;
    let bd = Infinity;
    let later = false;
    for (const c of [...p.witnesses, ...p.cars]) {
      if (!this.mayCall(c)) continue;
      later = true;
      if (this.busy(c) || !this.canCall(c)) continue;
      const pos = isActor(c) ? c.pos : c.body;
      // People on foot first (they're the ones you'd see), nearest first.
      const d = Math.hypot(pos.x - p.x, pos.z - p.z) + (isActor(c) ? 0 : 40);
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    return best ?? (later ? null : 'none');
  }

  private put(p: Pending): void {
    p.kinds.slice(0, 8).forEach((k, i) => this.apply(k, p.x, p.z, i === 0 ? p.bonus : 0, false));
  }

  /** Puts the stars on. */
  private apply(kind: CrimeKind, x: number, z: number, bonus: number, seenByCop: boolean): void {
    const def = CRIMES[kind];
    const prev = this.stars;
    this.score += def.score;
    this.cap = Math.max(this.cap, Math.min(5, def.cap + bonus));
    const want = Math.min(this.cap, Math.max(def.stars + bonus, starsForScore(this.score)));
    this.stars = Math.max(this.stars, Math.min(5, want));
    // The police know where it happened.
    this.lkp.x = x;
    this.lkp.z = z;
    if (!seenByCop) this.unseen = Math.min(this.unseen, escapeTime(this.stars) * 0.5);
    else this.unseen = 0;
    this.events.reported?.(kind);
    if (this.stars !== prev) this.events.changed?.(this.stars, prev);
  }

  /** A story beat sets the stars directly (the police already know where you are). */
  force(n: number, x: number, z: number): void {
    const prev = this.stars;
    this.cap = Math.max(this.cap, Math.min(5, n));
    this.stars = Math.max(this.stars, Math.min(5, n));
    this.score = Math.max(this.score, n * 2.5);
    this.lkp.x = x;
    this.lkp.z = z;
    this.unseen = 0;
    this.seen = true;
    if (this.stars !== prev) this.events.changed?.(this.stars, prev);
  }

  /** The police can see the player at (x, z) in `car` (or on foot). */
  spotted(x: number, z: number, car: unknown): void {
    this.seen = true;
    this.unseen = 0;
    this.lkp.x = x;
    this.lkp.z = z;
    this.knownCar = car;
  }

  /**
   * `hidden` = somewhere the police won't look (indoors, out of sight);
   * `calm` = not speeding or crashing about.
   */
  update(dt: number, px: number, pz: number, hidden: boolean, calm: boolean): void {
    this.calls(dt);
    this.score = Math.max(0, this.score - dt * (this.stars ? 0.006 : 0.03));
    if (!this.stars) {
      this.seen = false;
      return;
    }
    if (this.seen) {
      this.seen = false;
      return;
    }
    const far = Math.hypot(px - this.lkp.x, pz - this.lkp.z);
    // Lying low (hidden, or calm and far away) is what loses them.
    let rate = calm ? 1 : 0.55;
    if (hidden) rate *= 1.7;
    if (far > escapeDistance(this.stars)) rate *= 1.35;
    this.unseen += dt * rate;
    if (this.unseen >= escapeTime(this.stars) && (far > escapeDistance(this.stars) || hidden)) this.clear(true);
  }

  /** Spotted within the last moment (sight checks run a few times a second). */
  get recentlySeen(): boolean {
    return this.stars > 0 && this.unseen < 1.2;
  }

  /** Stars gone (escaped, busted, new game). */
  clear(escaped = false): void {
    const prev = this.stars;
    this.stars = 0;
    this.score = 0;
    this.cap = 0;
    this.unseen = 0;
    this.knownCar = null;
    for (const p of this.pending) this.hangUp(p);
    this.pending.length = 0;
    if (prev) this.events.changed?.(0, prev);
    if (escaped && prev) this.events.escaped?.();
  }

  /** 0..1 progress towards losing them (for the HUD flashing). */
  get escapeProgress(): number {
    return this.stars ? Math.min(1, this.unseen / escapeTime(this.stars)) : 0;
  }
}

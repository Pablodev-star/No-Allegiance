import type { Actor, Population } from '@/world/people/Population';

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
  assault: { stars: 1, cap: 3, score: 1, sight: 30 },
  runOver: { stars: 1, cap: 3, score: 1.2, sight: 40 },
  kill: { stars: 2, cap: 4, score: 3, sight: 40 },
  assaultCop: { stars: 2, cap: 5, score: 3, sight: 0, certain: true },
  killCop: { stars: 3, cap: 5, score: 5.5, sight: 0, certain: true },
  shots: { stars: 1, cap: 2, score: 0.5, sight: 40, hear: 60 },
  vandal: { stars: 1, cap: 2, score: 0.45, sight: 45 },
  theftAttempt: { stars: 1, cap: 2, score: 1, sight: 28 },
  theft: { stars: 1, cap: 2, score: 1, sight: 28 },
  carjack: { stars: 1, cap: 3, score: 2, sight: 30, certain: true },
  explosion: { stars: 2, cap: 4, score: 3, sight: 60, hear: 160 },
  burglaryAttempt: { stars: 1, cap: 2, score: 1, sight: 24 },
  burglary: { stars: 2, cap: 3, score: 2, sight: 22 },
  robbery: { stars: 2, cap: 4, score: 3, sight: 0, certain: true },
  bankRobbery: { stars: 3, cap: 5, score: 6, sight: 0, certain: true },
  /** The tower watches the apron: a stolen aircraft is always called in. */
  planeTheft: { stars: 4, cap: 5, score: 12, sight: 0, certain: true },
};

/** Heat needed for each star (index = stars). */
const SCORE_STARS = [0, 0.5, 3, 7, 12, 19];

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

interface Pending {
  kind: CrimeKind;
  x: number;
  z: number;
  t: number;
  witnesses: Actor[];
  drivers: number;
  bonus: number;
  /** The victim calls it in: no witnesses needed. */
  sure: boolean;
  /** Every offence folded into this call, each scored on its own. */
  kinds: CrimeKind[];
}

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
   * A crime at (x, z). `bonus` adds stars (an expensive car). A cop who sees it
   * acts at once; anyone else takes 5–10 s to get the call through, and only
   * if they are still alive (and, for witnesses, still around) by then.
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
    const drivers = this.population.witnesses(x, z, def.hear ?? def.sight) - witnesses.length;
    if (!sure && !witnesses.length && drivers <= 0) return;
    // One call per crime scene is enough: fold repeats into the pending one.
    const same = this.pending.find((p) => Math.hypot(p.x - x, p.z - z) < 25);
    if (same) {
      if (CRIMES[kind].score > CRIMES[same.kind].score) same.kind = kind;
      same.bonus = Math.max(same.bonus, bonus);
      same.sure ||= sure;
      for (const w of witnesses) if (!same.witnesses.includes(w)) same.witnesses.push(w);
      same.drivers = Math.max(same.drivers, drivers);
      same.kinds.push(kind);
      return;
    }
    this.pending.push({ kind, x, z, t: reportDelay(), witnesses, drivers: Math.max(0, drivers), bonus, sure, kinds: [kind] });
    this.events.calling?.(kind);
  }

  /** Seconds until the first call goes through (null when nobody is calling). */
  get callIn(): number | null {
    let t: number | null = null;
    for (const p of this.pending) t = t === null ? p.t : Math.min(t, p.t);
    return t;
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
    // Calls going through.
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      p.t -= dt;
      if (p.t > 0) continue;
      this.pending.splice(i, 1);
      const alive = p.witnesses.filter((a) => a.mood !== 'dead').length + p.drivers;
      if (alive > 0 || p.sure) p.kinds.slice(0, 8).forEach((k, i) => this.apply(k, p.x, p.z, i === 0 ? p.bonus : 0, false));
    }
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
    this.pending.length = 0;
    if (prev) this.events.changed?.(0, prev);
    if (escaped && prev) this.events.escaped?.();
  }

  /** 0..1 progress towards losing them (for the HUD flashing). */
  get escapeProgress(): number {
    return this.stars ? Math.min(1, this.unseen / escapeTime(this.stars)) : 0;
  }
}

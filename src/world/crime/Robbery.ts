import type { App } from '@/App';
import type { GameSession } from '@/world/GameSession';
import type { Actor } from '@/world/people/Population';
import type { Interiors, Shop } from '@/world/interiors/Interiors';
import type { ShopCategory } from '@/world/interiors/shops';
import type { HeistPanel } from '@/ui/hud/HeistPanel';
import type { CrimeKind } from './Wanted';
import { ITEMS } from '@/data/items';
import { formatMoney } from '@/core/math';

export interface RobberyHost {
  pos: { x: number; z: number };
  /** A gun is out and pointed. */
  armed(): boolean;
  crime(kind: CrimeKind, x: number, z: number, victim?: Actor): void;
}

/** Cash in the till by kind of business: [min, max]. */
export const TILL: Record<ShopCategory, [number, number]> = {
  mart: [140, 380],
  pharmacy: [180, 460],
  food: [90, 260],
  cafe: [80, 220],
  bar: [180, 420],
  retail: [140, 360],
  hardware: [180, 420],
  fireworks: [140, 340],
  pawn: [380, 900],
  guns: [480, 1100],
  jewelry: [1200, 2600],
  office: [180, 460],
  cars: [700, 1600],
  bank: [3800, 8500],
};

/** Seconds the gun has to stay on the clerk to empty the till. */
export function robTime(cat: ShopCategory): number {
  return cat === 'bank' ? 12 : cat === 'jewelry' ? 10 : cat === 'pawn' || cat === 'guns' || cat === 'cars' ? 8 : 6;
}

/** What else comes over the counter: [item, qty]. */
export function robGoods(cat: ShopCategory, has: (id: string) => boolean, rnd: () => number): [string, number][] {
  switch (cat) {
    case 'guns': {
      const gun = ['revolver', 'shotgun', 'smg'].filter((g) => !has(g));
      return gun.length && rnd() < 0.6 ? [[gun[Math.floor(rnd() * gun.length)], 1], ['ammoPistol', 24]] : [['ammoPistol', 36], ['ammoShells', 12]];
    }
    case 'fireworks':
      return [['dynamite', 2 + Math.floor(rnd() * 2)]];
    case 'pharmacy':
      return [['bandage', 3]];
    case 'mart':
      return [['snack', 2], ['soda', 2]];
    case 'hardware':
      return [[has('knife') ? 'bat' : 'knife', 1]];
    default:
      return [];
  }
}

/** Game minutes before a till is worth robbing again (three days). */
export const RESTOCK = 3 * 1440;
const REACH = 4.5;

interface Job {
  shop: Shop;
  clerk: Actor;
  total: number;
  got: number;
  p: number;
  time: number;
  cat: ShopCategory;
}

/**
 * Holding up a shop: point a gun at the clerk and keep it there while they
 * empty the till. The clerk (or a customer) calls the police once you're
 * gone; a bank brings the guards and a heavier response, a gun shop clerk
 * may shoot back. Walk away early and you leave with what's in the bag.
 */
export class Robbery {
  job: Job | null = null;

  constructor(
    private app: App,
    private session: GameSession,
    private interiors: Interiors,
    private panel: HeistPanel,
    private host: RobberyHost,
  ) {}

  get active(): boolean {
    return !!this.job;
  }

  /** Minute this shop's till is full again (0 = now). */
  private restockAt(shop: Shop): number {
    return this.session.data.robbed?.[shop.si] ?? 0;
  }

  canRob(shop: Shop): boolean {
    return !this.job && this.app.world.minutes >= this.restockAt(shop);
  }

  start(shop: Shop, clerk: Actor): void {
    if (this.job) return;
    const cat = shop.prof.category;
    if (!this.canRob(shop)) {
      this.app.notify.toast({ kind: 'info', title: 'Nothing left', body: 'The till was emptied not long ago. Come back in a few days.', icon: 'lock' });
      return;
    }
    const [lo, hi] = TILL[cat];
    const total = Math.round(lo + Math.random() * (hi - lo));
    this.job = { shop, clerk, total, got: 0, p: 0, time: robTime(cat), cat };
    const p = this.host.pos;
    this.host.crime(cat === 'bank' ? 'bankRobbery' : 'robbery', p.x, p.z, clerk);
    if (cat === 'bank') this.interiors.alarm(shop, false);
    // Some gun shop owners keep a shotgun under the counter.
    else if (cat === 'guns' && Math.random() < 0.5) setTimeout(() => this.job && this.interiors.fightBack(shop), 1800);
    this.panel.show(cat === 'bank' ? 'Bank job' : 'Hold-up', 'Keep the gun on them');
    this.panel.progress(0);
    this.app.audio.play('alarm', { volume: 0.5 });
  }

  update(dt: number): void {
    const j = this.job;
    this.panel.update(dt);
    if (!j) return;
    // Nobody calls the police with a gun in their face: the clerk waits until you're gone.
    j.clerk.harmT = 0;
    const p = this.host.pos;
    const d = Math.hypot(j.clerk.pos.x - p.x, j.clerk.pos.z - p.z);
    const gone = this.interiors.clerkOf(j.shop) !== j.clerk || this.interiors.current !== j.shop;
    if (gone) {
      this.end();
      return;
    }
    const covering = this.host.armed() && d < REACH + (j.cat === 'bank' ? 2 : 0);
    if (!covering) {
      this.panel.setHint(d >= REACH ? 'Get closer to the counter' : 'Point the gun at them');
      return;
    }
    this.panel.setHint(j.cat === 'bank' ? 'The teller is filling the bag · guards are coming' : 'The clerk is filling the bag');
    const before = j.p;
    j.p = Math.min(1, j.p + dt / j.time);
    this.panel.progress(j.p);
    // The cash comes over in quarters.
    for (const q of [0.25, 0.5, 0.75, 1]) {
      if (before < q && j.p >= q) {
        const add = Math.round(j.total * 0.25);
        j.got += add;
        this.panel.setHaul(j.got, 0);
        this.panel.pop(`+ Cash ${formatMoney(add)}`);
        this.app.audio.play('money', { volume: 0.5 });
      }
    }
    if (j.p >= 1) this.end();
  }

  /** Bags what was handed over and closes the job. */
  private end(): void {
    const j = this.job;
    if (!j) return;
    this.job = null;
    const s = this.session;
    const done = j.p >= 1;
    if (j.got > 0) s.addMoney(j.got);
    const goods = done ? robGoods(j.cat, (id) => s.hasItem(id), Math.random) : [];
    const got: string[] = [];
    for (const [id, n] of goods) if (s.addItem(id, n)) got.push(n > 1 ? `${ITEMS[id]?.name ?? id} ×${n}` : (ITEMS[id]?.name ?? id));
    if (j.got > 0) {
      (s.data.robbed ??= {})[j.shop.si] = this.app.world.minutes + RESTOCK;
      s.data.stats.robberies++;
    }
    this.app.bus.emit('crime:robbed', { cat: j.cat, si: j.shop.si, got: j.got, done });
    this.panel.progress(-1);
    this.panel.setHint(done ? 'Done · now lose the cops' : 'You ran with what you had');
    setTimeout(() => !this.job && this.panel.hide(), 2600);
    if (j.got > 0)
      this.app.notify.toast({
        kind: 'money',
        title: `+${formatMoney(j.got)}`,
        body: `${done ? 'Robbed' : 'Half-robbed'} ${j.shop.prof.name}${got.length ? ` · ${got.join(', ')}` : ''}`,
        icon: 'money',
      });
  }

  abort(): void {
    if (!this.job) return;
    this.job = null;
    this.panel.hide();
  }
}

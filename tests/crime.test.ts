import { describe, expect, it } from 'vitest';
import { judgeLock, lockDifficulty } from '@/ui/hud/LockMinigame';
import { CALM_AFTER, CRIMES, PHONE_DIAL, PHONE_OUT, Wanted, escapeTime, starsForScore } from '@/world/crime/Wanted';
import type { Actor, Population } from '@/world/people/Population';
import { VEHICLES, VEHICLE_BY_ID, vehicleTier } from '@/world/vehicles/catalog';
import { WEAPONS, AMMO, weaponForItem } from '@/data/weapons';
import { ITEMS } from '@/data/items';
import { RETAIL_KINDS, clockText, isOpenAt, shopProfile, staffNeeded, staffShifts, weekdayOf, type ShopProfile } from '@/world/interiors/shops';
import type { Structure } from '@/world/map/types';
import { shopDialogue } from '@/data/dialogues';

/** A population with a fixed crowd standing about. */
function crowd(people: { x: number; z: number }[]): Population {
  const actors = people.map((p) => person(p.x, p.z));
  return {
    people: function* () {
      yield* actors;
    },
    witnesses: () => 0,
    witnessCars: () => [],
    present: (a: { mood: string }) => a.mood !== 'dead',
    canSee: () => true,
  } as unknown as Population;
}

/** Someone standing at (x, z), able to use a phone. */
function person(x: number, z: number): Actor {
  return { r: 0.3, pos: { x, y: 0, z }, role: 'resident', mood: 'calm', harmT: 999, calling: false, driver: false, model: { phone: 'none' } } as unknown as Actor;
}

describe('lock minigame', () => {
  it('gets harder with the value of the car', () => {
    for (let t = 1; t <= 4; t++) {
      const a = lockDifficulty(t - 1);
      const b = lockDifficulty(t);
      expect(b.green).toBeLessThan(a.green);
      expect(b.red).toBeGreaterThan(a.red);
      expect(b.speed).toBeGreaterThan(a.speed);
    }
    expect(lockDifficulty(0).passes).toBe(1);
    expect(lockDifficulty(4).passes).toBe(2);
    expect(lockDifficulty(99)).toEqual(lockDifficulty(4));
  });

  it('judges green, red and plain misses', () => {
    expect(judgeLock(0.5, 0.5, 0.2, 0.3)).toBe('hit');
    expect(judgeLock(0.59, 0.5, 0.2, 0.3)).toBe('hit');
    expect(judgeLock(0.65, 0.5, 0.2, 0.3)).toBe('red');
    expect(judgeLock(0.9, 0.5, 0.2, 0.3)).toBe('miss');
  });
});

describe('wanted level', () => {
  it('maps heat to stars', () => {
    expect(starsForScore(0)).toBe(0);
    expect(starsForScore(1)).toBe(1);
    expect(starsForScore(100)).toBe(5);
    for (let s = 0; s < 100; s += 0.5) expect(starsForScore(s + 0.5)).toBeGreaterThanOrEqual(starsForScore(s));
  });

  it('a carjacked driver calls once you leave them alone, after taking out a phone', () => {
    const w = new Wanted(crowd([]));
    const victim = person(3, 0);
    victim.harmT = 0;
    w.report('carjack', 0, 0, { victim });
    // Still being roughed up: no call.
    w.update(20, 0, 0, false, true);
    expect(w.stars).toBe(0);
    expect(victim.calling).toBe(false);
    victim.harmT = CALM_AFTER + 1;
    w.update(0.1, 0, 0, false, true);
    expect(victim.calling).toBe(true);
    expect(victim.model.phone).toBe('out');
    // Getting the phone out and dialling isn't "calling" yet.
    expect(w.callIn).toBeNull();
    expect(w.callPending).toBe(true);
    w.update(PHONE_OUT, 0, 0, false, true);
    expect(victim.model.phone).toBe('dial');
    w.update(PHONE_DIAL, 0, 0, false, true);
    expect(victim.model.phone).toBe('ear');
    expect(w.callIn).toBeGreaterThan(0);
    w.update(10, 0, 0, false, true);
    expect(w.stars).toBe(CRIMES.carjack.stars);
    expect(w.callIn).toBeNull();
    expect(victim.calling).toBe(false);
    expect(victim.model.phone).toBe('none');
  });

  it('killing the caller cuts the call off, and another witness tries', () => {
    const pop = crowd([{ x: 5, z: 0 }, { x: 12, z: 0 }]);
    const [near, far] = [...pop.people()];
    const w = new Wanted(pop);
    w.report('theft', 0, 0);
    w.update(4, 0, 0, false, true);
    expect(near.calling).toBe(true);
    expect(far.calling).toBe(false);
    near.mood = 'dead';
    w.update(0.1, 0, 0, false, true);
    expect(near.calling).toBe(false);
    expect(far.calling).toBe(true);
    // The new call starts from scratch.
    w.update(4, 0, 0, false, true);
    expect(w.stars).toBe(0);
    far.mood = 'dead';
    w.update(20, 0, 0, false, true);
    expect(w.stars).toBe(0);
    expect(w.callPending).toBe(false);
  });

  it('cameras and radios need no phone call', () => {
    const w = new Wanted(crowd([]));
    w.report('bankRobbery', 0, 0);
    expect(w.callIn).toBeGreaterThanOrEqual(5);
    w.update(10.1, 0, 0, false, true);
    expect(w.stars).toBeGreaterThan(0);
  });

  it('a cop watching acts at once', () => {
    const w = new Wanted(crowd([]));
    w.copSees = () => true;
    w.report('theft', 0, 0);
    expect(w.stars).toBe(1);
  });

  it('nobody sees, nobody calls', () => {
    const w = new Wanted(crowd([]));
    w.report('theft', 0, 0);
    w.update(10, 0, 0, false, true);
    expect(w.stars).toBe(0);
  });

  it('witnesses call after a short delay', () => {
    const w = new Wanted(crowd([{ x: 5, z: 0 }]));
    w.report('theft', 0, 0);
    expect(w.stars).toBe(0);
    w.update(4, 0, 0, false, true);
    expect(w.stars).toBe(0);
    w.update(6.1, 0, 0, false, true);
    expect(w.stars).toBe(1);
  });

  it('knocking down street furniture never goes past one star', () => {
    const w = new Wanted(crowd([{ x: 5, z: 0 }]));
    w.report('vandal', 0, 0);
    w.update(10.1, 0, 0, false, true);
    expect(w.stars).toBe(1);
    for (let i = 0; i < 40; i++) {
      w.report('vandal', 0, 0);
      w.update(10.1, 0, 0, false, true);
    }
    expect(w.stars).toBe(1);
  });

  it('a few shots are only one star; extreme crimes reach five', () => {
    const w = new Wanted(crowd([{ x: 5, z: 0 }]));
    for (let i = 0; i < 8; i++) w.report('shots', 0, 0);
    w.update(10.1, 0, 0, false, true);
    expect(w.stars).toBe(1);
    const x = new Wanted(crowd([{ x: 5, z: 0 }]));
    x.report('planeTheft', 0, 0);
    x.update(10.1, 0, 0, false, true);
    expect(x.stars).toBeGreaterThanOrEqual(4);
  });

  it('killing a cop is serious', () => {
    const w = new Wanted(crowd([{ x: 5, z: 0 }]));
    w.report('killCop', 0, 0);
    w.update(10.1, 0, 0, false, true);
    expect(w.stars).toBeGreaterThanOrEqual(3);
  });

  it('the police give up once you are out of sight and far away', () => {
    const w = new Wanted(crowd([]));
    w.report('carjack', 0, 0, { certain: true });
    w.update(10.1, 0, 0, false, true);
    expect(w.stars).toBe(1);
    // Close by, out of sight: not enough on its own.
    for (let t = 0; t < escapeTime(1) * 3; t += 0.5) w.update(0.5, 10, 0, false, true);
    expect(w.stars).toBe(1);
    for (let t = 0; t < escapeTime(1) * 3; t += 0.5) w.update(0.5, 500, 0, false, true);
    expect(w.stars).toBe(0);
  });

  it('being seen keeps them on you', () => {
    const w = new Wanted(crowd([]));
    w.report('carjack', 0, 0, { certain: true });
    w.update(10.1, 0, 0, false, true);
    for (let t = 0; t < 120; t += 0.5) {
      w.spotted(500, 0, null);
      w.update(0.5, 500, 0, false, true);
    }
    expect(w.stars).toBe(1);
  });
});

describe('vehicle value', () => {
  it('ranks cars from beaters to supercars', () => {
    for (const v of VEHICLES) {
      const t = vehicleTier(v);
      expect(t).toBeGreaterThanOrEqual(0);
      expect(t).toBeLessThanOrEqual(4);
    }
    const police = VEHICLES.find((v) => v.cls === 'police');
    if (police) expect(vehicleTier(police)).toBe(3);
    const sup = VEHICLES.find((v) => v.cls === 'super');
    if (sup) expect(vehicleTier(sup)).toBe(4);
    expect(VEHICLE_BY_ID.marshal).toBeTruthy();
  });
});

describe('weapons', () => {
  it('every weapon and ammo box is an inventory item', () => {
    for (const w of Object.values(WEAPONS)) {
      expect(ITEMS[w.item], w.id).toBeTruthy();
      expect(weaponForItem(w.item)?.id).toBe(w.id);
      if (w.ammo) expect(ITEMS[w.ammo], w.ammo).toBeTruthy();
      if (w.kind === 'gun') expect(AMMO[w.ammo!], w.id).toBeTruthy();
    }
  });
});

const building = (kind: Structure['kind'], sign?: string): Structure =>
  ({ kind, x: 0, z: 0, rot: 0, w: 14, d: 12, h: 4.2, floors: 1, roof: 'flat', wall: 0, roofColor: 0, trim: 0, accent: 0, sign: sign ? { text: sign, bg: 0, fg: 0 } : undefined, district: 'oldtown', seed: 1, solid: true, enterable: true, variant: 0 }) as Structure;

describe('shops', () => {
  it('knows what each kind of place sells', () => {
    const guns = shopProfile(building('strip', 'GUNS & AMMO'))!;
    expect(guns.category).toBe('guns');
    expect(guns.stock.some((s) => s.item === 'rifle')).toBe(true);
    expect(guns.stock.some((s) => s.item === 'ammoPistol' && s.qty === AMMO.ammoPistol.box)).toBe(true);
    expect(shopProfile(building('strip', 'FIREWORKS'))!.stock.some((s) => s.item === 'tnt')).toBe(true);
    expect(shopProfile(building('bar'))!.category).toBe('bar');
    expect(shopProfile(building('diner'))!.category).toBe('food');
    expect(shopProfile(building('shop', 'BOOKS'))!.category).toBe('retail');
    expect(shopProfile(building('house'))).toBeNull();
    for (const k of RETAIL_KINDS) expect(shopProfile(building(k))).not.toBeNull();
  });

  it('opens and closes on the clock', () => {
    const p = shopProfile(building('strip', 'GUNS & AMMO'))!;
    const tuesday = 1440 * 8;
    expect(weekdayOf(tuesday)).toBe(1);
    expect(isOpenAt(p, tuesday + 9 * 60)).toBe(false);
    expect(isOpenAt(p, tuesday + 12 * 60)).toBe(true);
    expect(isOpenAt(p, tuesday + 19 * 60)).toBe(false);
    const sunday = 1440 * 13;
    expect(weekdayOf(sunday)).toBe(6);
    expect(isOpenAt(p, sunday + 12 * 60)).toBe(false);
    expect(clockText(570)).toBe('9:30');
  });

  it('shifts cover every open hour of the week', () => {
    const covered = (p: ShopProfile) => {
      const shifts = staffShifts(p, staffNeeded(p));
      for (let day = 0; day < 7; day++)
        for (let t = p.open; t < p.close; t += 15) {
          if (!p.days[day]) continue;
          const on = shifts.some((s) => s.days[day] && t >= s.start && t < s.end);
          if (!on) return `${p.name} day ${day} ${clockText(t)}`;
        }
      return null;
    };
    for (const sign of ['GUNS & AMMO', 'PAWN', 'MART', 'BANK', 'CAFE', 'BOOKS']) expect(covered(shopProfile(building('shop', sign))!)).toBeNull();
    expect(covered(shopProfile(building('bar'))!)).toBeNull();
    expect(covered(shopProfile(building('diner'))!)).toBeNull();
  });

  it('the counter dialogue offers what you can afford', () => {
    const d = shopDialogue('MART', [
      { label: 'Snack Bar', price: 4, group: 'goods' },
      { label: 'Bandage', price: 12, group: 'goods' },
      { label: 'Pistol', price: 380, group: 'arms', blocked: 'owned' },
    ], 10, 'Hi.');
    const choices = d.lines[d.start].choices!;
    expect(choices[0].emit).toBe('buy:0');
    expect(choices[1].emit).toBeUndefined();
    expect(choices[2].emit).toBeUndefined();
    expect(choices[choices.length - 1].emit).toBeUndefined();
    for (const c of choices) if (c.next) expect(d.lines[c.next]).toBeTruthy();
  });
});

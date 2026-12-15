import { describe, expect, it } from 'vitest';
import { generateCity } from '@/world/CityData';
import { Rng } from '@/core/math';
import { HOME_KINDS, homeLock, homeTier, isHome, lootCount, lootTable, lootValue, rollLoot } from '@/world/interiors/homes';
import { shopCategory } from '@/world/interiors/shops';
import { CRIMES } from '@/world/crime/Wanted';
import { TILL, robGoods, robTime } from '@/world/crime/Robbery';
import { ITEMS } from '@/data/items';
import { WEAPONS } from '@/data/weapons';
import { dealerStock, litresPer100, vehiclePrice, vehicleStats, weaponStats } from '@/data/shopStats';
import { VEHICLES, VEHICLE_BY_ID, vehicleTier } from '@/world/vehicles/catalog';
import { modelWheels } from '@/world/vehicles/wheels';

const city = generateCity();
const homes = city.structures.filter(isHome);

describe('homes', () => {
  it('every home kind is in the city and tiers stay in range', () => {
    expect(homes.length).toBeGreaterThan(20);
    for (const s of homes) {
      expect(HOME_KINDS).toContain(s.kind);
      const t = homeTier(s);
      expect(t).toBeGreaterThanOrEqual(0);
      expect(t).toBeLessThanOrEqual(4);
    }
  });

  it('richer homes have harder locks and more loot', () => {
    const mansion = homes.find((s) => s.kind === 'mansion');
    const trailer = homes.find((s) => s.kind === 'trailer');
    if (mansion && trailer) {
      expect(homeLock(mansion).passes).toBeGreaterThan(homeLock(trailer).passes);
      expect(homeLock(mansion).tier).toBeGreaterThan(homeLock(trailer).tier);
    }
    expect(lootCount(4, 200)).toBeGreaterThan(lootCount(0, 60));
  });

  it('jewellery is more common in expensive homes and gold only in the richest', () => {
    const share = (t: number, k: string) => {
      const tab = lootTable(t);
      const total = tab.reduce((a, [, w]) => a + w, 0);
      return (tab.find(([n]) => n === k)?.[1] ?? 0) / total;
    };
    expect(share(4, 'necklace')).toBeGreaterThan(share(0, 'necklace'));
    expect(share(0, 'gold')).toBe(0);
    expect(share(4, 'gold')).toBeGreaterThan(0);
    const rng = new Rng(7);
    for (let i = 0; i < 200; i++) expect(lootTable(1).map(([k]) => k)).toContain(rollLoot(rng, 1));
  });

  it('loot values are positive and rounded', () => {
    const rng = new Rng(3);
    for (const s of homes.slice(0, 20)) {
      const v = lootValue(rng, rollLoot(rng, homeTier(s)), s);
      expect(v).toBeGreaterThan(0);
      expect(v % 5).toBe(0);
    }
  });
});

describe('shop and bank robbery', () => {
  it('the city has banks, jewellers and a car lot', () => {
    const cats = new Set(city.structures.map(shopCategory));
    for (const c of ['bank', 'jewelry', 'cars'] as const) expect(cats.has(c)).toBe(true);
  });

  it('banks are always reported (cameras) and bring more heat', () => {
    expect(CRIMES.robbery.certain).toBeFalsy();
    expect(CRIMES.bankRobbery.certain).toBe(true);
    expect(CRIMES.bankRobbery.stars).toBeGreaterThan(CRIMES.robbery.stars);
    expect(CRIMES.burglary.stars).toBeGreaterThan(CRIMES.burglaryAttempt.stars);
  });

  it('the bank pays most and takes longest', () => {
    for (const [cat, [lo, hi]] of Object.entries(TILL)) {
      expect(hi).toBeGreaterThan(lo);
      if (cat !== 'bank') {
        expect(TILL.bank[0]).toBeGreaterThan(hi);
        expect(robTime('bank')).toBeGreaterThan(robTime(cat as keyof typeof TILL));
      }
    }
  });

  it('goods from a till are real items', () => {
    for (const cat of Object.keys(TILL) as (keyof typeof TILL)[])
      for (let i = 0; i < 10; i++)
        for (const [id, n] of robGoods(cat, () => false, Math.random)) {
          expect(ITEMS[id], id).toBeDefined();
          expect(n).toBeGreaterThan(0);
        }
  });
});

describe('shop screen data', () => {
  it('weapon stats are bars between 0 and 1', () => {
    for (const w of Object.values(WEAPONS)) {
      const st = weaponStats(w);
      expect(st.length).toBeGreaterThan(0);
      for (const s of st) {
        expect(s.value).toBeGreaterThanOrEqual(0);
        expect(s.value).toBeLessThanOrEqual(1);
        expect(s.text.length).toBeGreaterThan(0);
      }
    }
  });

  it('vehicle prices grow with tier and the dealer stocks bikes but no service vehicles', () => {
    const stock = dealerStock();
    expect(stock.some((v) => v.cls === 'moto')).toBe(true);
    expect(stock.some((v) => v.cls === 'police' || v.cls === 'ambulance')).toBe(false);
    for (let i = 1; i < stock.length; i++) expect(vehiclePrice(stock[i])).toBeGreaterThanOrEqual(vehiclePrice(stock[i - 1]));
    for (const v of VEHICLES) {
      expect(vehiclePrice(v) % 50).toBe(0);
      expect(litresPer100(v)).toBeGreaterThanOrEqual(0);
      for (const s of vehicleStats(v)) expect(s.value).toBeLessThanOrEqual(1);
    }
    const cheap = stock.filter((v) => vehicleTier(v) === 0).map(vehiclePrice);
    const fast = stock.filter((v) => vehicleTier(v) >= 3).map(vehiclePrice);
    if (cheap.length && fast.length) expect(Math.min(...fast)).toBeGreaterThan(Math.max(...cheap));
  });
});

describe('motorcycles', () => {
  const bikes = VEHICLES.filter((v) => v.cls === 'moto');

  it('there are a few bikes, all with two centred wheels and no doors', () => {
    expect(bikes.length).toBeGreaterThanOrEqual(3);
    for (const b of bikes) {
      expect(b.doors.length).toBe(0);
      const w = modelWheels(b);
      expect(w.length).toBe(2);
      for (const x of w) expect(x.x).toBe(0);
      expect(b.rarity).toBeGreaterThan(0);
    }
  });

  it('bikes are rarer than everyday cars', () => {
    const bikeR = bikes.reduce((a, b) => a + b.rarity, 0);
    const carR = VEHICLES.filter((v) => v.cls !== 'moto').reduce((a, b) => a + b.rarity, 0);
    expect(carR).toBeGreaterThan(bikeR * 3);
    expect(VEHICLE_BY_ID.putter).toBeDefined();
    expect(vehicleTier(VEHICLE_BY_ID.zephyr)).toBeGreaterThan(vehicleTier(VEHICLE_BY_ID.putter));
  });
});

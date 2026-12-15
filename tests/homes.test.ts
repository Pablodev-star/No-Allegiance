import { describe, expect, it } from 'vitest';
import { generateCity, CityQuery } from '@/world/CityData';
import { listings, forSaleSet, homePrice } from '@/world/homes/realEstate';
import { garageBays, garageWalls, isHomeGarage } from '@/world/homes/garageGeom';
import { conditionFactor, resaleValue } from '@/world/homes/resale';
import { VEHICLES } from '@/world/vehicles/catalog';
import { vehiclePrice } from '@/data/shopStats';
import { GameSession } from '@/world/GameSession';
import { defaultAppearance } from '@/data/appearance';

const spawn = { x: 0, z: 0 };

const city = generateCity();
const q = new CityQuery(city);

describe('home garages', () => {
  const garages = city.structures.filter(isHomeGarage);

  it('houses and mansions get garages with bays and a parking spot per bay', () => {
    expect(garages.length).toBeGreaterThan(10);
    for (const g of garages) {
      const owner = city.structures[g.home!];
      expect(['house', 'mansion']).toContain(owner.kind);
      const bays = garageBays(g);
      expect(bays.length).toBe(g.bays ?? 1);
      for (const b of bays) expect(b.w).toBeGreaterThan(2.6);
      const spots = city.parking.filter((p) => p.kind === 'garage' && p.home === g.home);
      expect(spots.length).toBe(bays.length);
    }
    expect(garages.some((g) => (g.bays ?? 1) === 3)).toBe(true);
  });

  it('has walls but leaves the front open for the doors', () => {
    const g = garages[0];
    for (const w of garageWalls(g)) expect(w.z).toBeLessThan(g.d / 2);
    const doors = q.garageDoors.get(g)!;
    expect(doors.length).toBe(garageBays(g).length);
    expect(doors.every((d) => !d.off)).toBe(true);
  });

  it('keeps the apron clear of trees', () => {
    for (const g of garages) {
      const c = Math.cos(g.rot);
      const n = Math.sin(g.rot);
      for (const p of city.props) {
        if (!['palm', 'tree', 'treeFlower', 'pine', 'palmShort'].includes(p.k)) continue;
        const dx = p.x - g.x;
        const dz = p.z - g.z;
        const lx = dx * c - dz * n;
        const lz = dx * n + dz * c;
        expect(Math.abs(lx) < g.w / 2 && lz > g.d / 2 && lz < g.d / 2 + 5).toBe(false);
      }
    }
  });
});

describe('real estate', () => {
  const ls = listings(city);

  it('puts a handful of homes on the market, the same every game', () => {
    expect(ls.length).toBeGreaterThanOrEqual(4);
    expect(listings(generateCity()).map((l) => l.si)).toEqual(ls.map((l) => l.si));
    expect(forSaleSet(city).size).toBe(ls.length);
    for (const l of ls) {
      expect(isHomeGarage(city.structures[l.garage])).toBe(true);
      expect(city.structures[l.garage].home).toBe(l.si);
    }
  });

  it('lists a mansion but leaves some to be robbed', () => {
    const mansions = city.structures.filter((s) => s.kind === 'mansion').length;
    const listed = ls.filter((l) => city.structures[l.si].kind === 'mansion').length;
    expect(listed).toBeGreaterThanOrEqual(1);
    if (mansions > 1) expect(listed).toBeLessThan(mansions);
  });

  it('prices mansions above houses and bigger garages above small ones', () => {
    const house = ls.find((l) => city.structures[l.si].kind === 'house')!;
    const mansion = ls.find((l) => city.structures[l.si].kind === 'mansion')!;
    expect(mansion.price).toBeGreaterThan(house.price);
    const s = city.structures[house.si];
    expect(homePrice(s, 2)).toBeGreaterThan(homePrice(s, 1));
    for (const l of ls) expect(l.price % 500).toBe(0);
  });
});

describe('resale', () => {
  const spec = VEHICLES.find((v) => v.cls !== 'moto' && v.cls !== 'bus')!;
  const tune = { engine: 'stock', exhaust: 'stock', rims: 'stock', brakes: 'stock' };

  it('pays about half the price for a car in good shape', () => {
    const v = resaleValue(spec, tune, 100, 'ok');
    expect(v).toBeGreaterThan(vehiclePrice(spec) * 0.4);
    expect(v).toBeLessThanOrEqual(vehiclePrice(spec) * 0.55);
  });

  it('pays less the worse the condition', () => {
    expect(resaleValue(spec, tune, 40, 'ok')).toBeLessThan(resaleValue(spec, tune, 90, 'ok'));
    expect(conditionFactor(100, 'wrecked')).toBeLessThan(conditionFactor(1, 'ok'));
    expect(conditionFactor(100, 'sunk')).toBeLessThan(conditionFactor(100, 'wrecked'));
  });
});

describe('owned homes and titled vehicles in saves', () => {
  it('round-trips homes and keeps titled cars beyond the stolen-car cap', () => {
    const s = GameSession.create(defaultAppearance(), spawn);
    s.data.homes = [5, 5, -1, 12];
    const cars = Array.from({ length: 12 }, (_, i) => ({ uid: `u${i}`, spec: 'regent', x: i, z: 0, yaw: 0, health: 100, fuel: 10, condition: 'ok', paint: { primary: 0, secondary: 0 }, trunk: [], titled: i < 8 }));
    (s.data as unknown as { vehicles: unknown[] }).vehicles = cars;
    const back = GameSession.fromJSON(JSON.parse(JSON.stringify(s.toJSON())), spawn);
    expect(back.data.homes).toEqual([5, 12]);
    const titled = back.data.vehicles.filter((v) => v.titled);
    expect(titled.length).toBe(8);
    expect(back.data.vehicles.length).toBeLessThanOrEqual(12);
  });
});

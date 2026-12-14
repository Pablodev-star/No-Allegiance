import { describe, expect, it } from 'vitest';
import { generateCity } from '@/world/CityData';
import { VEHICLES, VEHICLE_BY_ID } from '@/world/vehicles/catalog';
import { SLOTS, applyTune, cleanTune, exhaustTips, fits, isStock, loudness, paintPrice, partOf, partPrice, partsFor, popsOf, repairPrice, soundKind, stockOf, tunable, tuneKey, tuneStats } from '@/data/tuning';
import { buildPlaces } from '@/data/places';
import { Vehicle } from '@/world/vehicles/Vehicle';

const city = generateCity();
const cars = VEHICLES.filter((v) => tunable(v));

describe('workshops', () => {
  it('the city has several workshops, each with a sign', () => {
    const shops = city.structures.filter((s) => s.kind === 'workshop');
    expect(shops.length).toBeGreaterThanOrEqual(4);
    for (const s of shops) expect(s.sign?.text).toBeTruthy();
  });
  it('workshops show up as places on the map', () => {
    const places = buildPlaces(city);
    expect(places.filter((p) => p.cat === 'garage').length).toBeGreaterThanOrEqual(4);
  });
});

describe('tuning', () => {
  it('a stock tune changes nothing and is the same object', () => {
    const s = VEHICLE_BY_ID.hopper;
    expect(applyTune(s, {})).toBe(s);
    expect(isStock({ engine: 'stock' })).toBe(true);
    expect(tuneKey({})).toBe('-/-/-/-');
  });

  it('engines add power and weight, brakes brake harder, light rims shed kilos', () => {
    const s = VEHICLE_BY_ID.hopper;
    const t = applyTune(s, { engine: 'turbo', brakes: 'race', rims: 'mesh' });
    expect(t.perf.power).toBeGreaterThan(s.perf.power * 1.3);
    expect(t.perf.top).toBeGreaterThan(s.perf.top);
    expect(t.perf.brake).toBeGreaterThan(s.perf.brake * 1.4);
    expect(t.perf.mass).toBe(s.perf.mass + 28 + 3 - 9);
    expect(t.rim).toBe('mesh');
    expect(t.id).toBe(s.id);
    // The stock spec is never touched.
    expect(VEHICLE_BY_ID.hopper.perf.power).toBe(s.perf.power);
    expect(stockOf(t)).toBe(s);
  });

  it('every part has a price, and stock is free', () => {
    for (const v of cars)
      for (const slot of SLOTS)
        for (const p of partsFor(slot)) {
          const price = partPrice(v, p);
          expect(price).toBeGreaterThanOrEqual(0);
          if (p.id === 'stock') expect(price).toBe(0);
          else expect(price).toBeGreaterThan(100);
        }
  });

  it('big engines do not fit small cars or bikes, and supercars refuse most', () => {
    const v8 = partOf('engine', 'v8');
    expect(fits(VEHICLE_BY_ID.spritz, v8)).toBeTruthy();
    expect(fits(VEHICLE_BY_ID.tempesta, partOf('engine', 'turbo'))).toBeTruthy();
    expect(fits(VEHICLE_BY_ID.zephyr, v8)).toBeTruthy();
    expect(fits(VEHICLE_BY_ID.merit, v8)).toBeNull();
    expect(fits(VEHICLE_BY_ID.hopper, partOf('engine', 'turbo'))).toBeNull();
  });

  it('services, buses and trailers cannot be tuned', () => {
    for (const id of ['citybus', 'box28', 'marshal', 'medic', 'cab', 'longhaul']) expect(tunable(VEHICLE_BY_ID[id])).toBe(false);
    expect(tunable(VEHICLE_BY_ID.hopper)).toBe(true);
  });

  it('repair costs scale with the damage and nothing when new', () => {
    const s = VEHICLE_BY_ID.hopper;
    expect(repairPrice(s, 100)).toBe(0);
    expect(repairPrice(s, 50)).toBeLessThan(repairPrice(s, 10));
    expect(repairPrice(s, 99)).toBeGreaterThanOrEqual(25);
    expect(paintPrice(s)).toBeGreaterThanOrEqual(200);
  });

  it('pops come stock on fast cars and from the exhaust mod; flames only from race headers', () => {
    const hop = VEHICLE_BY_ID.hopper;
    expect(popsOf(hop)).toBe(0);
    expect(popsOf(applyTune(hop, { exhaust: 'sport' }))).toBe(1);
    expect(popsOf(applyTune(hop, { exhaust: 'race' }))).toBe(2);
    expect(popsOf(VEHICLE_BY_ID.vento)).toBeGreaterThanOrEqual(1);
    expect(loudness(applyTune(VEHICLE_BY_ID.merit, { exhaust: 'race', engine: 'v8' }))).toBeGreaterThan(2);
    expect(soundKind(applyTune(VEHICLE_BY_ID.merit, { engine: 'v8' }), 'car')).toBe('muscle');
    expect(exhaustTips(hop).length).toBeGreaterThan(0);
  });

  it('saves are cleaned of unknown parts', () => {
    expect(cleanTune({ engine: 'warp', exhaust: 'race', rims: 3, brakes: 'stock' })).toEqual({ exhaust: 'race' });
    expect(cleanTune(null)).toEqual({});
  });

  it('stats respond to the tune', () => {
    const s = VEHICLE_BY_ID.merit;
    const a = tuneStats(s);
    const b = tuneStats(applyTune(s, { engine: 'v8' }));
    expect(b[0].value).toBeGreaterThan(a[0].value);
    expect(b[3].value).toBeGreaterThan(a[3].value);
  });

  it('a vehicle takes a tune: its body gets the new mass', () => {
    const s = VEHICLE_BY_ID.merit;
    const v = new Vehicle(s, { primary: 1, secondary: 2 }, 0, 0, 0, 1);
    v.retune({ engine: 'v8' });
    expect(v.body.mass).toBe(s.perf.mass + 95);
    expect(v.spec.tune?.engine).toBe('v8');
    v.retune({});
    expect(v.body.mass).toBe(s.perf.mass);
    expect(v.spec).toBe(s);
  });
});

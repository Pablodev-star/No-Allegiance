import { describe, expect, it } from 'vitest';
import { CityQuery, generateCity } from '@/world/CityData';
import { RoadNet } from '@/world/roads/RoadNet';
import { VehicleSystem } from '@/world/vehicles/VehicleSystem';
import { Population } from '@/world/people/Population';
import { Gps, estimate } from '@/world/Gps';
import type { AudioEngine } from '@/core/Audio';

const city = generateCity();
const query = new CityQuery(city);
const net = new RoadNet(city);
// Audio is only touched while vehicles update; construction never uses it.
const vehicles = new VehicleSystem(city, query, net, {} as AudioEngine);
const pop = new Population(city, query, net, vehicles);

describe('residents', () => {
  it('populates the town, many with cars of their own', () => {
    expect(pop.residents.length).toBeGreaterThan(150);
    const drivers = pop.residents.filter((r) => r.car >= 0);
    expect(drivers.length).toBeGreaterThan(40);
    expect(drivers.length).toBeLessThan(pop.residents.length);
  });

  it('follows the same plan every week, and days differ', () => {
    const r = pop.residents.find((x) => x.work && x.workDays.some(Boolean))!;
    expect(r).toBeDefined();
    const days = [0, 1, 2, 3, 4, 5, 6].map((d) => JSON.stringify(pop.schedule(r, d)));
    // Deterministic for the same weekday.
    for (let d = 0; d < 7; d++) expect(JSON.stringify(pop.schedule(r, d))).toBe(days[d]);
    // Weekday state repeats a week later.
    const monday9 = 9 * 60 + 15;
    expect(pop.stateAt(r, monday9)).toEqual(pop.stateAt(r, monday9 + 7 * 1440));
    // Not every day looks the same.
    expect(new Set(days).size).toBeGreaterThan(1);
  });

  it('starts and ends every day at home, in time order', () => {
    for (const r of pop.residents.slice(0, 80)) {
      for (let d = 0; d < 7; d++) {
        const s = pop.schedule(r, d);
        expect(s[0].place).toBe(r.home);
        expect(s[s.length - 1].place).toBe(r.home);
        for (let i = 1; i < s.length; i++) expect(s[i].from).toBeGreaterThanOrEqual(s[i - 1].to - 1e-6);
      }
    }
  });

  it('goes to work on work days', () => {
    const r = pop.residents.find((x) => x.work && x.workDays[0])!;
    const st = pop.stateAt(r, (r.workStart + r.workEnd) / 2);
    expect(st.kind).toBe('at');
    if (st.kind === 'at') expect(st.stop.place).toBe(r.work);
  });

  it('drives long trips only when they still have their car', () => {
    for (const r of pop.residents.slice(0, 120)) {
      for (const s of pop.schedule(r, 2)) if (s.mode === 'car') expect(r.car).toBeGreaterThanOrEqual(0);
    }
    const r = pop.residents.find((x) => x.car >= 0 && [0, 1, 2, 3, 4, 5, 6].some((d) => pop.schedule(x, d).some((s) => s.mode === 'car')));
    if (r) {
      r.carLost = true;
      for (let d = 0; d < 7; d++) for (const s of pop.schedule(r, d)) expect(s.mode).toBe('walk');
      r.carLost = false;
    }
  });
});

describe('GPS', () => {
  const a = city.roads[0].pts[2];
  const b = city.roads.filter((r) => Math.abs(r.pts[0].x) < 896 && Math.abs(r.pts[0].z) < 896).at(-3)!.pts[1];

  it('estimates walking slower than driving over a long trip', () => {
    const e = estimate(net, a, b);
    expect(e.walk).not.toBeNull();
    expect(e.drive).not.toBeNull();
    expect(e.walk!.m).toBeGreaterThan(50);
    expect(e.walk!.min).toBeGreaterThan(e.drive!.min);
  });

  it('plans a drive with turn cues and counts down as you go', () => {
    const gps = new Gps(net);
    gps.plan(a, 0, b, 'drive');
    const v = gps.view();
    expect(v).not.toBeNull();
    expect(v!.mode).toBe('drive');
    expect(v!.remaining).toBeGreaterThan(50);
    expect(v!.minutes).toBeGreaterThan(0);
    expect(gps.ahead().length).toBeGreaterThan(1);
  });

  it('plans a walk', () => {
    const gps = new Gps(net);
    gps.plan(a, 0, b, 'walk');
    expect(gps.view()?.mode).toBe('walk');
  });
});

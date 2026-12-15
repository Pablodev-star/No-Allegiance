import { describe, expect, it } from 'vitest';
import { departures, nextSellable, statusOf, ticketValid, clockText, T, SHUTTLE_EVERY, type Ticket } from '@/world/airport/schedule';
import { Flight, Track, rounded, shuttleOut, shuttleBack, outbound, planTime, AURELIA_STANDS, speedLimit } from '@/world/airport/route';
import { gateStand, INTL, AURELIA_AIRPORT } from '@/world/airport/plan';
import { hitChance, LOW_AGL } from '@/world/airport/AirDefense';

describe('airline timetable', () => {
  it('runs the shuttle every two hours each way, and only the shuttle is real', () => {
    const intl = departures('intl', 0, 24 * 60);
    const real = intl.filter((d) => d.real);
    expect(real.length).toBe(12);
    for (let i = 1; i < real.length; i++) expect(real[i].dep - real[i - 1].dep).toBe(SHUTTLE_EVERY);
    expect(real.every((d) => d.to === 'aurelia' && d.gate === 2)).toBe(true);
    expect(intl.some((d) => !d.real)).toBe(true);
    const au = departures('aurelia', 0, 24 * 60);
    expect(au.every((d) => d.real && d.to === 'intl')).toBe(true);
  });

  it('is sorted and stable over any window', () => {
    const a = departures('intl', 1000, 1600);
    const b = departures('intl', 900, 1700).filter((d) => d.dep >= 1000 && d.dep <= 1600);
    expect(a.map((d) => d.no + d.dep)).toEqual(b.map((d) => d.no + d.dep));
    for (let i = 1; i < a.length; i++) expect(a[i].dep).toBeGreaterThanOrEqual(a[i - 1].dep);
  });

  it('only sells seats that are far enough off', () => {
    const now = 500;
    const d = nextSellable('intl', now)!;
    expect(d.real).toBe(true);
    expect(d.dep - now).toBeGreaterThanOrEqual(T.sales);
  });

  it('reports boarding, final call, gate closed and departed in order', () => {
    const d = departures('intl', 0, 300).find((x) => x.real)!;
    expect(statusOf(d, d.dep - 200)).toBe('scheduled');
    expect(statusOf(d, d.dep - 30)).toBe('boarding');
    expect(statusOf(d, d.dep - 8)).toBe('final');
    expect(statusOf(d, d.dep - 2)).toBe('closed');
    expect(statusOf(d, d.dep + 1)).toBe('departed');
    expect(statusOf(d, d.dep - 30, true)).toBe('cancelled');
  });

  it('keeps a boarding pass good until the gate closes', () => {
    const t: Ticket = { no: 'SA 201', from: 'intl', to: 'aurelia', dep: 140, gate: 2 };
    expect(ticketValid(t, 100)).toBe(true);
    expect(ticketValid(t, 140 - T.gateClose + 0.1)).toBe(false);
    expect(clockText(140)).toBe('02:20');
    expect(clockText(1440 + 65)).toBe('01:05');
  });
});

describe('airline routes', () => {
  it('rounds corners into smooth tracks', () => {
    const pts = rounded([{ x: 0, y: 0, z: 0 }, { x: 100, y: 0, z: 0 }, { x: 100, y: 0, z: 100 }], 20);
    const tr = new Track(pts);
    expect(tr.length).toBeGreaterThan(180);
    expect(tr.length).toBeLessThan(200);
    // Never more than a degree or so of heading change per metre.
    for (let s = 2; s < tr.length - 2; s += 2) expect(Math.abs(tr.curve(s, 1))).toBeLessThan(0.08);
  });

  it('slows for corners and for the stop at the end', () => {
    const plan = shuttleOut(2, 1);
    const taxi = plan.legs.find((l) => l.kind === 'taxi')!;
    expect(speedLimit(taxi, taxi.track.length - 0.5)).toBeLessThan(2);
    expect(speedLimit(taxi, 5)).toBeLessThanOrEqual(taxi.v);
  });

  it('flies Westreach to Aurelia for real: pushback, taxi, roll, climb, land, park', () => {
    const plan = shuttleOut(2, 1);
    const f = new Flight(plan);
    const seen: string[] = [];
    let maxY = 0;
    let t = 0;
    const start = gateStand(2);
    expect(Math.hypot(f.pose.x - start.x, f.pose.z - start.z)).toBeLessThan(0.5);
    while (!f.done && t < 2000) {
      f.step(0.2);
      t += 0.2;
      if (f.leg && seen[seen.length - 1] !== f.leg.kind) seen.push(f.leg.kind);
      maxY = Math.max(maxY, f.pose.y);
      // On the ground below takeoff speed, never in the air.
      if (f.leg?.kind === 'taxi') expect(f.pose.y).toBe(0);
    }
    expect(f.done).toBe(true);
    expect(seen).toEqual(['push', 'taxi', 'roll', 'climb', 'final', 'rollout', 'taxi']);
    expect(maxY).toBeGreaterThan(150);
    const s = AURELIA_STANDS[1];
    expect(Math.hypot(f.pose.x - s.x, f.pose.z - s.z)).toBeLessThan(1);
    expect(Math.cos(f.pose.yaw - s.yaw)).toBeGreaterThan(0.99);
    expect(t).toBeGreaterThan(120);
    expect(t).toBeLessThan(400);
  });

  it('flies back and parks nose-in at a Westreach gate', () => {
    const f = new Flight(shuttleBack(0, 4));
    let t = 0;
    while (!f.done && t < 2000) {
      f.step(0.25);
      t += 0.25;
    }
    const g = gateStand(4);
    expect(Math.hypot(f.pose.x - g.x, f.pose.z - g.z)).toBeLessThan(1);
    expect(Math.cos(f.pose.yaw - g.yaw)).toBeGreaterThan(0.99);
  });

  it('lifts off and touches down on the runways', () => {
    const f = new Flight(shuttleOut(2, 1));
    let lift: { x: number; z: number } | null = null;
    let touch: { x: number; z: number } | null = null;
    let wasGround = true;
    while (!f.done) {
      f.step(0.1);
      if (wasGround && !f.pose.ground) lift = { x: f.pose.x, z: f.pose.z };
      if (!wasGround && f.pose.ground) touch = { x: f.pose.x, z: f.pose.z };
      wasGround = f.pose.ground;
    }
    const R = INTL.runway;
    expect(lift!.x).toBeGreaterThan(R.x0);
    expect(lift!.x).toBeLessThan(R.x1);
    expect(Math.abs(lift!.z - R.z)).toBeLessThan(2);
    const A = AURELIA_AIRPORT.runway;
    expect(touch!.x).toBeGreaterThan(A.x0);
    expect(touch!.x).toBeLessThan(A.x1);
    expect(Math.abs(touch!.z - A.z)).toBeLessThan(2);
  });

  it('holds short while the runway is busy', () => {
    const f = new Flight(shuttleOut(2, 1));
    let t = 0;
    while (f.leg?.kind !== 'roll' && t < 1000) {
      f.step(0.25);
      t += 0.25;
    }
    for (let i = 0; i < 40; i++) f.step(0.25, () => false);
    expect(f.holding).toBe(true);
    expect(f.s).toBe(0);
    f.step(0.25, () => true);
    expect(f.holding).toBe(false);
  });

  it('sends scenery flights off the map', () => {
    const plan = outbound(0);
    expect(plan.park).toBeNull();
    expect(planTime(plan)).toBeLessThan(400);
  });
});

describe('air defence', () => {
  it('hits less when you jink, fly low or stay far', () => {
    const steady = hitChance(0, 0, 300, 120);
    expect(hitChance(0.9, 0, 300, 120)).toBeLessThan(steady * 0.4);
    expect(hitChance(0, 0, LOW_AGL - 5, 120)).toBeLessThan(steady * 0.3);
    expect(hitChance(0, 0, 300, 400)).toBeLessThan(steady * 0.2);
    expect(hitChance(0, 0, 300, 500)).toBe(0);
  });
});

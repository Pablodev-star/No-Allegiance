import { describe, expect, it } from 'vitest';
import { AIRCRAFT, AIRCRAFT_BY_ID, theftStars } from '@/world/air/aircraft';
import { newFlight, stepFlight, type FlightEnv, type FlightInput, type FlightState } from '@/world/air/flight';
import { airModel } from '@/render/air/AircraftModel';

const land: FlightEnv = { groundY: () => 0, isWater: () => false, solidTop: () => null, half: 5000 };
const sea: FlightEnv = { groundY: () => 0, isWater: () => true, solidTop: () => null, half: 5000 };
const idle: FlightInput = { throttle: 0, roll: 0, pitch: 0, lift: 0, brake: false };

function run(id: string, s: FlightState, input: Partial<FlightInput>, secs: number, env = land): string[] {
  const out: string[] = [];
  for (let t = 0; t < secs; t += 1 / 60) out.push(...stepFlight(AIRCRAFT_BY_ID[id], s, { ...idle, ...input }, 1 / 60, env));
  return out;
}

function airborne(id: string, alt = 120): FlightState {
  const spec = AIRCRAFT_BY_ID[id];
  const s = newFlight(0, alt, 0, 0);
  s.ground = false;
  s.engineOn = true;
  s.rpm = 1;
  s.throttle = 0.7;
  s.speed = spec.flight.stall * 1.6;
  return s;
}

describe('aircraft catalogue', () => {
  it('has the eight types, three of them too big for Cutter Field', () => {
    expect(AIRCRAFT.map((a) => a.cls).sort()).toEqual(['airliner', 'biplane', 'bizjet', 'fighter', 'heavy', 'heli', 'light', 'seaplane']);
    expect(AIRCRAFT.filter((a) => a.intl).map((a) => a.id).sort()).toEqual(['aeris22', 'atlas74', 'vector9']);
    for (const a of AIRCRAFT) {
      expect(a.doors.some((d) => d.boarding)).toBe(true);
      expect(theftStars(a)).toBeGreaterThanOrEqual(4);
    }
  });

  it('builds every model with doors, gear and moving parts', () => {
    for (const a of AIRCRAFT) {
      const m = airModel(a);
      expect(m.body.getAttribute('position').count).toBeGreaterThan(300);
      expect(m.doors.length).toBe(a.doors.length);
      if (a.cls !== 'heli') expect(m.gear.length).toBe(a.gear.length);
      expect(m.surfaces.some((p) => p.kind === 'rudder')).toBe(true);
      if (a.props.length || a.vtol) expect(m.spinners.length).toBeGreaterThan(0);
      for (const g of [m.body, ...m.doors.map((d) => d.geo)]) {
        const arr = g.getAttribute('position').array as Float32Array;
        expect(arr.every((v) => Number.isFinite(v))).toBe(true);
      }
    }
  });
});

describe('flight', () => {
  it('a light plane takes off once fast enough and climbs', () => {
    const s = newFlight(0, 0, 0, 0);
    s.engineOn = true;
    const ev = run('arrowhawk', s, { throttle: 1 }, 6);
    expect(ev).not.toContain('takeoff');
    expect(s.ground).toBe(true);
    const ev2 = run('arrowhawk', s, { throttle: 1, pitch: 1 }, 30);
    expect(ev2).toContain('takeoff');
    expect(s.ground).toBe(false);
    expect(s.y).toBeGreaterThan(20);
    expect(s.z).toBeGreaterThan(100);
  });

  it('banking turns the plane', () => {
    const s = airborne('arrowhawk');
    run('arrowhawk', s, { roll: 1 }, 3);
    expect(s.roll).toBeGreaterThan(0.5);
    expect(s.yaw).toBeGreaterThan(0.5);
  });

  it('stalls and sinks when too slow, and recovers by diving', () => {
    const s = airborne('arrowhawk', 300);
    s.throttle = 0;
    s.speed = 12;
    const ev = run('arrowhawk', s, { pitch: 0.2 }, 2);
    expect(ev).toContain('stall');
    expect(s.vy).toBeLessThan(-4);
    s.throttle = 1;
    run('arrowhawk', s, { throttle: 1 }, 15);
    expect(s.stalled).toBe(false);
  });

  it('a gentle approach with the gear down lands; wheels up is a belly landing; a dive crashes', () => {
    const a = airborne('arrowhawk', 3);
    a.vy = -2;
    a.speed = 30;
    expect(run('arrowhawk', a, { pitch: -0.1 }, 4)).toContain('land');
    expect(a.crashed).toBe(false);

    const b = airborne('arrowhawk', 3);
    b.gearDown = false;
    b.gearK = 0;
    b.vy = -2;
    b.speed = 30;
    expect(run('arrowhawk', b, { pitch: -0.1 }, 4)).toContain('belly');
    expect(b.health).toBeLessThan(100);

    const c = airborne('arrowhawk', 40);
    c.pitch = -0.9;
    c.vy = -25;
    expect(run('arrowhawk', c, { pitch: -1 }, 6)).toContain('crash');
    expect(c.crashed).toBe(true);
  });

  it('only seaplanes can touch down on water', () => {
    const p = airborne('pelican', 3);
    p.vy = -2;
    p.speed = 28;
    expect(run('pelican', p, { pitch: -0.1 }, 4, sea)).toContain('splashdown');
    expect(p.afloat).toBe(true);
    const q = airborne('arrowhawk', 3);
    q.vy = -2;
    q.speed = 30;
    expect(run('arrowhawk', q, { pitch: -0.1 }, 4, sea)).toContain('crash');
  });

  it('a helicopter hovers, climbs and lands straight down', () => {
    const s = newFlight(0, 0, 0, 0);
    s.engineOn = true;
    run('hawkeye', s, {}, 3);
    expect(s.ground).toBe(true);
    run('hawkeye', s, { lift: 1 }, 4);
    expect(s.ground).toBe(false);
    expect(s.y).toBeGreaterThan(10);
    run('hawkeye', s, {}, 3);
    const y = s.y;
    run('hawkeye', s, {}, 3);
    expect(Math.abs(s.y - y)).toBeLessThan(3);
    expect(run('hawkeye', s, { lift: -0.5 }, 20)).toContain('land');
    expect(s.crashed).toBe(false);
  });

  it('the edge of the world turns you back', () => {
    const s = airborne('vantage');
    s.x = 0;
    s.z = 4950;
    const ev = run('vantage', s, {}, 1);
    expect(ev).toContain('edge');
    expect(s.z).toBeLessThan(5000);
  });
});

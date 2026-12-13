import { describe, expect, it } from 'vitest';
import { VEHICLES, VEHICLE_BY_ID, pickPaint, pickVehicle } from '@/world/vehicles/catalog';
import { ASPHALT, NO_CONTROLS, forwardSpeed, stepBody, type Controls, type Impact } from '@/world/vehicles/physics';
import { HEALTH_MAX, LOW_HEALTH, REPAIR_AFTER, Vehicle } from '@/world/vehicles/Vehicle';
import { FUEL_PRICE, refuelDialogue } from '@/data/dialogues';
import { nextWeather } from '@/world/weather';
import type { WeatherType } from '@/render/Environment';

const make = (id: string, fuel = 0.6) => {
  const spec = VEHICLE_BY_ID[id];
  return new Vehicle(spec, pickPaint(spec, () => 0), 0, 0, 0, fuel);
};

const run = (v: Vehicle, c: Partial<Controls>, seconds: number) => {
  const ctl: Controls = { ...NO_CONTROLS, ...c };
  for (let t = 0; t < seconds; t += 1 / 60) stepBody(v.body, v.spec, ctl, ASPHALT, 1 / 60, 1);
};

const impact = (normal: number, tangent = 0): Impact => ({ normal, tangent, lx: 0, lz: 2, nlx: 0, nlz: -1 });

/** Small deterministic PRNG for repeatable sampling. */
const lcg = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

describe('vehicle catalog', () => {
  it('has unique ids, a palette per model and sane numbers', () => {
    const ids = new Set(VEHICLES.map((v) => v.id));
    expect(ids.size).toBe(VEHICLES.length);
    expect(VEHICLES.length).toBeGreaterThan(20);
    for (const v of VEHICLES) {
      expect(v.palette.length).toBeGreaterThan(0);
      expect(v.length).toBeGreaterThan(v.width);
      if (v.cls !== 'trailer') expect(v.perf.power).toBeGreaterThan(0);
    }
  });

  it('keeps supercars rare and everyday cars common', () => {
    const rand = lcg(42);
    const counts: Record<string, number> = {};
    const N = 20000;
    for (let i = 0; i < N; i++) {
      const s = pickVehicle(rand);
      counts[s.cls] = (counts[s.cls] ?? 0) + 1;
      counts[s.id] = (counts[s.id] ?? 0) + 1;
    }
    expect(counts.trailer).toBeUndefined();
    const everyday = (counts.compact ?? 0) + (counts.hatch ?? 0) + (counts.sedan ?? 0) + (counts.wagon ?? 0) + (counts.suv ?? 0);
    expect(everyday / N).toBeGreaterThan(0.5);
    expect((counts.super ?? 0) / N).toBeLessThan(0.02);
    // The hypercar is the rarest thing on the road.
    expect(counts.monarque ?? 0).toBeLessThan(counts.tempesta ?? 0);
  });
});

describe('driving physics', () => {
  it('accelerates, and quick cars pull away from slow ones', () => {
    const sedan = make('merit');
    const hyper = make('monarque');
    run(sedan, { throttle: 1 }, 4);
    run(hyper, { throttle: 1 }, 4);
    expect(forwardSpeed(sedan.body)).toBeGreaterThan(8);
    expect(forwardSpeed(hyper.body)).toBeGreaterThan(forwardSpeed(sedan.body) + 4);
    // Heading straight along +z (yaw 0).
    expect(Math.abs(sedan.body.x)).toBeLessThan(0.5);
    expect(sedan.body.z).toBeGreaterThan(10);
  });

  it('brakes to a stop', () => {
    const v = make('merit');
    run(v, { throttle: 1 }, 4);
    run(v, { brake: 1 }, 5);
    expect(Math.abs(forwardSpeed(v.body))).toBeLessThan(0.5);
  });

  it('turns left with positive steer', () => {
    const v = make('lumen');
    run(v, { throttle: 0.6 }, 2);
    run(v, { throttle: 0.4, steer: 1 }, 1.5);
    expect(v.body.yaw).toBeGreaterThan(0.2);
  });

  it('slides when the handbrake is pulled mid-corner', () => {
    const grip = make('ryu');
    const slide = make('ryu');
    for (const v of [grip, slide]) run(v, { throttle: 1 }, 5);
    run(grip, { throttle: 0.3, steer: 0.8 }, 0.6);
    run(slide, { throttle: 0.3, steer: 0.8, handbrake: true }, 0.6);
    expect(slide.body.drift).toBeGreaterThan(grip.body.drift);
    expect(slide.body.drift).toBeGreaterThan(0.15);
  });

  it('leans the body under braking (dynamic suspension)', () => {
    const v = make('merit');
    run(v, { throttle: 1 }, 4);
    run(v, { brake: 1 }, 0.3);
    expect(Math.abs(v.body.pitch)).toBeGreaterThan(0.002);
  });
});

describe('fuel', () => {
  it('burns more at full throttle and a little at idle', () => {
    const idle = make('merit');
    const floored = make('merit');
    idle.setEngine(true);
    floored.setEngine(true);
    floored.controls = { ...NO_CONTROLS, throttle: 1 };
    idle.controls = { ...NO_CONTROLS };
    const start = idle.fuel;
    for (let i = 0; i < 600; i++) {
      idle.consume(0.1);
      floored.consume(0.1);
    }
    expect(idle.fuel).toBeLessThan(start);
    expect(start - floored.fuel).toBeGreaterThan((start - idle.fuel) * 4);
  });

  it('stalls when the tank runs dry and will not restart', () => {
    const v = make('spritz', 0.001);
    v.setEngine(true);
    v.controls = { ...NO_CONTROLS, throttle: 1 };
    let ran = false;
    for (let i = 0; i < 200 && !ran; i++) ran = v.consume(0.1);
    expect(ran).toBe(true);
    expect(v.engineOn).toBe(false);
    expect(v.setEngine(true)).toBe(false);
  });

  it('prices refuelling from the player’s wallet', () => {
    const rich = refuelDialogue('Merit', 40, 500);
    const choices = rich.lines.a.choices!;
    expect(choices[0].emit).toBe('fuel:40');
    expect(choices[0].text).toContain(`$${Math.ceil(40 * FUEL_PRICE)}`);
    const broke = refuelDialogue('Merit', 40, 10);
    const emits = broke.lines.a.choices!.map((c) => c.emit).filter(Boolean);
    expect(emits).toEqual([`fuel:${Math.floor(10 / FUEL_PRICE)}`]);
    const full = refuelDialogue('Merit', 0.4, 100);
    expect(full.lines.a.choices).toBeUndefined();
  });
});

describe('damage', () => {
  it('shrugs off gentle bumps and takes real damage from crashes', () => {
    const v = make('merit');
    expect(v.hit(impact(1.5), 0).damage).toBe(0);
    const res = v.hit(impact(9), 0);
    expect(res.damage).toBeGreaterThan(5);
    expect(v.health).toBeLessThan(HEALTH_MAX);
  });

  it('hurts more head-on than into a wall', () => {
    const a = make('merit');
    const b = make('merit');
    const wall = a.hit(impact(8), 0).damage;
    const head = b.hit(impact(8), 0, true).damage;
    expect(head).toBeGreaterThan(wall);
  });

  it('ignores scrapes once the car is badly damaged', () => {
    const v = make('merit');
    v.health = LOW_HEALTH - 5;
    v.updateLights(2, 0, 0, false); // refill the scrape budget
    expect(v.hit(impact(1, 8), 0).damage).toBe(0);
    expect(v.hit(impact(3), 0).damage).toBe(0);
    expect(v.hit(impact(12), 0).damage).toBeGreaterThan(0);
  });

  it('injures the driver in serious crashes', () => {
    expect(make('merit').hit(impact(6), 0).injury).toBe(0);
    expect(make('merit').hit(impact(16), 0).injury).toBeGreaterThan(0);
  });

  it('picks the ending from the hit and the tank', () => {
    const end = (sev: number, fuel: number) => {
      const v = make('merit', fuel);
      v.health = 1;
      return v.hit(impact(sev), 0).outcome;
    };
    expect(end(30, 0.5)).toBe('exploded');
    expect(end(15, 0.5)).toBe('burning');
    expect(end(8, 0.5)).toBe('wrecked');
    // No fuel, no fire.
    expect(end(30, 0)).toBe('wrecked');
    expect(end(15, 0)).toBe('wrecked');
  });

  it('repairs NPC cars a full game day after the last hit, never the player’s', () => {
    const npc = make('merit');
    npc.hit(impact(9), 100);
    expect(npc.maybeRepair(100 + REPAIR_AFTER - 1)).toBe(false);
    expect(npc.maybeRepair(100 + REPAIR_AFTER)).toBe(true);
    expect(npc.health).toBe(HEALTH_MAX);
    const mine = make('merit');
    mine.playerOwned = true;
    mine.hit(impact(9), 0);
    expect(mine.maybeRepair(10 * REPAIR_AFTER)).toBe(false);
  });

  it('cannot start a wreck', () => {
    const v = make('merit');
    v.setCondition('wrecked');
    expect(v.setEngine(true)).toBe(false);
  });
});

describe('weather', () => {
  it('only moves between neighbouring states', () => {
    const rand = lcg(7);
    const allowed: Record<WeatherType, WeatherType[]> = {
      clear: ['clear', 'cloudy', 'fog'],
      cloudy: ['clear', 'cloudy', 'rain', 'storm'],
      rain: ['cloudy', 'rain', 'storm'],
      storm: ['rain', 'storm'],
      fog: ['fog', 'clear', 'cloudy'],
    };
    let w: WeatherType = 'clear';
    const seen = new Set<WeatherType>();
    for (let i = 0; i < 5000; i++) {
      const hour = i % 24;
      const n = nextWeather(w, hour, rand);
      expect(allowed[w]).toContain(n);
      if (n === 'fog' && w !== 'fog') expect(hour > 4 && hour < 9).toBe(true);
      seen.add(n);
      w = n;
    }
    expect(seen.size).toBe(5);
  });
});

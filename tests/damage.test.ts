import { describe, it, expect } from 'vitest';
import { hitZone, rayBox, handlingOf, newDamage, veerSide, randomZone } from '@/world/vehicles/damage';
import { VEHICLES } from '@/world/vehicles/catalog';
import { Vehicle } from '@/world/vehicles/Vehicle';
import { modelWheels } from '@/world/vehicles/wheels';

const car = VEHICLES.find((v) => v.cls === 'sedan')!;
const moto = VEHICLES.find((v) => v.cls === 'moto')!;
const wheels = modelWheels(car).map((w) => ({ x: w.x, z: w.z, r: w.r }));

describe('vehicle hit zones', () => {
  it('low hits next to a wheel are tyres', () => {
    const w = wheels[0];
    const z = hitZone(car, wheels, w.x, 0.2, w.z, { dx: -1, dz: 0 });
    expect(z.kind).toBe('tire');
  });
  it('glass height from the side is a side window, from the front the windscreen', () => {
    const b = car.body;
    const y = (b.beltY + b.roofY) / 2;
    const side = hitZone(car, wheels, car.width / 2, y, (b.zA + b.zC) / 2 + 0.3, { dx: -1, dz: 0 });
    expect(side).toEqual({ kind: 'window', id: 'fl' });
    const front = hitZone(car, wheels, 0, b.roofY, (b.zA + b.zR1) / 2, { dx: 0, dz: -1 });
    expect(front).toEqual({ kind: 'window', id: 'wind' });
    expect(hitZone(car, wheels, 0, b.roofY, (b.zR2 + b.zC) / 2, { dx: 0, dz: 1 }).kind).toBe(car.body.zC < car.body.zR2 - 0.05 ? 'window' : 'body');
  });
  it('mid-height panels are bodywork', () => {
    expect(hitZone(car, wheels, car.width / 2, car.body.beltY - 0.05, 0.5, { dx: -1, dz: 0 }).kind).toBe('body');
  });
  it('a bike has no windows but a rider', () => {
    const bw = modelWheels(moto).map((w) => ({ x: w.x, z: w.z, r: w.r }));
    expect(hitZone(moto, bw, 0, moto.body.beltY + 0.3, 0, { dx: -1, dz: 0 }).kind).toBe('rider');
    for (let i = 0; i < 30; i++) expect(randomZone(moto, bw.length).kind).not.toBe('window');
  });
  it('ray against the box finds the entry face', () => {
    const h = rayBox(-5, 1, 0, 1, 0, 0, 1, 2, 2);
    expect(h).not.toBeNull();
    expect(h!.lx).toBeCloseTo(-1);
    expect(rayBox(-5, 1, 9, 1, 0, 0, 1, 2, 2)).toBeNull();
  });
});

describe('shot-out tyres and glass', () => {
  it('a flat tyre costs grip and pulls towards its side; two on a side veer', () => {
    const v = new Vehicle(car, { primary: 0, secondary: 0 }, 0, 0, 0);
    const bw = v.body.wheels;
    const left = bw.map((w, i) => (w.x > 0 ? i : -1)).filter((i) => i >= 0);
    v.shoot({ kind: 'tire', i: left[0] }, 20, 0);
    v.damage.flat[left[0]] = true;
    v.refreshHandling();
    expect(v.body.dmg!.pull).toBeGreaterThan(0);
    expect(v.body.dmg!.top).toBeLessThan(1);
    expect(v.veering).toBe(0);
    v.damage.flat[left[1]] = true;
    v.refreshHandling();
    expect(v.veering).toBe(1);
    expect(veerSide(v.damage, bw)).toBe(1);
  });
  it('the first round breaks a window, the next reaches the driver seat', () => {
    const v = new Vehicle(car, { primary: 0, secondary: 0 }, 0, 0, 0);
    v.occupant = 'ai';
    const a = v.shoot({ kind: 'window', id: 'fl' }, 20, 0);
    expect(a.window).toBe('fl');
    expect(v.damage.windows.fl).toBe(true);
    const b = v.shoot({ kind: 'window', id: 'fl' }, 20, 0);
    expect(b.driverHit).toBe(true);
  });
  it('a pistol barely scratches the shell, heavy rounds wreck it', () => {
    const v = new Vehicle(car, { primary: 0, secondary: 0 }, 0, 0, 0);
    v.shoot({ kind: 'body' }, 24, 0);
    expect(v.health).toBeGreaterThan(90);
    v.shoot({ kind: 'body' }, 140, 0, true);
    expect(v.health).toBeLessThan(v.spec.perf.mass);
  });
  it('handling is neutral when nothing is damaged', () => {
    const h = handlingOf(newDamage(4), [{ x: 1, rear: false }, { x: -1, rear: false }, { x: 1, rear: true }, { x: -1, rear: true }]);
    expect(h.pull).toBe(0);
    expect(h.top).toBe(1);
  });
});

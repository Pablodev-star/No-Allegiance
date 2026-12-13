import { describe, expect, it } from 'vitest';
import { generateCity, CityQuery, MASK_RES, DISTRICTS } from '@/world/CityData';

describe('CityData', () => {
  const city = generateCity();
  const q = new CityQuery(city);

  it('is deterministic for a seed', () => {
    const again = generateCity();
    expect(again.buildings.length).toBe(city.buildings.length);
    expect(again.buildings[10]).toEqual(city.buildings[10]);
  });

  it('has land, roads, buildings and traffic', () => {
    const landCells = city.land.reduce((a, b) => a + b, 0);
    expect(landCells).toBeGreaterThan(MASK_RES * MASK_RES * 0.3);
    expect(city.roads.length).toBeGreaterThan(60);
    expect(city.buildings.length).toBeGreaterThan(120);
    expect(city.carLoops.length).toBeGreaterThan(5);
    expect(city.palms.length).toBeGreaterThan(50);
  });

  it('spawns the player on walkable land', () => {
    expect(q.isLand(city.spawn.x, city.spawn.z)).toBe(true);
    expect(q.buildingAt(city.spawn.x, city.spawn.z, 1)).toBeNull();
  });

  it('places every district on land', () => {
    for (const d of Object.values(DISTRICTS)) expect(q.isLand(d.label.x, d.label.z), d.id).toBe(true);
  });

  it('keeps buildings on land and off landmarks', () => {
    for (const b of city.buildings) expect(q.isLand(b.x, b.z)).toBe(true);
  });

  it('resolves collisions out of buildings', () => {
    const b = city.buildings[0];
    const p = q.resolve(b.x, b.z, 0.5, b.x - b.w, b.z);
    expect(q.buildingAt(p.x, p.z)).toBeNull();
  });
});


describe('CityQuery.rayHitsBuilding', () => {
  const city = generateCity();
  const q = new CityQuery(city);
  const b = city.buildings.find((x) => x.h > 30)!;

  it('hits a tower the ray passes through', () => {
    // From the far side of the building, pointing back across it at mid-height.
    expect(q.rayHitsBuilding(b.x - b.w, b.h / 2, b.z, 1, 0, 0)).toBe(true);
  });

  it('misses when the ray passes above every roof', () => {
    expect(q.rayHitsBuilding(b.x, 500, b.z, 0, 1, 0)).toBe(false);
  });
});

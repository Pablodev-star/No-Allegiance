import { describe, expect, it } from 'vitest';
import { GATE, ISLAND, PADDOCK, TRACK_W, along, gridSlots, lapTime, nearest, onIsland, track } from '@/world/rally/track';
import { ISLAND_BY_ID } from '@/world/map/islands';
import { GameSession } from '@/world/GameSession';
import { defaultAppearance } from '@/data/appearance';
import { generateCity, CityQuery } from '@/world/CityData';

describe('rally stage', () => {
  const t = track();

  it('is a closed loop of a couple of kilometres, evenly sampled', () => {
    expect(t.len).toBeGreaterThan(1500);
    expect(t.len).toBeLessThan(2600);
    const m = t.pts.length;
    for (let i = 0; i < m; i++) {
      const a = t.pts[i];
      const b = t.pts[(i + 1) % m];
      expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeLessThan(3);
    }
    expect(t.sectors[0]).toBe(0);
    expect(t.sectors.length).toBeGreaterThanOrEqual(4);
  });

  it('stays on the island, clear of the paddock and never runs into itself', () => {
    for (const p of t.pts) {
      expect(onIsland(p.x, p.z, -TRACK_W)).toBe(true);
      expect(Math.abs(p.x - PADDOCK.x) < PADDOCK.w / 2 && Math.abs(p.z - PADDOCK.z) < PADDOCK.d / 2 + TRACK_W / 2).toBe(false);
    }
    const m = t.pts.length;
    for (let i = 0; i < m; i += 4)
      for (let j = 0; j < m; j += 4) {
        const ds = Math.abs(t.pts[i].s - t.pts[j].s);
        if (Math.min(ds, t.len - ds) < 60) continue;
        expect(Math.hypot(t.pts[i].x - t.pts[j].x, t.pts[i].z - t.pts[j].z)).toBeGreaterThan(TRACK_W * 2.5);
      }
  });

  it('has no corner too tight to drive', () => {
    for (const p of t.pts) expect(Math.abs(p.k)).toBeLessThan(1 / 8);
  });

  it('finds the nearest point and which side you are on', () => {
    const i = 200;
    const right = along(t, i, 0, 4);
    const left = along(t, i, 0, -4);
    const a = nearest(t, right.x, right.z);
    expect(Math.abs(a.i - i)).toBeLessThanOrEqual(2);
    expect(a.side).toBeGreaterThan(3);
    expect(nearest(t, left.x, left.z, i).side).toBeLessThan(-3);
  });

  it('lines the grid up behind the start line, facing down the stage', () => {
    const g = gridSlots(t, 6);
    const p0 = t.pts[0];
    for (const s of g) {
      const back = (s.x - p0.x) * p0.tx + (s.z - p0.z) * p0.tz;
      expect(back).toBeLessThan(0);
      expect(Math.abs(Math.sin(s.yaw - Math.atan2(p0.tx, p0.tz)))).toBeLessThan(0.3);
    }
    const d = Math.hypot(g[0].x - g[1].x, g[0].z - g[1].z);
    expect(d).toBeGreaterThan(4);
  });

  it('sits on Cinder Isle, all on real land, with no road to it', () => {
    const q = new CityQuery(generateCity());
    for (let x = ISLAND.x0; x <= ISLAND.x1; x += 20) for (let z = ISLAND.z0; z <= ISLAND.z1; z += 20) expect(q.isLand(x, z), `${x},${z}`).toBe(true);
    // The gate path and the strip are land too; the sea between the island and Cutter Field is not.
    expect(q.isLand(GATE.x - 60, GATE.z)).toBe(true);
    expect(q.isLand(600, -1000)).toBe(false);
    const b = ISLAND_BY_ID.cinder.box;
    expect(q.city.roads.some((r) => r.pts.some((p) => p.x > b.x0 && p.x < b.x1 && p.z > b.z0 && p.z < b.z1))).toBe(false);
  });

  it('formats lap times', () => {
    expect(lapTime(65.237)).toBe('1:05.24');
    expect(lapTime(9.5)).toBe('0:09.50');
    expect(lapTime(NaN)).toBe('–:––.––');
  });
});

describe('rally records in saves', () => {
  it('round-trips and rejects junk', () => {
    const spawn = { x: 0, z: 0 };
    const s = GameSession.create(defaultAppearance(), spawn);
    s.data.rally = { bestLap: 62.5, bestLapCar: 'Kessler Vento', bestRace: { '3': 190.2 }, splits: [10, 20, 30], races: 4, wins: 2 };
    const back = GameSession.fromJSON(JSON.parse(JSON.stringify(s.toJSON())), spawn);
    expect(back.data.rally).toEqual(s.data.rally);
    const bad = GameSession.fromJSON({ rally: { bestLap: -1, bestRace: { x: 5, '2': 'no' }, splits: 'a', races: 1.5 } }, spawn);
    expect(bad.data.rally.bestLap).toBeNull();
    expect(bad.data.rally.bestRace).toEqual({});
    expect(bad.data.rally.races).toBe(0);
  });
});

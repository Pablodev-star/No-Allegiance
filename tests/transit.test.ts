import { describe, expect, it } from 'vitest';
import { generateCity, CityQuery } from '@/world/CityData';
import { RoadNet } from '@/world/roads/RoadNet';
import { TransitNet } from '@/world/transit/TransitNet';
import { activeWindow, busesWanted, planBus, taxiFare, TAXI_BASE } from '@/data/transit';
import { VEHICLE_BY_ID } from '@/world/vehicles/catalog';

const city = generateCity();
const q = new CityQuery(city);
const net = new RoadNet(city);
const tn = new TransitNet(city, net, (x, z) => q.district(x, z).name);

describe('bus network', () => {
  it('builds several lines with stops on real lanes', () => {
    expect(tn.lines.length).toBeGreaterThanOrEqual(5);
    expect(tn.stops.length).toBeGreaterThan(30);
    for (const l of tn.lines) {
      expect(l.stops.length).toBeGreaterThanOrEqual(3);
      expect(l.stopIdx.length).toBe(l.stops.length);
      expect(l.path.length).toBeGreaterThan(10);
    }
    for (const s of tn.stops) {
      expect(net.lanes[s.lane]).toBeDefined();
      expect(s.lines.length).toBeGreaterThan(0);
      // The pole stands beside the road, not in the lane.
      expect(Math.hypot(s.x - s.px, s.z - s.pz)).toBeGreaterThan(1);
    }
  });

  it('plans direct and changing trips', () => {
    const lines = [
      { id: 0, stops: [1, 2, 3, 4] },
      { id: 1, stops: [4, 5, 6] },
    ];
    expect(planBus(lines, 1, 3)).toEqual([{ line: 0, from: 1, to: 3, stops: 2 }]);
    const change = planBus(lines, 2, 6)!;
    expect(change.map((l) => l.line)).toEqual([0, 1]);
    expect(planBus(lines, 1, 99)).toBeNull();
    expect(planBus(lines, 3, 3)).toEqual([]);
  });

  it('runs by the clock, with a night service', () => {
    const night = tn.lines.find((l) => l.code === 'N1')!;
    expect(activeWindow(night, 2 * 60)).not.toBeNull();
    expect(activeWindow(night, 12 * 60)).toBeNull();
    const day = tn.lines[0];
    expect(activeWindow(day, 8 * 60)?.art).toBe(true);
    expect(activeWindow(day, 12 * 60)?.art).toBe(false);
    expect(busesWanted(600, 10)).toBe(60);
  });

  it('has both bus models, one articulated with a joint', () => {
    const single = VEHICLE_BY_ID.citybus;
    const front = VEHICLE_BY_ID.citybus_art;
    const rear = VEHICLE_BY_ID.citybus_art_rear;
    expect(single.cls).toBe('bus');
    expect(front.hitch).toBeDefined();
    expect(rear.kingpin).toBeDefined();
    expect(rear.cls).toBe('trailer');
    expect(front.extras).toContain('bellows');
    expect(rear.extras).toContain('bellowsFront');
  });
});

describe('taxi fares', () => {
  it('start at the base and grow with distance', () => {
    expect(taxiFare(0)).toBeGreaterThanOrEqual(TAXI_BASE);
    expect(taxiFare(2000)).toBeGreaterThan(taxiFare(500));
  });
});

import { describe, expect, it } from 'vitest';
import { generateCity } from '@/world/CityData';
import { RoadNet } from '@/world/roads/RoadNet';

const city = generateCity();
const net = new RoadNet(city);

describe('road network', () => {
  it('builds lanes in both directions with onward connections', () => {
    expect(net.lanes.length).toBeGreaterThan(city.roads.length * 2 - 1);
    const stuck = net.lanes.filter((l) => l.out.length === 0);
    expect(stuck.length).toBe(0);
    for (const c of net.connectors) expect(c.len).toBeLessThan(140);
  });

  it('signals big junctions and gives every approach a green', () => {
    const sig = net.ctl.filter((c) => c.control === 'signal');
    expect(sig.length).toBeGreaterThan(5);
    for (const c of sig)
      c.approaches.forEach((_, ai) => {
        let green = false;
        for (let t = 0; t < c.cycle; t += 0.5) if (net.light(c.index, ai, t) === 'green') green = true;
        expect(green).toBe(true);
      });
    // Never two approaches green at once.
    const c = sig[0];
    for (let t = 0; t < c.cycle; t += 0.25) {
      const g = c.approaches.filter((_, ai) => net.light(c.index, ai, t) !== 'red').length;
      expect(g).toBeLessThanOrEqual(1);
    }
  });

  it('routes a drive and a walk across town', () => {
    const a = city.roads[0].pts[2];
    const b = city.roads.filter((r) => Math.abs(r.pts[0].x) < 896 && Math.abs(r.pts[0].z) < 896).at(-3)!.pts[1];
    const drive = net.routeDrive(a.x, a.z, b.x, b.z);
    expect(drive).not.toBeNull();
    expect(drive!.length).toBeGreaterThan(50);
    expect(drive!.eta).toBeGreaterThan(0);
    const walk = net.routeWalk(a.x, a.z, b.x, b.z);
    expect(walk).not.toBeNull();
    expect(walk!.eta).toBeGreaterThan(drive!.eta * 0.5);
  });

  it('knows road from pavement from verge', () => {
    const r = city.roads.find((x) => x.type === 'street' && x.sidewalk > 0)!;
    const p = r.pts[Math.floor(r.pts.length / 2)];
    const q = r.pts[Math.floor(r.pts.length / 2) + 1];
    const l = Math.hypot(q.x - p.x, q.z - p.z);
    const nx = -(q.z - p.z) / l;
    const nz = (q.x - p.x) / l;
    expect(net.surfaceAt(p.x, p.z)).toBe('road');
    expect(net.surfaceAt(p.x + nx * (r.half + 1), p.z + nz * (r.half + 1))).toBe('walk');
  });

  it('records parking spaces for vehicles', () => {
    expect(city.parking.length).toBeGreaterThan(200);
    expect(city.parking.some((s) => s.kind === 'police')).toBe(true);
    expect(city.parking.filter((s) => s.kind === 'home' && s.home >= 0).length).toBeGreaterThan(40);
  });
});

import { describe, expect, it } from 'vitest';
import { generateCity, CityQuery, MASK_RES, MASK_CELL, DISTRICTS, DISTRICT_LIST, districtAt, type StructureKind } from '@/world/CityData';
import { obbOverlap } from '@/world/map/geom';

const city = generateCity();
const q = new CityQuery(city);
const count = (k: StructureKind) => city.structures.filter((s) => s.kind === k).length;

describe('map generation', () => {
  it('is deterministic for a seed', () => {
    const again = generateCity();
    expect(again.structures.length).toBe(city.structures.length);
    expect(again.structures[40]).toEqual(city.structures[40]);
    expect(again.props.length).toBe(city.props.length);
  });

  it('has land, an irregular road network and parking', () => {
    const landCells = city.land.reduce((a, b) => a + b, 0);
    // The bay and its islands: several square kilometres of land in a much bigger sea.
    expect(landCells * MASK_CELL * MASK_CELL).toBeGreaterThan(3e6);
    expect(landCells).toBeLessThan(MASK_RES * MASK_RES * 0.25);
    expect(city.roads.length).toBeGreaterThan(40);
    expect(new Set(city.roads.map((r) => r.type)).size).toBe(5);
    expect(city.junctions.some((j) => j.island > 0)).toBe(true);
    expect(city.parking.length).toBeGreaterThan(200);
  });

  it('fills every district with something different', () => {
    const per = new Map<string, Set<StructureKind>>();
    for (const s of city.structures) {
      if (!per.has(s.district)) per.set(s.district, new Set());
      per.get(s.district)!.add(s.kind);
    }
    for (const d of DISTRICT_LIST) expect(per.get(d.id)?.size ?? 0, d.id).toBeGreaterThan(1);
  });

  it('builds the requested landmarks and small-town buildings', () => {
    for (const k of ['lighthouse', 'hangar', 'tower', 'mall', 'school', 'mansion', 'motel', 'hotel', 'barn', 'silo', 'church', 'fire'] as StructureKind[]) expect(count(k), k).toBeGreaterThan(0);
    expect(count('house') + count('bungalow')).toBeGreaterThan(60);
    expect(count('shop') + count('strip') + count('store')).toBeGreaterThan(40);
    expect(count('restaurant') + count('bar') + count('diner')).toBeGreaterThan(20);
    expect(city.boats.length).toBeGreaterThan(20);
    expect(city.props.length).toBeGreaterThan(4000);
  });

  it('keeps the town low-rise so nothing walls off the view', () => {
    const tall = city.structures.filter((s) => s.kind !== 'lighthouse' && s.kind !== 'ferris' && s.kind !== 'tower' && s.kind !== 'watertower' && s.kind !== 'silo' && s.kind !== 'sign' && s.kind !== 'billboard' && s.h > 24);
    expect(tall.map((s) => s.kind)).toEqual([]);
  });

  it('leaves room for the big interiors phase', () => {
    expect(city.reserves.length).toBeGreaterThanOrEqual(2);
    for (const s of city.structures)
      for (const r of city.reserves) {
        const inside = s.x > Math.min(...r.poly.map((p) => p.x)) + 20 && s.x < Math.max(...r.poly.map((p) => p.x)) - 20 && s.z > Math.min(...r.poly.map((p) => p.z)) + 20 && s.z < Math.max(...r.poly.map((p) => p.z)) - 20;
        if (inside) expect(['shed', 'trailer', 'billboard', 'sign']).toContain(s.kind);
      }
  });

  it('keeps solid buildings on land and apart from each other', () => {
    const solid = city.structures.filter((s) => s.solid && s.kind !== 'sign' && s.kind !== 'billboard' && s.kind !== 'lifeguard' && s.kind !== 'kiosk');
    for (const s of solid) expect(q.isLand(s.x, s.z), `${s.kind} at ${s.x.toFixed(0)},${s.z.toFixed(0)}`).toBe(true);
    let overlaps = 0;
    for (let i = 0; i < solid.length; i++)
      for (let j = i + 1; j < solid.length; j++) {
        const a = solid[i];
        const b = solid[j];
        if (Math.abs(a.x - b.x) > 140 || Math.abs(a.z - b.z) > 140) continue;
        if (obbOverlap({ x: a.x, z: a.z, hw: a.w / 2, hd: a.d / 2, rot: a.rot }, { x: b.x, z: b.z, hw: b.w / 2, hd: b.d / 2, rot: b.rot }, -0.3)) overlaps++;
      }
    expect(overlaps).toBe(0);
  });

  it('keeps every building off the roads and junctions', () => {
    const bad: string[] = [];
    for (const s of city.structures) {
      if (!s.solid || ['sign', 'billboard', 'lifeguard', 'kiosk'].includes(s.kind)) continue;
      const c = Math.cos(s.rot);
      const sn = Math.sin(s.rot);
      const pts: [number, number][] = [];
      for (const u of [-1, -0.5, 0, 0.5, 1])
        for (const v of [-1, -0.5, 0, 0.5, 1]) pts.push([s.x + (u * s.w) / 2 * c + (v * s.d) / 2 * sn, s.z - (u * s.w) / 2 * sn + (v * s.d) / 2 * c]);
      const reach = Math.hypot(s.w, s.d) / 2;
      for (const r of city.roads) {
        for (let i = 0; i < r.pts.length - 1; i++) {
          const a = r.pts[i];
          const b = r.pts[i + 1];
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const len2 = dx * dx + dz * dz || 1;
          if (Math.hypot((a.x + b.x) / 2 - s.x, (a.z + b.z) / 2 - s.z) > reach + Math.sqrt(len2) / 2 + r.half + 4) continue;
          for (const [px, pz] of pts) {
            const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (pz - a.z) * dz) / len2));
            if (Math.hypot(px - (a.x + dx * t), pz - (a.z + dz * t)) < r.half - 0.3) bad.push(`${s.kind} at ${s.x.toFixed(0)},${s.z.toFixed(0)} on ${r.name}`);
          }
        }
      }
      for (const j of city.junctions) if (Math.hypot(j.x - s.x, j.z - s.z) < reach + j.r && pts.some(([px, pz]) => Math.hypot(px - j.x, pz - j.z) < j.r - 0.3)) bad.push(`${s.kind} at ${s.x.toFixed(0)},${s.z.toFixed(0)} on a junction`);
    }
    expect([...new Set(bad)]).toEqual([]);
  });

  it('places every district label inside its own district on land', () => {
    for (const d of Object.values(DISTRICTS)) {
      expect(q.isLand(d.label.x, d.label.z), d.id).toBe(true);
      expect(districtAt(d.label.x, d.label.z), d.id).toBe(d.id);
    }
  });
});

describe('CityQuery', () => {
  it('spawns the player on free, walkable ground', () => {
    expect(q.walkable(city.spawn.x, city.spawn.z)).toBe(true);
    expect(q.buildingAt(city.spawn.x, city.spawn.z, 1)).toBeNull();
  });

  it('lets you walk out on the pier, above the water', () => {
    const { pier } = city.landmarks;
    const z = (pier.z0 + pier.z1) / 2;
    expect(q.isLand(pier.x, z)).toBe(false);
    expect(q.walkable(pier.x, z)).toBe(true);
    expect(q.groundY(pier.x, z)).toBeGreaterThan(0.5);
    expect(q.groundY(city.spawn.x, city.spawn.z)).toBe(0);
  });

  it('lets you walk from the harbor quay out onto every finger dock', () => {
    for (const z of [-160, -104, -48, 8]) {
      let x = 490;
      for (let i = 0; i < 160; i++) {
        const p = q.resolve(x + 0.5, z, 0.4, x, z);
        x = p.x;
      }
      expect(x).toBeGreaterThan(560);
      expect(q.groundY(x, z)).toBeGreaterThan(0.5);
    }
  });

  it('stands the pier kiosks, benches and lamps on the deck', () => {
    const { pier } = city.landmarks;
    const onPier = (x: number, z: number) => Math.abs(x - pier.x) < 7 && z > pier.z0 && z < pier.z1 - 44;
    const kiosks = city.structures.filter((s) => s.kind === 'kiosk' && onPier(s.x, s.z));
    const props = city.props.filter((p) => (p.k === 'bench' || p.k === 'lampPost') && onPier(p.x, p.z));
    expect(kiosks.length).toBeGreaterThan(0);
    expect(props.length).toBeGreaterThan(0);
    for (const s of kiosks) expect(s.y).toBeCloseTo(q.groundY(s.x, s.z));
    for (const p of props) expect(p.y).toBeCloseTo(q.groundY(p.x, p.z));
  });

  it('resolves collisions out of buildings', () => {
    const b = city.structures.find((s) => s.solid && s.kind === 'shop')!;
    const p = q.resolve(b.x, b.z, 0.5, b.x, b.z + b.d);
    expect(q.buildingAt(p.x, p.z)).toBeNull();
  });

  it('only reports a hidden player when a real building is in the way', () => {
    const b = city.structures.find((s) => s.kind === 'mall')!;
    const h = city.structures.find((s) => s.kind === 'house')!;
    // Through the mall at mid-height.
    expect(q.rayHitsBuilding(b.x - Math.cos(b.rot) * b.w, 3, b.z + Math.sin(b.rot) * b.w, Math.cos(b.rot), 0, -Math.sin(b.rot))).toBe(true);
    // Straight up from a house roof clears everything.
    expect(q.rayHitsBuilding(h.x, 40, h.z, 0, 1, 0)).toBe(false);
  });
});

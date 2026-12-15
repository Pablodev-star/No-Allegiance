import type { CityData, Structure } from '@/world/map/types';
import { isHome, WEALTH } from '@/world/interiors/homes';
import { isHomeGarage } from './garageGeom';

/** A home that is (or was) on the market: always one with its own garage. */
export interface Listing {
  /** Structure index of the home. */
  si: number;
  /** Structure index of its garage. */
  garage: number;
  price: number;
  bays: number;
}

const DISTRICT_NAME: Record<string, string> = {
  keys: 'The Keys',
  palmcrest: 'Palmcrest',
  point: 'Lighthouse Point',
  oldtown: 'Old Town',
  beach: 'Sunset Strip',
  valley: 'Valley',
  harbor: 'Harbor',
  route9: 'Route 9',
  airfield: 'Cutter Field',
  northgate: 'Northgate',
  flats: 'The Flats',
};

/** Asking price: kind, size and how wealthy the neighbourhood is. */
export function homePrice(s: Structure, bays: number): number {
  const w = WEALTH[s.district] ?? 1;
  const area = s.w * s.d * (s.floors || 1);
  const base = s.kind === 'mansion' ? 140000 + area * 180 : 14000 + area * 140;
  return Math.round((base * w + bays * 4000) / 500) * 500;
}

const hash = (n: number): number => {
  let x = (n ^ 0x5bd1e995) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) >>> 0;
  x = Math.imul(x ^ (x >>> 12), 0x297a2d39) >>> 0;
  return (x ^ (x >>> 15)) >>> 0;
};

const CACHE = new WeakMap<CityData, Listing[]>();

/**
 * The homes the city puts up for sale, the same in every game: a couple per
 * district, only houses and mansions with a garage of their own, mansions
 * included wherever there are any.
 */
export function listings(city: CityData): Listing[] {
  const hit = CACHE.get(city);
  if (hit) return hit;
  const garageOf = new Map<number, number>();
  city.structures.forEach((g, gi) => {
    if (isHomeGarage(g)) garageOf.set(g.home!, gi);
  });
  const byDistrict = new Map<string, { si: number; s: Structure; key: number }[]>();
  city.structures.forEach((s, si) => {
    if (!isHome(s) || (s.kind !== 'house' && s.kind !== 'mansion') || !garageOf.has(si)) return;
    const list = byDistrict.get(s.district) ?? byDistrict.set(s.district, []).get(s.district)!;
    list.push({ si, s, key: hash(s.seed + si * 31) });
  });
  const out: Listing[] = [];
  const push = (o: { si: number; s: Structure }): void => {
    const g = city.structures[garageOf.get(o.si)!];
    const bays = g.bays ?? 1;
    out.push({ si: o.si, garage: garageOf.get(o.si)!, price: homePrice(o.s, bays), bays });
  };
  const mansions: { si: number; s: Structure; key: number }[] = [];
  for (const [, list] of [...byDistrict.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    list.sort((a, b) => a.key - b.key);
    mansions.push(...list.filter((o) => o.s.kind === 'mansion'));
    for (const o of list.filter((x) => x.s.kind === 'house').slice(0, 2)) push(o);
  }
  // Half the mansions are on the market (at least one): the rest keep their owners and their cars.
  mansions.sort((a, b) => a.key - b.key);
  for (const o of mansions.slice(0, Math.max(1, Math.floor(mansions.length / 2)))) push(o);
  CACHE.set(city, out);
  return out;
}

export const forSaleSet = (city: CityData): Set<number> => new Set(listings(city).map((l) => l.si));

/** "2-bed house, Palmcrest" style label. */
export function homeLabel(s: Structure): string {
  const area = s.w * s.d * (s.floors || 1);
  const beds = s.kind === 'mansion' ? 5 + Math.round(area / 400) : Math.max(1, Math.min(4, Math.round(area / 60)));
  return `${beds}-bed ${s.kind === 'mansion' ? 'mansion' : s.floors > 1 ? 'two-storey house' : 'house'}, ${DISTRICT_NAME[s.district] ?? s.district}`;
}

export const districtLabel = (id: string): string => DISTRICT_NAME[id] ?? id;

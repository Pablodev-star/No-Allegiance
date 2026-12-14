import type { Structure, StructureKind } from '@/world/map/types';
import { AMMO, WEAPONS } from '@/data/weapons';
import { ITEMS } from '@/data/items';

/**
 * What every public place in the city sells and when it is open. Pure data:
 * the same structure always gets the same profile, so it can be used by the
 * population (staff shifts), the interiors and tests alike.
 */

export type ShopCategory = 'guns' | 'pawn' | 'fireworks' | 'mart' | 'pharmacy' | 'hardware' | 'food' | 'cafe' | 'bar' | 'office' | 'retail' | 'bank' | 'jewelry' | 'cars';

export interface StockItem {
  item: string;
  /** Units handed over per purchase (ammo comes in boxes). */
  qty: number;
  price: number;
  label: string;
}

export interface ShopProfile {
  category: ShopCategory;
  name: string;
  /** Opening time and closing time, minutes of the day (close ≤ 1440). */
  open: number;
  close: number;
  /** Monday-first. */
  days: boolean[];
  stock: StockItem[];
}

/** Buildings with a real interior you can walk into. */
export const RETAIL_KINDS: StructureKind[] = ['shop', 'store', 'strip', 'diner', 'bar', 'restaurant'];

const BY_SIGN: Record<string, ShopCategory> = {
  'GUNS & AMMO': 'guns',
  PAWN: 'pawn',
  FIREWORKS: 'fireworks',
  MART: 'mart',
  'SUN MART': 'mart',
  GROCERY: 'mart',
  LIQUOR: 'mart',
  DELI: 'mart',
  BAIT: 'mart',
  TACKLE: 'mart',
  PHARMACY: 'pharmacy',
  CLINIC: 'pharmacy',
  HARDWARE: 'hardware',
  'AUTO PARTS': 'hardware',
  'MARINE SUPPLY': 'hardware',
  BAKERY: 'cafe',
  CAFE: 'cafe',
  DONUTS: 'cafe',
  'ICE CREAM': 'cafe',
  BANK: 'bank',
  JEWELRY: 'jewelry',
  'USED CARS': 'cars',
  'POST OFFICE': 'office',
  'CHECKS CASHED': 'office',
  LAUNDRY: 'office',
};

const H = (h: number) => Math.round(h * 60);
const ALL = [true, true, true, true, true, true, true];
const MON_SAT = [true, true, true, true, true, true, false];
const MON_FRI = [true, true, true, true, true, false, false];

function weapon(id: string): StockItem {
  const w = WEAPONS[id];
  return { item: w.item, qty: 1, price: w.price, label: w.name };
}
function ammo(id: string): StockItem {
  const a = AMMO[id];
  return { item: id, qty: a.box, price: a.price, label: `${a.name} ×${a.box}` };
}
function goods(id: string, price: number): StockItem {
  return { item: id, qty: 1, price, label: ITEMS[id]?.name ?? id };
}

/** Townhouses with one of these signs have a walk-in ground floor. */
const TOWNHOUSE_SIGNS = ['BANK', 'JEWELRY'];

export function shopCategory(s: Structure): ShopCategory | null {
  if (s.kind === 'townhouse' && s.sign && TOWNHOUSE_SIGNS.includes(s.sign.text)) return BY_SIGN[s.sign.text];
  if (!RETAIL_KINDS.includes(s.kind)) return null;
  if (s.kind === 'bar') return 'bar';
  if (s.kind === 'restaurant' || s.kind === 'diner') return 'food';
  if (s.kind === 'store') return 'mart';
  const sign = s.sign?.text ?? '';
  if (BY_SIGN[sign]) return BY_SIGN[sign];
  if (['PIZZA', 'TACOS', 'SUSHI', 'BBQ', 'BURGERS', 'NOODLES', 'GRILL', 'SHRIMP', 'OYSTERS', 'SEAFOOD', 'CHICKEN', 'PANCAKES', 'DINER'].includes(sign)) return 'food';
  if (['BAR', 'PUB', 'LOUNGE', 'TAVERN', 'CLUB', 'SALOON', 'KEYS CLUB', 'YACHT CLUB'].includes(sign)) return 'bar';
  return 'retail';
}

export function shopProfile(s: Structure): ShopProfile | null {
  const category = shopCategory(s);
  if (!category) return null;
  const name = s.sign?.text ?? s.kind.toUpperCase();
  const p = (open: number, close: number, days: boolean[], stock: StockItem[]): ShopProfile => ({ category, name, open: H(open), close: H(close), days, stock });
  switch (category) {
    case 'guns':
      return p(10, 19, MON_SAT, [
        weapon('pistol'), weapon('revolver'), weapon('smg'), weapon('shotgun'), weapon('rifle'), weapon('sniper'),
        ammo('ammoPistol'), ammo('ammoSmg'), ammo('ammoShells'), ammo('ammoRifle'), ammo('ammoSniper'),
      ]);
    case 'pawn':
      return p(10, 20, MON_SAT, [weapon('bat'), weapon('knife'), weapon('pistol'), weapon('revolver'), ammo('ammoPistol'), goods('soda', 3)]);
    case 'fireworks':
      return p(10, 21, ALL, [weapon('dynamite'), { ...weapon('dynamite'), qty: 5, price: WEAPONS.dynamite.price * 4, label: 'Dynamite ×5' }, weapon('tnt')]);
    case 'mart':
      return p(7, 23, ALL, [goods('snack', 4), goods('soda', 3), goods('bandage', 12)]);
    case 'pharmacy':
      return p(8, 20, MON_SAT, [goods('bandage', 10), goods('soda', 3)]);
    case 'hardware':
      return p(8, 19, MON_SAT, [weapon('bat'), weapon('knife')]);
    case 'food':
      return p(s.kind === 'diner' ? 6 : 11, 23, ALL, [goods('snack', 9), goods('soda', 4)]);
    case 'cafe':
      return p(6.5, 18, ALL, [goods('snack', 5), goods('soda', 4)]);
    case 'bar':
      return p(17, 24, ALL, [goods('soda', 6)]);
    case 'office':
      return p(9, 17, MON_FRI, []);
    case 'bank':
      return p(9, 16.5, MON_FRI, []);
    case 'jewelry':
      return p(10, 19, MON_SAT, []);
    case 'cars':
      return p(9, 19, MON_SAT, []);
    default:
      return p(9.5, 20, MON_SAT, []);
  }
}

/** Monday = 0, as the residents' schedules count it. */
export function weekdayOf(minutes: number): number {
  return ((Math.floor(minutes / 1440) % 7) + 7) % 7;
}

export function isOpenAt(p: ShopProfile, minutes: number): boolean {
  const t = ((minutes % 1440) + 1440) % 1440;
  return p.days[weekdayOf(minutes)] && t >= p.open && t < p.close;
}

/** "9:30" style clock for a minute of the day. */
export function clockText(m: number): string {
  const h = Math.floor(m / 60) % 24;
  const mm = Math.round(m % 60);
  return `${h}:${mm.toString().padStart(2, '0')}`;
}

/**
 * Staff shifts for a shop with `n` workers: weekday and weekend crews, early
 * and late halves when the day is long. Returns [start, end, days] per worker.
 */
export function staffShifts(p: ShopProfile, n: number): { start: number; end: number; days: boolean[] }[] {
  const weekend = p.days[5] || p.days[6];
  const groups: boolean[][] = weekend
    ? [p.days.map((d, i) => d && i < 5), p.days.map((d, i) => d && i >= 5)]
    : [p.days.slice()];
  const long = p.close - p.open > H(9);
  const mid = Math.round((p.open + p.close) / 2 / 15) * 15;
  const halves: [number, number][] = long ? [[p.open - 15, mid + 15], [mid, Math.min(1439, p.close + 10)]] : [[p.open - 15, Math.min(1439, p.close + 10)]];
  const out: { start: number; end: number; days: boolean[] }[] = [];
  for (let k = 0; k < n; k++) {
    const g = groups[k % groups.length];
    const h = halves[Math.floor(k / groups.length) % halves.length];
    out.push({ start: h[0], end: h[1], days: g.slice() });
  }
  return out;
}

/** Workers a shop needs so every open hour is covered. */
export function staffNeeded(p: ShopProfile): number {
  const weekend = p.days[5] || p.days[6];
  return (weekend ? 2 : 1) * (p.close - p.open > H(9) ? 2 : 1);
}

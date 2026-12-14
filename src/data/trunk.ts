import { ITEMS, type ItemStack } from './items';
import type { VehicleSpec } from '@/world/vehicles/catalog';

/**
 * Car trunks: how many stacks each vehicle takes, what may go in, and the pure
 * transfer between the bag and the boot, so the screen and the tests share it.
 */

/** Slots in a car's trunk (one slot = one stack). */
export function trunkSlots(spec: VehicleSpec): number {
  switch (spec.cls) {
    case 'super':
      return 2;
    case 'sports':
      return 3;
    case 'compact':
    case 'coupe':
      return 4;
    case 'hatch':
      return 5;
    case 'muscle':
      return 6;
    case 'sedan':
    case 'taxi':
    case 'police':
      return 8;
    case 'luxury':
      return 9;
    case 'ambulance':
      return 10;
    case 'wagon':
    case 'suv':
    case 'limo':
      return 12;
    case 'minivan':
    case 'pickup':
      return 14;
    case 'icecream':
      return 16;
    case 'van':
      return 20;
    case 'boxtruck':
      return 24;
    case 'moto':
      return 0;
    default:
      return 0;
  }
}

/** Fists and key items stay with you. */
export function canStore(id: string): boolean {
  const d = ITEMS[id];
  return !!d && d.category !== 'key' && id !== 'fists';
}

export const slotsUsed = (stacks: ItemStack[]): number => stacks.length;

/**
 * Moves up to `qty` of an item from one list to the other. Fills the stacks
 * already there first, then opens new slots while the destination has room.
 * Returns how many actually moved.
 */
export function transfer(from: ItemStack[], to: ItemStack[], id: string, qty: number, maxSlots: number): number {
  const def = ITEMS[id];
  const src = from.find((s) => s.id === id);
  if (!def || !src || qty <= 0) return 0;
  let left = Math.min(qty, src.qty);
  const want = left;
  for (const d of to) {
    if (left <= 0) break;
    if (d.id !== id || d.qty >= def.stack) continue;
    const n = Math.min(left, def.stack - d.qty);
    d.qty += n;
    left -= n;
  }
  while (left > 0 && to.length < maxSlots) {
    const n = Math.min(left, def.stack);
    to.push({ id, qty: n });
    left -= n;
  }
  const moved = want - left;
  src.qty -= moved;
  if (src.qty <= 0) from.splice(from.indexOf(src), 1);
  return moved;
}

/** Clean data from a save: only real, storable items, within the capacity. */
export function cleanTrunk(raw: unknown, slots: number): ItemStack[] {
  if (!Array.isArray(raw)) return [];
  const out: ItemStack[] = [];
  for (const s of raw as Partial<ItemStack>[]) {
    if (!s || typeof s.id !== 'string' || !canStore(s.id)) continue;
    const qty = Math.floor(Number(s.qty));
    if (!(qty > 0)) continue;
    if (out.length >= slots) break;
    out.push({ id: s.id, qty: Math.min(qty, ITEMS[s.id].stack) });
  }
  return out;
}

/** What the police leave you with: fists and the key items. */
export function confiscate(stacks: ItemStack[]): ItemStack[] {
  return stacks.filter((s) => s.id === 'fists' || ITEMS[s.id]?.category === 'key').map((s) => ({ ...s }));
}

/** Stacks in a bag that fits at most this many. */
export const BAG_SLOTS = 20;

/** Things that go bang inside a car that explodes. */
export const trunkBurns = (condition: string): boolean => condition === 'exploded';

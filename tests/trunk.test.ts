import { describe, expect, it } from 'vitest';
import { cleanTrunk, confiscate, transfer, trunkSlots } from '@/data/trunk';
import { VEHICLE_BY_ID } from '@/world/vehicles/catalog';

describe('trunk storage', () => {
  it('gives bigger vehicles more room and bikes none', () => {
    const slots = (id: string) => trunkSlots(VEHICLE_BY_ID[id]);
    const all = Object.keys(VEHICLE_BY_ID);
    expect(all.length).toBeGreaterThan(5);
    const max = Math.max(...all.map(slots));
    expect(max).toBeGreaterThan(slots('merit'));
    for (const id of all) if (VEHICLE_BY_ID[id].cls === 'moto') expect(slots(id)).toBe(0);
  });

  it('moves stacks and respects capacity', () => {
    const from = [{ id: 'soda', qty: 3 }, { id: 'snack', qty: 1 }];
    const to: { id: string; qty: number }[] = [];
    expect(transfer(from, to, 'soda', 2, 1)).toBe(2);
    expect(transfer(from, to, 'snack', 1, 1)).toBe(0);
    expect(to).toEqual([{ id: 'soda', qty: 2 }]);
    expect(from.find((s) => s.id === 'soda')?.qty).toBe(1);
  });

  it('cleans junk and keeps fists when confiscating', () => {
    expect(cleanTrunk([{ id: 'soda', qty: 2 }, { id: 'nope', qty: 1 }, { id: 'soda', qty: -3 }], 4).every((s) => s.qty > 0)).toBe(true);
    expect(confiscate([{ id: 'fists', qty: 1 }, { id: 'soda', qty: 2 }]).some((s) => s.id === 'soda')).toBe(false);
  });
});

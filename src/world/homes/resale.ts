import type { VehicleSpec } from '@/world/vehicles/catalog';
import { vehiclePrice } from '@/data/shopStats';
import { SLOTS, partOf, partPrice, stockOf, type Tune } from '@/data/tuning';

export type Condition = 'ok' | 'wrecked' | 'burning' | 'exploded' | 'sunk';

/** How much of its value a vehicle in this state is still worth (0..1). */
export function conditionFactor(health: number, condition: Condition): number {
  if (condition === 'exploded' || condition === 'sunk') return 0.03;
  if (condition !== 'ok') return 0.15;
  return 0.4 + 0.6 * Math.max(0, Math.min(1, health / 100));
}

/**
 * What a buyer pays for your vehicle: about half its value (parts fitted
 * count at a little over half their price), less for damage and wrecks.
 */
export function resaleValue(spec: VehicleSpec, tune: Tune | undefined, health: number, condition: Condition): number {
  const stock = stockOf(spec);
  let parts = 0;
  for (const slot of SLOTS) {
    const p = partOf(slot, tune?.[slot]);
    if (p.id !== 'stock') parts += partPrice(stock, p);
  }
  const v = (vehiclePrice(stock) * 0.5 + parts * 0.3) * conditionFactor(health, condition);
  return Math.max(50, Math.round(v / 10) * 10);
}

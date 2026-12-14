import { WEAPONS, type WeaponDef } from './weapons';
import { VEHICLES, vehicleTier, type VehicleSpec } from '@/world/vehicles/catalog';

/**
 * Numbers shown in the shop: every stat as a 0..1 bar plus the text beside
 * it. Pure, so the shop screen and the tests read the same values.
 */
export interface ShopStat {
  label: string;
  /** Bar fill, 0..1. */
  value: number;
  text: string;
}

const GUNS = Object.values(WEAPONS).filter((w) => w.kind === 'gun');
const MAX_DPS = Math.max(...GUNS.map((w) => (w.damage * (w.pellets ?? 1)) / w.rate));
const MAX_RANGE = Math.max(...GUNS.map((w) => w.range));

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export function weaponStats(w: WeaponDef): ShopStat[] {
  const hit = w.damage * (w.pellets ?? 1);
  if (w.kind === 'melee')
    return [
      { label: 'Damage', value: clamp01(w.damage / 50), text: String(w.damage) },
      { label: 'Speed', value: clamp01(0.3 / w.rate), text: `${(1 / w.rate).toFixed(1)}/s` },
      { label: 'Reach', value: clamp01(w.range / 2.2), text: `${w.range.toFixed(1)} m` },
    ];
  if (w.kind === 'thrown' || w.kind === 'placed')
    return [
      { label: 'Damage', value: clamp01(w.damage / 300), text: String(w.damage) },
      { label: 'Blast', value: clamp01((w.blast ?? 0) / 12), text: `${w.blast ?? 0} m` },
      { label: 'Fuse', value: clamp01((w.fuse ?? 0) / 5), text: `${w.fuse ?? 0} s` },
      { label: w.kind === 'thrown' ? 'Throw' : 'Placed', value: clamp01(w.range / 25), text: w.kind === 'thrown' ? `${w.range} m` : 'at feet' },
    ];
  return [
    { label: 'Damage', value: clamp01(hit / 140), text: w.pellets ? `${w.damage}×${w.pellets}` : String(w.damage) },
    { label: 'Fire rate', value: clamp01(0.08 / w.rate), text: `${(60 / w.rate).toFixed(0)} rpm` },
    { label: 'Power', value: clamp01(hit / w.rate / MAX_DPS), text: `${Math.round(hit / w.rate)} dps` },
    { label: 'Range', value: clamp01(w.range / MAX_RANGE), text: `${w.range} m` },
    { label: 'Magazine', value: clamp01((w.clip ?? 0) / 30), text: `${w.clip ?? 0} rds` },
  ];
}

const ROAD = VEHICLES.filter((v) => v.rarity > 0);
const MAX_TOP = Math.max(...ROAD.map((v) => v.perf.top));
const MAX_PW = Math.max(...ROAD.map((v) => v.perf.power / v.perf.mass));
const MAX_USE = Math.max(...ROAD.map((v) => v.fuel.use));

/** Litres per 100 km at a steady cruise (what the fuel model burns, roughly). */
export function litresPer100(spec: VehicleSpec): number {
  return Math.round(spec.fuel.use * 9.5 * 10) / 10;
}

export function vehicleStats(spec: VehicleSpec): ShopStat[] {
  const p = spec.perf;
  return [
    { label: 'Top speed', value: clamp01(p.top / MAX_TOP), text: `${Math.round(p.top * 3.6)} km/h` },
    { label: 'Acceleration', value: clamp01(p.power / p.mass / MAX_PW), text: `${Math.round(p.power)} kW` },
    { label: 'Handling', value: clamp01((p.grip - 0.7) / 0.6 + p.steer * 0.4), text: `${p.grip.toFixed(2)} g` },
    { label: 'Consumption', value: clamp01(spec.fuel.use / MAX_USE), text: `${litresPer100(spec)} L/100` },
    { label: 'Tank', value: clamp01(spec.fuel.cap / 120), text: `${spec.fuel.cap} L` },
    { label: 'Seats', value: clamp01(spec.seats / 6), text: String(spec.seats) },
  ];
}

const TIER_BASE = [3200, 7800, 15500, 34000, 92000];

/** Sticker price at the lot: by class, nudged by power, rounded to 50. */
export function vehiclePrice(spec: VehicleSpec): number {
  const t = vehicleTier(spec);
  const base = TIER_BASE[t] ?? TIER_BASE[0];
  const k = 0.85 + (spec.perf.power / spec.perf.mass / MAX_PW) * 0.5;
  return Math.round((base * k) / 50) * 50;
}

/** What the used car lot stocks: everyday road vehicles that fit a space. */
export function dealerStock(): VehicleSpec[] {
  return ROAD.filter((v) => v.length <= 5.6 && !['police', 'ambulance', 'taxi', 'icecream', 'semi', 'trailer', 'boxtruck', 'limo'].includes(v.cls)).sort((a, b) => vehiclePrice(a) - vehiclePrice(b));
}

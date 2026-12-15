import type { Structure, StructureKind } from '@/world/map/types';
import type { DistrictId } from '@/world/map/layout';
import { Rng } from '@/core/math';

/** Homes the player can break into (townhouse flats sit above shops: not yet). */
export const HOME_KINDS: StructureKind[] = ['house', 'bungalow', 'cottage', 'farmhouse', 'mansion', 'trailer'];

export function isHome(s: Structure): boolean {
  return HOME_KINDS.includes(s.kind) && s.enterable && !s.y && !s.sign && s.variant !== 9;
}

/** Where the front door is: on the front face at `u` (local x), or on the right side for trailers. */
export interface DoorSpot {
  face: 'front' | 'right';
  /** Along the face: local x for the front, local z for the right side. */
  u: number;
  /** Floor height inside (trailers stand on blocks). */
  floor: number;
}

/**
 * The door of a home. The building renderer and the interior builder both ask
 * here, so the opening always lines up with the painted door.
 */
export function homeDoor(s: Structure): DoorSpot {
  if (s.kind === 'trailer') return { face: 'right', u: 0, floor: 0.65 };
  if (s.kind === 'mansion') return { face: 'front', u: 0, floor: 0 };
  const rng = new Rng(s.seed * 17 + 3);
  return { face: 'front', u: rng.range(-s.w / 2, s.w / 2) * 0.3, floor: 0 };
}

export const WEALTH: Record<DistrictId, number> = {
  keys: 1.9,
  palmcrest: 1.55,
  point: 1.35,
  oldtown: 1.1,
  beach: 1.15,
  valley: 1,
  harbor: 0.85,
  route9: 0.8,
  airfield: 0.9,
  northgate: 0.9,
  flats: 0.6,
  westreach: 1,
  aurelia: 1.2,
  cinder: 0.8,
  mosswood: 0.9,
  fortbell: 1,
  coquina: 1.4,
  gilded: 2,
  pelican: 0.8,
};

/** 0 = trailer … 4 = mansion: how much is inside and how good the locks are. */
export function homeTier(s: Structure): number {
  const base = s.kind === 'mansion' ? 4 : s.kind === 'farmhouse' ? 2 : s.kind === 'trailer' ? 0 : s.kind === 'cottage' ? 1 : s.kind === 'bungalow' ? 1 : 2;
  const w = WEALTH[s.district] ?? 1;
  const bump = w >= 1.5 ? 1 : w <= 0.7 ? -1 : 0;
  return Math.max(0, Math.min(4, base + (s.kind === 'mansion' ? 0 : bump)));
}

/** Lock difficulty tier and number of locks for a home's front door. */
export function homeLock(s: Structure): { tier: number; passes: number } {
  const t = homeTier(s);
  return { tier: t, passes: t >= 4 ? 3 : t >= 3 ? 2 : 1 };
}

export type LootKind = 'cash' | 'wallet' | 'necklace' | 'bracelet' | 'ring' | 'watch' | 'jewels' | 'laptop' | 'console' | 'camera' | 'gold' | 'safe';

export interface LootDef {
  name: string;
  /** Value range in dollars before the home's wealth multiplier. */
  min: number;
  max: number;
  /** Seconds to grab it. */
  grab: number;
  color: number;
}

export const LOOT: Record<LootKind, LootDef> = {
  cash: { name: 'Cash', min: 20, max: 120, grab: 0.5, color: 0x6cc76a },
  wallet: { name: 'Wallet', min: 15, max: 80, grab: 0.5, color: 0x6b4a32 },
  necklace: { name: 'Necklace', min: 100, max: 420, grab: 0.7, color: 0xf3d36a },
  bracelet: { name: 'Bracelet', min: 70, max: 300, grab: 0.7, color: 0xe8e0c8 },
  ring: { name: 'Ring', min: 80, max: 450, grab: 0.6, color: 0xf3d36a },
  watch: { name: 'Watch', min: 60, max: 520, grab: 0.6, color: 0xc8ccd2 },
  jewels: { name: 'Jewellery box', min: 250, max: 1000, grab: 1.1, color: 0x7a2f4a },
  laptop: { name: 'Laptop', min: 120, max: 380, grab: 1, color: 0x2a2d33 },
  console: { name: 'Game console', min: 80, max: 220, grab: 1, color: 0x1f1f24 },
  camera: { name: 'Camera', min: 70, max: 300, grab: 0.7, color: 0x2a2d33 },
  gold: { name: 'Gold bar', min: 1500, max: 2600, grab: 1, color: 0xffd24a },
  safe: { name: 'Wall safe', min: 1000, max: 3500, grab: 0, color: 0x5a5f66 },
};

/** A thing worth taking, placed on a piece of furniture (local frame). */
export interface LootSpot {
  kind: LootKind;
  x: number;
  y: number;
  z: number;
  value: number;
}

/** What a home of this tier tends to have lying around. Pure for tests. */
export function lootTable(tier: number): [LootKind, number][] {
  const t = Math.max(0, Math.min(4, tier));
  return [
    ['cash', 6],
    ['wallet', 3],
    ['watch', 1 + t * 0.6],
    ['ring', 0.5 + t * 0.8],
    ['bracelet', 0.4 + t * 0.9],
    ['necklace', 0.3 + t * 1],
    ['jewels', t >= 2 ? t * 0.7 : 0],
    ['laptop', 1.5],
    ['console', t <= 2 ? 1.6 : 0.6],
    ['camera', 0.8],
    ['gold', t >= 4 ? 0.8 : 0],
  ];
}

export function rollLoot(rng: Rng, tier: number): LootKind {
  const table = lootTable(tier);
  const total = table.reduce((a, [, w]) => a + w, 0);
  let r = rng.next() * total;
  for (const [k, w] of table) {
    r -= w;
    if (r <= 0) return k;
  }
  return 'cash';
}

/** A loot item's value in a home of this tier and district. */
export function lootValue(rng: Rng, kind: LootKind, s: Structure): number {
  const d = LOOT[kind];
  const w = WEALTH[s.district] ?? 1;
  const tierK = 0.6 + homeTier(s) * 0.15;
  return Math.round((d.min + (d.max - d.min) * rng.next()) * w * tierK / 5) * 5;
}

/** How many pieces of loot a home holds. */
export function lootCount(tier: number, area: number): number {
  return Math.round(3 + tier * 1.6 + Math.min(6, area / 60));
}

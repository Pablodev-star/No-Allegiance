/**
 * Every weapon in Solmera Bay. Guns use an ammo item from the inventory;
 * explosives are their own ammo (each throw uses one).
 */
export type WeaponKind = 'melee' | 'gun' | 'thrown' | 'placed';

export interface WeaponDef {
  id: string;
  name: string;
  kind: WeaponKind;
  /** Inventory item for the weapon itself ('fists' needs nothing). */
  item: string;
  /** Inventory item consumed per shot/throw. */
  ammo?: string;
  /** Damage per hit (per pellet for shotguns). */
  damage: number;
  /** Reach for melee, effective range for guns, throw distance for explosives. */
  range: number;
  /** Seconds between attacks. */
  rate: number;
  /** Rounds per magazine (guns). */
  clip?: number;
  reload?: number;
  /** Hold to keep firing. */
  auto?: boolean;
  pellets?: number;
  /** Radians of random spread for NPC-quality aim; the player gets aim assist on top. */
  spread: number;
  twoHanded?: boolean;
  /** Fuse (s) and blast radius (m) for explosives. */
  fuse?: number;
  blast?: number;
  /** How loud: metres at which people hear it. */
  noise: number;
  price: number;
  /** Radial menu slot order. */
  slot: number;
}

export const WEAPONS: Record<string, WeaponDef> = {
  fists: { id: 'fists', name: 'Fists', kind: 'melee', item: 'fists', damage: 12, range: 1.5, rate: 0.45, spread: 0, noise: 8, price: 0, slot: 0 },
  bat: { id: 'bat', name: 'Ball Bat', kind: 'melee', item: 'bat', damage: 26, range: 1.9, rate: 0.6, spread: 0, twoHanded: false, noise: 8, price: 45, slot: 1 },
  knife: { id: 'knife', name: 'Folding Knife', kind: 'melee', item: 'knife', damage: 34, range: 1.4, rate: 0.4, spread: 0, noise: 4, price: 60, slot: 2 },
  pistol: { id: 'pistol', name: 'Sidekick 9', kind: 'gun', item: 'pistol', ammo: 'ammoPistol', damage: 24, range: 38, rate: 0.28, clip: 12, reload: 1.2, spread: 0.07, noise: 70, price: 380, slot: 3 },
  revolver: { id: 'revolver', name: 'Thunder .44', kind: 'gun', item: 'revolver', ammo: 'ammoPistol', damage: 48, range: 44, rate: 0.6, clip: 6, reload: 1.8, spread: 0.05, noise: 85, price: 720, slot: 4 },
  smg: { id: 'smg', name: 'Hornet SMG', kind: 'gun', item: 'smg', ammo: 'ammoSmg', damage: 15, range: 32, rate: 0.08, clip: 30, reload: 1.5, auto: true, spread: 0.12, noise: 75, price: 1450, slot: 5 },
  shotgun: { id: 'shotgun', name: 'Breaker Pump', kind: 'gun', item: 'shotgun', ammo: 'ammoShells', damage: 14, range: 18, rate: 0.85, clip: 6, reload: 2.2, pellets: 8, spread: 0.18, twoHanded: true, noise: 90, price: 1200, slot: 6 },
  rifle: { id: 'rifle', name: 'Coyote AR', kind: 'gun', item: 'rifle', ammo: 'ammoRifle', damage: 30, range: 60, rate: 0.12, clip: 30, reload: 1.9, auto: true, spread: 0.06, twoHanded: true, noise: 95, price: 2900, slot: 7 },
  sniper: { id: 'sniper', name: 'Longshot .308', kind: 'gun', item: 'sniper', ammo: 'ammoSniper', damage: 140, range: 120, rate: 1.4, clip: 5, reload: 2.6, spread: 0.01, twoHanded: true, noise: 120, price: 4200, slot: 8 },
  dynamite: { id: 'dynamite', name: 'Dynamite', kind: 'thrown', item: 'dynamite', ammo: 'dynamite', damage: 160, range: 22, rate: 0.9, fuse: 2.8, blast: 7, spread: 0, noise: 160, price: 90, slot: 9 },
  tnt: { id: 'tnt', name: 'TNT Charge', kind: 'placed', item: 'tnt', ammo: 'tnt', damage: 300, range: 1, rate: 1.2, fuse: 5, blast: 12, spread: 0, noise: 220, price: 260, slot: 10 },
};

export const WEAPON_LIST = Object.values(WEAPONS).sort((a, b) => a.slot - b.slot);

/** Weapon for an inventory item id (or null). */
export function weaponForItem(item: string): WeaponDef | null {
  return WEAPON_LIST.find((w) => w.item === item) ?? null;
}

/** Ammo items and how many come in a box at the counter. */
export const AMMO: Record<string, { name: string; box: number; price: number }> = {
  ammoPistol: { name: 'Pistol Rounds', box: 24, price: 30 },
  ammoSmg: { name: 'SMG Rounds', box: 60, price: 70 },
  ammoShells: { name: 'Shotgun Shells', box: 16, price: 45 },
  ammoRifle: { name: 'Rifle Rounds', box: 60, price: 110 },
  ammoSniper: { name: 'Sniper Rounds', box: 10, price: 90 },
};

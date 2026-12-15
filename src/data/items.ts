export type ItemCategory = 'weapon' | 'consumable' | 'item' | 'key';

export interface ItemDef {
  id: string;
  name: string;
  icon: string;
  category: ItemCategory;
  description: string;
  stack: number;
  /** Shown as a stat line in the inventory details. */
  stat?: string;
  rarity: 'common' | 'rare' | 'story';
}

export const ITEMS: Record<string, ItemDef> = {
  fists: { id: 'fists', name: 'Bare Knuckles', icon: 'fist', category: 'weapon', description: 'Your oldest friends. Slap, punch or kick whoever is closest.', stack: 1, stat: 'DMG ▮▯▯▯▯', rarity: 'common' },
  phone: { id: 'phone', name: 'Burner Phone', icon: 'phone', category: 'key', description: 'Prepaid, scratched, untraceable. Press T to use it.', stack: 1, rarity: 'story' },
  wallet: { id: 'wallet', name: 'Worn Wallet', icon: 'wallet', category: 'key', description: 'Fake ID, a bus ticket stub and a photo you don\'t look at anymore.', stack: 1, rarity: 'story' },
  duffel: { id: 'duffel', name: 'Duffel Bag', icon: 'bag', category: 'key', description: 'Everything you own. It is lighter than it should be.', stack: 1, rarity: 'story' },
  bandage: { id: 'bandage', name: 'Bandage', icon: 'bandage', category: 'consumable', description: 'Stops the bleeding. Mostly.', stack: 5, stat: '+25 HP', rarity: 'common' },
  soda: { id: 'soda', name: 'Kaiju Cola', icon: 'can', category: 'consumable', description: '"Taste the Stomp." Restores stamina.', stack: 5, stat: '+40 STA', rarity: 'common' },
  lighter: { id: 'lighter', name: 'Zippo Lighter', icon: 'lighter', category: 'item', description: 'Engraved: "For M. — never forget". It isn\'t yours.', stack: 1, rarity: 'rare' },
  photo: { id: 'photo', name: 'Old Photograph', icon: 'photo', category: 'item', description: 'Two kids on the Solmera Pier, 2004. One of them is you.', stack: 1, rarity: 'story' },
  bat: { id: 'bat', name: 'Ball Bat', icon: 'bat', category: 'weapon', description: 'Ash wood, taped grip. Never once used for baseball.', stack: 1, stat: 'DMG ▮▮▯▯▯', rarity: 'common' },
  knife: { id: 'knife', name: 'Folding Knife', icon: 'knife', category: 'weapon', description: 'Four inches of bad decisions.', stack: 1, stat: 'DMG ▮▮▮▯▯', rarity: 'common' },
  pistol: { id: 'pistol', name: 'Sidekick 9', icon: 'gun', category: 'weapon', description: 'Compact 9 mm. Twelve in the magazine. Uses pistol rounds.', stack: 1, stat: 'DMG ▮▮▯▯▯ · 12 RDS', rarity: 'common' },
  revolver: { id: 'revolver', name: 'Thunder .44', icon: 'gun', category: 'weapon', description: 'Six chances to change somebody\'s mind. Uses pistol rounds.', stack: 1, stat: 'DMG ▮▮▮▮▯ · 6 RDS', rarity: 'rare' },
  smg: { id: 'smg', name: 'Hornet SMG', icon: 'gun', category: 'weapon', description: 'Buzzes like its name. Hold to fire. Uses SMG rounds.', stack: 1, stat: 'DMG ▮▯▯▯▯ · AUTO', rarity: 'rare' },
  shotgun: { id: 'shotgun', name: 'Breaker Pump', icon: 'rifle', category: 'weapon', description: 'Close range argument settler. Uses shells.', stack: 1, stat: 'DMG ▮▮▮▮▮ CLOSE', rarity: 'rare' },
  rifle: { id: 'rifle', name: 'Coyote AR', icon: 'rifle', category: 'weapon', description: 'Assault rifle, desert tan. Hold to fire. Uses rifle rounds.', stack: 1, stat: 'DMG ▮▮▮▯▯ · AUTO', rarity: 'rare' },
  sniper: { id: 'sniper', name: 'Longshot .308', icon: 'rifle', category: 'weapon', description: 'Bolt action. One breath, one shot. Uses sniper rounds.', stack: 1, stat: 'DMG ▮▮▮▮▮ · FAR', rarity: 'rare' },
  dynamite: { id: 'dynamite', name: 'Dynamite', icon: 'bomb', category: 'weapon', description: 'Light, throw, run. Sold "for mining".', stack: 10, stat: 'BLAST 7 m', rarity: 'common' },
  tnt: { id: 'tnt', name: 'TNT Charge', icon: 'bomb', category: 'weapon', description: 'Set it down, walk away fast. Five-second fuse.', stack: 5, stat: 'BLAST 12 m', rarity: 'rare' },
  ammoPistol: { id: 'ammoPistol', name: 'Pistol Rounds', icon: 'ammo', category: 'item', description: '9 mm and .44 both fit, somehow.', stack: 240, rarity: 'common' },
  ammoSmg: { id: 'ammoSmg', name: 'SMG Rounds', icon: 'ammo', category: 'item', description: 'Loose rounds for the Hornet.', stack: 360, rarity: 'common' },
  ammoShells: { id: 'ammoShells', name: 'Shotgun Shells', icon: 'ammo', category: 'item', description: 'Red plastic, brass caps.', stack: 96, rarity: 'common' },
  ammoRifle: { id: 'ammoRifle', name: 'Rifle Rounds', icon: 'ammo', category: 'item', description: 'For the Coyote.', stack: 360, rarity: 'common' },
  ammoSniper: { id: 'ammoSniper', name: 'Sniper Rounds', icon: 'ammo', category: 'item', description: '.308, match grade.', stack: 60, rarity: 'common' },
  snack: { id: 'snack', name: 'Snack Bar', icon: 'can', category: 'consumable', description: 'Peanuts, nougat, regret.', stack: 5, stat: '+10 HP', rarity: 'common' },
  flightLog: { id: 'flightLog', name: "Nico's Logbook", icon: 'journal', category: 'key', description: 'Every flight your brother made since January. The last entry: "Keys drop · V. · cold storage".', stack: 1, rarity: 'story' },
  ledger: { id: 'ledger', name: "Halloran's Ledger", icon: 'journal', category: 'key', description: 'Names, dates, amounts. Enough to bury a councilman, a detective and half a courthouse.', stack: 1, rarity: 'story' },
  blockKey: { id: 'blockKey', name: 'Cell Block Key', icon: 'key', category: 'key', description: 'Lifted off a guard. Opens the cell block door.', stack: 1, rarity: 'story' },
  keycard: { id: 'keycard', name: 'Keycard', icon: 'key', category: 'key', description: 'A magnetic card with a photo of somebody who will be in trouble tomorrow.', stack: 1, rarity: 'story' },
  ticket: { id: 'ticket', name: 'Boarding Pass', icon: 'ticket', category: 'key', description: 'Solmera Air, economy. Flight, gate and time are printed on it. Hand it over at the gate.', stack: 1, rarity: 'common' },
  motelKey: { id: 'motelKey', name: 'Motel Key #12', icon: 'key', category: 'key', description: 'Zest Motel, room 12. Paid for one week. By someone.', stack: 1, rarity: 'story' },
};

export interface ItemStack {
  id: string;
  qty: number;
}

export const STARTING_INVENTORY: ItemStack[] = [
  { id: 'fists', qty: 1 },
  { id: 'phone', qty: 1 },
  { id: 'wallet', qty: 1 },
  { id: 'bandage', qty: 2 },
  { id: 'soda', qty: 1 },
  { id: 'lighter', qty: 1 },
];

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
  fists: { id: 'fists', name: 'Bare Knuckles', icon: 'fist', category: 'weapon', description: 'Your oldest friends. Weapons arrive in Phase 4.', stack: 1, stat: 'DMG ▮▮▯▯▯', rarity: 'common' },
  phone: { id: 'phone', name: 'Burner Phone', icon: 'phone', category: 'key', description: 'Prepaid, scratched, untraceable. Press T to use it.', stack: 1, rarity: 'story' },
  wallet: { id: 'wallet', name: 'Worn Wallet', icon: 'wallet', category: 'key', description: 'Fake ID, a bus ticket stub and a photo you don\'t look at anymore.', stack: 1, rarity: 'story' },
  duffel: { id: 'duffel', name: 'Duffel Bag', icon: 'bag', category: 'key', description: 'Everything you own. It is lighter than it should be.', stack: 1, rarity: 'story' },
  bandage: { id: 'bandage', name: 'Bandage', icon: 'bandage', category: 'consumable', description: 'Stops the bleeding. Mostly.', stack: 5, stat: '+25 HP', rarity: 'common' },
  soda: { id: 'soda', name: 'Kaiju Cola', icon: 'can', category: 'consumable', description: '"Taste the Stomp." Restores stamina.', stack: 5, stat: '+40 STA', rarity: 'common' },
  lighter: { id: 'lighter', name: 'Zippo Lighter', icon: 'lighter', category: 'item', description: 'Engraved: "For M. — never forget". It isn\'t yours.', stack: 1, rarity: 'rare' },
  photo: { id: 'photo', name: 'Old Photograph', icon: 'photo', category: 'item', description: 'Two kids on the Solmera Pier, 2004. One of them is you.', stack: 1, rarity: 'story' },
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

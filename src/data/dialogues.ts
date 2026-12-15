import type { Appearance } from './appearance';
import { STORY_DIALOGUES, STORY_SPEAKERS } from './story';

export interface DialogueChoice {
  text: string;
  next: string | null;
  /** Event emitted when chosen (e.g. reputation hooks for later phases). */
  emit?: string;
  tone?: 'calm' | 'tough' | 'funny';
}

export interface DialogueLine {
  speaker: string;
  text: string;
  next?: string | null;
  choices?: DialogueChoice[];
  emit?: string;
}

export interface DialogueDef {
  id: string;
  start: string;
  lines: Record<string, DialogueLine>;
}

export interface Speaker {
  id: string;
  name: string;
  color: string;
  pitch: number;
  appearance?: Partial<Appearance>;
}

export const SPEAKERS: Record<string, Speaker> = {
  phone: { id: 'phone', name: 'Unknown', color: '#2ee6c9', pitch: 0.6 },
  attendant: {
    id: 'attendant',
    name: 'Pump Attendant',
    color: '#f2a33a',
    pitch: 1.05,
    appearance: { skin: 2, hair: 3, hairColor: 2, eyes: 1, brows: 1, mouth: 0, top: 2, topColor: 3, hat: 2, facialHair: 0, glasses: 0 },
  },
  clerk: { id: 'clerk', name: 'Clerk', color: '#7ad0ff', pitch: 1.1 },
  agent: { id: 'agent', name: 'Solmera Air', color: '#5ab8ff', pitch: 1.15, appearance: { top: 5, topColor: 3, hat: 0, glasses: 0 } },
  gateAgent: { id: 'gateAgent', name: 'Gate Agent', color: '#5ab8ff', pitch: 1.0, appearance: { top: 5, topColor: 3, hat: 0 } },
  ...STORY_SPEAKERS,
};

/** Price of a litre of fuel at every station in Solmera Bay. */
export const FUEL_PRICE = 0.95;

/**
 * The attendant's offer for a tank that needs `missing` litres, given the
 * player's money. Each choice emits `fuel:<litres>`.
 */
export function refuelDialogue(vehicle: string, missing: number, money: number): DialogueDef {
  const cost = (l: number) => Math.ceil(l * FUEL_PRICE);
  const choices: DialogueChoice[] = [];
  const full = Math.floor(missing);
  if (full < 1) {
    return { id: 'refuel', start: 'a', lines: { a: { speaker: 'attendant', text: `That ${vehicle} is already full to the brim. Anything else, I'm inside.`, next: null } } };
  }
  if (cost(full) <= money) choices.push({ text: `Fill it up: ${full} L for $${cost(full)}`, next: 'paid', emit: `fuel:${full}` });
  const half = Math.floor(full / 2);
  if (half >= 4 && cost(half) <= money) choices.push({ text: `Half of that: ${half} L for $${cost(half)}`, next: 'paid', emit: `fuel:${half}` });
  const twenty = Math.floor(20 / FUEL_PRICE);
  if (twenty < half && money >= 20) choices.push({ text: `Twenty dollars' worth (${twenty} L)`, next: 'paid', emit: `fuel:${twenty}` });
  const afford = Math.floor(money / FUEL_PRICE);
  if (cost(full) > money && afford >= 1) choices.push({ text: `Whatever $${Math.floor(money)} gets me (${afford} L)`, next: 'broke', emit: `fuel:${afford}` });
  choices.push({ text: 'Just looking.', next: 'bye', tone: 'calm' });
  return {
    id: 'refuel',
    start: 'a',
    lines: {
      a: { speaker: 'attendant', text: `Nice ${vehicle}. Regular is $${FUEL_PRICE.toFixed(2)} a litre today. What'll it be?`, choices },
      paid: { speaker: 'attendant', text: 'Pump is on. Cash up front, thanks. Drive safe out there.', next: null },
      broke: { speaker: 'attendant', text: 'Tight month, huh? Happens to everybody. That will get you somewhere.', next: null },
      bye: { speaker: 'attendant', text: 'Suit yourself. The pumps are not going anywhere.', next: null },
    },
  };
}

export const DIALOGUES: Record<string, DialogueDef> = { ...STORY_DIALOGUES };

export function fillTokens(text: string, a: Appearance): string {
  return text.replace(/\{name\}/g, `${a.firstName} ${a.lastName}`).replace(/\{first\}/g, a.firstName).replace(/\{nick\}/g, a.nickname || a.firstName);
}

/** One thing on a shop's shelf, as the clerk offers it. */
export interface ShopOffer {
  label: string;
  price: number;
  /** Can't be bought (already owned): shown with the reason. */
  blocked?: string;
  /** Weapons vs supplies, for shops that sell both. */
  group?: 'arms' | 'ammo' | 'goods';
}

/**
 * Buying at the counter. Each purchase emits `buy:<index into offers>`; big
 * catalogues are split into weapons and ammunition.
 */
export function shopDialogue(shop: string, offers: ShopOffer[], money: number, greeting: string): DialogueDef {
  const lines: DialogueDef['lines'] = {
    paid: { speaker: 'clerk', text: 'There you go. Pleasure doing business.', next: null },
    bye: { speaker: 'clerk', text: 'No problem. Holler if you change your mind.', next: null },
    owned: { speaker: 'clerk', text: "You've already got one of those. One per customer.", next: null },
    broke: { speaker: 'clerk', text: 'Cash only, friend, and that is more cash than you have.', next: null },
  };
  const list = (idx: number[]): DialogueChoice[] => [
    ...idx.map((i): DialogueChoice => {
      const o = offers[i];
      if (o.blocked) return { text: `${o.label} (${o.blocked})`, next: 'owned' };
      if (o.price > money) return { text: `${o.label}: $${o.price} (can't afford)`, next: 'broke' };
      return { text: `${o.label}: $${o.price}`, next: 'paid', emit: `buy:${i}` };
    }),
    { text: 'Nothing for now.', next: 'bye', tone: 'calm' },
  ];
  if (!offers.length) {
    return { id: `shop:${shop}`, start: 'a', lines: { a: { speaker: 'clerk', text: `${greeting} Nothing on sale for you here yet, though. Come back another time.`, next: null } } };
  }
  const groups = (['arms', 'ammo', 'goods'] as const).map((g) => offers.map((o, i) => (o.group === g ? i : -1)).filter((i) => i >= 0)).filter((g) => g.length);
  if (groups.length > 1 && offers.length > 6) {
    const names: Record<string, string> = { arms: 'Show me the weapons.', ammo: 'I need ammunition.', goods: 'Anything else?' };
    lines.a = {
      speaker: 'clerk',
      text: greeting,
      choices: [...groups.map((g, k): DialogueChoice => ({ text: names[offers[g[0]].group!], next: `g${k}` })), { text: 'Just looking.', next: 'bye', tone: 'calm' }],
    };
    groups.forEach((g, k) => (lines[`g${k}`] = { speaker: 'clerk', text: 'Take your pick.', choices: list(g) }));
  } else lines.a = { speaker: 'clerk', text: greeting, choices: list(offers.map((_, i) => i)) };
  return { id: `shop:${shop}`, start: 'a', lines };
}

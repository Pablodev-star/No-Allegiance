/**
 * Character customisation options. Everything is index-based so saves stay
 * tiny and new options can be appended in later phases without breaking them.
 */
export type BodyType = 'slim' | 'average' | 'athletic' | 'heavy';
export type OriginId = 'drifter' | 'excon' | 'wheelman' | 'medic' | 'grifter';

export interface Appearance {
  firstName: string;
  lastName: string;
  nickname: string;
  origin: OriginId;
  body: BodyType;
  height: number; // 0.92 .. 1.08
  skin: number;
  eyes: number;
  eyeColor: number;
  brows: number;
  mouth: number;
  facialHair: number;
  marks: number;
  hair: number;
  hairColor: number;
  top: number;
  topColor: number;
  bottom: number;
  bottomColor: number;
  shoes: number;
  shoesColor: number;
  glasses: number;
  hat: number;
  chain: boolean;
  watch: boolean;
}

export const SKIN_TONES = ['#ffe0c7', '#f6caa4', '#e8b38a', '#d39a6c', '#b97b4f', '#9a6240', '#7b4a30', '#5c3523', '#432619', '#f3d2b8'];
export const SKIN_NAMES = ['Porcelain', 'Fair', 'Light', 'Warm', 'Tan', 'Bronze', 'Brown', 'Deep', 'Ebony', 'Rosy'];
export const HAIR_COLORS = ['#1b1510', '#3b2618', '#6b4426', '#a8723c', '#d8b46a', '#f0e2b8', '#8c2e1c', '#c94f2a', '#e8e4dc', '#7a7a80', '#ff3e6c', '#2ee6c9', '#5ab8ff', '#b18cff'];
export const HAIR_COLOR_NAMES = ['Jet', 'Espresso', 'Chestnut', 'Caramel', 'Honey', 'Platinum', 'Auburn', 'Copper', 'Silver', 'Ash', 'Neon Pink', 'Teal', 'Electric Blue', 'Lilac'];
export const EYE_COLORS = ['#3a2416', '#6b4423', '#3f7f4c', '#3d6fa8', '#6d7d8a', '#8a6a2a'];
export const EYE_COLOR_NAMES = ['Dark Brown', 'Hazel', 'Green', 'Blue', 'Grey', 'Amber'];
export const CLOTH_COLORS = ['#f4f1ea', '#1f1f26', '#3a3f4a', '#c8322f', '#ff7a3d', '#f2c14a', '#3f9b62', '#2ec4a8', '#2f6fb5', '#5b3fa0', '#ff3e6c', '#8a6a48', '#d8c8a8', '#6b7d5a'];
export const CLOTH_COLOR_NAMES = ['Off-White', 'Black', 'Charcoal', 'Red', 'Tangerine', 'Mustard', 'Green', 'Teal', 'Cobalt', 'Purple', 'Hot Pink', 'Tan', 'Sand', 'Olive'];

export const EYES = ['Neutral', 'Narrow', 'Wide', 'Tired', 'Sharp'];
export const BROWS = ['Straight', 'Arched', 'Thick', 'Angry', 'Thin'];
export const MOUTHS = ['Neutral', 'Smirk', 'Frown', 'Grin', 'Full'];
export const FACIAL_HAIR = ['None', 'Stubble', 'Moustache', 'Goatee', 'Full Beard'];
export const MARKS = ['None', 'Freckles', 'Cheek Scar', 'Eye Scar', 'Tear Tattoo', 'Beauty Mark'];
export const HAIR_STYLES = ['Buzz Cut', 'Short Crop', 'Slick Back', 'Curly Top', 'Mohawk', 'Long', 'Ponytail', 'Afro', 'Bun', 'Bald'];
export const TOPS = ['T-Shirt', 'Tank Top', 'Hoodie', 'Bomber Jacket', 'Hawaiian Shirt', 'Suit Jacket', 'Leather Jacket'];
export const BOTTOMS = ['Jeans', 'Cargo Pants', 'Shorts', 'Track Pants', 'Skirt', 'Suit Pants'];
export const SHOES = ['Sneakers', 'Boots', 'Loafers', 'High-Tops', 'Sandals'];
export const GLASSES = ['None', 'Aviators', 'Shades', 'Round Specs', 'Visor'];
export const HATS = ['None', 'Snapback', 'Beanie', 'Bucket Hat', 'Fedora'];

export const BODY_TYPES: { id: BodyType; label: string }[] = [
  { id: 'slim', label: 'Slim' },
  { id: 'average', label: 'Average' },
  { id: 'athletic', label: 'Athletic' },
  { id: 'heavy', label: 'Heavy' },
];

export interface Origin {
  id: OriginId;
  title: string;
  blurb: string;
  perk: string;
  introLine: string;
}

export const ORIGINS: Origin[] = [
  {
    id: 'drifter',
    title: 'The Drifter',
    blurb: 'Never stayed anywhere long enough to be missed. You can outrun almost anything — including your past.',
    perk: '+25% Stamina',
    introLine: 'A drifter who never stayed anywhere long enough to be missed',
  },
  {
    id: 'excon',
    title: 'The Ex-Con',
    blurb: 'Six years inside Saltgate Correctional. The city changed. You didn\'t. People still step aside when you walk in.',
    perk: 'Intimidation (Phase 4)',
    introLine: 'Six years inside Saltgate, and the city forgot your face',
  },
  {
    id: 'wheelman',
    title: 'The Wheelman',
    blurb: 'Washed out of the Gulf circuit after one crash too many. Behind a wheel, the world finally slows down.',
    perk: 'Driving Skill (Phase 3)',
    introLine: 'A washed-up wheelman with one crash too many on the record',
  },
  {
    id: 'medic',
    title: 'The Field Medic',
    blurb: 'You\'ve patched up soldiers in places that don\'t exist on maps. This town can\'t bleed worse than that.',
    perk: 'Health Regeneration',
    introLine: 'A field medic who has stitched up worse than this town',
  },
  {
    id: 'grifter',
    title: 'The Grifter',
    blurb: 'Every smile is a sales pitch and every pitch is a lie. You can talk your way into anything. Out is harder.',
    perk: 'Better Prices (Phase 5)',
    introLine: 'A grifter with a smile for every lie',
  },
];

const FIRST = ['Rafa', 'Nico', 'Vera', 'Dex', 'Lena', 'Marco', 'Ines', 'Jules', 'Cass', 'Teo', 'Mara', 'Rio', 'Sol', 'Kai', 'Nadia', 'Eli', 'Paz', 'Remy'];
const LAST = ['Vance', 'Ortega', 'Kade', 'Moreau', 'Salas', 'Quinn', 'Reyes', 'Novak', 'Brandt', 'Calder', 'Ferro', 'Lisboa', 'Rourke', 'Santos'];
const NICK = ['Ghost', 'Lucky', 'Saint', 'Wire', 'Static', 'Rook', 'Tidal', 'Neon', 'Ash', 'Low-Key', 'Moth', 'Switch'];

export function defaultAppearance(): Appearance {
  return {
    firstName: 'Rafa',
    lastName: 'Vance',
    nickname: 'Ghost',
    origin: 'drifter',
    body: 'average',
    height: 1,
    skin: 3,
    eyes: 0,
    eyeColor: 1,
    brows: 0,
    mouth: 1,
    facialHair: 1,
    marks: 0,
    hair: 1,
    hairColor: 1,
    top: 3,
    topColor: 4,
    bottom: 0,
    bottomColor: 8,
    shoes: 0,
    shoesColor: 0,
    glasses: 0,
    hat: 0,
    chain: true,
    watch: false,
  };
}

export function randomAppearance(rand: () => number = Math.random, keepName?: Appearance): Appearance {
  const pick = <T,>(a: readonly T[]) => a[Math.floor(rand() * a.length)];
  const idx = (a: readonly unknown[]) => Math.floor(rand() * a.length);
  return {
    firstName: keepName?.firstName ?? pick(FIRST),
    lastName: keepName?.lastName ?? pick(LAST),
    nickname: keepName?.nickname ?? pick(NICK),
    origin: keepName?.origin ?? pick(ORIGINS).id,
    body: pick(BODY_TYPES).id,
    height: Math.round((0.94 + rand() * 0.12) * 100) / 100,
    skin: idx(SKIN_TONES),
    eyes: idx(EYES),
    eyeColor: idx(EYE_COLORS),
    brows: idx(BROWS),
    mouth: idx(MOUTHS),
    facialHair: rand() < 0.5 ? 0 : idx(FACIAL_HAIR),
    marks: rand() < 0.5 ? 0 : idx(MARKS),
    hair: idx(HAIR_STYLES),
    hairColor: rand() < 0.85 ? Math.floor(rand() * 10) : idx(HAIR_COLORS),
    top: idx(TOPS),
    topColor: idx(CLOTH_COLORS),
    bottom: idx(BOTTOMS),
    bottomColor: idx(CLOTH_COLORS),
    shoes: idx(SHOES),
    shoesColor: idx(CLOTH_COLORS),
    glasses: rand() < 0.6 ? 0 : idx(GLASSES),
    hat: rand() < 0.65 ? 0 : idx(HATS),
    chain: rand() < 0.35,
    watch: rand() < 0.4,
  };
}

export function randomName(rand: () => number = Math.random): { firstName: string; lastName: string; nickname: string } {
  const pick = <T,>(a: readonly T[]) => a[Math.floor(rand() * a.length)];
  return { firstName: pick(FIRST), lastName: pick(LAST), nickname: pick(NICK) };
}

export const NAME_PATTERN = /^[A-Za-z][A-Za-z' -]{0,13}[A-Za-z]$/;

export function validateName(name: string): string | null {
  const n = name.trim();
  if (n.length < 2) return 'Too short (min. 2 letters)';
  if (n.length > 15) return 'Too long (max. 15 characters)';
  if (!NAME_PATTERN.test(n)) return 'Letters, spaces, hyphens and apostrophes only';
  return null;
}

export function fullName(a: Appearance): string {
  return `${a.firstName} ${a.lastName}`.trim();
}

/** Clamps every index into range (used when loading older or tampered saves). */
export function sanitizeAppearance(raw: Partial<Appearance> | null | undefined): Appearance {
  const d = defaultAppearance();
  const a = { ...d, ...(raw ?? {}) } as Appearance;
  const clampIdx = (v: unknown, arr: readonly unknown[], def: number) => (typeof v === 'number' && v >= 0 && v < arr.length ? Math.floor(v) : def);
  a.skin = clampIdx(a.skin, SKIN_TONES, d.skin);
  a.eyes = clampIdx(a.eyes, EYES, d.eyes);
  a.eyeColor = clampIdx(a.eyeColor, EYE_COLORS, d.eyeColor);
  a.brows = clampIdx(a.brows, BROWS, d.brows);
  a.mouth = clampIdx(a.mouth, MOUTHS, d.mouth);
  a.facialHair = clampIdx(a.facialHair, FACIAL_HAIR, d.facialHair);
  a.marks = clampIdx(a.marks, MARKS, d.marks);
  a.hair = clampIdx(a.hair, HAIR_STYLES, d.hair);
  a.hairColor = clampIdx(a.hairColor, HAIR_COLORS, d.hairColor);
  a.top = clampIdx(a.top, TOPS, d.top);
  a.topColor = clampIdx(a.topColor, CLOTH_COLORS, d.topColor);
  a.bottom = clampIdx(a.bottom, BOTTOMS, d.bottom);
  a.bottomColor = clampIdx(a.bottomColor, CLOTH_COLORS, d.bottomColor);
  a.shoes = clampIdx(a.shoes, SHOES, d.shoes);
  a.shoesColor = clampIdx(a.shoesColor, CLOTH_COLORS, d.shoesColor);
  a.glasses = clampIdx(a.glasses, GLASSES, d.glasses);
  a.hat = clampIdx(a.hat, HATS, d.hat);
  if (!BODY_TYPES.some((b) => b.id === a.body)) a.body = d.body;
  if (!ORIGINS.some((o) => o.id === a.origin)) a.origin = d.origin;
  a.height = typeof a.height === 'number' ? Math.min(1.08, Math.max(0.92, a.height)) : 1;
  a.chain = !!a.chain;
  a.watch = !!a.watch;
  for (const k of ['firstName', 'lastName', 'nickname'] as const) a[k] = typeof a[k] === 'string' ? a[k].slice(0, 15) : d[k];
  return a;
}

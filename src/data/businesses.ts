import type { PlaceRef } from './missions';

/**
 * Properties you can buy once the story introduces them. Each pays a cut
 * every morning into your wallet. Bought through the phone's Property app.
 */
export interface BusinessDef {
  id: string;
  name: string;
  /** Where it is (marked on the map from the app). */
  place: PlaceRef;
  price: number;
  /** Paid every in-game morning. */
  income: number;
  /** A finished mission that puts it up for sale. */
  after: string;
  blurb: string;
}

export const BUSINESSES: BusinessDef[] = [
  {
    id: 'okafor',
    name: 'Okafor Motors (silent partner)',
    place: 'dez',
    price: 4000,
    income: 260,
    after: 'c1c',
    blurb: 'Dez needs a new roof after the Halloran visit. You need somewhere to clean money. Everyone wins.',
  },
  {
    id: 'diner',
    name: 'Truck Stop Diner',
    place: 'truckStop',
    price: 6500,
    income: 380,
    after: 'c1b',
    blurb: 'Cole sold you nothing. The diner he scammed you in, though, is very much for sale.',
  },
  {
    id: 'pizza',
    name: "Luigi's Pizza",
    place: 'pizza',
    price: 9000,
    income: 520,
    after: 's_pizza',
    blurb: 'Luigi wants to retire somewhere without phones. The ovens and the delivery scooters come with it.',
  },
  {
    id: 'cold',
    name: 'Bayside Cold Storage',
    place: 'coldStorage',
    price: 15000,
    income: 860,
    after: 'c2a',
    blurb: "Nina's old warehouse. Refrigerated, discreet, and nobody asks what is in the crates.",
  },
  {
    id: 'marina',
    name: 'Marina Berths 9–14',
    place: 'marina',
    price: 22000,
    income: 1200,
    after: 'c2c',
    blurb: 'Six berths, a fuel dock and a harbourmaster who can be persuaded to look at the sea instead.',
  },
  {
    id: 'club',
    name: "Ortega's Club",
    place: 'club',
    price: 32000,
    income: 1750,
    after: 'c4c',
    blurb: "Ortega won't be needing it. The bar is stocked, the doormen are loyal to whoever signs the cheques.",
  },
  {
    id: 'hangar',
    name: 'Cutter Field Hangar 3',
    place: 'hangar',
    price: 48000,
    income: 2500,
    after: 'c5b',
    blurb: 'Charter flights, crop dusters and the odd cargo nobody declares. Nico would have loved it.',
  },
];

export const businessById = (id: string): BusinessDef | undefined => BUSINESSES.find((b) => b.id === id);

/** In-game day index (a day starts at 06:00, when the takings are counted). */
export const payDay = (clock: number): number => Math.floor((clock - 360) / 1440);

/**
 * Pays what owned businesses made since the last payout. `owned` maps an id
 * to the last day it paid; at most three missed days are paid at once.
 * Returns the total and updates `owned` in place.
 */
export function collectIncome(owned: Record<string, number>, clock: number): number {
  const today = payDay(clock);
  let total = 0;
  for (const [id, last] of Object.entries(owned)) {
    const b = businessById(id);
    if (!b) continue;
    const days = Math.min(3, Math.max(0, today - last));
    if (days > 0) {
      total += days * b.income;
      owned[id] = today;
    }
  }
  return total;
}

/** Income per day of everything owned. */
export const dailyIncome = (owned: Record<string, number>): number => Object.keys(owned).reduce((n, id) => n + (businessById(id)?.income ?? 0), 0);

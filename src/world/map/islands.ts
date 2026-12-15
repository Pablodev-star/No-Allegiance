import type { P2 } from './geom';
import type { CoastKind, CoastPoint, Way } from './layout';

/**
 * The archipelago around Solmera Bay: everything beyond the main island.
 * Pure data, generated after the main island so that the city's own layout
 * (and the save files that point into it) never moves.
 *
 * Only Westreach, home of Solmera International, is joined to the city by
 * road. Every other island is reached by air (or by seaplane and helicopter
 * for the small ones).
 */

export type IslandId = 'westreach' | 'aurelia' | 'cinder' | 'mosswood' | 'fortbell' | 'coquina' | 'gilded' | 'pelican';

export interface IslandDef {
  id: IslandId;
  name: string;
  tagline: string;
  color: string;
  label: P2;
  coast: CoastPoint[];
  /** Coarse bounds (for map tiles, wilds and district lookup). */
  box: { x0: number; z0: number; x1: number; z1: number };
}

/** An organic outline: an ellipse with a few lumps, all one kind except where `kinds` says. */
function blob(cx: number, cz: number, rx: number, rz: number, n: number, lumps: number[], kinds: (a: number) => [CoastKind, number?]): CoastPoint[] {
  const out: CoastPoint[] = [];
  for (let i = 0; i < n; i++) {
    // Clockwise on the map (+z is south): angle runs the other way round.
    const a = -Math.PI + (i / n) * Math.PI * 2;
    const k = 1 + (lumps[i % lumps.length] ?? 0);
    const [kind, depth] = kinds(a);
    out.push([Math.round(cx + Math.cos(a) * rx * k), Math.round(cz + Math.sin(a) * rz * k), kind, depth]);
  }
  return out;
}

const box = (pts: CoastPoint[]) => ({
  x0: Math.min(...pts.map((p) => p[0])) - 40,
  z0: Math.min(...pts.map((p) => p[1])) - 40,
  x1: Math.max(...pts.map((p) => p[0])) + 40,
  z1: Math.max(...pts.map((p) => p[1])) + 40,
});

const def = (d: Omit<IslandDef, 'box'>): IslandDef => ({ ...d, box: box(d.coast) });

// ------------------------------------------------------------------ islands

/** Solmera International's island, west of Verde Valley (a bridge away). */
const WESTREACH: CoastPoint[] = [
  [-2060, -780, 'rock'],
  [-1700, -800, 'bank'],
  [-1300, -800, 'bank'],
  [-1000, -770, 'rock'],
  [-950, -620, 'quay'],
  [-950, -420, 'quay'],
  [-960, -220, 'rock'],
  [-1010, -150, 'beach', 22],
  [-1300, -130, 'beach', 26],
  [-1600, -140, 'bank'],
  [-1900, -160, 'rock'],
  [-2080, -260, 'rock'],
  [-2110, -520, 'bank'],
];

/** Port Aurelia: the big island east of the bay, with a town and Aurelia Regional. */
const AURELIA: CoastPoint[] = [
  [1400, -120, 'rock'],
  [1650, -190, 'quay'],
  [1800, -200, 'quay'],
  [1960, -210, 'rock'],
  [2250, -150, 'rock'],
  [2420, 0, 'beach', 30],
  [2470, 250, 'beach', 40],
  [2450, 480, 'rock'],
  [2380, 650, 'bank'],
  [2100, 700, 'bank'],
  [1800, 705, 'bank'],
  [1500, 680, 'bank'],
  [1390, 560, 'rock'],
  [1360, 300, 'beach', 26],
  [1370, 80, 'rock'],
];

/** Cinder Isle, the rally island north of Cutter Field (and its grass strip). */
const CINDER: CoastPoint[] = [
  [220, -1780, 'rock'],
  [600, -1790, 'rock'],
  [1000, -1770, 'bank'],
  [1040, -1500, 'rock'],
  [1010, -1220, 'bank'],
  [700, -1200, 'beach', 18],
  [400, -1205, 'beach', 18],
  [215, -1230, 'rock'],
  [200, -1500, 'bank'],
];

export const ISLANDS: IslandDef[] = [
  def({ id: 'westreach', name: 'Westreach', tagline: 'Departures, arrivals and long goodbyes', color: '#7ec8ff', label: { x: -1500, z: -260 }, coast: WESTREACH }),
  def({ id: 'aurelia', name: 'Port Aurelia', tagline: 'The other side of the water', color: '#ffcf7a', label: { x: 1900, z: 220 }, coast: AURELIA }),
  def({ id: 'cinder', name: 'Cinder Isle', tagline: 'Gravel, grit and Gravel Point', color: '#ff8a3c', label: { x: 640, z: -1480 }, coast: CINDER }),
  def({
    id: 'mosswood',
    name: 'Mosswood Isle',
    tagline: 'Old trees and older secrets',
    color: '#5fbf6a',
    label: { x: -1250, z: 1300 },
    coast: blob(-1250, 1300, 400, 290, 22, [0.04, -0.03, 0.08, 0.02, -0.06, 0.05, 0.1, -0.02, 0.03, -0.05, 0.06], (a) => (a > 1.2 && a < 2.2 ? ['beach', 24] : a < -2.4 ? ['bank'] : ['rock'])),
  }),
  def({
    id: 'fortbell',
    name: 'Fort Bell Cay',
    tagline: 'The guns face nothing now',
    color: '#c9b48a',
    label: { x: -160, z: 1360 },
    coast: blob(-160, 1360, 170, 115, 14, [0.05, -0.04, 0.06, 0, -0.05], (a) => (a > 0.6 && a < 1.9 ? ['beach', 18] : ['rock'])),
  }),
  def({
    id: 'coquina',
    name: 'Coquina Cay',
    tagline: 'Rum, reef and a seaplane dock',
    color: '#2ee6c9',
    label: { x: 1150, z: 1250 },
    coast: blob(1150, 1250, 200, 130, 16, [0.03, 0.06, -0.03, 0.04], (a) => (a > -2.6 && a < -0.4 ? ['bank'] : ['beach', 22])),
  }),
  def({
    id: 'gilded',
    name: 'Gilded Cay',
    tagline: 'Private. Very private.',
    color: '#ffd24a',
    label: { x: -1500, z: -1440 },
    coast: blob(-1500, -1440, 160, 135, 14, [0.04, -0.02, 0.05, 0.01], (a) => (a > 0.4 && a < 1.6 ? ['beach', 18] : a > -1 && a < 0 ? ['quay'] : ['rock'])),
  }),
  def({
    id: 'pelican',
    name: 'Pelican Rock',
    tagline: 'A light for ships that stopped coming',
    color: '#ff6f9a',
    label: { x: 1520, z: -900 },
    coast: blob(1520, -900, 75, 60, 10, [0.06, -0.05, 0.04], () => ['rock']),
  }),
];

export const ISLAND_BY_ID = Object.fromEntries(ISLANDS.map((i) => [i.id, i])) as Record<IslandId, IslandDef>;

// -------------------------------------------------------------------- roads

/** Junctions on the islands (WR0 is the end of Valley Road on the main island). */
export const ISLAND_NODES: Record<string, [number, number]> = {
  WR0: [-790, -330],
  WR1: [-1090, -300],
  // Port Aurelia
  PA1: [1560, -60],
  PA2: [1840, -60],
  PA3: [2140, -60],
  PB1: [1560, 110],
  PB2: [1840, 110],
  PB3: [2140, 110],
  PB4: [2360, 120],
  PC1: [1560, 270],
  PC2: [1840, 270],
  PC3: [2140, 270],
};

export const ISLAND_WAYS: Way[] = [
  // Westreach: the causeway bridge and the terminal loop.
  { name: 'Westreach Causeway', type: 'avenue', pts: ['WR0', [-860, -326], [-960, -318], 'WR1'] },
  { name: 'Terminal Drive', type: 'avenue', sidewalks: true, pts: ['WR1', [-1200, -300], [-1300, -312], [-1450, -312], [-1560, -305], [-1590, -255], [-1450, -232], [-1250, -232], [-1140, -250], 'WR1'] },
  // Port Aurelia
  { name: 'Harbour Street', type: 'street', sidewalks: true, pts: ['PA1', 'PA2', 'PA3'] },
  { name: 'Aurelia Avenue', type: 'avenue', sidewalks: true, pts: ['PB1', 'PB2', 'PB3', 'PB4'] },
  { name: 'Hill Road', type: 'street', sidewalks: true, pts: ['PC1', 'PC2', 'PC3'] },
  { name: 'Mole Street', type: 'street', sidewalks: true, pts: ['PA1', 'PB1', 'PC1'] },
  { name: 'Market Street', type: 'street', sidewalks: true, pts: ['PA2', 'PB2', 'PC2'] },
  { name: 'Vine Street', type: 'street', sidewalks: true, pts: ['PA3', 'PB3', 'PC3'] },
  { name: 'Airport Way', type: 'street', pts: ['PC2', [1830, 330], [1800, 392]] },
  { name: 'Lookout Road', type: 'rural', pts: ['PB4', [2380, 260], [2330, 420]] },
  { name: 'Cliff Road', type: 'rural', pts: ['PC1', [1470, 360], [1480, 520]] },
];

/** Airfields beyond Cutter Field, for planes, charters and the map. */
export interface Airstrip {
  id: string;
  name: string;
  /** Runway centre line ends (land from either end). */
  a: P2;
  b: P2;
  w: number;
  island: IslandId | 'main';
  /** Where arriving passengers are let off. */
  stand: P2 & { yaw: number };
  paved: boolean;
}

export const AIRSTRIPS: Airstrip[] = [
  { id: 'intl', name: 'Solmera International', a: { x: -1940, z: -660 }, b: { x: -1060, z: -660 }, w: 45, island: 'westreach', stand: { x: -1400, z: -470, yaw: Math.PI }, paved: true },
  { id: 'aurelia', name: 'Aurelia Regional', a: { x: 1530, z: 570 }, b: { x: 2300, z: 570 }, w: 34, island: 'aurelia', stand: { x: 1880, z: 470, yaw: Math.PI }, paved: true },
  { id: 'cinder', name: 'Cinder Strip', a: { x: 300, z: -1720 }, b: { x: 300, z: -1300 }, w: 20, island: 'cinder', stand: { x: 340, z: -1310, yaw: -Math.PI / 2 }, paved: false },
  { id: 'mosswood', name: 'Mosswood Field', a: { x: -1460, z: 1200 }, b: { x: -1060, z: 1200 }, w: 18, island: 'mosswood', stand: { x: -1100, z: 1240, yaw: 0 }, paved: false },
];

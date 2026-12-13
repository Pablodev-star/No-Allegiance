import type { P2 } from './geom';

/**
 * Hand-authored skeleton of Solmera Bay: coastlines, districts and the road
 * network. Everything else (lots, houses, shops, props) is grown from this by
 * the generator, so the map can be reshaped by editing a few coordinates.
 *
 * Axes: +x east, +z south. One unit = one metre, so every building is placed
 * at real scale (interiors will be entered later without loading screens).
 */

export const WORLD_SIZE = 1792;
export const HALF = WORLD_SIZE / 2;

// ----------------------------------------------------------------- districts

export type DistrictId = 'valley' | 'northgate' | 'airfield' | 'palmcrest' | 'route9' | 'oldtown' | 'harbor' | 'beach' | 'flats' | 'point' | 'keys';

export interface District {
  id: DistrictId;
  name: string;
  tagline: string;
  color: string;
  label: { x: number; z: number };
  poly: P2[];
}

const P = (pts: [number, number][]): P2[] => pts.map(([x, z]) => ({ x, z }));

/** Ordered: the first polygon that contains a point wins. */
export const DISTRICT_LIST: District[] = [
  { id: 'keys', name: 'Marrow Keys', tagline: 'Islands for the untouchable', color: '#2ee6c9', label: { x: 760, z: 625 }, poly: P([[620, 470], [900, 470], [900, 800], [620, 800]]) },
  { id: 'point', name: 'Lighthouse Point', tagline: 'The last light before the dark', color: '#ff8a5c', label: { x: 690, z: 260 }, poly: P([[560, 150], [700, 110], [840, 200], [840, 420], [640, 430], [580, 330]]) },
  { id: 'harbor', name: 'Old Harbor', tagline: 'Salt, rust and secrets', color: '#ffb347', label: { x: 478, z: -90 }, poly: P([[440, -250], [700, -270], [720, 110], [560, 150], [440, 160]]) },
  { id: 'beach', name: 'Sunset Strip', tagline: 'Never sleeps, never pays', color: '#ff3e6c', label: { x: 230, z: 440 }, poly: P([[-200, 320], [-110, 250], [440, 230], [580, 330], [640, 430], [620, 600], [-240, 600]]) },
  { id: 'northgate', name: 'Northgate', tagline: 'Fenced off for the future', color: '#9aa3ad', label: { x: -560, z: -650 }, poly: P([[-900, -900], [-300, -900], [-300, -500], [-900, -500]]) },
  { id: 'airfield', name: 'Cutter Field', tagline: 'Small planes, big favours', color: '#5ab8ff', label: { x: 160, z: -640 }, poly: P([[-300, -900], [900, -900], [900, -500], [-300, -500]]) },
  { id: 'valley', name: 'Verde Valley', tagline: 'Corn, cattle and quiet money', color: '#9bd45a', label: { x: -590, z: -300 }, poly: P([[-900, -500], [-345, -500], [-330, -100], [-380, -60], [-900, -60]]) },
  { id: 'route9', name: 'Route 9', tagline: 'Gas, grease and getaway cars', color: '#ffd24a', label: { x: -215, z: -200 }, poly: P([[-345, -500], [-100, -500], [-95, -170], [-110, 250], [-200, 320], [-345, 300], [-380, -60], [-330, -100]]) },
  { id: 'palmcrest', name: 'Palmcrest', tagline: 'Lawns, pools and open wounds', color: '#6ce07a', label: { x: 140, z: -330 }, poly: P([[-100, -500], [900, -500], [900, -270], [440, -250], [380, -165], [-95, -170]]) },
  { id: 'oldtown', name: 'Old Town', tagline: 'Where the bay began', color: '#b18cff', label: { x: 150, z: 30 }, poly: P([[-95, -170], [380, -165], [440, -250], [440, 160], [440, 230], [-110, 250]]) },
  { id: 'flats', name: 'The Flats', tagline: 'Trailers, shrimp and hustle', color: '#c9a27a', label: { x: -560, z: 200 }, poly: P([[-900, -60], [-380, -60], [-345, 300], [-200, 320], [-240, 600], [-900, 600]]) },
];

export const DISTRICTS = Object.fromEntries(DISTRICT_LIST.map((d) => [d.id, d])) as Record<DistrictId, District>;

// ------------------------------------------------------------------- coasts

export type CoastKind = 'rock' | 'beach' | 'quay' | 'bank';
/** [x, z, kind, beach depth inland in metres] — the kind applies to the edge that starts at this vertex. */
export type CoastPoint = [number, number, CoastKind, number?];

/** Main island, clockwise on the map (north edge west→east first). */
export const MAIN_COAST: CoastPoint[] = [
  [-780, -700, 'bank'],
  [-700, -772, 'rock'],
  [-500, -790, 'bank'],
  [-300, -786, 'bank'],
  [-160, -800, 'rock'],
  [150, -796, 'rock'],
  [400, -790, 'bank'],
  [560, -762, 'rock'],
  [640, -684, 'rock'],
  [664, -540, 'beach', 22],
  [656, -420, 'rock'],
  [640, -300, 'rock'],
  [610, -222, 'quay'],
  [560, -204, 'quay'],
  [508, -200, 'quay'],
  [500, -180, 'quay'],
  [500, -60, 'quay'],
  [502, 34, 'quay'],
  [522, 58, 'rock'],
  [600, 62, 'rock'],
  [656, 96, 'rock'],
  [690, 180, 'rock'],
  [744, 266, 'rock'],
  [770, 322, 'rock'],
  [736, 372, 'rock'],
  [660, 392, 'beach', 26],
  [584, 436, 'beach', 48],
  [420, 488, 'beach', 64],
  [220, 504, 'beach', 70],
  [20, 500, 'beach', 66],
  [-140, 486, 'beach', 52],
  [-262, 470, 'bank'],
  [-312, 452, 'quay'],
  [-360, 420, 'quay'],
  [-432, 418, 'quay'],
  [-476, 446, 'beach', 24],
  [-540, 500, 'beach', 34],
  [-650, 518, 'beach', 30],
  [-744, 478, 'rock'],
  [-800, 380, 'rock'],
  [-812, 196, 'bank'],
  [-800, 0, 'rock'],
  [-816, -200, 'bank'],
  [-800, -400, 'rock'],
  [-806, -600, 'bank'],
];

export const KEYS_COAST: CoastPoint[] = [
  [650, 552, 'beach', 22],
  [712, 516, 'beach', 26],
  [806, 528, 'rock'],
  [862, 596, 'rock'],
  [852, 690, 'beach', 30],
  [762, 734, 'beach', 32],
  [676, 706, 'quay'],
  [636, 646, 'quay'],
  [632, 600, 'beach', 18],
];

// -------------------------------------------------------------------- roads

export type RoadType = 'highway' | 'avenue' | 'street' | 'rural' | 'dirt';

export interface RoadSpec {
  half: number; // half the carriageway width
  sidewalk: number; // width of each sidewalk when the way has them
  speed: number;
}

export const ROAD_SPECS: Record<RoadType, RoadSpec> = {
  highway: { half: 11, sidewalk: 0, speed: 1 },
  avenue: { half: 6.5, sidewalk: 3.5, speed: 0.8 },
  street: { half: 4.5, sidewalk: 2.5, speed: 0.6 },
  rural: { half: 3.6, sidewalk: 0, speed: 0.7 },
  dirt: { half: 2.4, sidewalk: 0, speed: 0.4 },
};

/** Junction nodes shared between ways. */
export const NODES: Record<string, [number, number]> = {
  // Route 9
  H0: [-230, -1120],
  H2: [-228, -560],
  H3: [-240, -300],
  H4: [-246, -60],
  H5: [-226, 150],
  H6: [-160, 300],
  // Ocean Drive
  O1: [-20, 384],
  O2: [120, 398],
  O3: [262, 406],
  O5: [540, 372],
  W2: [-470, 372],
  W3: [-622, 396],
  // Main Street & Old Town
  M1: [-80, -50],
  M2: [40, -40],
  M3: [150, -30],
  M4: [272, -20],
  M6: [452, -60],
  S0: [-100, 110],
  S1: [40, 100],
  A3: [132, 120],
  S2: [272, 92],
  HR2: [452, 96],
  // Palm Avenue & Palmcrest
  A0: [162, -540],
  A1: [172, -400],
  A2: [160, -200],
  C1: [60, -232],
  C2: [-22, -300],
  C3: [0, -400],
  E2: [388, -392],
  E4: [292, -232],
  // Airport & harbor
  R2: [332, -540],
  R4: [520, -310],
  HR1: [452, -232],
  L0: [622, 200],
  // Valley & Flats
  V1: [-420, -290],
  V2: [-560, -242],
  V5: [-440, -420],
  FL1: [-400, -40],
  FL2: [-560, 40],
  FL6: [-424, 70],
  FL5: [-452, 200],
  // Keys
  B2: [700, 548],
};

export interface Way {
  name: string;
  type: RoadType;
  sidewalks?: boolean;
  /** Node ids (junctions) or raw control points. */
  pts: (string | [number, number])[];
  /** Way ends in a cul-de-sac bulb. */
  culDeSac?: boolean;
}

export const WAYS: Way[] = [
  // Divided highway from the mainland bridge in the north down to the Sunset roundabout.
  { name: 'Route 9', type: 'highway', pts: ['H0', [-230, -800], 'H2', [-222, -430], 'H3', [-256, -180], 'H4', [-250, 50], 'H5', [-200, 240], 'H6'] },
  { name: 'Ocean Drive', type: 'avenue', sidewalks: true, pts: ['H6', 'O1', 'O2', 'O3', [420, 400], 'O5'] },
  { name: 'Ocean Drive', type: 'street', pts: ['H6', [-330, 356], 'W2', 'W3', [-700, 330], [-770, 250]] },
  { name: 'Causeway', type: 'avenue', sidewalks: true, pts: ['O5', [604, 404], [652, 470], 'B2'] },
  { name: 'Main Street', type: 'avenue', sidewalks: true, pts: ['H4', 'M1', 'M2', 'M3', 'M4', [380, -30], 'M6'] },
  { name: 'Palm Avenue', type: 'avenue', sidewalks: true, pts: ['A0', 'A1', 'A2', 'M3', 'A3', 'O2'] },
  { name: 'Second Street', type: 'street', sidewalks: true, pts: ['H5', 'S0', 'S1', 'A3', 'S2', 'HR2'] },
  { name: 'Oak Street', type: 'street', sidewalks: true, pts: ['M2', 'S1', [20, 240], 'O1'] },
  { name: 'Bay Street', type: 'street', sidewalks: true, pts: ['M4', 'S2', [300, 250], 'O3'] },
  { name: 'Church Street', type: 'street', sidewalks: true, pts: ['M1', 'S0'] },
  { name: 'Harbor Road', type: 'street', sidewalks: true, pts: ['R4', 'HR1', 'M6', 'HR2', [520, 140], 'L0'] },
  { name: 'Point Road', type: 'street', pts: ['O5', [600, 300], 'L0', [700, 290], [736, 318]] },
  { name: 'Airport Road', type: 'street', pts: ['H2', [-50, -546], 'A0', 'R2', [470, -470], 'R4'] },
  { name: 'Crescent Drive', type: 'street', sidewalks: true, pts: ['A2', 'C1', 'C2', 'C3', [90, -452], 'A1'] },
  { name: 'Sunrise Lane', type: 'street', sidewalks: true, pts: ['A1', [280, -432], 'E2', [402, -290], 'E4', 'A2'] },
  { name: 'Palmcrest Road', type: 'street', pts: ['H3', [-120, -296], 'C2'] },
  { name: 'Heron Court', type: 'street', sidewalks: true, culDeSac: true, pts: ['C3', [-70, -428], [-96, -470]] },
  { name: 'Egret Court', type: 'street', sidewalks: true, culDeSac: true, pts: ['E2', [404, -470]] },
  { name: 'Ibis Court', type: 'street', sidewalks: true, culDeSac: true, pts: ['C1', [80, -300], [96, -350]] },
  { name: 'Valley Road', type: 'rural', pts: ['H3', 'V1', 'V2', [-720, -262], [-790, -330]] },
  { name: 'Mill Road', type: 'rural', pts: ['V1', 'V5', [-470, -478]] },
  { name: 'Orchard Lane', type: 'rural', pts: ['V2', [-580, -120], 'FL2'] },
  { name: 'Barn Track', type: 'dirt', pts: ['V5', [-560, -430], [-640, -440]] },
  { name: 'Silo Track', type: 'dirt', pts: [[-720, -262], [-706, -360], [-700, -420]] },
  { name: 'Flats Road', type: 'street', pts: ['H4', 'FL1', 'FL2', [-640, 180], [-660, 300], 'W3'] },
  { name: 'Cove Road', type: 'street', pts: ['FL1', 'FL6', 'FL5', 'W2'] },
  { name: 'Gate Road', type: 'street', pts: ['H2', [-330, -566]] },
  { name: 'Sandpiper Loop', type: 'street', pts: ['FL5', [-520, 140], [-592, 172], [-594, 266], [-512, 292], 'FL5'] },
  { name: 'Keys Loop', type: 'street', sidewalks: true, pts: ['B2', [770, 566], [826, 624], [790, 690], [706, 684], [662, 624], 'B2'] },
];

/** Closed routes (node ids / points) that ambient traffic drives around, right-hand traffic. */
export const TRAFFIC_ROUTES: string[][] = [
  ['H2', 'H3', 'H4', 'H5', 'H6', 'O1', 'O2', 'A3', 'M3', 'A2', 'A1', 'A0', 'H2'],
  ['M1', 'M2', 'M3', 'M4', 'M6', 'HR2', 'S2', 'A3', 'S1', 'S0', 'M1'],
  ['O2', 'O3', 'S2', 'A3', 'O2'],
  ['H4', 'FL1', 'FL6', 'FL5', 'W2', 'H6', 'H5', 'H4'],
  ['A2', 'C1', 'C2', 'C3', 'A1', 'A2'],
  ['A0', 'R2', 'R4', 'HR1', 'M6', 'M4', 'M3', 'A2', 'A1', 'A0'],
  ['H3', 'V1', 'V2', 'FL2', 'FL1', 'H4', 'H3'],
  ['O5', 'L0', 'HR2', 'S2', 'O3', 'O5'],
  ['H0', 'H2', 'H3', 'H4', 'H5', 'H6', 'H5', 'H4', 'H3', 'H2', 'H0'],
];

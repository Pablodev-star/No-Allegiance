/**
 * Every drivable vehicle in Solmera Bay. Pure data: the renderer turns the
 * body description into a mesh and the physics reads the performance block.
 *
 * Local frame: +z is the front, +x the driver's (left) side, y up, origin on
 * the ground under the middle of the body. Sizes are real metres.
 */

export type VehicleClass =
  | 'compact'
  | 'hatch'
  | 'sedan'
  | 'wagon'
  | 'coupe'
  | 'muscle'
  | 'luxury'
  | 'sports'
  | 'suv'
  | 'pickup'
  | 'minivan'
  | 'van'
  | 'boxtruck'
  | 'semi'
  | 'trailer'
  | 'limo'
  | 'icecream'
  | 'ambulance'
  | 'police'
  | 'taxi'
  | 'bus'
  | 'super'
  | 'moto';

export type BodyStyle = 'sedan' | 'hatch' | 'wagon' | 'coupe' | 'pickup' | 'van' | 'cab' | 'box' | 'super' | 'bike';

/** Shape of the shell. Heights are measured from the ground. */
export interface BodyShape {
  style: BodyStyle;
  /** Bottom of the body (sills), before wheel arches are cut. */
  rideY: number;
  beltY: number;
  roofY: number;
  /** Height of the bonnet where it meets the windscreen, and at the nose. */
  hoodY: number;
  noseY: number;
  /** Height of the boot lid / rear deck, and at the tail. */
  deckY: number;
  tailY: number;
  /** Windscreen base, roof front, roof rear, rear-glass base (z). */
  zA: number;
  zR1: number;
  zR2: number;
  zC: number;
  /** Roof half-width as a fraction of the body half-width (tumblehome). */
  roofW: number;
  /** Plan-view narrowing at the nose / tail (fraction of half-width). */
  noseW: number;
  tailW: number;
  /** Extra pillars along the side glass (z), e.g. B and C pillars. */
  pillars: number[];
  /** Pick-up bed / open area from rear end up to this z. */
  bedTo?: number;
  /** Round the front / rear end over this many metres. */
  noseRound?: number;
  tailRound?: number;
}

export interface DoorSpec {
  side: 1 | -1;
  /** Front edge (hinge side) and rear edge along z; z0 > z1. */
  z0: number;
  z1: number;
  kind: 'hinge' | 'slide';
}

export interface LidSpec {
  z0: number;
  z1: number;
  /** Which edge the lid pivots on. */
  hinge: 'front' | 'rear';
}

export type LightKind = 'head' | 'tail' | 'brake' | 'indL' | 'indR' | 'reverse' | 'sirenR' | 'sirenB' | 'beacon' | 'cab';

export interface LampSpec {
  kind: LightKind;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  /** Faces forward (+1) or back (-1); `up` tilts it towards the sky (0..1). */
  face: 1 | -1 | 0;
  up?: number;
  mirror?: boolean;
}

export interface Perf {
  mass: number; // kg
  power: number; // kW at the wheels
  top: number; // top speed m/s
  grip: number; // tyre friction coefficient
  brake: number; // deceleration m/s² at full brake
  steer: number; // max front wheel angle (rad)
  drive: 'fwd' | 'rwd' | 'awd';
  /** Suspension natural frequency (Hz) and damping ratio. */
  spring: number;
  damping: number;
  /** Centre of gravity height (m) used for weight transfer. */
  cg: number;
}

export interface VehicleSpec {
  id: string;
  make: string;
  model: string;
  cls: VehicleClass;
  /** Relative chance of showing up on the street (0 = never spawns by itself). */
  rarity: number;
  /** Paint choices; `secondary[i]` pairs with `palette[i]` when present. */
  palette: number[];
  secondary?: number[];
  length: number;
  width: number;
  wheelR: number;
  wheelW: number;
  /** Axle positions along z, front first. A semi has three. */
  axles: number[];
  /** Twin rear wheels on these axle indices. */
  dually?: number[];
  track: number;
  body: BodyShape;
  doors: DoorSpec[];
  hood?: LidSpec;
  trunk?: LidSpec;
  engine: 'front' | 'mid' | 'rear' | 'none';
  rim: 'steel' | 'cap' | 'five' | 'mesh' | 'turbine' | 'center';
  rimColor: number;
  lamps: LampSpec[];
  perf: Perf;
  fuel: { cap: number; use: number };
  /** Siren light bar and siren sound. */
  siren?: 'police' | 'ambulance';
  /** Rear hitch point (z) for a trailer, and the king-pin for a trailer. */
  hitch?: number;
  kingpin?: number;
  seats: number;
  /** Named decorations the model builder knows how to draw. */
  extras: string[];
  /** Workshop upgrades applied to this car (set by `applyTune`). */
  tune?: import('@/data/tuning').Tune;
  /** Decal text painted on the sides / bonnet. */
  decal?: { text: string; fg: number; bg: number; where: 'side' | 'hood' | 'box' };
}

// ------------------------------------------------------------------ palettes

const EVERYDAY = [0xf2f0ea, 0xb8bcc2, 0x8a8f96, 0x2a2d33, 0x7a1f26, 0x1e3a6b, 0x2f5a3c, 0xc9b38c, 0x6b4a32, 0xa8823a, 0xc8322f, 0x6fa3c8, 0x2a7a7a, 0xe8dcc0];
const BRIGHT = [0xd92b2b, 0xf2c14a, 0x2f6fb5, 0xf2f0ea, 0x1f1f24, 0xff7a3d, 0x3f9b62];
const DARK = [0x1f1f24, 0x2a2d33, 0x3a2a2a, 0x1e2a44, 0xf2f0ea, 0x8a8f96];
const WORK = [0xf2f0ea, 0xe8dcc0, 0x8a8f96, 0x2f5a3c, 0x7a1f26, 0x1e3a6b, 0xc9b38c];

// ------------------------------------------------------------- shared bits

const steel = 0xc8ccd2;
const darkRim = 0x2a2d33;

function lampsFor(o: {
  hx: number;
  hy: number;
  hz: number;
  tz: number;
  ty: number;
  tx: number;
  hw?: number;
  hh?: number;
  tw?: number;
  th?: number;
  up?: number;
  tup?: number;
  ix?: number;
}): LampSpec[] {
  const hw = o.hw ?? 0.34;
  const hh = o.hh ?? 0.16;
  const tw = o.tw ?? 0.32;
  const th = o.th ?? 0.16;
  return [
    { kind: 'head', x: o.hx, y: o.hy, z: o.hz, w: hw, h: hh, face: 1, up: o.up, mirror: true },
    { kind: 'indL', x: o.ix ?? o.hx + hw / 2 + 0.06, y: o.hy, z: o.hz - 0.02, w: 0.1, h: hh, face: 1, up: o.up },
    { kind: 'indR', x: -(o.ix ?? o.hx + hw / 2 + 0.06), y: o.hy, z: o.hz - 0.02, w: 0.1, h: hh, face: 1, up: o.up },
    { kind: 'tail', x: o.tx, y: o.ty, z: o.tz, w: tw, h: th * 0.5, face: -1, up: o.tup, mirror: true },
    { kind: 'brake', x: o.tx, y: o.ty - th * 0.5, z: o.tz, w: tw, h: th * 0.5, face: -1, up: o.tup, mirror: true },
    { kind: 'indL', x: o.tx + tw / 2 + 0.06, y: o.ty - th * 0.25, z: o.tz, w: 0.1, h: th, face: -1, up: o.tup },
    { kind: 'indR', x: -(o.tx + tw / 2 + 0.06), y: o.ty - th * 0.25, z: o.tz, w: 0.1, h: th, face: -1, up: o.tup },
    { kind: 'reverse', x: o.tx - tw / 2 - 0.1, y: o.ty - th * 0.25, z: o.tz, w: 0.12, h: th * 0.6, face: -1, up: o.tup, mirror: true },
  ];
}

function doors4(f0: number, f1: number, r1: number): DoorSpec[] {
  return [
    { side: 1, z0: f0, z1: f1, kind: 'hinge' },
    { side: -1, z0: f0, z1: f1, kind: 'hinge' },
    { side: 1, z0: f1, z1: r1, kind: 'hinge' },
    { side: -1, z0: f1, z1: r1, kind: 'hinge' },
  ];
}

function doors2(z0: number, z1: number): DoorSpec[] {
  return [
    { side: 1, z0, z1, kind: 'hinge' },
    { side: -1, z0, z1, kind: 'hinge' },
  ];
}

function perf(p: Partial<Perf> & Pick<Perf, 'mass' | 'power' | 'top'>): Perf {
  return { grip: 1.05, brake: 8.5, steer: 0.55, drive: 'rwd', spring: 1.35, damping: 0.32, cg: 0.55, ...p };
}

// -------------------------------------------------------------------- models

export const VEHICLES: VehicleSpec[] = [
  {
    id: 'spritz',
    make: 'Kaido',
    model: 'Spritz',
    cls: 'compact',
    rarity: 12,
    palette: EVERYDAY,
    length: 3.9,
    width: 1.66,
    wheelR: 0.29,
    wheelW: 0.18,
    axles: [1.2, -1.2],
    track: 1.42,
    body: { style: 'hatch', rideY: 0.3, beltY: 0.92, roofY: 1.38, hoodY: 0.86, noseY: 0.74, deckY: 0.95, tailY: 0.92, zA: 0.78, zR1: 0.18, zR2: -1.45, zC: -1.92, roofW: 0.84, noseW: 0.9, tailW: 0.94, pillars: [-0.35], noseRound: 0.35, tailRound: 0.15 },
    doors: doors4(0.62, -0.38, -1.25),
    hood: { z0: 0.78, z1: 1.9, hinge: 'rear' },
    trunk: { z0: -1.92, z1: -1.4, hinge: 'front' },
    engine: 'front',
    rim: 'cap',
    rimColor: steel,
    lamps: lampsFor({ hx: 0.55, hy: 0.66, hz: 1.94, tx: 0.62, ty: 0.86, tz: -1.95 }),
    perf: perf({ mass: 880, power: 55, top: 44, drive: 'fwd', grip: 1.0, spring: 1.45 }),
    fuel: { cap: 42, use: 0.8 },
    seats: 4,
    extras: ['bumpers', 'mirrors', 'handles', 'plates', 'grille', 'wipers', 'antenna'],
  },
  {
    id: 'hopper',
    make: 'Brennan',
    model: 'Hopper GT',
    cls: 'hatch',
    rarity: 9,
    palette: [...EVERYDAY, 0xd92b2b, 0x1f1f24],
    length: 4.05,
    width: 1.7,
    wheelR: 0.3,
    wheelW: 0.2,
    axles: [1.25, -1.22],
    track: 1.46,
    body: { style: 'hatch', rideY: 0.28, beltY: 0.9, roofY: 1.4, hoodY: 0.84, noseY: 0.72, deckY: 0.98, tailY: 0.94, zA: 0.82, zR1: 0.2, zR2: -1.48, zC: -1.98, roofW: 0.86, noseW: 0.94, tailW: 0.96, pillars: [-0.4], noseRound: 0.2, tailRound: 0.12 },
    doors: doors2(0.66, -0.62),
    hood: { z0: 0.82, z1: 1.98, hinge: 'rear' },
    trunk: { z0: -2.0, z1: -1.45, hinge: 'front' },
    engine: 'front',
    rim: 'five',
    rimColor: 0xd8dce2,
    lamps: lampsFor({ hx: 0.52, hy: 0.62, hz: 2.0, tx: 0.62, ty: 0.86, tz: -2.02, hw: 0.36, hh: 0.14 }),
    perf: perf({ mass: 960, power: 85, top: 52, drive: 'fwd', grip: 1.08, spring: 1.55, cg: 0.5 }),
    fuel: { cap: 50, use: 0.9 },
    seats: 4,
    extras: ['bumpers', 'mirrors', 'handles', 'plates', 'grille', 'wipers', 'spoilerSmall', 'redStripe'],
  },
  {
    id: 'merit',
    make: 'Ardent',
    model: 'Merit',
    cls: 'sedan',
    rarity: 14,
    palette: EVERYDAY,
    length: 4.6,
    width: 1.72,
    wheelR: 0.31,
    wheelW: 0.2,
    axles: [1.36, -1.3],
    track: 1.48,
    body: { style: 'sedan', rideY: 0.3, beltY: 0.9, roofY: 1.4, hoodY: 0.84, noseY: 0.74, deckY: 0.92, tailY: 0.86, zA: 0.92, zR1: 0.3, zR2: -0.98, zC: -1.4, roofW: 0.84, noseW: 0.95, tailW: 0.96, pillars: [-0.28], noseRound: 0.12, tailRound: 0.1 },
    doors: doors4(0.78, -0.3, -1.12),
    hood: { z0: 0.92, z1: 2.24, hinge: 'rear' },
    trunk: { z0: -2.24, z1: -1.4, hinge: 'front' },
    engine: 'front',
    rim: 'cap',
    rimColor: steel,
    lamps: lampsFor({ hx: 0.56, hy: 0.66, hz: 2.3, tx: 0.58, ty: 0.8, tz: -2.3, hw: 0.4, hh: 0.14, tw: 0.42 }),
    perf: perf({ mass: 1200, power: 75, top: 47, drive: 'fwd' }),
    fuel: { cap: 60, use: 1 },
    seats: 4,
    extras: ['bumpers', 'mirrors', 'handles', 'plates', 'grille', 'wipers', 'antenna'],
  },
  {
    id: 'lumen',
    make: 'Corvel',
    model: 'Lumen',
    cls: 'sedan',
    rarity: 12,
    palette: [...EVERYDAY, 0x3a6b8a, 0x8a3a5a],
    length: 4.85,
    width: 1.8,
    wheelR: 0.32,
    wheelW: 0.21,
    axles: [1.42, -1.36],
    track: 1.54,
    body: { style: 'sedan', rideY: 0.32, beltY: 0.88, roofY: 1.38, hoodY: 0.82, noseY: 0.7, deckY: 0.94, tailY: 0.9, zA: 0.9, zR1: 0.15, zR2: -0.95, zC: -1.55, roofW: 0.82, noseW: 0.88, tailW: 0.92, pillars: [-0.4], noseRound: 0.45, tailRound: 0.3 },
    doors: doors4(0.74, -0.42, -1.22),
    hood: { z0: 0.9, z1: 2.36, hinge: 'rear' },
    trunk: { z0: -2.36, z1: -1.55, hinge: 'front' },
    engine: 'front',
    rim: 'turbine',
    rimColor: 0xb8bcc2,
    lamps: lampsFor({ hx: 0.52, hy: 0.62, hz: 2.38, tx: 0.55, ty: 0.84, tz: -2.4, hw: 0.48, hh: 0.12, tw: 0.5, th: 0.18, up: 0.3 }),
    perf: perf({ mass: 1400, power: 95, top: 50, drive: 'fwd', spring: 1.25 }),
    fuel: { cap: 64, use: 1.1 },
    seats: 4,
    extras: ['bumpers', 'mirrors', 'handles', 'plates', 'grilleSlim', 'wipers'],
  },
  {
    id: 'haul',
    make: 'Nordvik',
    model: 'Haul 240',
    cls: 'wagon',
    rarity: 8,
    palette: [0x7a1f26, 0x1e3a6b, 0x2f5a3c, 0xc9b38c, 0x8a8f96, 0xf2f0ea, 0x2a2d33, 0x5a6b3a],
    length: 4.8,
    width: 1.72,
    wheelR: 0.31,
    wheelW: 0.2,
    axles: [1.38, -1.28],
    track: 1.46,
    body: { style: 'wagon', rideY: 0.32, beltY: 0.92, roofY: 1.46, hoodY: 0.88, noseY: 0.8, deckY: 1.0, tailY: 1.0, zA: 0.95, zR1: 0.4, zR2: -2.15, zC: -2.36, roofW: 0.9, noseW: 0.97, tailW: 0.98, pillars: [-0.3, -1.42], noseRound: 0.05, tailRound: 0.04 },
    doors: doors4(0.8, -0.3, -1.15),
    hood: { z0: 0.95, z1: 2.36, hinge: 'rear' },
    trunk: { z0: -2.4, z1: -1.6, hinge: 'front' },
    engine: 'front',
    rim: 'steel',
    rimColor: 0x9aa0a8,
    lamps: lampsFor({ hx: 0.55, hy: 0.7, hz: 2.4, tx: 0.68, ty: 0.86, tz: -2.4, hw: 0.4, hh: 0.2, tw: 0.2, th: 0.42 }),
    perf: perf({ mass: 1350, power: 72, top: 46, grip: 1.0, spring: 1.25 }),
    fuel: { cap: 60, use: 1.05 },
    seats: 4,
    extras: ['bumpers', 'mirrors', 'handles', 'plates', 'grille', 'wipers', 'roofRails'],
  },
  {
    id: 'ryu',
    make: 'Kaido',
    model: 'Ryu',
    cls: 'coupe',
    rarity: 6,
    palette: BRIGHT,
    length: 4.35,
    width: 1.7,
    wheelR: 0.3,
    wheelW: 0.21,
    axles: [1.3, -1.25],
    track: 1.46,
    body: { style: 'coupe', rideY: 0.26, beltY: 0.84, roofY: 1.3, hoodY: 0.78, noseY: 0.62, deckY: 0.9, tailY: 0.88, zA: 0.78, zR1: 0.05, zR2: -0.95, zC: -1.85, roofW: 0.8, noseW: 0.9, tailW: 0.95, pillars: [], noseRound: 0.3, tailRound: 0.15 },
    doors: doors2(0.6, -0.65),
    hood: { z0: 0.78, z1: 2.15, hinge: 'rear' },
    trunk: { z0: -2.17, z1: -1.5, hinge: 'front' },
    engine: 'front',
    rim: 'five',
    rimColor: 0xd8dce2,
    lamps: lampsFor({ hx: 0.55, hy: 0.58, hz: 2.16, tx: 0.6, ty: 0.8, tz: -2.18, hw: 0.44, hh: 0.1, up: 0.4, tw: 0.5 }),
    perf: perf({ mass: 1150, power: 105, top: 56, grip: 1.1, spring: 1.6, cg: 0.48 }),
    fuel: { cap: 60, use: 1.1 },
    seats: 4,
    extras: ['bumpers', 'mirrors', 'handles', 'plates', 'wipers', 'spoilerSmall', 'popups'],
  },
  {
    id: 'ravager',
    make: 'Halberd',
    model: 'Ravager 5.0',
    cls: 'muscle',
    rarity: 6,
    palette: [0xd92b2b, 0x1f1f24, 0xf2f0ea, 0x1e3a6b, 0xf2c14a, 0x2f5a3c, 0x8a8f96],
    secondary: [0x1f1f24, 0xd92b2b, 0x1f1f24, 0xf2f0ea, 0x1f1f24, 0xf2c14a, 0x1f1f24],
    length: 4.6,
    width: 1.78,
    wheelR: 0.32,
    wheelW: 0.24,
    axles: [1.32, -1.2],
    track: 1.52,
    body: { style: 'coupe', rideY: 0.3, beltY: 0.86, roofY: 1.32, hoodY: 0.82, noseY: 0.7, deckY: 0.92, tailY: 0.9, zA: 0.72, zR1: 0.02, zR2: -0.95, zC: -1.6, roofW: 0.8, noseW: 0.92, tailW: 0.97, pillars: [], noseRound: 0.25, tailRound: 0.06 },
    doors: doors2(0.56, -0.72),
    hood: { z0: 0.72, z1: 2.3, hinge: 'rear' },
    trunk: { z0: -2.3, z1: -1.6, hinge: 'front' },
    engine: 'front',
    rim: 'turbine',
    rimColor: 0xd8dce2,
    lamps: lampsFor({ hx: 0.56, hy: 0.62, hz: 2.3, tx: 0.55, ty: 0.8, tz: -2.32, hw: 0.4, hh: 0.14, tw: 0.56, th: 0.2 }),
    perf: perf({ mass: 1450, power: 165, top: 62, grip: 1.02, spring: 1.25, damping: 0.28, cg: 0.55 }),
    fuel: { cap: 58, use: 1.5 },
    seats: 4,
    extras: ['bumpers', 'mirrors', 'handles', 'plates', 'wipers', 'hoodScoop', 'racingStripes', 'spoiler', 'dualExhaust'],
  },
  {
    id: 'regent',
    make: 'Ostwald',
    model: 'Regent 560',
    cls: 'luxury',
    rarity: 4,
    palette: [...DARK, 0x6b6050, 0x2f3a30],
    length: 5.0,
    width: 1.82,
    wheelR: 0.33,
    wheelW: 0.22,
    axles: [1.5, -1.45],
    track: 1.56,
    body: { style: 'sedan', rideY: 0.32, beltY: 0.9, roofY: 1.44, hoodY: 0.86, noseY: 0.78, deckY: 0.96, tailY: 0.92, zA: 1.0, zR1: 0.35, zR2: -1.02, zC: -1.55, roofW: 0.84, noseW: 0.94, tailW: 0.95, pillars: [-0.3], noseRound: 0.1, tailRound: 0.1 },
    doors: doors4(0.85, -0.32, -1.18),
    hood: { z0: 1.0, z1: 2.44, hinge: 'rear' },
    trunk: { z0: -2.46, z1: -1.55, hinge: 'front' },
    engine: 'front',
    rim: 'mesh',
    rimColor: 0xd8dce2,
    lamps: lampsFor({ hx: 0.55, hy: 0.68, hz: 2.5, tx: 0.58, ty: 0.82, tz: -2.5, hw: 0.4, hh: 0.2, tw: 0.44, th: 0.22 }),
    perf: perf({ mass: 1750, power: 150, top: 60, spring: 1.15, damping: 0.36 }),
    fuel: { cap: 90, use: 1.4 },
    seats: 4,
    extras: ['bumpersChrome', 'mirrors', 'handles', 'plates', 'grilleTall', 'wipers', 'hoodOrnament', 'chromeTrim'],
  },
  {
    id: 'vento',
    make: 'Kessler',
    model: 'Vento 930',
    cls: 'sports',
    rarity: 2.2,
    palette: [0xd92b2b, 0xf2f0ea, 0x1f1f24, 0xf2c14a, 0x8a8f96, 0x2f5a3c, 0x1e3a6b],
    length: 4.29,
    width: 1.78,
    wheelR: 0.31,
    wheelW: 0.26,
    axles: [1.15, -1.12],
    track: 1.48,
    body: { style: 'coupe', rideY: 0.26, beltY: 0.82, roofY: 1.3, hoodY: 0.8, noseY: 0.56, deckY: 0.92, tailY: 0.82, zA: 0.6, zR1: 0.0, zR2: -0.75, zC: -1.95, roofW: 0.78, noseW: 0.82, tailW: 0.94, pillars: [], noseRound: 0.65, tailRound: 0.45 },
    doors: doors2(0.48, -0.65),
    hood: { z0: 0.6, z1: 2.1, hinge: 'rear' },
    trunk: { z0: -2.14, z1: -1.4, hinge: 'front' },
    engine: 'rear',
    rim: 'five',
    rimColor: 0xd8dce2,
    lamps: lampsFor({ hx: 0.58, hy: 0.66, hz: 1.85, tx: 0.5, ty: 0.76, tz: -2.15, hw: 0.24, hh: 0.24, up: 0.6, tw: 0.6, th: 0.12 }),
    perf: perf({ mass: 1300, power: 220, top: 64, grip: 1.15, steer: 0.58, spring: 1.75, damping: 0.34, cg: 0.45 }),
    fuel: { cap: 80, use: 1.7 },
    seats: 2,
    extras: ['bumpers', 'mirrors', 'handles', 'plates', 'wipers', 'whaleTail', 'roundLamps'],
  },
  {
    id: 'outrider',
    make: 'Halberd',
    model: 'Outrider',
    cls: 'suv',
    rarity: 8,
    palette: [0x7a1f26, 0x1e3a6b, 0x2f5a3c, 0xc9b38c, 0x2a2d33, 0xf2f0ea, 0x6b4a32],
    secondary: [0xf2f0ea, 0xf2f0ea, 0xc9b38c, 0x6b4a32, 0x8a8f96, 0x2a2d33, 0xc9b38c],
    length: 4.75,
    width: 1.92,
    wheelR: 0.39,
    wheelW: 0.26,
    axles: [1.38, -1.32],
    track: 1.62,
    body: { style: 'wagon', rideY: 0.52, beltY: 1.22, roofY: 1.86, hoodY: 1.18, noseY: 1.08, deckY: 1.3, tailY: 1.28, zA: 1.0, zR1: 0.65, zR2: -2.2, zC: -2.36, roofW: 0.92, noseW: 0.98, tailW: 0.99, pillars: [-0.3, -1.4], noseRound: 0.02, tailRound: 0.02 },
    doors: doors4(0.86, -0.3, -1.2),
    hood: { z0: 1.0, z1: 2.36, hinge: 'rear' },
    trunk: { z0: -2.4, z1: -1.5, hinge: 'front' },
    engine: 'front',
    rim: 'steel',
    rimColor: 0xd8dce2,
    lamps: lampsFor({ hx: 0.62, hy: 0.98, hz: 2.38, tx: 0.82, ty: 1.12, tz: -2.38, hw: 0.32, hh: 0.24, tw: 0.16, th: 0.44 }),
    perf: perf({ mass: 1950, power: 120, top: 46, grip: 0.98, drive: 'awd', spring: 1.1, damping: 0.3, cg: 0.85, steer: 0.56 }),
    fuel: { cap: 85, use: 1.6 },
    seats: 4,
    extras: ['bumpers', 'mirrors', 'handles', 'plates', 'grille', 'wipers', 'roofRails', 'spareWheel', 'twoTone', 'mudflaps'],
  },
  {
    id: 'workhorse',
    make: 'Halberd',
    model: 'Workhorse 150',
    cls: 'pickup',
    rarity: 9,
    palette: [...WORK, 0xd92b2b],
    secondary: [0xc9b38c, 0x7a1f26, 0xf2f0ea, 0xf2f0ea, 0xf2f0ea, 0xf2f0ea, 0xf2f0ea, 0xf2f0ea],
    length: 5.25,
    width: 1.95,
    wheelR: 0.38,
    wheelW: 0.24,
    axles: [1.72, -1.5],
    track: 1.64,
    body: { style: 'pickup', rideY: 0.5, beltY: 1.2, roofY: 1.86, hoodY: 1.18, noseY: 1.12, deckY: 1.2, tailY: 1.2, zA: 1.05, zR1: 0.68, zR2: -0.3, zC: -0.4, roofW: 0.9, noseW: 0.99, tailW: 1, pillars: [], bedTo: -0.48, noseRound: 0.02, tailRound: 0.0 },
    doors: doors2(0.92, -0.32),
    hood: { z0: 1.05, z1: 2.6, hinge: 'rear' },
    trunk: { z0: -2.62, z1: -2.42, hinge: 'front' },
    engine: 'front',
    rim: 'steel',
    rimColor: 0xd8dce2,
    lamps: lampsFor({ hx: 0.64, hy: 0.98, hz: 2.62, tx: 0.84, ty: 1.0, tz: -2.63, hw: 0.36, hh: 0.24, tw: 0.16, th: 0.4 }),
    perf: perf({ mass: 1850, power: 115, top: 46, grip: 0.98, spring: 1.15, damping: 0.27, cg: 0.8 }),
    fuel: { cap: 95, use: 1.6 },
    seats: 3,
    extras: ['bumpersChrome', 'mirrorsBig', 'handles', 'plates', 'grilleTall', 'wipers', 'twoTone', 'bedCargo', 'mudflaps'],
  },
  {
    id: 'nestor',
    make: 'Corvel',
    model: 'Nestor',
    cls: 'minivan',
    rarity: 7,
    palette: [0x7a1f26, 0x1e3a6b, 0xc9b38c, 0xf2f0ea, 0x8a8f96, 0x2f5a3c, 0x5a3a6b],
    length: 4.5,
    width: 1.84,
    wheelR: 0.32,
    wheelW: 0.21,
    axles: [1.35, -1.38],
    track: 1.56,
    body: { style: 'van', rideY: 0.34, beltY: 1.0, roofY: 1.66, hoodY: 0.96, noseY: 0.82, deckY: 1.08, tailY: 1.06, zA: 1.12, zR1: 0.4, zR2: -2.05, zC: -2.24, roofW: 0.9, noseW: 0.92, tailW: 0.98, pillars: [-0.25, -1.35], noseRound: 0.25, tailRound: 0.05 },
    doors: [
      { side: 1, z0: 1.0, z1: 0.0, kind: 'hinge' },
      { side: -1, z0: 1.0, z1: 0.0, kind: 'hinge' },
      { side: -1, z0: -0.1, z1: -1.25, kind: 'slide' },
    ],
    hood: { z0: 1.12, z1: 2.24, hinge: 'rear' },
    trunk: { z0: -2.28, z1: -1.6, hinge: 'front' },
    engine: 'front',
    rim: 'cap',
    rimColor: steel,
    lamps: lampsFor({ hx: 0.58, hy: 0.72, hz: 2.24, tx: 0.78, ty: 0.98, tz: -2.26, hw: 0.4, hh: 0.16, tw: 0.16, th: 0.4 }),
    perf: perf({ mass: 1600, power: 85, top: 45, drive: 'fwd', grip: 0.98, spring: 1.2, cg: 0.72 }),
    fuel: { cap: 75, use: 1.25 },
    seats: 6,
    extras: ['bumpers', 'mirrors', 'handles', 'plates', 'grilleSlim', 'wipers', 'woodPanel'],
  },
  {
    id: 'carrier',
    make: 'Halberd',
    model: 'Carrier',
    cls: 'van',
    rarity: 4,
    palette: [0xf2f0ea, 0xf2f0ea, 0xf2f0ea, 0xb8bcc2, 0x1e3a6b, 0xd92b2b, 0x2f5a3c],
    length: 5.4,
    width: 1.98,
    wheelR: 0.34,
    wheelW: 0.22,
    axles: [1.85, -1.55],
    track: 1.7,
    body: { style: 'van', rideY: 0.42, beltY: 1.24, roofY: 2.34, hoodY: 1.14, noseY: 1.0, deckY: 2.3, tailY: 2.3, zA: 1.85, zR1: 1.25, zR2: -2.66, zC: -2.7, roofW: 0.95, noseW: 0.96, tailW: 0.99, pillars: [0.5], noseRound: 0.25, tailRound: 0.02 },
    doors: [
      { side: 1, z0: 1.78, z1: 0.82, kind: 'hinge' },
      { side: -1, z0: 1.78, z1: 0.82, kind: 'hinge' },
      { side: -1, z0: 0.62, z1: -0.75, kind: 'slide' },
    ],
    hood: { z0: 1.85, z1: 2.7, hinge: 'rear' },
    trunk: { z0: -2.7, z1: -2.2, hinge: 'front' },
    engine: 'front',
    rim: 'steel',
    rimColor: 0x8a8f96,
    lamps: lampsFor({ hx: 0.68, hy: 0.92, hz: 2.7, tx: 0.88, ty: 1.0, tz: -2.72, hw: 0.36, hh: 0.2, tw: 0.16, th: 0.5 }),
    perf: perf({ mass: 2150, power: 95, top: 41, grip: 0.95, spring: 1.1, damping: 0.3, cg: 0.95, steer: 0.56 }),
    fuel: { cap: 80, use: 1.5 },
    seats: 3,
    extras: ['bumpers', 'mirrorsBig', 'handles', 'plates', 'grilleSlim', 'wipers', 'vanBlind', 'roofRack'],
  },
  {
    id: 'mover',
    make: 'Brute',
    model: 'Mover 16',
    cls: 'boxtruck',
    rarity: 1.8,
    palette: [0xf2f0ea, 0xf2c14a, 0xd92b2b, 0x1e3a6b, 0xf2f0ea],
    secondary: [0xf2f0ea, 0xf2f0ea, 0xf2f0ea, 0xf2f0ea, 0xff7a3d],
    length: 7.4,
    width: 2.36,
    wheelR: 0.44,
    wheelW: 0.26,
    axles: [2.55, -1.6],
    dually: [1],
    track: 1.9,
    body: { style: 'cab', rideY: 0.62, beltY: 1.62, roofY: 2.55, hoodY: 1.45, noseY: 1.35, deckY: 1.1, tailY: 1.1, zA: 2.6, zR1: 2.15, zR2: 1.3, zC: 1.2, roofW: 0.9, noseW: 0.95, tailW: 1, pillars: [], noseRound: 0.18, tailRound: 0 },
    doors: doors2(2.5, 1.45),
    hood: { z0: 2.6, z1: 3.7, hinge: 'rear' },
    engine: 'front',
    rim: 'steel',
    rimColor: 0xd8dce2,
    lamps: lampsFor({ hx: 0.78, hy: 1.15, hz: 3.7, tx: 1.0, ty: 0.85, tz: -3.72, hw: 0.32, hh: 0.24, tw: 0.2, th: 0.3 }),
    perf: perf({ mass: 5200, power: 200, top: 34, grip: 0.9, brake: 6.5, spring: 1.0, damping: 0.32, cg: 1.25, steer: 0.56 }),
    fuel: { cap: 160, use: 2.6 },
    seats: 2,
    extras: ['bumpers', 'mirrorsBig', 'handles', 'plates', 'grilleTall', 'wipers', 'cargoBox', 'mudflaps', 'sideSkirt'],
    decal: { text: 'SOLMERA MOVERS', fg: 0x1f1f24, bg: 0xf2f0ea, where: 'box' },
  },
  {
    id: 'longhaul',
    make: 'Titan',
    model: 'Longhaul',
    cls: 'semi',
    rarity: 1.4,
    palette: [0xd92b2b, 0xf2f0ea, 0x1e3a6b, 0x1f1f24, 0x2f5a3c, 0xf2c14a, 0xff7a3d],
    length: 6.6,
    width: 2.5,
    wheelR: 0.52,
    wheelW: 0.3,
    axles: [2.15, -1.55, -2.9],
    dually: [1, 2],
    track: 2.04,
    body: { style: 'cab', rideY: 0.82, beltY: 1.95, roofY: 3.3, hoodY: 1.9, noseY: 1.75, deckY: 1.15, tailY: 1.15, zA: 1.6, zR1: 1.15, zR2: -0.95, zC: -1.0, roofW: 0.92, noseW: 0.92, tailW: 1, pillars: [0.3], noseRound: 0.25, tailRound: 0 },
    doors: doors2(1.55, 0.45),
    hood: { z0: 1.6, z1: 3.3, hinge: 'front' },
    engine: 'front',
    rim: 'center',
    rimColor: 0xe8ecf0,
    lamps: lampsFor({ hx: 0.88, hy: 1.25, hz: 3.32, tx: 1.05, ty: 0.95, tz: -3.3, hw: 0.32, hh: 0.24, tw: 0.2, th: 0.3 }),
    perf: perf({ mass: 8200, power: 290, top: 36, grip: 0.92, brake: 6, spring: 0.95, damping: 0.34, cg: 1.4, steer: 0.56 }),
    fuel: { cap: 400, use: 4 },
    hitch: -2.2,
    seats: 2,
    extras: ['bumpersChrome', 'mirrorsBig', 'handles', 'plates', 'grilleTall', 'wipers', 'stacks', 'fuelTanks', 'fifthWheel', 'sleeper', 'airHorns', 'mudflaps', 'cabLights'],
  },
  {
    id: 'box28',
    make: 'Titan',
    model: "Box 28'",
    cls: 'trailer',
    rarity: 0,
    palette: [0xf2f0ea, 0xd6d0c4, 0xd92b2b, 0x2f6fb5],
    length: 8.6,
    width: 2.55,
    wheelR: 0.48,
    wheelW: 0.28,
    axles: [-3.2],
    dually: [0],
    track: 2.04,
    body: { style: 'box', rideY: 1.1, beltY: 3.9, roofY: 3.95, hoodY: 3.95, noseY: 3.95, deckY: 3.95, tailY: 3.95, zA: 4.3, zR1: 4.3, zR2: -4.3, zC: -4.3, roofW: 1, noseW: 1, tailW: 1, pillars: [] },
    doors: [],
    trunk: { z0: -4.3, z1: -4.2, hinge: 'front' },
    engine: 'none',
    rim: 'center',
    rimColor: 0xd8dce2,
    lamps: lampsFor({ hx: 0.9, hy: 1.2, hz: 4.3, tx: 1.05, ty: 1.05, tz: -4.32, hw: 0.1, hh: 0.1, tw: 0.2, th: 0.3 }).filter((l) => l.face === -1),
    perf: perf({ mass: 4200, power: 0, top: 40, grip: 0.95, spring: 1.1, cg: 1.6 }),
    fuel: { cap: 0, use: 0 },
    kingpin: 3.7,
    hitch: -4.3,
    seats: 0,
    extras: ['trailerFrame', 'mudflaps', 'landingGear', 'sideSkirt', 'reflectors'],
    decal: { text: 'BAYLINE FREIGHT', fg: 0x1e3a6b, bg: 0xf2f0ea, where: 'box' },
  },
  {
    id: 'box48',
    make: 'Titan',
    model: "Box 48'",
    cls: 'trailer',
    rarity: 0,
    palette: [0xf2f0ea, 0xd6d0c4, 0x8a8f96],
    length: 14.6,
    width: 2.55,
    wheelR: 0.48,
    wheelW: 0.28,
    axles: [-5.4, -6.6],
    dually: [0, 1],
    track: 2.04,
    body: { style: 'box', rideY: 1.1, beltY: 3.95, roofY: 4.0, hoodY: 4.0, noseY: 4.0, deckY: 4.0, tailY: 4.0, zA: 7.3, zR1: 7.3, zR2: -7.3, zC: -7.3, roofW: 1, noseW: 1, tailW: 1, pillars: [] },
    doors: [],
    trunk: { z0: -7.3, z1: -7.2, hinge: 'front' },
    engine: 'none',
    rim: 'center',
    rimColor: 0xd8dce2,
    lamps: lampsFor({ hx: 0.9, hy: 1.2, hz: 7.3, tx: 1.05, ty: 1.05, tz: -7.32, hw: 0.1, hh: 0.1, tw: 0.2, th: 0.3 }).filter((l) => l.face === -1),
    perf: perf({ mass: 6500, power: 0, top: 40, grip: 0.95, spring: 1.1, cg: 1.6 }),
    fuel: { cap: 0, use: 0 },
    kingpin: 6.6,
    hitch: -7.3,
    seats: 0,
    extras: ['trailerFrame', 'mudflaps', 'landingGear', 'sideSkirt', 'reflectors'],
    decal: { text: 'SUNCOAST GROCERS', fg: 0x3f9b62, bg: 0xf2f0ea, where: 'box' },
  },
  {
    id: 'tanker',
    make: 'Titan',
    model: 'Tanker',
    cls: 'trailer',
    rarity: 0,
    palette: [0xd8dce2, 0xf2f0ea],
    length: 11.5,
    width: 2.5,
    wheelR: 0.48,
    wheelW: 0.28,
    axles: [-3.9, -5.1],
    dually: [0, 1],
    track: 2.04,
    body: { style: 'box', rideY: 1.0, beltY: 1.05, roofY: 1.1, hoodY: 1.1, noseY: 1.1, deckY: 1.1, tailY: 1.1, zA: 5.75, zR1: 5.75, zR2: -5.75, zC: -5.75, roofW: 1, noseW: 1, tailW: 1, pillars: [] },
    doors: [],
    engine: 'none',
    rim: 'center',
    rimColor: 0xd8dce2,
    lamps: lampsFor({ hx: 0.9, hy: 1.2, hz: 5.75, tx: 1.0, ty: 1.0, tz: -5.8, hw: 0.1, hh: 0.1, tw: 0.2, th: 0.3 }).filter((l) => l.face === -1),
    perf: perf({ mass: 7000, power: 0, top: 40, grip: 0.95, spring: 1.1, cg: 1.5 }),
    fuel: { cap: 0, use: 0 },
    kingpin: 5.0,
    hitch: -5.75,
    seats: 0,
    extras: ['tank', 'mudflaps', 'landingGear', 'reflectors'],
    decal: { text: 'FLAMMABLE', fg: 0xd92b2b, bg: 0xf2f0ea, where: 'box' },
  },
  {
    id: 'stretch',
    make: 'Ostwald',
    model: 'Regent Stretch',
    cls: 'limo',
    rarity: 0.35,
    palette: [0x1f1f24, 0xf2f0ea, 0x1f1f24, 0x2a2d33],
    length: 7.8,
    width: 1.86,
    wheelR: 0.33,
    wheelW: 0.22,
    axles: [2.9, -2.8],
    track: 1.58,
    body: { style: 'sedan', rideY: 0.32, beltY: 0.9, roofY: 1.46, hoodY: 0.86, noseY: 0.78, deckY: 0.96, tailY: 0.92, zA: 2.4, zR1: 1.75, zR2: -2.42, zC: -2.95, roofW: 0.86, noseW: 0.94, tailW: 0.95, pillars: [1.0, -0.2, -1.4], noseRound: 0.1, tailRound: 0.1 },
    doors: [
      { side: 1, z0: 2.25, z1: 1.15, kind: 'hinge' },
      { side: -1, z0: 2.25, z1: 1.15, kind: 'hinge' },
      { side: 1, z0: -1.55, z1: -2.55, kind: 'hinge' },
      { side: -1, z0: -1.55, z1: -2.55, kind: 'hinge' },
    ],
    hood: { z0: 2.4, z1: 3.84, hinge: 'rear' },
    trunk: { z0: -3.86, z1: -2.95, hinge: 'front' },
    engine: 'front',
    rim: 'mesh',
    rimColor: 0xd8dce2,
    lamps: lampsFor({ hx: 0.55, hy: 0.68, hz: 3.9, tx: 0.58, ty: 0.82, tz: -3.9, hw: 0.4, hh: 0.2, tw: 0.44, th: 0.22 }),
    perf: perf({ mass: 2600, power: 150, top: 50, grip: 0.96, spring: 1.0, damping: 0.36, steer: 0.55 }),
    fuel: { cap: 110, use: 1.9 },
    seats: 8,
    extras: ['bumpersChrome', 'mirrors', 'handles', 'plates', 'grilleTall', 'wipers', 'hoodOrnament', 'chromeTrim', 'limoGlass'],
  },
  {
    id: 'sundae',
    make: 'Sundae Bell',
    model: 'Swirl Truck',
    cls: 'icecream',
    rarity: 0.5,
    palette: [0xf2f0ea],
    secondary: [0xff8fb4],
    length: 6.0,
    width: 2.16,
    wheelR: 0.38,
    wheelW: 0.24,
    axles: [2.0, -1.5],
    dually: [1],
    track: 1.78,
    body: { style: 'van', rideY: 0.5, beltY: 1.3, roofY: 2.75, hoodY: 1.28, noseY: 1.1, deckY: 2.7, tailY: 2.7, zA: 2.0, zR1: 1.4, zR2: -2.96, zC: -3.0, roofW: 0.94, noseW: 0.94, tailW: 1, pillars: [0.95], noseRound: 0.3, tailRound: 0.02 },
    doors: doors2(1.95, 1.0),
    hood: { z0: 2.0, z1: 3.0, hinge: 'rear' },
    trunk: { z0: -3.0, z1: -2.5, hinge: 'front' },
    engine: 'front',
    rim: 'cap',
    rimColor: 0xf2f0ea,
    lamps: [
      ...lampsFor({ hx: 0.72, hy: 0.95, hz: 3.0, tx: 0.96, ty: 1.05, tz: -3.02, hw: 0.32, hh: 0.24, tw: 0.16, th: 0.4 }),
      { kind: 'beacon', x: 0.8, y: 2.85, z: 1.25, w: 0.2, h: 0.2, face: 0, mirror: true },
    ],
    perf: perf({ mass: 3200, power: 95, top: 34, grip: 0.92, spring: 1.05, damping: 0.3, cg: 1.15, steer: 0.56 }),
    fuel: { cap: 90, use: 1.8 },
    seats: 2,
    extras: ['bumpersChrome', 'mirrorsBig', 'handles', 'plates', 'grilleSlim', 'wipers', 'serviceWindow', 'iceCreamCone', 'twoTone'],
    decal: { text: 'SUNDAE BELL', fg: 0xd94878, bg: 0xf2f0ea, where: 'box' },
  },
  {
    id: 'medic',
    make: 'Brute',
    model: 'Medic',
    cls: 'ambulance',
    rarity: 0.35,
    palette: [0xf2f0ea],
    secondary: [0xd92b2b],
    length: 6.4,
    width: 2.28,
    wheelR: 0.4,
    wheelW: 0.24,
    axles: [2.15, -1.6],
    dually: [1],
    track: 1.86,
    body: { style: 'cab', rideY: 0.56, beltY: 1.45, roofY: 2.36, hoodY: 1.36, noseY: 1.25, deckY: 1.05, tailY: 1.05, zA: 1.9, zR1: 1.55, zR2: 0.95, zC: 0.9, roofW: 0.9, noseW: 0.94, tailW: 1, pillars: [], noseRound: 0.2, tailRound: 0 },
    doors: doors2(1.85, 0.98),
    hood: { z0: 1.9, z1: 3.2, hinge: 'rear' },
    trunk: { z0: -3.2, z1: -3.1, hinge: 'front' },
    engine: 'front',
    rim: 'center',
    rimColor: 0xd8dce2,
    lamps: [
      ...lampsFor({ hx: 0.74, hy: 1.02, hz: 3.2, tx: 1.0, ty: 1.15, tz: -3.22, hw: 0.32, hh: 0.22, tw: 0.18, th: 0.36 }),
      { kind: 'sirenR', x: 0.9, y: 2.86, z: 0.88, w: 0.22, h: 0.16, face: 1, mirror: true },
      { kind: 'sirenR', x: 0.9, y: 2.86, z: -3.18, w: 0.22, h: 0.16, face: -1, mirror: true },
      { kind: 'beacon', x: 0, y: 2.86, z: 0.88, w: 0.3, h: 0.16, face: 1 },
    ],
    perf: perf({ mass: 3800, power: 160, top: 42, grip: 0.95, brake: 7, spring: 1.05, damping: 0.32, cg: 1.15, steer: 0.56 }),
    fuel: { cap: 110, use: 2.0 },
    siren: 'ambulance',
    seats: 2,
    extras: ['bumpers', 'mirrorsBig', 'handles', 'plates', 'grilleTall', 'wipers', 'ambulanceBox', 'mudflaps', 'redStripe'],
    decal: { text: 'AMBULANCE', fg: 0xd92b2b, bg: 0xf2f0ea, where: 'box' },
  },
  {
    id: 'marshal',
    make: 'Corvel',
    model: 'Marshal',
    cls: 'police',
    rarity: 0.25,
    palette: [0x1f1f24],
    secondary: [0xf2f0ea],
    length: 5.35,
    width: 1.98,
    wheelR: 0.34,
    wheelW: 0.23,
    axles: [1.58, -1.45],
    track: 1.64,
    body: { style: 'sedan', rideY: 0.32, beltY: 0.95, roofY: 1.46, hoodY: 0.9, noseY: 0.8, deckY: 0.98, tailY: 0.95, zA: 1.05, zR1: 0.38, zR2: -1.05, zC: -1.6, roofW: 0.84, noseW: 0.92, tailW: 0.95, pillars: [-0.32], noseRound: 0.08, tailRound: 0.08 },
    doors: doors4(0.9, -0.34, -1.24),
    hood: { z0: 1.05, z1: 2.66, hinge: 'rear' },
    trunk: { z0: -2.66, z1: -1.6, hinge: 'front' },
    engine: 'front',
    rim: 'steel',
    rimColor: darkRim,
    lamps: [
      ...lampsFor({ hx: 0.6, hy: 0.7, hz: 2.67, tx: 0.62, ty: 0.86, tz: -2.68, hw: 0.42, hh: 0.16, tw: 0.44, th: 0.2 }),
      { kind: 'sirenR', x: 0.4, y: 1.58, z: -0.25, w: 0.5, h: 0.12, face: 0 },
      { kind: 'sirenB', x: -0.4, y: 1.58, z: -0.25, w: 0.5, h: 0.12, face: 0 },
    ],
    perf: perf({ mass: 1850, power: 170, top: 60, grip: 1.08, spring: 1.25, damping: 0.34 }),
    fuel: { cap: 72, use: 1.6 },
    siren: 'police',
    seats: 4,
    extras: ['bumpers', 'mirrors', 'handles', 'plates', 'grille', 'wipers', 'lightBar', 'pushBar', 'spotlight', 'policeDoors', 'antenna'],
    decal: { text: 'POLICE', fg: 0x1f1f24, bg: 0xf2f0ea, where: 'side' },
  },
  {
    id: 'sentinel',
    make: 'Halberd',
    model: 'Sentinel',
    cls: 'police',
    rarity: 0.15,
    palette: [0x1f1f24],
    secondary: [0xf2f0ea],
    length: 5.1,
    width: 2.0,
    wheelR: 0.4,
    wheelW: 0.26,
    axles: [1.48, -1.45],
    track: 1.7,
    body: { style: 'wagon', rideY: 0.5, beltY: 1.2, roofY: 1.9, hoodY: 1.16, noseY: 1.06, deckY: 1.3, tailY: 1.28, zA: 1.12, zR1: 0.72, zR2: -2.35, zC: -2.5, roofW: 0.92, noseW: 0.97, tailW: 0.99, pillars: [-0.3, -1.5], noseRound: 0.04, tailRound: 0.02 },
    doors: doors4(0.96, -0.32, -1.3),
    hood: { z0: 1.12, z1: 2.54, hinge: 'rear' },
    trunk: { z0: -2.55, z1: -1.6, hinge: 'front' },
    engine: 'front',
    rim: 'steel',
    rimColor: darkRim,
    lamps: [
      ...lampsFor({ hx: 0.64, hy: 0.98, hz: 2.55, tx: 0.84, ty: 1.12, tz: -2.56, hw: 0.34, hh: 0.24, tw: 0.16, th: 0.44 }),
      { kind: 'sirenR', x: 0.42, y: 2.02, z: 0.2, w: 0.54, h: 0.12, face: 0 },
      { kind: 'sirenB', x: -0.42, y: 2.02, z: 0.2, w: 0.54, h: 0.12, face: 0 },
    ],
    perf: perf({ mass: 2300, power: 185, top: 56, grip: 1.02, drive: 'awd', spring: 1.15, damping: 0.32, cg: 0.85 }),
    fuel: { cap: 98, use: 1.9 },
    siren: 'police',
    seats: 4,
    extras: ['bumpers', 'mirrors', 'handles', 'plates', 'grille', 'wipers', 'lightBar', 'pushBar', 'policeDoors', 'antenna', 'roofRails'],
    decal: { text: 'POLICE', fg: 0x1f1f24, bg: 0xf2f0ea, where: 'side' },
  },
  {
    id: 'cab',
    make: 'Ardent',
    model: 'Merit Cab',
    cls: 'taxi',
    rarity: 2.5,
    palette: [0xf2c14a],
    length: 4.6,
    width: 1.72,
    wheelR: 0.31,
    wheelW: 0.2,
    axles: [1.36, -1.3],
    track: 1.48,
    body: { style: 'sedan', rideY: 0.3, beltY: 0.9, roofY: 1.4, hoodY: 0.84, noseY: 0.74, deckY: 0.92, tailY: 0.86, zA: 0.92, zR1: 0.3, zR2: -0.98, zC: -1.4, roofW: 0.84, noseW: 0.95, tailW: 0.96, pillars: [-0.28], noseRound: 0.12, tailRound: 0.1 },
    doors: doors4(0.78, -0.3, -1.12),
    hood: { z0: 0.92, z1: 2.24, hinge: 'rear' },
    trunk: { z0: -2.24, z1: -1.4, hinge: 'front' },
    engine: 'front',
    rim: 'cap',
    rimColor: steel,
    lamps: [...lampsFor({ hx: 0.56, hy: 0.66, hz: 2.3, tx: 0.58, ty: 0.8, tz: -2.3, hw: 0.4, hh: 0.14, tw: 0.42 }), { kind: 'cab', x: 0, y: 1.6, z: -0.3, w: 0.62, h: 0.18, face: 0 }],
    perf: perf({ mass: 1250, power: 78, top: 47, drive: 'fwd' }),
    fuel: { cap: 60, use: 1 },
    seats: 4,
    extras: ['bumpers', 'mirrors', 'handles', 'plates', 'grille', 'wipers', 'taxiSign', 'checker'],
  },
  {
    id: 'tempesta',
    make: 'Vellucci',
    model: 'Tempesta',
    cls: 'super',
    rarity: 0.12,
    palette: [0x7a2ec8, 0x5fc6ef, 0xff7a1a, 0x9be02a],
    secondary: [0x1f1f24, 0x1f1f24, 0x1f1f24, 0x1f1f24],
    length: 4.52,
    width: 1.93,
    wheelR: 0.34,
    wheelW: 0.3,
    axles: [1.32, -1.3],
    track: 1.66,
    body: { style: 'super', rideY: 0.16, beltY: 0.74, roofY: 1.16, hoodY: 0.74, noseY: 0.4, deckY: 1.02, tailY: 0.88, zA: 0.7, zR1: -0.12, zR2: -0.6, zC: -1.5, roofW: 0.66, noseW: 0.86, tailW: 0.96, pillars: [], noseRound: 0.9, tailRound: 0.12 },
    doors: doors2(0.6, -0.55),
    hood: { z0: 0.7, z1: 2.1, hinge: 'rear' },
    trunk: { z0: -1.55, z1: -0.62, hinge: 'front' },
    engine: 'mid',
    rim: 'five',
    rimColor: darkRim,
    lamps: lampsFor({ hx: 0.66, hy: 0.6, hz: 1.86, tx: 0.62, ty: 0.74, tz: -2.26, hw: 0.36, hh: 0.07, up: 0.75, tw: 0.5, th: 0.08, ix: 0.8 }),
    perf: perf({ mass: 1420, power: 440, top: 74, grip: 1.3, brake: 11, steer: 0.56, drive: 'awd', spring: 2.0, damping: 0.36, cg: 0.4 }),
    fuel: { cap: 83, use: 2.4 },
    seats: 2,
    extras: ['mirrorsSuper', 'plates', 'sideIntakes', 'diffuser', 'quadExhaust', 'engineLouvres', 'splitter', 'hexGrille'],
  },
  {
    id: 'monarque',
    make: 'Aurelle',
    model: 'Monarque',
    cls: 'super',
    rarity: 0.035,
    palette: [0x2f5fc8, 0x1f1f24, 0xd92b2b, 0xf2f0ea, 0x9aa0a8],
    secondary: [0x16213a, 0x2a2d33, 0x1f1f24, 0x2f5fc8, 0x16213a],
    length: 4.54,
    width: 2.04,
    wheelR: 0.36,
    wheelW: 0.32,
    axles: [1.36, -1.35],
    track: 1.72,
    body: { style: 'super', rideY: 0.14, beltY: 0.78, roofY: 1.2, hoodY: 0.76, noseY: 0.5, deckY: 1.0, tailY: 0.96, zA: 0.62, zR1: -0.2, zR2: -0.78, zC: -1.4, roofW: 0.66, noseW: 0.84, tailW: 0.98, pillars: [], noseRound: 0.75, tailRound: 0.06 },
    doors: doors2(0.5, -0.7),
    hood: { z0: 0.62, z1: 2.15, hinge: 'rear' },
    trunk: { z0: -1.6, z1: -0.8, hinge: 'front' },
    engine: 'mid',
    rim: 'turbine',
    rimColor: 0xd8dce2,
    lamps: lampsFor({ hx: 0.72, hy: 0.66, hz: 2.0, tx: 0.0, ty: 0.86, tz: -2.27, hw: 0.3, hh: 0.08, up: 0.7, tw: 1.6, th: 0.06, ix: 0.88 }).map((l) => (l.kind === 'tail' || l.kind === 'brake' ? { ...l, mirror: false } : l)),
    perf: perf({ mass: 1990, power: 880, top: 82, grip: 1.36, brake: 12, steer: 0.55, drive: 'awd', spring: 2.0, damping: 0.4, cg: 0.42 }),
    fuel: { cap: 100, use: 3.4 },
    seats: 2,
    extras: ['mirrorsSuper', 'plates', 'horseshoeGrille', 'sideCurve', 'diffuser', 'quadExhaust', 'engineCover', 'rearWing', 'splitter', 'twoTone'],
  },
  // ------------------------------------------------------------ motorcycles
  // Two wheels in line (track 0). `body` only feeds the shared damage and
  // height code; the model itself is drawn by the bike builder.
  {
    id: 'zephyr',
    make: 'Kaido',
    model: 'Zephyr 600',
    cls: 'moto',
    rarity: 3,
    palette: [0xd92b2b, 0x2f6fb5, 0x1f1f24, 0xf2f0ea, 0x3f9b62, 0xf2c14a],
    secondary: [0xf2f0ea, 0xf2f0ea, 0xd92b2b, 0x2f6fb5, 0x1f1f24, 0x1f1f24],
    length: 2.05,
    width: 0.72,
    wheelR: 0.31,
    wheelW: 0.16,
    axles: [0.7, -0.7],
    track: 0,
    body: { style: 'bike', rideY: 0.3, beltY: 0.8, roofY: 1.15, hoodY: 0.9, noseY: 0.75, deckY: 0.85, tailY: 0.85, zA: 0.6, zR1: 0.3, zR2: -0.3, zC: -0.6, roofW: 1, noseW: 1, tailW: 1, pillars: [] },
    doors: [],
    engine: 'mid',
    rim: 'five',
    rimColor: 0x2a2d33,
    lamps: [
      { kind: 'head', x: 0, y: 0.86, z: 0.98, w: 0.16, h: 0.08, face: 1 },
      { kind: 'tail', x: 0, y: 0.86, z: -1.0, w: 0.12, h: 0.04, face: -1 },
      { kind: 'brake', x: 0, y: 0.82, z: -1.0, w: 0.12, h: 0.04, face: -1 },
      { kind: 'indL', x: 0.13, y: 0.8, z: 0.9, w: 0.04, h: 0.04, face: 1 },
      { kind: 'indR', x: -0.13, y: 0.8, z: 0.9, w: 0.04, h: 0.04, face: 1 },
    ],
    perf: perf({ mass: 260, power: 70, top: 64, grip: 1.22, brake: 10, steer: 0.5, drive: 'rwd', spring: 1.9, damping: 0.4, cg: 0.6 }),
    fuel: { cap: 17, use: 0.45 },
    seats: 2,
    extras: ['fairing', 'clipons', 'underseat'],
  },
  {
    id: 'drifter',
    make: 'Halberd',
    model: 'Drifter',
    cls: 'moto',
    rarity: 3,
    palette: [0x1f1f24, 0x7a1f26, 0x1e3a6b, 0xe8dcc0, 0x2f5a3c],
    secondary: [0xc8ccd2, 0xc8ccd2, 0xc8ccd2, 0x6b4a32, 0xc8ccd2],
    length: 2.35,
    width: 0.9,
    wheelR: 0.33,
    wheelW: 0.2,
    axles: [0.88, -0.78],
    track: 0,
    body: { style: 'bike', rideY: 0.28, beltY: 0.75, roofY: 1.2, hoodY: 0.85, noseY: 0.7, deckY: 0.75, tailY: 0.75, zA: 0.6, zR1: 0.3, zR2: -0.3, zC: -0.6, roofW: 1, noseW: 1, tailW: 1, pillars: [] },
    doors: [],
    engine: 'mid',
    rim: 'mesh',
    rimColor: 0xc8ccd2,
    lamps: [
      { kind: 'head', x: 0, y: 0.92, z: 1.08, w: 0.2, h: 0.2, face: 1 },
      { kind: 'tail', x: 0, y: 0.7, z: -1.15, w: 0.14, h: 0.05, face: -1 },
      { kind: 'brake', x: 0, y: 0.65, z: -1.15, w: 0.14, h: 0.05, face: -1 },
      { kind: 'indL', x: 0.2, y: 0.86, z: 1.0, w: 0.05, h: 0.05, face: 1 },
      { kind: 'indR', x: -0.2, y: 0.86, z: 1.0, w: 0.05, h: 0.05, face: 1 },
    ],
    perf: perf({ mass: 330, power: 52, top: 52, grip: 1.08, brake: 8.5, steer: 0.42, drive: 'rwd', spring: 1.4, damping: 0.36, cg: 0.55 }),
    fuel: { cap: 20, use: 0.6 },
    seats: 2,
    extras: ['cruiser', 'chrome', 'saddlebags'],
  },
  {
    id: 'putter',
    make: 'Brennan',
    model: 'Putter 125',
    cls: 'moto',
    rarity: 4,
    palette: [0x6fa3c8, 0xf2f0ea, 0xf2c14a, 0xe06a8a, 0x3f9b62, 0xc8322f],
    secondary: [0xf2f0ea, 0x6fa3c8, 0xf2f0ea, 0xf2f0ea, 0xf2f0ea, 0xf2f0ea],
    length: 1.8,
    width: 0.7,
    wheelR: 0.25,
    wheelW: 0.13,
    axles: [0.62, -0.58],
    track: 0,
    body: { style: 'bike', rideY: 0.25, beltY: 0.7, roofY: 1.1, hoodY: 0.85, noseY: 0.7, deckY: 0.7, tailY: 0.7, zA: 0.6, zR1: 0.3, zR2: -0.3, zC: -0.6, roofW: 1, noseW: 1, tailW: 1, pillars: [] },
    doors: [],
    engine: 'mid',
    rim: 'cap',
    rimColor: 0xc8ccd2,
    lamps: [
      { kind: 'head', x: 0, y: 0.98, z: 0.78, w: 0.14, h: 0.08, face: 1 },
      { kind: 'tail', x: 0, y: 0.72, z: -0.9, w: 0.14, h: 0.05, face: -1 },
      { kind: 'brake', x: 0, y: 0.67, z: -0.9, w: 0.14, h: 0.05, face: -1 },
      { kind: 'indL', x: 0.16, y: 0.94, z: 0.74, w: 0.04, h: 0.04, face: 1 },
      { kind: 'indR', x: -0.16, y: 0.94, z: 0.74, w: 0.04, h: 0.04, face: 1 },
    ],
    perf: perf({ mass: 150, power: 9, top: 26, grip: 1.0, brake: 7.5, steer: 0.55, drive: 'rwd', spring: 1.6, damping: 0.4, cg: 0.5 }),
    fuel: { cap: 7, use: 0.22 },
    seats: 2,
    extras: ['scooter', 'topbox'],
  },
  {
    id: 'citybus',
    make: 'Transvia',
    model: 'Metro 12',
    cls: 'bus',
    rarity: 0,
    palette: [0x2f6fb5, 0xd92b2b, 0x3f9b62, 0xf2a03d],
    secondary: [0xf2f0ea, 0xf2f0ea, 0xf2f0ea, 0xf2f0ea],
    length: 11.0,
    width: 2.55,
    wheelR: 0.5,
    wheelW: 0.3,
    axles: [3.7, -3.3],
    track: 2.05,
    body: { style: 'van', rideY: 0.5, beltY: 1.0, roofY: 3.05, hoodY: 1.15, noseY: 1.0, deckY: 2.95, tailY: 2.95, zA: 5.35, zR1: 4.8, zR2: -5.15, zC: -5.35, roofW: 0.97, noseW: 0.98, tailW: 0.98, pillars: [4.3, 2.75, 1.55, 0.35, -0.85], noseRound: 0.12, tailRound: 0.12 },
    doors: [{ side: -1, z0: 4.9, z1: 3.9, kind: 'slide' }, { side: -1, z0: -2.1, z1: -3.1, kind: 'slide' }],
    engine: 'none',
    rim: 'steel',
    rimColor: 0xb8bcc2,
    lamps: lampsFor({ hx: 0.85, hy: 0.78, hz: 5.5, tx: 1.0, ty: 1.1, tz: -5.51, hw: 0.34, hh: 0.2, tw: 0.2, th: 0.34 }),
    perf: perf({ mass: 11500, power: 170, top: 24, grip: 0.9, brake: 5.5, steer: 0.5, spring: 0.9, damping: 0.34, cg: 1.15 }),
    fuel: { cap: 260, use: 3.2 },
    seats: 40,
    extras: ['bumpers', 'mirrorsBig', 'plates', 'twoTone', 'busInterior', 'wipers', 'busRoof'],
  },
  {
    id: 'citybus_art',
    make: 'Transvia',
    model: 'Metro 18',
    cls: 'bus',
    rarity: 0,
    palette: [0x2f6fb5, 0xd92b2b, 0x3f9b62, 0xf2a03d],
    secondary: [0xf2f0ea, 0xf2f0ea, 0xf2f0ea, 0xf2f0ea],
    length: 8.4,
    width: 2.55,
    wheelR: 0.5,
    wheelW: 0.3,
    axles: [2.9, -2.6],
    track: 2.05,
    body: { style: 'van', rideY: 0.5, beltY: 1.0, roofY: 3.05, hoodY: 1.15, noseY: 1.0, deckY: 2.95, tailY: 2.95, zA: 4.05, zR1: 3.5, zR2: -3.85, zC: -4.05, roofW: 0.97, noseW: 0.98, tailW: 0.98, pillars: [3.4, 2.2, 1.0, -0.2], noseRound: 0.12, tailRound: 0.12 },
    doors: [{ side: -1, z0: 4.0, z1: 3.0, kind: 'slide' }, { side: -1, z0: -1.9, z1: -2.9, kind: 'slide' }],
    engine: 'none',
    rim: 'steel',
    rimColor: 0xb8bcc2,
    lamps: lampsFor({ hx: 0.85, hy: 0.78, hz: 4.2, tx: 1.0, ty: 1.1, tz: -4.21, hw: 0.34, hh: 0.2, tw: 0.2, th: 0.34 }),
    perf: perf({ mass: 9500, power: 190, top: 24, grip: 0.9, brake: 5.5, steer: 0.5, spring: 0.9, damping: 0.34, cg: 1.15 }),
    fuel: { cap: 260, use: 3.2 },
    hitch: -4.6,
    seats: 24,
    extras: ['bumpers', 'mirrorsBig', 'plates', 'twoTone', 'busInterior', 'wipers', 'busRoof', 'bellows'],
  },
  {
    id: 'citybus_art_rear',
    make: 'Transvia',
    model: 'Metro 18 rear section',
    cls: 'trailer',
    rarity: 0,
    palette: [0x2f6fb5, 0xd92b2b, 0x3f9b62, 0xf2a03d],
    secondary: [0xf2f0ea, 0xf2f0ea, 0xf2f0ea, 0xf2f0ea],
    length: 6.6,
    width: 2.55,
    wheelR: 0.5,
    wheelW: 0.3,
    axles: [-1.5],
    track: 2.05,
    body: { style: 'van', rideY: 0.5, beltY: 1.0, roofY: 3.05, hoodY: 2.95, noseY: 2.95, deckY: 2.95, tailY: 2.95, zA: 3.2, zR1: 3.1, zR2: -2.95, zC: -3.15, roofW: 0.97, noseW: 0.98, tailW: 0.98, pillars: [2.3, 1.1, -0.1, -1.6], noseRound: 0.1, tailRound: 0.12 },
    doors: [{ side: -1, z0: 0.9, z1: -0.1, kind: 'slide' }],
    engine: 'none',
    rim: 'steel',
    rimColor: 0xb8bcc2,
    lamps: lampsFor({ hx: 0.85, hy: 0.78, hz: 3.3, tx: 1.0, ty: 1.1, tz: -3.31, hw: 0.34, hh: 0.2, tw: 0.2, th: 0.34 }).filter((l) => l.face === -1),
    perf: perf({ mass: 5500, power: 0, top: 24, grip: 0.9, brake: 5.5, steer: 0.5, spring: 0.9, damping: 0.34, cg: 1.15 }),
    fuel: { cap: 0, use: 0 },
    kingpin: 3.7,
    seats: 18,
    extras: ['bumpers', 'plates', 'twoTone', 'busInterior', 'busRoof', 'bellows', 'bellowsFront'],
  },
];

export const VEHICLE_BY_ID: Record<string, VehicleSpec> = Object.fromEntries(VEHICLES.map((v) => [v.id, v]));

export function vehicleName(s: VehicleSpec): string {
  return `${s.make} ${s.model}`;
}

/** Classes that appear in ordinary traffic and on driveways. */
export const CIVILIAN: VehicleClass[] = ['moto', 'compact', 'hatch', 'sedan', 'wagon', 'coupe', 'muscle', 'luxury', 'sports', 'suv', 'pickup', 'minivan', 'van', 'boxtruck', 'semi', 'limo', 'icecream', 'taxi', 'bus', 'super', 'ambulance', 'police'];

/** Weighted pick by rarity. `rand` returns 0..1. */
export function pickVehicle(rand: () => number, filter: (s: VehicleSpec) => boolean = (s) => s.rarity > 0): VehicleSpec {
  const pool = VEHICLES.filter((s) => s.rarity > 0 && filter(s));
  const total = pool.reduce((a, s) => a + s.rarity, 0);
  let r = rand() * total;
  for (const s of pool) {
    r -= s.rarity;
    if (r <= 0) return s;
  }
  return pool[pool.length - 1];
}

export function pickPaint(spec: VehicleSpec, rand: () => number): { primary: number; secondary: number } {
  const i = Math.floor(rand() * spec.palette.length) % spec.palette.length;
  return { primary: spec.palette[i], secondary: spec.secondary ? spec.secondary[i % spec.secondary.length] : spec.palette[i] };
}

/** Trailers a semi can pull: one or two. */
export const TRAILER_SETS: string[][] = [['box48'], ['box28'], ['tanker'], ['box28', 'box28']];

/** How valuable (and well locked) a vehicle is: 0 = beater … 4 = supercar. */
export function vehicleTier(spec: VehicleSpec): number {
  switch (spec.cls) {
    case 'sedan':
    case 'wagon':
    case 'suv':
      return 1;
    case 'coupe':
    case 'muscle':
    case 'limo':
    case 'ambulance':
      return 2;
    case 'luxury':
    case 'sports':
    case 'police':
      return 3;
    case 'super':
      return 4;
    case 'moto':
      return spec.perf.top > 55 ? 2 : spec.perf.top > 40 ? 1 : 0;
    default:
      return 0;
  }
}

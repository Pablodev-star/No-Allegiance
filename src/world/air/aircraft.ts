/**
 * Aircraft of Solmera Bay. Original makes and models; the flying is arcade:
 * quick to pick up, dramatic, forgiving until you really get it wrong.
 */

export type AircraftClass = 'biplane' | 'light' | 'seaplane' | 'bizjet' | 'airliner' | 'heavy' | 'fighter' | 'heli';

/** How a door opens. */
export type AirDoorKind =
  /** Hinged at its front edge, swings out. */
  | 'hinge'
  /** Hinged at the bottom: folds down into a stair. */
  | 'stair'
  /** Plug door: pushes out, then slides forward along the fuselage. */
  | 'plug'
  /** Canopy hinged at the back, lifts up. */
  | 'canopy'
  /** The whole nose hinges up (freighters). */
  | 'nose'
  /** Slides back along the fuselage (helicopters). */
  | 'slide';

export interface AirDoor {
  kind: AirDoorKind;
  /** +1 left (+x), -1 right. */
  side: 1 | -1;
  /** Front and back edge (local z), bottom and top (local y). */
  z0: number;
  z1: number;
  y0: number;
  y1: number;
  /** The player boards through this one. */
  boarding?: boolean;
}

export interface GearLeg {
  x: number;
  z: number;
  /** Wheel radius. */
  r: number;
  /** Strut length (pivot to axle). */
  len: number;
  /** Wheels side by side on the axle. */
  wheels: number;
  /** Folds sideways (into the wing) or along the body. */
  fold: 'side' | 'fwd' | 'back';
  /** Nose / tail wheel steers on the ground. */
  steer?: boolean;
}

export interface FlightModel {
  /** Below this airspeed the wings give up (m/s). */
  stall: number;
  /** Lift-off speed. */
  rotate: number;
  /** Level top speed. */
  max: number;
  /** Acceleration at full throttle (m/s²). */
  thrust: number;
  /** Fastest climb (m/s). */
  climb: number;
  /** Turn rate at full bank (rad/s). */
  turn: number;
  /** Roll rate (rad/s) and the most bank it'll take. */
  roll: number;
  bank: number;
  /** Pitch rate (rad/s). */
  pitch: number;
  /** Ground handling: wheel brakes (m/s²) and tiller (rad/s at taxi speed). */
  brake: number;
  tiller: number;
  /** Highest it will go. */
  ceiling: number;
}

export interface AircraftSpec {
  id: string;
  make: string;
  model: string;
  cls: AircraftClass;
  /** Overall dimensions (m). */
  length: number;
  span: number;
  height: number;
  /** Livery colours to pick from (primary, secondary). */
  liveries: [number, number][];
  /** Propellers (x, y, z, blades, radius) or jet engines (x, y, z, radius, length). */
  props: { x: number; y: number; z: number; blades: number; r: number }[];
  jets: { x: number; y: number; z: number; r: number; len: number }[];
  gear: GearLeg[];
  /** Retractable undercarriage. */
  retract: boolean;
  doors: AirDoor[];
  flight: FlightModel;
  /** Floats on water (seaplanes); `amphib` also has wheels for land. */
  water?: 'float' | 'amphib';
  /** Hovers (helicopters). */
  vtol?: boolean;
  /** Afterburner flames (fighters). */
  burner?: boolean;
  /** Too big for Cutter Field: only at the future international airport. */
  intl?: boolean;
  /** Extra stars on top of the theft itself. */
  heat: number;
  /** Seats including the pilot. */
  seats: number;
}

const F = (f: Partial<FlightModel> & Pick<FlightModel, 'stall' | 'rotate' | 'max' | 'thrust'>): FlightModel => ({
  climb: 9,
  turn: 0.7,
  roll: 2.2,
  bank: 1.0,
  pitch: 0.9,
  brake: 5,
  tiller: 1.0,
  ceiling: 320,
  ...f,
});

export const AIRCRAFT: AircraftSpec[] = [
  {
    id: 'skylark',
    make: 'Hartley',
    model: 'Skylark',
    cls: 'biplane',
    length: 7.2,
    span: 9.0,
    height: 2.7,
    liveries: [
      [0xd8342c, 0xf2e6c8],
      [0xf2c14a, 0x2f4f8a],
      [0x3f7a4a, 0xf2e6c8],
    ],
    props: [{ x: 0, y: 1.55, z: 3.35, blades: 2, r: 1.15 }],
    jets: [],
    gear: [
      { x: 0.95, z: 2.1, r: 0.36, len: 0.95, wheels: 1, fold: 'side' },
      { x: -0.95, z: 2.1, r: 0.36, len: 0.95, wheels: 1, fold: 'side' },
      { x: 0, z: -3.0, r: 0.14, len: 0.45, wheels: 1, fold: 'back', steer: true },
    ],
    retract: false,
    doors: [{ kind: 'hinge', side: 1, z0: 0.55, z1: -0.25, y0: 1.25, y1: 1.85, boarding: true }],
    flight: F({ stall: 17, rotate: 21, max: 52, thrust: 6.5, climb: 7, turn: 1.0, roll: 3.0, bank: 1.15, pitch: 1.2, ceiling: 240 }),
    heat: 0,
    seats: 2,
  },
  {
    id: 'arrowhawk',
    make: 'Cutter',
    model: 'Arrowhawk',
    cls: 'light',
    length: 7.5,
    span: 10.8,
    height: 2.4,
    liveries: [
      [0xf4f1ea, 0x2f6fb5],
      [0xf4f1ea, 0xd94848],
      [0xf4f1ea, 0x3f9b62],
      [0xf2e6c8, 0x8a4a2a],
    ],
    props: [{ x: 0, y: 1.0, z: 3.7, blades: 2, r: 0.95 }],
    jets: [],
    gear: [
      { x: 1.6, z: 0.3, r: 0.3, len: 0.75, wheels: 1, fold: 'side' },
      { x: -1.6, z: 0.3, r: 0.3, len: 0.75, wheels: 1, fold: 'side' },
      { x: 0, z: 2.9, r: 0.26, len: 0.85, wheels: 1, fold: 'back', steer: true },
    ],
    retract: true,
    doors: [{ kind: 'hinge', side: -1, z0: 1.3, z1: 0.35, y0: 0.95, y1: 1.85, boarding: true }],
    flight: F({ stall: 23, rotate: 27, max: 74, thrust: 6.8, climb: 8, turn: 0.85, roll: 2.6, bank: 1.05, pitch: 1.0 }),
    heat: 0,
    seats: 4,
  },
  {
    id: 'pelican',
    make: 'Norberg',
    model: 'Pelican Float',
    cls: 'seaplane',
    length: 9.4,
    span: 14.6,
    height: 3.6,
    liveries: [
      [0xf2c14a, 0x1f3a5a],
      [0xd94848, 0xf4f1ea],
      [0xf4f1ea, 0x2f8f8a],
    ],
    props: [{ x: 0, y: 1.95, z: 4.45, blades: 3, r: 1.2 }],
    jets: [],
    gear: [
      { x: 1.25, z: 1.2, r: 0.24, len: 0.5, wheels: 1, fold: 'back' },
      { x: -1.25, z: 1.2, r: 0.24, len: 0.5, wheels: 1, fold: 'back' },
      { x: 1.25, z: 3.5, r: 0.18, len: 0.45, wheels: 1, fold: 'back', steer: true },
      { x: -1.25, z: 3.5, r: 0.18, len: 0.45, wheels: 1, fold: 'back', steer: true },
    ],
    retract: true,
    doors: [
      { kind: 'hinge', side: 1, z0: 2.55, z1: 1.65, y0: 1.75, y1: 2.9, boarding: true },
      { kind: 'hinge', side: -1, z0: 2.55, z1: 1.65, y0: 1.75, y1: 2.9 },
    ],
    flight: F({ stall: 21, rotate: 25, max: 62, thrust: 5.6, climb: 6.5, turn: 0.75, roll: 2.0, bank: 0.95, pitch: 0.85 }),
    water: 'amphib',
    heat: 0,
    seats: 6,
  },
  {
    id: 'vantage',
    make: 'Meridian',
    model: 'Vantage 6',
    cls: 'bizjet',
    length: 16.4,
    span: 15.6,
    height: 4.6,
    liveries: [
      [0xf4f1ea, 0x1f2a3a],
      [0xf4f1ea, 0x8a1f2a],
      [0x1f2a3a, 0xd8b43a],
    ],
    props: [],
    jets: [
      { x: 1.55, y: 2.55, z: -4.6, r: 0.55, len: 3.0 },
      { x: -1.55, y: 2.55, z: -4.6, r: 0.55, len: 3.0 },
    ],
    gear: [
      { x: 1.75, z: -0.9, r: 0.38, len: 1.05, wheels: 1, fold: 'side' },
      { x: -1.75, z: -0.9, r: 0.38, len: 1.05, wheels: 1, fold: 'side' },
      { x: 0, z: 5.6, r: 0.3, len: 1.05, wheels: 2, fold: 'fwd', steer: true },
    ],
    retract: true,
    doors: [{ kind: 'stair', side: 1, z0: 5.0, z1: 4.1, y0: 0.95, y1: 2.65, boarding: true }],
    flight: F({ stall: 42, rotate: 50, max: 150, thrust: 11, climb: 18, turn: 0.6, roll: 1.9, bank: 1.0, pitch: 0.8, brake: 6, tiller: 0.7, ceiling: 360 }),
    heat: 1,
    seats: 8,
  },
  {
    id: 'aeris22',
    make: 'Aeris',
    model: 'A22',
    cls: 'airliner',
    length: 37.6,
    span: 35.8,
    height: 11.8,
    liveries: [
      [0xf4f1ea, 0x2f6fb5],
      [0xf4f1ea, 0xd94848],
      [0xf4f1ea, 0x2f8f6a],
    ],
    props: [],
    jets: [
      { x: 5.8, y: 1.55, z: 3.2, r: 1.05, len: 4.4 },
      { x: -5.8, y: 1.55, z: 3.2, r: 1.05, len: 4.4 },
    ],
    gear: [
      { x: 3.8, z: -1.6, r: 0.6, len: 2.1, wheels: 2, fold: 'side' },
      { x: -3.8, z: -1.6, r: 0.6, len: 2.1, wheels: 2, fold: 'side' },
      { x: 0, z: 12.6, r: 0.38, len: 2.0, wheels: 2, fold: 'fwd', steer: true },
    ],
    retract: true,
    doors: [
      { kind: 'plug', side: 1, z0: 14.8, z1: 13.9, y0: 2.9, y1: 4.8, boarding: true },
      { kind: 'plug', side: 1, z0: -12.6, z1: -13.5, y0: 3.0, y1: 4.9 },
    ],
    flight: F({ stall: 58, rotate: 68, max: 190, thrust: 8.5, climb: 14, turn: 0.42, roll: 1.2, bank: 0.8, pitch: 0.55, brake: 5, tiller: 0.45, ceiling: 420 }),
    intl: true,
    heat: 1,
    seats: 180,
  },
  {
    id: 'atlas74',
    make: 'Atlas',
    model: 'Heavy 74F',
    cls: 'heavy',
    length: 70.6,
    span: 64.4,
    height: 19.4,
    liveries: [
      [0xf4f1ea, 0xd8a03a],
      [0xf4f1ea, 0x5a2f8a],
    ],
    props: [],
    jets: [
      { x: 12, y: 2.6, z: 9.5, r: 1.35, len: 5.4 },
      { x: -12, y: 2.6, z: 9.5, r: 1.35, len: 5.4 },
      { x: 21, y: 3.3, z: 2.5, r: 1.35, len: 5.4 },
      { x: -21, y: 3.3, z: 2.5, r: 1.35, len: 5.4 },
    ],
    gear: [
      { x: 3.0, z: -3.5, r: 0.7, len: 2.8, wheels: 2, fold: 'side' },
      { x: -3.0, z: -3.5, r: 0.7, len: 2.8, wheels: 2, fold: 'side' },
      { x: 6.0, z: 0.5, r: 0.7, len: 2.8, wheels: 2, fold: 'side' },
      { x: -6.0, z: 0.5, r: 0.7, len: 2.8, wheels: 2, fold: 'side' },
      { x: 0, z: 27.5, r: 0.55, len: 2.6, wheels: 2, fold: 'fwd', steer: true },
    ],
    retract: true,
    doors: [
      { kind: 'nose', side: 1, z0: 35.3, z1: 30.0, y0: 2.2, y1: 9.0 },
      { kind: 'plug', side: 1, z0: 26.5, z1: 25.5, y0: 4.6, y1: 6.6, boarding: true },
    ],
    flight: F({ stall: 62, rotate: 76, max: 205, thrust: 7, climb: 11, turn: 0.32, roll: 0.9, bank: 0.7, pitch: 0.42, brake: 4.5, tiller: 0.3, ceiling: 440 }),
    intl: true,
    heat: 1,
    seats: 4,
  },
  {
    id: 'vector9',
    make: 'Valkyr',
    model: 'Vector F-9',
    cls: 'fighter',
    length: 15.2,
    span: 10.0,
    height: 4.9,
    liveries: [
      [0x7d8896, 0x4a5462],
      [0x5a6a5a, 0x3a443a],
    ],
    props: [],
    jets: [{ x: 0, y: 2.1, z: -6.6, r: 0.62, len: 2.2 }],
    gear: [
      { x: 1.3, z: -1.6, r: 0.42, len: 1.5, wheels: 1, fold: 'side' },
      { x: -1.3, z: -1.6, r: 0.42, len: 1.5, wheels: 1, fold: 'side' },
      { x: 0, z: 4.2, r: 0.3, len: 1.55, wheels: 1, fold: 'fwd', steer: true },
    ],
    retract: true,
    doors: [{ kind: 'canopy', side: 1, z0: 5.4, z1: 2.4, y0: 2.6, y1: 3.4, boarding: true }],
    flight: F({ stall: 48, rotate: 58, max: 270, thrust: 21, climb: 40, turn: 1.25, roll: 4.2, bank: 1.35, pitch: 1.5, brake: 6, tiller: 0.7, ceiling: 480 }),
    burner: true,
    intl: true,
    heat: 2,
    seats: 1,
  },
  {
    id: 'hawkeye',
    make: 'SBPD',
    model: 'Hawkeye',
    cls: 'heli',
    length: 12.2,
    span: 10.8,
    height: 3.4,
    liveries: [
      [0x1f2a44, 0xf4f1ea],
      [0x2b2b30, 0xd8b43a],
    ],
    props: [],
    jets: [],
    gear: [
      { x: 1.05, z: -0.6, r: 0.25, len: 0.7, wheels: 1, fold: 'back' },
      { x: -1.05, z: -0.6, r: 0.25, len: 0.7, wheels: 1, fold: 'back' },
      { x: 0, z: 2.6, r: 0.22, len: 0.75, wheels: 1, fold: 'back', steer: true },
    ],
    retract: true,
    doors: [
      { kind: 'slide', side: 1, z0: 1.35, z1: 0.2, y0: 0.75, y1: 2.1, boarding: true },
      { kind: 'slide', side: -1, z0: 1.35, z1: 0.2, y0: 0.75, y1: 2.1 },
    ],
    flight: F({ stall: 0, rotate: 0, max: 68, thrust: 9, climb: 9, turn: 1.4, roll: 2.4, bank: 0.45, pitch: 1.4, brake: 8, tiller: 1.4, ceiling: 300 }),
    vtol: true,
    heat: 1,
    seats: 4,
  },
];

export const AIRCRAFT_BY_ID: Record<string, AircraftSpec> = Object.fromEntries(AIRCRAFT.map((a) => [a.id, a]));

export const aircraftName = (a: AircraftSpec): string => `${a.make} ${a.model}`;

/** Stars for taking one without asking: planes are a very big deal. */
export function theftStars(a: AircraftSpec): number {
  return Math.min(5, 4 + a.heat);
}

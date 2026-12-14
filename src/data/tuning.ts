import { VEHICLE_BY_ID, vehicleTier, type VehicleSpec } from '@/world/vehicles/catalog';
import { vehiclePrice } from './shopStats';

/**
 * Workshop upgrades. Every part is a small, readable step: an engine, an
 * exhaust, a set of rims and brakes. A `Tune` is the choice per slot (missing
 * means stock) and `applyTune` turns a stock spec into the spec the car
 * really drives with, so physics, model and sound all read one source.
 */
export type TuneSlot = 'engine' | 'exhaust' | 'rims' | 'brakes';
export interface Tune {
  engine?: string;
  exhaust?: string;
  rims?: string;
  brakes?: string;
}

export interface Part {
  id: string;
  slot: TuneSlot;
  name: string;
  blurb: string;
  /** Price as a share of the car's value (rounded to $10 and never under `min`). */
  cost: number;
  min: number;
  /** Multipliers on the stock numbers. */
  power?: number;
  top?: number;
  brake?: number;
  grip?: number;
  /** Kilograms added (negative: lighter). */
  mass?: number;
  /** Exhaust: 0 quiet, 1 pops on lift-off, 2 pops and flames. */
  pops?: 0 | 1 | 2;
  /** Exhaust loudness multiplier. */
  loud?: number;
  /** Rim style and colour for the model. */
  rim?: VehicleSpec['rim'];
  rimColor?: number;
}

export const SLOT_NAMES: Record<TuneSlot, string> = { engine: 'Engine', exhaust: 'Exhaust', rims: 'Wheels', brakes: 'Brakes' };
export const SLOTS: TuneSlot[] = ['engine', 'exhaust', 'rims', 'brakes'];

export const PARTS: Part[] = [
  { id: 'stock', slot: 'engine', name: 'Stock engine', blurb: 'What it left the factory with.', cost: 0, min: 0 },
  { id: 'sport', slot: 'engine', name: 'Tuned four', blurb: 'Hotter cams and a cold-air intake. A bit more of everything.', cost: 0.1, min: 700, power: 1.14, top: 1.04, mass: 8, loud: 1.1 },
  { id: 'turbo', slot: 'engine', name: 'Turbo kit', blurb: 'A snail, an intercooler and a whistle. Quick off the line.', cost: 0.22, min: 1800, power: 1.32, top: 1.07, mass: 28, loud: 1.2 },
  { id: 'v8', slot: 'engine', name: 'Big V8 swap', blurb: 'Eight cylinders of thunder. Heavy, loud and fast.', cost: 0.38, min: 3600, power: 1.55, top: 1.1, mass: 95, loud: 1.45 },

  { id: 'stock', slot: 'exhaust', name: 'Stock exhaust', blurb: 'Quiet and sensible.', cost: 0, min: 0 },
  { id: 'sport', slot: 'exhaust', name: 'Sport exhaust', blurb: 'Free-flowing, deeper note and a few pops when you lift.', cost: 0.04, min: 350, power: 1.03, pops: 1, loud: 1.3 },
  { id: 'race', slot: 'exhaust', name: 'Race headers', blurb: 'Straight-through. Loud, crackling, and it spits flames.', cost: 0.09, min: 900, power: 1.06, mass: -6, pops: 2, loud: 1.7 },

  { id: 'stock', slot: 'rims', name: 'Stock wheels', blurb: 'The wheels it came with.', cost: 0, min: 0 },
  { id: 'five', slot: 'rims', name: 'Five-spoke', blurb: 'Classic alloy, silver.', cost: 0.02, min: 250, rim: 'five', rimColor: 0xc8ccd2, mass: -4 },
  { id: 'mesh', slot: 'rims', name: 'Black mesh', blurb: 'Light forged mesh. Sharper steering feel.', cost: 0.035, min: 450, rim: 'mesh', rimColor: 0x23252a, mass: -9, grip: 1.02 },
  { id: 'turbine', slot: 'rims', name: 'Chrome turbine', blurb: 'Shiny and heavy.', cost: 0.03, min: 400, rim: 'turbine', rimColor: 0xe6e9ee, mass: 6 },
  { id: 'center', slot: 'rims', name: 'Gold centre-lock', blurb: 'Race wheels with sticky tyres.', cost: 0.05, min: 700, rim: 'center', rimColor: 0xd9a93a, mass: -7, grip: 1.04 },

  { id: 'stock', slot: 'brakes', name: 'Stock brakes', blurb: 'Fine for the school run.', cost: 0, min: 0 },
  { id: 'sport', slot: 'brakes', name: 'Sport brakes', blurb: 'Bigger discs, grippier pads.', cost: 0.035, min: 400, brake: 1.22 },
  { id: 'race', slot: 'brakes', name: 'Race brakes', blurb: 'Drilled discs. Stops on a dime.', cost: 0.07, min: 900, brake: 1.42, mass: 3 },
];

export const partsFor = (slot: TuneSlot): Part[] => PARTS.filter((p) => p.slot === slot);
export const partOf = (slot: TuneSlot, id: string | undefined): Part => PARTS.find((p) => p.slot === slot && p.id === (id ?? 'stock')) ?? PARTS.find((p) => p.slot === slot && p.id === 'stock')!;

const NO_TUNE_CLASSES = ['semi', 'trailer', 'bus', 'police', 'ambulance', 'icecream', 'taxi'];
const HEAVY = ['boxtruck', 'van', 'pickup', 'suv', 'minivan', 'limo'];
const SMALL = ['compact', 'hatch'];

/** Whether the workshop will work on this vehicle at all. */
export function tunable(spec: VehicleSpec): boolean {
  return spec.engine !== 'none' && spec.perf.power > 0 && !NO_TUNE_CLASSES.includes(spec.cls);
}

/** Why a part does not fit, or null when it does. */
export function fits(spec: VehicleSpec, p: Part): string | null {
  if (p.id === 'stock') return null;
  const bike = spec.cls === 'moto';
  if (p.slot === 'engine') {
    if (spec.cls === 'super' && p.id !== 'sport') return 'Already as much as the block can take';
    if (p.id === 'v8' && (bike || SMALL.includes(spec.cls) || spec.cls === 'super' || spec.cls === 'muscle')) return bike ? 'Does not fit a bike' : spec.cls === 'muscle' || spec.cls === 'super' ? 'Already has one' : 'Too big for the engine bay';
    if (p.id === 'turbo' && spec.cls === 'boxtruck') return 'No turbo kit for this one';
  }
  if (p.slot === 'rims' && bike && p.id === 'turbine') return 'No such wheel for bikes';
  return null;
}

/** What it costs to fit a part on this car. */
export function partPrice(spec: VehicleSpec, p: Part): number {
  if (p.id === 'stock') return 0;
  const bikeK = spec.cls === 'moto' ? 0.7 : 1;
  const heavyK = HEAVY.includes(spec.cls) ? 1.15 : 1;
  return Math.max(p.min * bikeK, Math.round((vehiclePrice(spec) * p.cost * bikeK * heavyK) / 10) * 10);
}

/** Price of a respray. */
export function paintPrice(spec: VehicleSpec): number {
  return Math.max(200, Math.round((vehiclePrice(spec) * 0.025) / 10) * 10 + 80 * vehicleTier(spec));
}

/** Price of restoring a car to as new from its current health (0 when it is fine). */
export function repairPrice(spec: VehicleSpec, health: number): number {
  const lost = Math.max(0, Math.min(100, 100 - health)) / 100;
  if (lost <= 0.005) return 0;
  return Math.max(25, Math.round((vehiclePrice(spec) * 0.35 * lost) / 5) * 5);
}

/** Keeps only known parts (also used to sanitise saves). */
export const cleanTune = (t: unknown): Tune => {
  const o: Tune = {};
  const r = (t && typeof t === 'object' ? t : {}) as Record<string, unknown>;
  for (const s of SLOTS) {
    const id = r[s];
    if (typeof id === 'string' && id !== 'stock' && partsFor(s).some((p) => p.id === id)) o[s] = id;
  }
  return o;
};
const clean = cleanTune;
export const isStock = (t: Tune | undefined): boolean => Object.keys(clean(t)).length === 0;
/** Stable text for a tune, used as a model cache key. */
export const tuneKey = (t: Tune | undefined): string => {
  const c = clean(t);
  return SLOTS.map((s) => c[s] ?? '-').join('/');
};

/** The stock spec behind any spec (tuned or not). */
export const stockOf = (spec: VehicleSpec): VehicleSpec => VEHICLE_BY_ID[spec.id] ?? spec;

/** Factory exhaust behaviour: pops come with the fast cars. */
export function stockPops(spec: VehicleSpec): 0 | 1 | 2 {
  if (spec.cls === 'super') return 2;
  if (spec.cls === 'sports') return 1;
  return 0;
}

/** Pops (0–2) a car makes with this tune. */
export function popsOf(spec: VehicleSpec): 0 | 1 | 2 {
  const mod = partOf('exhaust', spec.tune?.exhaust).pops ?? 0;
  return Math.max(stockPops(stockOf(spec)), mod) as 0 | 1 | 2;
}

/** How loud the exhaust is compared to stock (1 = stock). */
export function loudness(spec: VehicleSpec): number {
  return (partOf('engine', spec.tune?.engine).loud ?? 1) * (partOf('exhaust', spec.tune?.exhaust).loud ?? 1);
}

/** Engine sound family for the audio, which an engine swap changes. */
export function soundKind(spec: VehicleSpec, fallback: 'super' | 'muscle' | 'small' | 'truck' | 'car'): 'super' | 'muscle' | 'small' | 'truck' | 'car' {
  switch (spec.tune?.engine) {
    case 'v8':
      return 'muscle';
    case 'turbo':
      return fallback === 'small' ? 'car' : fallback === 'car' ? 'super' : fallback;
    default:
      return fallback;
  }
}

/** The spec a tuned car drives and renders with. Never mutates the stock one. */
export function applyTune(stock: VehicleSpec, tune: Tune | undefined): VehicleSpec {
  const t = clean(tune);
  if (!Object.keys(t).length || !tunable(stock)) return stock;
  let power = 1;
  let top = 1;
  let brake = 1;
  let grip = 1;
  let mass = 0;
  let rim = stock.rim;
  let rimColor = stock.rimColor;
  for (const s of SLOTS) {
    const p = partOf(s, t[s]);
    if (fits(stock, p)) continue;
    power *= p.power ?? 1;
    top *= p.top ?? 1;
    brake *= p.brake ?? 1;
    grip *= p.grip ?? 1;
    mass += p.mass ?? 0;
    if (p.rim) {
      rim = p.rim;
      rimColor = p.rimColor ?? rimColor;
    }
  }
  const pf = stock.perf;
  return {
    ...stock,
    rim,
    rimColor,
    tune: t,
    perf: { ...pf, power: pf.power * power, top: pf.top * top, brake: pf.brake * brake, grip: pf.grip * grip, mass: pf.mass + mass },
  };
}

export interface TuneStat {
  label: string;
  /** Bar fill 0..1 against the best stock road car. */
  value: number;
  text: string;
}

/** Headline numbers of a spec, as bars, for the garage panel. */
export function tuneStats(spec: VehicleSpec): TuneStat[] {
  const p = spec.perf;
  const k = (v: number, max: number) => Math.max(0.04, Math.min(1, v / max));
  const accel = (p.power * 1000) / p.mass;
  return [
    { label: 'Top speed', value: k(p.top, 75), text: `${Math.round(p.top * 3.6)} km/h` },
    { label: 'Acceleration', value: k(accel, 420), text: `${(accel / 10).toFixed(0)} pts` },
    { label: 'Braking', value: k(p.brake, 12), text: `${p.brake.toFixed(1)} m/s²` },
    { label: 'Weight', value: k(p.mass, 2400), text: `${Math.round(p.mass)} kg` },
    { label: 'Grip', value: k(p.grip, 1.6), text: p.grip.toFixed(2) },
  ];
}

/** Where the exhaust tips are, in the car's local frame (x left, z forward). */
export function exhaustTips(spec: VehicleSpec): { x: number; y: number; z: number }[] {
  const zr = -spec.length / 2;
  if (spec.cls === 'moto') return [{ x: -0.2, y: 0.35, z: zr + 0.1 }];
  if (spec.extras.includes('quadExhaust')) return [0.28, 0.4, -0.28, -0.4].map((x) => ({ x, y: 0.3, z: zr }));
  return [0.5, -0.5].map((x) => ({ x, y: 0.3, z: zr }));
}

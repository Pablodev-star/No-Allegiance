import type { CityData, Structure, StructureKind } from '@/world/map/types';
import type { PlaceRef } from '@/data/missions';
import { CAUSEWAY, PADDOCK } from '@/world/rally/track';

/**
 * Named places the story refers to. Each finds a building by kind and sign
 * (the nearest one to a hint point, so the story survives small map changes)
 * and stands in front of it, or names a landmark or a raw point.
 */
interface PlaceDef {
  kind?: StructureKind;
  sign?: string;
  /** Hint: the building nearest this point wins. */
  near: { x: number; z: number };
  /** Metres out from the front wall (negative: behind the building). */
  out?: number;
  /** Metres to the side, along the front wall. */
  side?: number;
}

const P: Record<string, PlaceDef> = {
  arrival: { near: { x: 236, z: 414 } },
  dez: { kind: 'workshop', sign: 'GARAGE', near: { x: -419, z: 394 }, out: 4 },
  dezNear: { kind: 'workshop', sign: 'GARAGE', near: { x: -419, z: 394 }, out: 26 },
  dezSide: { kind: 'workshop', sign: 'GARAGE', near: { x: -419, z: 394 }, out: 4, side: -7 },
  hotelPalms: { kind: 'hotel', sign: 'HOTEL PALMS', near: { x: 163, z: 355 }, out: 9 },
  truckStop: { kind: 'diner', sign: 'TRUCK STOP DINER', near: { x: -324, z: -414 }, out: 4 },
  truckStopRoad: { kind: 'diner', sign: 'TRUCK STOP DINER', near: { x: -324, z: -414 }, out: 20 },
  palmHouse: { kind: 'house', near: { x: 148, z: -373 }, out: 3 },
  hangar: { kind: 'hangar', sign: 'CUTTER FIELD', near: { x: 311, z: -586 }, out: -3 },
  cutter: { near: { x: 320, z: -612 } },
  runway: { near: { x: 135, z: -706 } },
  coldStorage: { kind: 'warehouse', sign: 'COLD STORAGE', near: { x: 484, z: -20 }, out: 4 },
  coldStorageLot: { kind: 'warehouse', sign: 'COLD STORAGE', near: { x: 484, z: -20 }, out: 11, side: 6 },
  ninaStart: { kind: 'warehouse', sign: 'COLD STORAGE', near: { x: 484, z: -20 }, out: 18 },
  r9Warehouse: { kind: 'warehouse', near: { x: -285, z: -269 }, out: 8 },
  kiki: { kind: 'mall', near: { x: -362, z: 104 }, out: 14 },
  kikiGrid: { kind: 'mall', near: { x: -362, z: 104 }, out: 22, side: 8 },
  kikiNight: { kind: 'canopy', sign: 'DIESEL', near: { x: -298, z: -456 }, out: 6 },
  kikiHarbor: { kind: 'market', sign: 'FISH MARKET', near: { x: 484, z: -128 }, out: 5 },
  marina: { near: { x: 600, z: 640 } },
  pelicanDock: { near: { x: 560, z: 660 } },
  lighthouse: { kind: 'lighthouse', near: { x: 744, z: 316 }, out: 8 },
  hideout: { kind: 'motel', sign: 'CORAL MOTEL', near: { x: -170, z: 173 }, out: 4 },
  club: { kind: 'bar', sign: 'CLUB', near: { x: 411, z: -20 }, out: 3 },
  bank: { kind: 'townhouse', sign: 'BANK', near: { x: 367, z: -8 }, out: 4 },
  bankFront: { kind: 'townhouse', sign: 'BANK', near: { x: 367, z: -8 }, out: 6 },
  bankBack: { kind: 'townhouse', sign: 'BANK', near: { x: 367, z: -8 }, out: -4 },
  bankCross: { kind: 'townhouse', sign: 'BANK', near: { x: 367, z: -8 }, out: 24, side: 6 },
  harborYard: { near: { x: 505, z: -112 } },
  ortegaYard: { kind: 'warehouse', near: { x: 502, z: 98 }, out: 7 },
  pizza: { kind: 'restaurant', sign: 'PIZZA', near: { x: -5, z: -63 }, out: 3 },
  pizzaCurb: { kind: 'restaurant', sign: 'PIZZA', near: { x: -5, z: -63 }, out: 6, side: 4 },
  townHall: { kind: 'civic', near: { x: 94, z: 2 }, out: 6 },
  school: { kind: 'school', near: { x: 330, z: -78 }, out: 6 },
  fireStation: { kind: 'fire', near: { x: 200, z: 128 }, out: 8 },
  exportA: { kind: 'garage', near: { x: 147, z: -382 }, out: 4 },
  exportB: { kind: 'garage', near: { x: 65, z: 130 }, out: 4 },
  exportC: { kind: 'garage', near: { x: 630, z: 256 }, out: 4 },
  // Dez's lesson: a beater on the street and a lap of the Flats.
  lessonCar: { kind: 'workshop', sign: 'GARAGE', near: { x: -419, z: 394 }, out: 14, side: 9 },
  // Word on the street.
  rosa: { kind: 'bar', sign: 'TAVERN', near: { x: 421, z: -67 }, out: 3 },
  marlin: { kind: 'motel', sign: 'OFFICE', near: { x: -179, z: -450 }, out: 3 },
  docks: { near: { x: 505, z: -150 } },
  // Repossessions.
  repoA: { kind: 'house', near: { x: 190, z: -300 }, out: 5 },
  repoB: { kind: 'house', near: { x: -60, z: -420 }, out: 5 },
  repoLot: { kind: 'diner', sign: 'TRUCK STOP DINER', near: { x: -324, z: -414 }, out: 16, side: -10 },
  // Gravel Point rally park.
  rallyGate: { near: { x: CAUSEWAY.x0 + 6, z: CAUSEWAY.z } },
  rallyPad: { near: { x: PADDOCK.x + 22, z: PADDOCK.z - 4 } },
  kikiRally: { near: { x: PADDOCK.x - 26, z: PADDOCK.z + 4 } },
  rookRally: { near: { x: PADDOCK.x - 6, z: PADDOCK.z + 8 } },
  owlCar: { near: { x: PADDOCK.x + 6, z: PADDOCK.z + 4 } },
  // Race gates (snapped onto the nearest road lane at runtime).
  race1a: { near: { x: -240, z: 40 } },
  race1b: { near: { x: -240, z: -160 } },
  race1c: { near: { x: -110, z: -45 } },
  race1d: { near: { x: 110, z: -40 } },
  race1e: { near: { x: 150, z: 110 } },
  race1f: { near: { x: 40, z: 395 } },
  race1g: { near: { x: -240, z: 360 } },
  race2a: { near: { x: -240, z: -560 } },
  race2b: { near: { x: -240, z: -330 } },
  race2c: { near: { x: -240, z: -120 } },
  race2d: { near: { x: -240, z: 120 } },
  race2e: { near: { x: -240, z: 330 } },
  race3a: { near: { x: 450, z: -260 } },
  race3b: { near: { x: 450, z: -40 } },
  race3c: { near: { x: 450, z: 140 } },
  race3d: { near: { x: 560, z: 190 } },
  race3e: { near: { x: 650, z: 260 } },
  race3f: { near: { x: 520, z: 320 } },
};

export interface Spot {
  x: number;
  z: number;
  /** Faces out of the building (towards the street). */
  yaw: number;
  /** The building it belongs to. */
  s?: Structure;
}

const cache = new WeakMap<CityData, Map<string, Spot>>();

function structureFor(city: CityData, d: PlaceDef): Structure | undefined {
  let best: Structure | undefined;
  let bd = Infinity;
  for (const s of city.structures) {
    if (d.kind && s.kind !== d.kind) continue;
    if (d.sign && s.sign?.text !== d.sign) continue;
    const dd = Math.hypot(s.x - d.near.x, s.z - d.near.z);
    if (dd < bd) {
      bd = dd;
      best = s;
    }
  }
  return bd < 120 ? best : undefined;
}

/** Where a named place (or a raw point) is. Unknown names fall back to the city spawn. */
export function placeSpot(city: CityData, ref: PlaceRef): Spot {
  if (typeof ref !== 'string') return { x: ref.x, z: ref.z, yaw: 0 };
  let m = cache.get(city);
  if (!m) cache.set(city, (m = new Map()));
  const hit = m.get(ref);
  if (hit) return hit;
  const d = P[ref];
  let spot: Spot;
  if (!d) spot = { x: city.spawn.x, z: city.spawn.z, yaw: 0 };
  else if (!d.kind) spot = { x: d.near.x, z: d.near.z, yaw: 0 };
  else {
    const s = structureFor(city, d);
    if (!s) spot = { x: d.near.x, z: d.near.z, yaw: 0 };
    else {
      const out = d.out ?? 4;
      const k = out >= 0 ? s.d / 2 + out : -(s.d / 2) + out;
      const side = d.side ?? 0;
      const sn = Math.sin(s.rot);
      const cs = Math.cos(s.rot);
      spot = { x: s.x + sn * k + cs * side, z: s.z + cs * k - sn * side, yaw: out >= 0 ? s.rot : s.rot + Math.PI, s };
    }
  }
  m.set(ref, spot);
  return spot;
}

export const PLACE_NAMES = Object.keys(P);

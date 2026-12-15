/**
 * Solmera International (Westreach): the shared plan. The map generator lays
 * the pavement from it, the terminal module builds the building, interior and
 * jetways on it, and flights taxi along its lanes.
 *
 * Axes as everywhere: +x east, +z south. The runway runs east–west north of
 * the terminal; the gates face north onto the apron.
 */

export const INTL = {
  runway: { x0: -1940, x1: -1060, z: -660, w: 45 },
  /** Parallel taxiway, and the three links onto the runway. */
  taxiway: { x0: -1900, x1: -1100, z: -600, w: 20 },
  links: [-1890, -1500, -1110],
  /** Lane behind the stands (pushback ends here). */
  taxilane: { x0: -1600, x1: -1200, z: -540, w: 16 },
  apron: { x0: -1610, x1: -1190, z0: -585, z1: -446 },
  /** The building: a landside hall (south) and a long airside concourse (north). */
  hall: { x0: -1450, x1: -1350, z0: -414, z1: -356 },
  concourse: { x0: -1540, x1: -1260, z0: -446, z1: -414 },
  /** Where the security line runs across the hall. */
  securityZ: -396,
  /** Gate doors in the concourse's north wall. */
  gates: [-1515, -1469, -1423, -1377, -1331, -1285],
  /** Height of the terminal hall. */
  height: 10,
  tower: { x: -1640, z: -470 },
  parking: { x0: -1540, x1: -1260, z0: -332, z1: -256 },
} as const;

/** Gate n's stand: the parked airliner's centre (nose south), its door and the jetway cab. */
export function gateStand(n: number): { x: number; z: number; yaw: number; door: { x: number; z: number }; cab: { x: number; z: number } } {
  const gx = INTL.gates[n];
  const z = -476.8;
  return { x: gx - 9, z, yaw: 0, door: { x: gx - 6.2, z: z + 14.35 }, cab: { x: gx - 4.4, z: z + 14.35 } };
}

export const GATE_NAMES = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6'];

/** Aurelia Regional's single stand (no jetway: airstairs), and its little terminal. */
export const AURELIA_AIRPORT = {
  runway: { x0: 1530, x1: 2300, z: 570, w: 34 },
  taxiway: { x0: 1560, x1: 2270, z: 520, w: 16 },
  links: [1570, 2260],
  apron: { x0: 1760, x1: 2000, z0: 446, z1: 510 },
  terminal: { x: 1880, z: 420, w: 60, d: 22 },
  stand: { x: 1880, z: 478, yaw: Math.PI },
};

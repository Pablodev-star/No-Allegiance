import * as THREE from 'three';
import { MeshBuilder, hex, type RGB } from './MeshBuilder';
import { toon } from './Materials';

/**
 * Chunky voxel weapons, sized up ~1.5x so they read at gameplay zoom.
 * Frame: the grip is at the origin, the barrel points along +z, up is +y.
 * CharacterModel.hold() turns the hand so this lines up with the arm.
 */
type Part = [number, number, number, number, number, number, RGB];

const C = {
  steel: hex(0x2a2d33),
  dark: hex(0x16171b),
  grey: hex(0x5a5f68),
  chrome: hex(0xb8bec8),
  wood: hex(0x8a5a32),
  woodDark: hex(0x5e3a1e),
  tan: hex(0xc2a172),
  olive: hex(0x4d5a3a),
  red: hex(0xc8322a),
  redDark: hex(0x7e1d18),
  fuse: hex(0xe8d8a8),
  tape: hex(0x2e2e2e),
  ash: hex(0xd8b886),
  blade: hex(0xd6dce4),
  orange: hex(0xf29a2e),
  yellow: hex(0xf2d24a),
};

const S = 1.5;

const PARTS: Record<string, Part[]> = {
  pistol: [
    [-0.03, -0.11, -0.03, 0.03, 0.02, 0.04, C.dark], // grip
    [-0.035, 0.02, -0.05, 0.035, 0.09, 0.17, C.steel], // slide
    [-0.012, 0.035, 0.17, 0.012, 0.065, 0.19, C.dark], // muzzle
    [-0.01, -0.03, 0.03, 0.01, 0.0, 0.08, C.grey], // trigger guard
  ],
  revolver: [
    [-0.03, -0.12, -0.04, 0.03, 0.02, 0.03, C.wood],
    [-0.045, 0.0, 0.0, 0.045, 0.09, 0.08, C.chrome], // cylinder
    [-0.025, 0.04, 0.08, 0.025, 0.08, 0.26, C.chrome], // barrel
    [-0.03, 0.02, -0.05, 0.03, 0.1, 0.0, C.grey],
  ],
  smg: [
    [-0.03, -0.12, -0.02, 0.03, 0.02, 0.04, C.dark],
    [-0.04, 0.0, -0.12, 0.04, 0.1, 0.22, C.steel],
    [-0.02, 0.03, 0.22, 0.02, 0.07, 0.3, C.dark],
    [-0.025, -0.2, 0.08, 0.025, 0.0, 0.13, C.dark], // magazine
    [-0.02, 0.02, -0.26, 0.02, 0.06, -0.12, C.grey], // stock
  ],
  shotgun: [
    [-0.03, -0.1, -0.02, 0.03, 0.02, 0.05, C.woodDark],
    [-0.035, 0.0, -0.36, 0.035, 0.08, -0.02, C.wood], // stock
    [-0.04, 0.0, -0.02, 0.04, 0.09, 0.16, C.steel], // receiver
    [-0.025, 0.04, 0.16, 0.025, 0.08, 0.6, C.dark], // barrel
    [-0.035, -0.02, 0.22, 0.035, 0.04, 0.4, C.wood], // pump
  ],
  rifle: [
    [-0.03, -0.12, -0.02, 0.03, 0.02, 0.04, C.dark],
    [-0.035, -0.02, -0.38, 0.035, 0.09, -0.06, C.tan], // stock
    [-0.04, 0.0, -0.06, 0.04, 0.11, 0.24, C.tan], // receiver
    [-0.035, 0.02, 0.24, 0.035, 0.1, 0.42, C.olive], // handguard
    [-0.015, 0.045, 0.42, 0.015, 0.075, 0.58, C.dark], // barrel
    [-0.025, -0.2, 0.05, 0.025, 0.0, 0.13, C.dark], // magazine
    [-0.012, 0.11, 0.0, 0.012, 0.15, 0.2, C.dark], // carry rail
  ],
  sniper: [
    [-0.03, -0.11, -0.02, 0.03, 0.02, 0.04, C.woodDark],
    [-0.04, -0.03, -0.42, 0.04, 0.09, -0.02, C.olive],
    [-0.035, 0.0, -0.02, 0.035, 0.09, 0.3, C.olive],
    [-0.014, 0.035, 0.3, 0.014, 0.065, 0.78, C.dark],
    [-0.03, 0.1, -0.06, 0.03, 0.16, 0.2, C.dark], // scope
    [-0.035, 0.095, 0.2, 0.035, 0.17, 0.24, C.dark],
    [-0.01, -0.12, 0.5, 0.01, 0.0, 0.52, C.dark], // bipod
  ],
  bat: [
    [-0.025, -0.05, -0.08, 0.025, 0.0, 0.1, C.tape],
    [-0.03, -0.03, 0.1, 0.03, 0.03, 0.4, C.ash],
    [-0.045, -0.045, 0.4, 0.045, 0.045, 0.74, C.ash],
  ],
  knife: [
    [-0.02, -0.03, -0.06, 0.02, 0.03, 0.06, C.dark],
    [-0.035, -0.04, 0.06, 0.035, 0.04, 0.08, C.chrome],
    [-0.006, -0.03, 0.08, 0.006, 0.035, 0.26, C.blade],
  ],
  dynamite: [
    [-0.035, -0.035, -0.12, 0.035, 0.035, 0.12, C.red],
    [-0.04, -0.04, -0.08, 0.04, 0.04, -0.05, C.redDark],
    [-0.008, -0.008, 0.12, 0.008, 0.008, 0.2, C.fuse],
  ],
  tnt: [
    [-0.09, -0.06, -0.12, 0.09, 0.06, 0.12, C.red],
    [-0.095, -0.065, -0.03, 0.095, 0.065, 0.03, C.tape],
    [-0.04, 0.065, -0.04, 0.04, 0.09, 0.04, C.yellow], // timer
    [-0.006, 0.09, 0.0, 0.006, 0.14, 0.006, C.fuse],
  ],
};

let mat: THREE.Material | null = null;
const geos = new Map<string, THREE.BufferGeometry>();

/** Geometry for a weapon id (cached and shared; never dispose it). */
export function weaponGeometry(id: string): THREE.BufferGeometry | null {
  const parts = PARTS[id];
  if (!parts) return null;
  let g = geos.get(id);
  if (!g) {
    const mb = new MeshBuilder();
    for (const [x0, y0, z0, x1, y1, z1, c] of parts) mb.box(x0 * S, y0 * S, z0 * S, x1 * S, y1 * S, z1 * S, { color: c });
    g = mb.build();
    geos.set(id, g);
  }
  return g;
}

/** A new mesh for a weapon (or null for fists). Shares geometry and material. */
export function weaponMesh(id: string): THREE.Mesh | null {
  const g = weaponGeometry(id);
  if (!g) return null;
  mat ??= toon({ vertexColors: true });
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true;
  m.name = `weapon:${id}`;
  return m;
}

/** Muzzle offset (metres along +z from the grip) for flashes and tracers. */
export function muzzleLength(id: string): number {
  const parts = PARTS[id];
  if (!parts) return 0;
  return Math.max(...parts.map((p) => p[5])) * S;
}

export const WEAPON_MODEL_IDS = Object.keys(PARTS);

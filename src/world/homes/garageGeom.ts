import type { Structure } from '@/world/map/types';

/** Wall thickness of a home garage. */
export const GARAGE_WALL = 0.3;
/** Height of the roller door opening. */
export const GARAGE_DOOR_H = 2.5;

export interface Bay {
  /** Centre of the bay along the front (local x). */
  u: number;
  /** Width of the opening. */
  w: number;
}

/** A garage that belongs to a home (hollow, with roller doors). */
export const isHomeGarage = (s: Structure): boolean => s.kind === 'garage' && s.home !== undefined;

/** The bays of a home garage, left to right along the front (+z) face. */
export function garageBays(s: Structure): Bay[] {
  const n = Math.max(1, s.bays ?? 1);
  const t = GARAGE_WALL;
  const w = (s.w - t * (n + 1)) / n;
  const out: Bay[] = [];
  for (let i = 0; i < n; i++) out.push({ u: -s.w / 2 + t + w / 2 + i * (w + t), w });
  return out;
}

/** Solid parts (local boxes: centre, half sizes, height): back, sides and the pillars between bays. */
export function garageWalls(s: Structure): { x: number; z: number; hw: number; hd: number; h: number }[] {
  const t = GARAGE_WALL;
  const hw = s.w / 2;
  const hd = s.d / 2;
  const out = [
    { x: 0, z: -hd + t / 2, hw, hd: t / 2, h: s.h },
    { x: -hw + t / 2, z: 0, hw: t / 2, hd, h: s.h },
    { x: hw - t / 2, z: 0, hw: t / 2, hd, h: s.h },
  ];
  const bays = garageBays(s);
  for (let i = 1; i < bays.length; i++) {
    const x = (bays[i - 1].u + bays[i - 1].w / 2 + bays[i].u - bays[i].w / 2) / 2;
    out.push({ x, z: hd - 0.6, hw: t / 2, hd: 0.6, h: s.h });
  }
  return out;
}

/** World position of a local point of a structure. */
export const garageWorld = (s: Structure, lx: number, lz: number): { x: number; z: number } => {
  const c = Math.cos(s.rot);
  const n = Math.sin(s.rot);
  return { x: s.x + lx * c + lz * n, z: s.z - lx * n + lz * c };
};

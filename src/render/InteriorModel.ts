import * as THREE from 'three';
import type { Structure } from '@/world/map/types';
import type { ShopCategory } from '@/world/interiors/shops';
import { toon } from './Materials';
import { weaponMesh } from './WeaponModels';
import { Rng } from '@/core/math';
import { lootMesh } from './interior/HomeModel';

import { Boxes, plaque, ROOM_CUT_Y, type LocalBox } from './interior/IKit';

export { ROOM_CUT_Y, type LocalBox };

export interface InteriorLayout {
  group: THREE.Group;
  mat: THREE.MeshToonMaterial;
  /** Swaps the OPEN / CLOSED plaque. */
  setOpen(open: boolean): void;
  solids: LocalBox[];
  /** Where the clerk stands, and which way they face (local). */
  clerk: { x: number; z: number; face: number };
  /** Where the customer stands to be served. */
  till: { x: number; z: number };
  /** Spots for customers (local). */
  spots: { x: number; z: number; face: number }[];
  /** Door centre on the front wall (local x). */
  doorX: number;
  walls: { mesh: THREE.Mesh; nx: number; nz: number; low: number; high: number }[];
  /** Raises the walls you look towards (view direction in the local frame). */
  raise(fx: number, fz: number): void;
  dispose(): void;
  /** Banks: guard posts, the vault door and the CCTV cameras. */
  guards?: { x: number; z: number; face: number }[];
  vault?: { x: number; z: number; face: number };
  cams?: THREE.Object3D[];
  /** Animates what moves (cameras sweeping). */
  update?(t: number): void;
}

const FLOORS: Record<ShopCategory, [number, number]> = {
  guns: [0x4a4038, 0x3a322c],
  pawn: [0x6b5a48, 0x5a4a3a],
  fireworks: [0xd8d0c0, 0xc04040],
  mart: [0xe8e8e0, 0xc8d0d8],
  pharmacy: [0xf0f2f2, 0xcfe0dc],
  hardware: [0xb0aaa0, 0x8f8a80],
  food: [0xe8dcc8, 0xb84a3a],
  cafe: [0xd8c0a0, 0x8a6a4a],
  bar: [0x4a3020, 0x3a2418],
  office: [0xc8ccd0, 0xa8b0b8],
  bank: [0xe8e2d6, 0xc8bca8],
  jewelry: [0x2a2430, 0x3a3240],
  cars: [0xd8d8d8, 0xb8bcc2],
  retail: [0xe0d8cc, 0xc8bca8],
};

const WALL = 0xece4d6;
const WOOD = 0x8a5a3a;
const DARK_WOOD = 0x5a3a26;
const STEEL = 0x9aa0a8;
const COUNTER = 0xd8d0c4;

const Y_AXIS = new THREE.Vector3(0, 1, 0);
/** A gun lying on its side, barrel along x. */
function lay(m: THREE.Object3D): void {
  m.rotation.set(0, 0, Math.PI / 2);
  m.rotateOnWorldAxis(Y_AXIS, Math.PI / 2);
}

let OPEN_TEX: THREE.CanvasTexture | null = null;
let CLOSED_TEX: THREE.CanvasTexture | null = null;

/**
 * Builds the inside of a shop, bar or restaurant in the building's local frame
 * (front = +z, door on the front wall). Low walls only: the shell above is cut
 * away by the room cutaway while the player is inside.
 */
export function buildInterior(s: Structure, cat: ShopCategory): InteriorLayout {
  const rng = new Rng(s.seed * 31 + 7);
  const hw = s.w / 2;
  const hd = s.d / 2;
  const B = new Boxes();
  const solids: LocalBox[] = [];
  const solid = (x: number, z: number, w: number, d: number, h: number) => solids.push({ x, z, hw: w / 2, hd: d / 2, h });
  const sfw = s.w * (s.kind === 'diner' ? 0.85 : 0.72);
  const doorX = s.kind === 'strip' ? sfw / 2 - 1 : 0;
  const [f0, f1] = FLOORS[cat];

  // Floor: base plus a checker of tiles near the door / a runner.
  B.box(0, 0, 0, s.w - 0.2, 0.05, s.d - 0.2, f0);
  const tile = 1.2;
  for (let x = -hw + 0.7; x < hw - 0.6; x += tile)
    for (let z = -hd + 0.7; z < hd - 0.6; z += tile) {
      if ((Math.round((x + hw) / tile) + Math.round((z + hd) / tile)) % 2) B.box(x, 0.05, z, tile, 0.005, tile, f1);
    }
  // Walls with a skirting board and a door gap. Each is its own mesh: the
  // ones you look towards rise to full height, the near ones stay low.
  const t = 0.14;
  const wallDefs: { x: number; z: number; w: number; d: number; nx: number; nz: number; y0?: number }[] = [
    { x: 0, z: -hd + 0.1, w: s.w - 0.2, d: t, nx: 0, nz: -1 },
    { x: -hw + 0.1, z: 0, w: t, d: s.d - 0.2, nx: -1, nz: 0 },
    { x: hw - 0.1, z: 0, w: t, d: s.d - 0.2, nx: 1, nz: 0 },
  ];
  const gap = 1.4;
  const lw = doorX - gap / 2 - (-hw + 0.1);
  const rw = hw - 0.1 - (doorX + gap / 2);
  if (lw > 0.05) wallDefs.push({ x: -hw + 0.1 + lw / 2, z: hd - 0.1, w: lw, d: t, nx: 0, nz: 1 });
  if (rw > 0.05) wallDefs.push({ x: doorX + gap / 2 + rw / 2, z: hd - 0.1, w: rw, d: t, nx: 0, nz: 1 });
  wallDefs.push({ x: doorX, z: hd - 0.1, w: gap, d: t, nx: 0, nz: 1, y0: 2.4 });
  for (const [x, z, w, d] of [[0, -hd + 0.2, s.w - 0.3, 0.04], [-hw + 0.2, 0, 0.04, s.d - 0.3], [hw - 0.2, 0, 0.04, s.d - 0.3]] as const) B.box(x, 0, z, w, 0.16, d, DARK_WOOD);
  // Door mat.
  B.box(doorX, 0.05, hd - 0.9, 1.4, 0.02, 0.9, 0x3a3a40);

  // Counter in a back corner, away from the door.
  const side = doorX > 0 ? -1 : rng.chance(0.5) ? -1 : 1;
  const cw = Math.min(4.2, s.w * 0.32);
  const cx = side * (hw - 0.9 - cw / 2);
  const cz = -hd + 2.3;
  B.box(cx, 0, cz, cw, 1.0, 0.7, cat === 'bar' ? DARK_WOOD : COUNTER);
  B.box(cx, 1.0, cz, cw + 0.1, 0.06, 0.8, cat === 'bar' ? WOOD : 0x6a6a72);
  B.box(cx - side * (cw / 2 - 0.4), 1.06, cz, 0.45, 0.3, 0.35, 0x2a2a30); // till
  B.box(cx + side * (cw / 2 + 0.05), 0, cz - 0.75, 0.1, 1.0, 0.8, cat === 'bar' ? DARK_WOOD : COUNTER); // return
  solid(cx, cz - 0.05, cw + 0.2, 0.9, 1.1);
  const clerk = { x: cx, z: cz - 1.0, face: 0 };
  const till = { x: cx, z: cz + 1.0 };
  // Shelf behind the counter (kept off the cut band).
  B.box(cx, 0, -hd + 0.65, cw, 1.1, 0.4, WOOD);
  for (let i = 0; i < 6; i++) B.box(cx - cw / 2 + 0.35 + (i * (cw - 0.7)) / 5, 1.1, -hd + 0.65, 0.22, 0.28 + rng.next() * 0.2, 0.22, rng.pick([0xd94848, 0x2f6fb5, 0xffd24a, 0x3f9b62, 0xf6f2ea]));
  solid(cx, -hd + 0.65, cw, 0.5, 1.2);

  // The shop floor: from the counter's far edge to the other wall.
  const x0 = side < 0 ? cx + cw / 2 + 1.4 : -hw + 1.2;
  const x1 = side < 0 ? hw - 1.2 : cx - cw / 2 - 1.4;
  const z0 = -hd + 1.4;
  const z1 = hd - 2.2;
  const spots: { x: number; z: number; face: number }[] = [];
  const display: THREE.Object3D[] = [];
  const jewels: THREE.Object3D[] = [];
  const jewelMat = toon({ vertexColors: true });
  const goods = [0xd94848, 0x2f6fb5, 0xffd24a, 0x3f9b62, 0xe06a8a, 0xf6f2ea, 0xff9a3a, 0x7a4fb0];

  const gondolas = (h: number, colors: number[]) => {
    for (let x = x0 + 0.4; x <= x1 - 0.4; x += 2.3) {
      const len = z1 - z0 - 0.6;
      if (len < 1.5) break;
      const zc = (z0 + z1) / 2 - 0.2;
      B.box(x, 0, zc, 0.8, 0.12, len, 0x6a6a72);
      B.box(x, 0.12, zc, 0.12, h - 0.12, len, STEEL);
      for (const sh of [0.35, 0.8, 1.25].filter((y) => y < h - 0.1)) {
        B.box(x, sh, zc, 0.8, 0.04, len, 0xd8d8d8);
        for (let z = zc - len / 2 + 0.2; z < zc + len / 2 - 0.2; z += 0.32)
          for (const sx of [-0.25, 0.25]) if (rng.chance(0.85)) B.box(x + sx, sh + 0.04, z, 0.22, 0.14 + rng.next() * 0.18, 0.24, rng.pick(colors));
      }
      solid(x, zc, 0.9, len + 0.1, h);
      spots.push({ x: x + 0.9, z: zc + (rng.next() - 0.5) * len * 0.6, face: -Math.PI / 2 });
    }
  };
  const tables = (stools: boolean) => {
    for (let x = x0 + 0.6; x <= x1 - 0.6; x += 2.6)
      for (let z = z0 + 0.6; z <= z1 - 0.4; z += 2.4) {
        B.box(x, 0, z, 0.12, 0.72, 0.12, STEEL);
        B.box(x, 0.72, z, 1.0, 0.06, 1.0, cat === 'food' ? 0xf6f2ea : WOOD);
        for (const [dx, dz] of [[-0.85, 0], [0.85, 0]]) B.box(x + dx, 0, z + dz, 0.45, stools ? 0.75 : 0.45, 0.45, cat === 'food' ? 0xd94848 : DARK_WOOD);
        solid(x, z, 1.1, 1.1, 0.8);
        spots.push({ x: x - 0.85, z, face: Math.PI / 2 });
      }
  };

  switch (cat) {
    case 'mart':
    case 'pharmacy':
    case 'retail':
    case 'hardware':
    case 'fireworks':
    case 'pawn': {
      const pal = cat === 'pharmacy' ? [0xffffff, 0x2f8f6f, 0xd94848, 0x5ab8ff] : cat === 'fireworks' ? [0xd94848, 0xffd24a, 0x2f6fb5, 0xff9a3a] : cat === 'hardware' ? [0xd94848, 0xffd24a, 0x6a6a72, 0x2f3540] : goods;
      gondolas(cat === 'pawn' ? 1.2 : 1.6, pal);
      if (cat === 'mart') {
        // Drinks fridges along the back wall, lit from inside.
        for (let x = x0; x < x1 - 1; x += 1.3) {
          B.box(x + 0.6, 0, -hd + 0.65, 1.2, 1.1, 0.6, 0xe8eef2);
          B.box(x + 0.6, 0.15, -hd + 0.96, 1.05, 0.85, 0.02, 0x9fd8f0);
        }
        solid((x0 + x1) / 2, -hd + 0.65, x1 - x0, 0.7, 1.2);
      }
      if (cat === 'pawn') {
        for (const [i, id] of ['revolver', 'pistol', 'knife', 'bat'].entries()) {
          const m = weaponMesh(id)!;
          m.position.set(cx - cw / 2 + 0.5 + i * (cw - 1) / 3, 1.08, cz + 0.1);
          lay(m);
          display.push(m);
        }
      }
      break;
    }
    case 'guns': {
      // Glass cases with pistols inside, rifles racked on the back wall.
      for (let x = x0 + 0.6; x <= x1 - 0.6; x += 2.4) {
        const z = (z0 + z1) / 2;
        B.box(x, 0, z, 1.8, 0.85, 0.8, DARK_WOOD);
        B.box(x, 0.85, z, 1.8, 0.04, 0.8, 0xbfe4f0);
        solid(x, z, 1.9, 0.9, 0.95);
        spots.push({ x, z: z + 1.0, face: Math.PI });
        for (const [k, id] of (['pistol', 'revolver'] as const).entries()) {
          const m = weaponMesh(id)!;
          m.position.set(x - 0.4 + k * 0.8, 0.9, z);
          lay(m);
          display.push(m);
        }
      }
      B.box((x0 + x1) / 2, 0, -hd + 0.62, x1 - x0, 1.05, 0.3, WOOD);
      solid((x0 + x1) / 2, -hd + 0.62, x1 - x0, 0.4, 1.1);
      const racks = ['rifle', 'shotgun', 'smg', 'sniper'];
      let k = 0;
      for (let x = x0 + 0.4; x < x1 - 0.3; x += 0.9) {
        const m = weaponMesh(racks[k++ % racks.length])!;
        m.position.set(x, 0.62, -hd + 0.82);
        m.rotation.set(-Math.PI / 2 + 0.12, 0, 0);
        m.rotateOnWorldAxis(Y_AXIS, Math.PI / 2);
        display.push(m);
      }
      break;
    }
    case 'food':
    case 'cafe':
      tables(cat === 'cafe');
      // Pass-through to the kitchen behind the counter.
      B.box(cx, 0, -hd + 1.25, cw, 0.95, 0.5, STEEL);
      if (cat === 'cafe') {
        // Espresso machine and a glass pastry case on the counter.
        const ex = cx + side * (cw / 2 - 0.45);
        B.box(ex, 1.06, cz - 0.1, 0.55, 0.38, 0.4, 0xc8ccd0);
        B.box(ex, 1.44, cz - 0.1, 0.5, 0.04, 0.36, 0x2a2a30);
        for (const dx of [-0.12, 0.12]) B.cyl(ex + dx, 1.06, cz + 0.16, 0.04, 0.04, 0.1, 0xf6f2ea, 6);
        const px = cx - side * 0.2;
        B.box(px, 1.06, cz + 0.05, 1.0, 0.04, 0.6, 0xe8e0d0);
        for (let i = 0; i < 4; i++) B.cyl(px - 0.36 + i * 0.24, 1.1, cz + 0.05, 0.08, 0.07, 0.07, rng.pick([0xc9884a, 0xe8c070, 0x8a5a3a, 0xf2a0b0]), 8);
        B.box(px, 1.1, cz + 0.33, 1.0, 0.3, 0.02, 0xbfe6ff);
      } else {
        // Napkin holders and sauce bottles on the counter.
        for (let i = 0; i < 3; i++) B.cyl(cx - cw / 2 + 0.6 + i * 0.25, 1.06, cz + 0.2, 0.035, 0.03, 0.16, [0xd94848, 0xf2c14a, 0x6b3a1a][i], 6);
      }
      // Potted plants by the door and a menu board on the back counter.
      for (const px of [doorX - 1.3, doorX + 1.3]) {
        if (Math.abs(px) > hw - 0.5) continue;
        B.cyl(px, 0.05, hd - 0.55, 0.22, 0.17, 0.4, 0xb8643a, 8);
        B.cyl(px, 0.45, hd - 0.55, 0.32, 0.08, 0.7, 0x3f8a4a, 7);
      }
      B.box(cx, 1.1, -hd + 0.5, Math.min(cw, 1.8), 0.02, 0.05, 0x1f1f26);
      break;
    case 'bar': {
      // Round stools with a brass foot rail along the bar.
      for (let i = 0; i < Math.floor(cw / 0.8); i++) {
        const x = cx - cw / 2 + 0.4 + i * 0.8;
        B.cyl(x, 0, cz + 0.85, 0.05, 0.05, 0.72, STEEL, 6);
        B.cyl(x, 0.05, cz + 0.85, 0.18, 0.18, 0.03, STEEL, 8);
        B.cyl(x, 0.72, cz + 0.85, 0.21, 0.21, 0.08, 0xb02a2a, 10);
        spots.push({ x, z: cz + 1.2, face: Math.PI });
      }
      B.box(cx, 0.16, cz + 0.42, cw, 0.05, 0.05, 0xd8a640);
      // Beer taps, a glass rack and a bowl of limes on the bar top.
      for (let i = 0; i < 4; i++) {
        const tx = cx - 0.45 + i * 0.3;
        B.cyl(tx, 1.06, cz - 0.15, 0.03, 0.03, 0.28, 0xd8a640, 6);
        B.box(tx, 1.3, cz - 0.1, 0.05, 0.12, 0.05, [0xf2c14a, 0x1f1f26, 0xd94848, 0x3f9b62][i]);
      }
      for (let i = 0; i < 5; i++) B.cyl(cx + side * (cw / 2 - 0.3) - side * i * 0.12, 1.06, cz + 0.15, 0.04, 0.035, 0.12, 0xcfe8f0, 6);
      B.cyl(cx - side * (cw / 2 - 0.35), 1.06, cz + 0.1, 0.12, 0.08, 0.08, 0xe8e0d0, 8);
      for (let i = 0; i < 3; i++) B.cyl(cx - side * (cw / 2 - 0.35) + (i - 1) * 0.06, 1.12, cz + 0.1, 0.035, 0.035, 0.05, 0x7ac043, 6);
      // A second row of bottles on the back bar.
      for (let i = 0; i < 9; i++) B.cyl(cx - cw / 2 + 0.25 + (i * (cw - 0.5)) / 8, 0.72, -hd + 0.86, 0.045, 0.035, 0.3, rng.pick([0x3f7a3a, 0x8a4a1a, 0xd8c8a0, 0x2a4a8a, 0xb02a2a]), 6);
      tables(true);
      // A pool table if there's room: cloth, rails, pockets, balls and cues.
      if (x1 - x0 > 5) {
        const px = (x0 + x1) / 2;
        const pz = z1 - 0.6;
        for (const [lx, lz] of [[-0.55, -1.05], [0.55, -1.05], [-0.55, 1.05], [0.55, 1.05]]) B.box(px + lx, 0, pz + lz, 0.16, 0.6, 0.16, DARK_WOOD);
        B.box(px, 0.6, pz, 1.4, 0.18, 2.4, DARK_WOOD);
        B.box(px, 0.78, pz, 1.2, 0.04, 2.2, 0x2f8f4f);
        for (const [lx, lz] of [[-0.6, -1.1], [0.6, -1.1], [-0.6, 0], [0.6, 0], [-0.6, 1.1], [0.6, 1.1]]) B.cyl(px + lx, 0.79, pz + lz, 0.07, 0.07, 0.04, 0x15151a, 8);
        const balls = [0xf6f2ea, 0xf2c14a, 0x2f6fb5, 0xd94848, 0x5b3fa0, 0xff7a3d, 0x1f1f26, 0x3f9b62];
        for (let i = 0; i < balls.length; i++) B.box(px - 0.3 + (i % 4) * 0.12 + rng.next() * 0.3, 0.82, pz - 0.5 + Math.floor(i / 4) * 0.5 + rng.next() * 0.4, 0.06, 0.06, 0.06, balls[i]);
        B.box(px + 0.85, 0, pz + 1.3, 0.05, 1.05, 0.05, WOOD, 0.15);
        B.box(px + 0.95, 0, pz + 1.3, 0.05, 1.05, 0.05, WOOD, -0.15);
      }
      // Jukebox against the back wall, across from the bar.
      const jx = -side * (hw - 0.75);
      if (Math.abs(jx - cx) > cw / 2 + 1) {
        B.box(jx, 0, -hd + 0.5, 0.9, 1.05, 0.5, 0x8a2a4a);
        B.box(jx, 0.25, -hd + 0.76, 0.7, 0.45, 0.02, 0xffd24a);
        B.box(jx, 0.8, -hd + 0.76, 0.6, 0.2, 0.02, 0x7ad0ff);
        solid(jx, -hd + 0.5, 1.0, 0.6, 1.1);
      }
      // Barrels in the front corner, away from the door.
      const bx = doorX > 0 ? -hw + 0.7 : hw - 0.7;
      for (const dz of [0, 0.75]) {
        B.cyl(bx, 0.05, hd - 0.75 - dz, 0.32, 0.32, 0.85, 0x7a4a28, 10);
        B.cyl(bx, 0.25, hd - 0.75 - dz, 0.335, 0.335, 0.05, 0x3a3a40, 10);
        B.cyl(bx, 0.65, hd - 0.75 - dz, 0.335, 0.335, 0.05, 0x3a3a40, 10);
      }
      solid(bx, hd - 1.12, 0.8, 1.5, 0.9);
      break;
    }
    case 'jewelry': {
      // Lit glass cases in a U, jewels on velvet; a mirror and a pair of chairs.
      const kinds = ['necklace', 'ring', 'bracelet', 'watch', 'jewels'] as const;
      let n = 0;
      for (let x = x0 + 0.6; x <= x1 - 0.6; x += 2.2)
        for (const z of [z0 + 0.6, (z0 + z1) / 2 + 0.8]) {
          if (z > z1 - 0.4) continue;
          B.box(x, 0, z, 1.6, 0.9, 0.7, 0x1a1a20);
          B.box(x, 0.9, z, 1.6, 0.02, 0.7, 0x6a2a4a);
          B.box(x, 0.92, z, 1.62, 0.36, 0.72, 0xbfe4f0);
          B.box(x, 1.28, z, 1.66, 0.04, 0.76, 0xe8c060);
          solid(x, z, 1.7, 0.8, 1.3);
          spots.push({ x, z: z + 0.85, face: Math.PI });
          for (let k = 0; k < 3; k++) {
            const m = lootMesh(kinds[n++ % kinds.length], jewelMat);
            m.position.set(x - 0.5 + k * 0.5, 0.93, z);
            display.push(m);
            jewels.push(m);
          }
        }
      B.box(x1 - 0.1, 0.4, z1 - 0.3, 0.04, 1.6, 0.7, 0xcfe8f0);
      for (const k of [-1, 1]) B.box(x1 - 1.2 + k * 0.4, 0, z1 - 0.3, 0.45, 0.48, 0.45, 0x6a2a4a);
      break;
    }
    case 'cars': {
      // A showroom desk, brochures, a coffee corner and a car on a turntable.
      const dx = (x0 + x1) / 2;
      const dz = z0 + 0.6;
      B.box(dx, 0, dz, 1.6, 0.76, 0.8, 0xf2f2f2);
      B.box(dx + 0.4, 0.76, dz - 0.15, 0.5, 0.32, 0.04, 0x15151a);
      for (const k of [-1, 1]) {
        B.box(dx + k * 0.45, 0, dz + 0.95, 0.5, 0.48, 0.5, 0xd94848);
        spots.push({ x: dx + k * 0.45, z: dz + 0.95, face: Math.PI });
      }
      solid(dx, dz, 1.7, 0.9, 0.9);
      B.box(x0 + 0.3, 0, z1 - 0.3, 0.5, 1.2, 0.4, WOOD);
      for (let i = 0; i < 6; i++) B.box(x0 + 0.3, 0.3 + (i % 3) * 0.3, z1 - 0.4 + Math.floor(i / 3) * 0.2, 0.3, 0.22, 0.03, rng.pick(goods));
      B.box(x1 - 0.4, 0, z1 - 0.5, 0.6, 0.9, 0.5, STEEL);
      B.box(x1 - 0.4, 0.9, z1 - 0.5, 0.3, 0.3, 0.25, 0x2a2a30);
      solid(x1 - 0.4, z1 - 0.5, 0.7, 0.6, 1.2);
      // Posters of the stock on the back wall.
      for (let x = x0 + 0.6; x < x1 - 0.4; x += 1.3) B.box(x, 1.3, -hd + 0.2, 1.0, 0.7, 0.03, rng.pick([0x2f6fb5, 0xd94848, 0x3f9b62, 0xffd24a]));
      break;
    }
    case 'office':
      // Teller line: a glass partition on the counter and a row of chairs.
      B.box(cx, 1.06, cz, cw, 0.1, 0.06, 0xbfe4f0);
      for (let x = x0 + 0.4; x < x1 - 0.4; x += 0.8) {
        B.box(x, 0, z1 - 0.4, 0.5, 0.45, 0.5, 0x2f6fb5);
        spots.push({ x, z: z1 - 0.4, face: Math.PI });
      }
      break;
  }
  if (!spots.length) spots.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, face: 0 });

  const mat = toon({ vertexColors: true });
  const mesh = new THREE.Mesh(B.build(), mat);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  const group = new THREE.Group();
  group.add(mesh);
  const fullH = s.floors > 1 ? 4.2 : s.h;
  const walls: InteriorLayout['walls'] = [];
  const wallGeos: THREE.BufferGeometry[] = [];
  for (const w of wallDefs) {
    const wb = new Boxes();
    wb.box(0, 0, 0, w.w, 1, w.d, WALL);
    const g = wb.build();
    wallGeos.push(g);
    const m = new THREE.Mesh(g, mat);
    m.position.set(w.x, w.y0 ?? 0, w.z);
    m.receiveShadow = true;
    group.add(m);
    const low = w.y0 ? 0 : ROOM_CUT_Y;
    const high = fullH - (w.y0 ?? 0) - 0.02;
    walls.push({ mesh: m, nx: w.nx, nz: w.nz, low, high });
    m.scale.y = low || 0.001;
    m.visible = low > 0;
  }
  for (const d of display) group.add(d);

  // OPEN / CLOSED plaque in the shop window, beside the door.
  OPEN_TEX ??= plaque('OPEN', '#2ee66c', '#0b2a14');
  CLOSED_TEX ??= plaque('CLOSED', '#5a2a2a', '#f0c0c0');
  const signMat = new THREE.MeshBasicMaterial({ map: OPEN_TEX });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.34), signMat);
  const sx = doorX + (doorX + 1.6 < hw - 0.5 ? 1.3 : -1.3);
  sign.position.set(sx, 1.75, hd + 0.13);
  group.add(sign);

  return {
    group,
    mat,
    solids,
    clerk,
    till,
    spots,
    doorX,
    walls,
    raise(fx: number, fz: number) {
      // fx/fz: the camera's view direction in the building's frame.
      for (const w of walls) {
        const far = w.nx * fx + w.nz * fz > 0.2;
        const h = far ? w.high : w.low;
        w.mesh.visible = h > 0.01;
        w.mesh.scale.y = Math.max(0.001, h);
      }
    },
    setOpen(open: boolean) {
      signMat.map = open ? OPEN_TEX : CLOSED_TEX;
    },
    dispose() {
      mesh.geometry.dispose();
      for (const j of jewels) j.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      jewelMat.dispose();
      for (const g of wallGeos) g.dispose();
      mat.dispose();
      sign.geometry.dispose();
      signMat.dispose();
    },
  };
}

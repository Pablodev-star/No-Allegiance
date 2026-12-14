import * as THREE from 'three';
import type { Structure } from '@/world/map/types';
import { Rng } from '@/core/math';
import { toon } from '../Materials';
import { FX_LAYER } from '../PixelRenderer';
import { Boxes, buildWalls, gapped, plaque, raiseWalls, type LocalBox, type WallDef } from './IKit';
import type { InteriorLayout } from '../InteriorModel';

/** Marble floor palettes: base, inlay, border. */
const MARBLES: [number, number, number][] = [
  [0xece6da, 0xd8cdb8, 0x8a6a4a],
  [0xe4e8e4, 0x9fb8a8, 0x2f5a4a],
  [0xf0f0ee, 0x2a2a30, 0x2a2a30],
  [0xe6e2ea, 0xa8b4cc, 0x2f4a6b],
  [0xf2e8dc, 0xc8a888, 0x7a3a2a],
];
const WOODS = [0x6b4a32, 0x5a3a26, 0x8a5e3c, 0x3a2a20];
const BRAND = [0x173a6b, 0x2f6b4a, 0x7a2f3a, 0x2f3540, 0x8a6a2a];
const GLASS = 0xbfe4f0;
const STEEL = 0x9aa0a8;
const DARK = 0x2a2a30;
const GOLD = 0xe8c060;

/**
 * The inside of a bank. Public lobby at the front (marble, queue ropes,
 * waiting chairs, a writing desk), a teller counter behind glass across the
 * room, and behind it the staff side: a corridor with a barred security door
 * running back to the vault, safe-deposit boxes and a manager's office.
 * Cameras watch from the corners, guards stand at the door and the corridor.
 * Mirrored, resized and recoloured per bank, so no two are the same.
 */
export function buildBank(s: Structure): InteriorLayout {
  const rng = new Rng(s.seed * 53 + 11);
  const hw = s.w / 2;
  const hd = s.d / 2;
  const B = new Boxes();
  const solids: LocalBox[] = [];
  const solid = (x: number, z: number, w: number, d: number, h: number, wall = false) => solids.push({ x, z, hw: w / 2, hd: d / 2, h, wall });
  const [m0, m1, m2] = rng.pick(MARBLES);
  const wood = rng.pick(WOODS);
  const brand = rng.pick(BRAND);
  const paint = rng.pick([0xf2ece0, 0xe8e4dc, 0xeae6ee, 0xe4ece6]);
  const side = rng.chance(0.5) ? 1 : -1; // which side the staff corridor runs down
  const pillars = s.w > 15 && rng.chance(0.7);
  const tellers = THREE.MathUtils.clamp(Math.floor((s.w - 5) / 2.6), 2, 4);
  const doorX = 0;
  const X0 = -hw + 0.17;
  const X1 = hw - 0.17;
  const Z0 = -hd + 0.17;
  const Z1 = hd - 0.17;

  // Lines that split the floor plan.
  const zCounter = Z0 + (Z1 - Z0) * rng.range(0.42, 0.5); // teller line
  const corW = 1.5;
  const xCor = side > 0 ? X1 - corW : X0 + corW; // corridor's inner wall
  const zVault = Z0 + Math.min(4.2, (zCounter - Z0) * 0.62); // vault room front wall

  // ------------------------------------------------------------ floors
  B.box(0, 0, 0, s.w - 0.2, 0.05, s.d - 0.2, m0);
  // Lobby: big marble tiles with an inlay border and a brand medallion.
  const t = 1;
  for (let x = X0 + t / 2; x < X1; x += t)
    for (let z = zCounter + t / 2; z < Z1; z += t) {
      const i = Math.round((x - X0) / t) + Math.round((z - zCounter) / t);
      if (i % 2) B.box(x, 0.05, z, t * 0.98, 0.004, t * 0.98, m1);
    }
  B.box(0, 0.054, zCounter + 0.5, s.w - 0.5, 0.004, 0.12, m2);
  B.box(0, 0.054, Z1 - 0.3, s.w - 0.5, 0.004, 0.12, m2);
  B.cyl(0, 0.052, (zCounter + Z1) / 2 + 0.3, 1.3, 1.3, 0.006, m2, 16);
  B.cyl(0, 0.056, (zCounter + Z1) / 2 + 0.3, 1.05, 1.05, 0.006, brand, 16);
  B.cyl(0, 0.06, (zCounter + Z1) / 2 + 0.3, 0.45, 0.45, 0.006, GOLD, 8);
  // Staff side: carpet; vault: steel plate.
  B.box(0, 0.05, (Z0 + zCounter) / 2, s.w - 0.4, 0.008, zCounter - Z0 - 0.1, rng.pick([0x5a6b7a, 0x6b5a5a, 0x4a5a4a, 0x7a6a5a]));
  const vx0 = side > 0 ? xCor - Math.min(6, (X1 - X0) * 0.48) : X0;
  const vx1 = side > 0 ? X1 : xCor + Math.min(6, (X1 - X0) * 0.48);
  B.box((vx0 + vx1) / 2, 0.058, (Z0 + zVault) / 2, vx1 - vx0 - 0.05, 0.01, zVault - Z0 - 0.05, 0x8a8f96);
  for (let x = vx0 + 0.5; x < vx1; x += 1) B.box(x, 0.069, (Z0 + zVault) / 2, 0.04, 0.003, zVault - Z0 - 0.1, 0x6a6e74);
  // Door mat.
  B.box(doorX, 0.06, Z1 - 0.6, 1.8, 0.02, 1.0, brand);

  // ----------------------------------------------------------- walls
  const parts: WallDef[] = [];
  const part = (x0: number, z0: number, x1: number, z1: number, gaps: { c: number; w: number }[], h = 1.15, color = paint) => {
    const alongX = Math.abs(z1 - z0) < 1e-3;
    for (const [a, b] of gapped(alongX ? x0 : z0, alongX ? x1 : z1, gaps)) {
      const c = (a + b) / 2;
      if (alongX) {
        parts.push({ x: c, z: z0, w: b - a, d: 0.16, nx: 0, nz: 0, color, h });
        solid(c, z0, b - a, 0.18, 2.8, true);
      } else {
        parts.push({ x: x0, z: c, w: 0.16, d: b - a, nx: 0, nz: 0, color, h });
        solid(x0, c, 0.18, b - a, 2.8, true);
      }
    }
  };
  // Corridor wall from the counter line back to the vault, with the security door.
  part(xCor, zVault, xCor, zCounter, [{ c: zCounter - 0.55, w: 0.95 }]);
  // Vault room front wall (thick, steel-faced) with the vault door opening.
  const vaultX = (vx0 + vx1) / 2;
  part(vx0, zVault, vx1, zVault, [{ c: vaultX, w: 2.0 }], 1.15, 0x8a8f96);
  // Manager's office on the other side of the staff area.
  const ox0 = side > 0 ? X0 : vx1 + 0.2;
  const ox1 = side > 0 ? vx0 - 0.2 : X1;
  const officeW = Math.min(4.2, (ox1 - ox0) * 0.6);
  const offX0 = side > 0 ? ox0 : ox1 - officeW;
  const offX1 = side > 0 ? ox0 + officeW : ox1;
  const offZ1 = Z0 + Math.min(3.6, zCounter - Z0 - 1.6);
  if (offX1 - offX0 > 2.4 && offZ1 - Z0 > 2.2) {
    const ox = side > 0 ? offX1 : offX0;
    part(ox, Z0, ox, offZ1, []);
    part(offX0, offZ1, offX1, offZ1, [{ c: (offX0 + offX1) / 2 + side * 0.6, w: 0.95 }]);
    // Desk, chairs, a filing cabinet and a painting.
    const dx = (offX0 + offX1) / 2;
    const dz = Z0 + 1.1;
    B.box(dx, 0, dz, 1.6, 0.76, 0.8, wood);
    B.box(dx, 0.76, dz, 1.7, 0.04, 0.86, 0x3a2418);
    B.box(dx + 0.4, 0.8, dz - 0.15, 0.5, 0.32, 0.04, 0x15151a);
    B.box(dx - 0.4, 0.8, dz, 0.3, 0.02, 0.22, 0xf6f2ea);
    B.box(dx, 0, dz - 0.75, 0.55, 1.05, 0.55, 0x2a2a30);
    for (const k of [-1, 1]) B.box(dx + k * 0.45, 0, dz + 0.95, 0.5, 0.48, 0.5, brand);
    B.box(offX0 + (side > 0 ? 0.35 : officeW - 0.35), 0, offZ1 - 0.6, 0.5, 1.3, 0.6, 0x8a8f96);
    solid(dx, dz, 1.8, 1.0, 0.9);
  }

  // ------------------------------------------------- teller counter
  // Runs across the room from the far wall to the corridor gate; glass above.
  const cx0 = side > 0 ? X0 + 0.1 : xCor + 1.15;
  const cx1 = side > 0 ? xCor - 1.15 : X1 - 0.1;
  const cw = cx1 - cx0;
  const ccx = (cx0 + cx1) / 2;
  B.box(ccx, 0, zCounter, cw, 1.08, 0.75, wood);
  B.box(ccx, 1.08, zCounter, cw + 0.08, 0.06, 0.85, m2 === DARK ? 0x3a3a40 : 0xe8e0d0);
  B.box(ccx, 0.08, zCounter + 0.38, cw, 0.12, 0.02, GOLD);
  B.box(ccx, 1.14, zCounter + 0.05, cw, 1.0, 0.04, GLASS);
  for (let i = 0; i <= tellers; i++) B.box(cx0 + (cw * i) / tellers, 1.14, zCounter + 0.05, 0.08, 1.0, 0.1, wood);
  B.box(ccx, 2.14, zCounter + 0.05, cw + 0.05, 0.14, 0.14, wood);
  solid(ccx, zCounter, cw, 0.85, 2.2);
  // Teller stations: a window slot, a screen, a cash drawer, a stool.
  const stations: number[] = [];
  for (let i = 0; i < tellers; i++) {
    const x = cx0 + (cw * (i + 0.5)) / tellers;
    stations.push(x);
    B.box(x, 1.14, zCounter + 0.08, 0.5, 0.12, 0.02, 0x15151a);
    B.box(x - 0.2, 1.14, zCounter - 0.2, 0.42, 0.3, 0.04, 0x15151a);
    B.box(x - 0.2, 1.17, zCounter - 0.18, 0.36, 0.24, 0.01, 0x23314a);
    B.box(x + 0.22, 1.0, zCounter - 0.32, 0.4, 0.08, 0.3, 0x3a3a40);
    B.cyl(x, 0, zCounter - 0.9, 0.05, 0.05, 0.62, STEEL, 6);
    B.cyl(x, 0.62, zCounter - 0.9, 0.2, 0.2, 0.06, DARK);
    // Window number plaque above.
    B.box(x, 2.0, zCounter + 0.13, 0.3, 0.12, 0.02, brand);
  }
  // Swing gate between the counter and the corridor.
  const gx = side > 0 ? xCor - 0.6 : xCor + 0.6;
  B.box(gx, 0, zCounter, 1.0, 0.95, 0.08, wood);
  B.box(gx, 0.95, zCounter, 1.04, 0.04, 0.12, 0x3a2418);
  solid(gx, zCounter, 1.0, 0.2, 1);
  const clerkX = stations[side > 0 ? stations.length - 1 : 0];
  const clerk = { x: clerkX, z: zCounter - 0.9, face: 0 };
  const till = { x: clerkX, z: zCounter + 1.0 };

  // ------------------------------------------------------- lobby
  const spots: { x: number; z: number; face: number }[] = [];
  // Queue ropes: brass posts with red velvet, zig-zagging to the counter.
  const qx0 = side > 0 ? cx0 + 0.8 : cx1 - 0.8 - Math.min(3.6, cw * 0.5);
  const qx1 = qx0 + Math.min(3.6, cw * 0.5);
  const rows = 2;
  for (let r = 0; r < rows; r++) {
    const z = zCounter + 2.0 + r * 1.1;
    for (let x = qx0; x <= qx1 + 0.01; x += (qx1 - qx0) / 3) {
      B.cyl(x, 0, z, 0.05, 0.04, 0.95, GOLD, 6);
      B.cyl(x, 0, z, 0.16, 0.16, 0.04, GOLD, 8);
    }
    B.box((qx0 + qx1) / 2, 0.82, z, qx1 - qx0, 0.05, 0.05, 0xa02a2a);
    solid((qx0 + qx1) / 2, z, qx1 - qx0, 0.12, 1, false);
    spots.push({ x: qx0 + 0.6 + r * 1.2, z: z + 0.55, face: Math.PI });
  }
  // Waiting chairs along the side wall, under a big clock face.
  const wx = side > 0 ? X1 - 0.45 : X0 + 0.45;
  for (let z = zCounter + 2.2; z < Z1 - 2.2; z += 0.75) {
    B.box(wx, 0, z, 0.5, 0.45, 0.55, brand);
    B.box(wx + side * 0.22, 0.45, z, 0.08, 0.45, 0.55, brand);
    B.box(wx, 0, z, 0.06, 0.45, 0.06, STEEL);
    spots.push({ x: wx - side * 0.1, z, face: -side * Math.PI / 2 });
  }
  solid(wx, (zCounter + Z1) / 2, 0.6, Z1 - zCounter - 4, 0.9);
  // A writing desk island with pens and slips.
  const iz = (zCounter + Z1) / 2 + 0.3;
  const ix = side > 0 ? X0 + 1.6 : X1 - 1.6;
  B.box(ix, 0, iz, 0.6, 1.0, 1.6, wood);
  B.box(ix, 1.0, iz, 0.8, 0.05, 1.8, m2 === DARK ? 0x3a3a40 : 0xe8e0d0);
  for (let k = 0; k < 4; k++) B.box(ix + (k % 2 ? 0.2 : -0.2), 1.05, iz - 0.6 + k * 0.4, 0.14, 0.01, 0.2, 0xf6f2ea);
  solid(ix, iz, 0.9, 1.9, 1.1);
  spots.push({ x: ix + side * 0.75, z: iz, face: -side * Math.PI / 2 });
  // Pillars.
  if (pillars) {
    for (const px of [-hw * 0.45, hw * 0.45])
      for (const pz of [zCounter + 2.6, Z1 - 2.4]) {
        if (Math.abs(px - ix) < 1.2 && Math.abs(pz - iz) < 1.6) continue;
        if (Math.abs(px - wx) < 0.8) continue;
        B.cyl(px, 0, pz, 0.38, 0.38, 0.25, m2, 8);
        B.cyl(px, 0.25, pz, 0.28, 0.28, 2.4, m0, 10);
        B.cyl(px, 2.6, pz, 0.38, 0.32, 0.3, m2, 8);
        solid(px, pz, 0.7, 0.7, 3, true);
      }
  }
  // Plants by the door, an ATM in the wall beside it.
  for (const k of [-1, 1]) {
    B.cyl(k * 1.7, 0, Z1 - 0.5, 0.22, 0.28, 0.55, 0xe8e0d0, 10);
    for (let i = 0; i < 5; i++) B.sphere(k * 1.7 + Math.cos(i * 1.3) * 0.15, 0.75 + (i % 2) * 0.18, Z1 - 0.5 + Math.sin(i * 1.3) * 0.15, 0.22, [0x3f8f4f, 0x4f9f5a, 0x2f7a42][i % 3], 0.8);
    solid(k * 1.7, Z1 - 0.5, 0.6, 0.6, 1.2);
  }
  const atmX = side > 0 ? -hw + 2.4 : hw - 2.4;
  B.box(atmX, 0, Z1 - 0.35, 0.8, 1.7, 0.5, 0x3a3a40);
  B.box(atmX, 1.05, Z1 - 0.6, 0.5, 0.35, 0.02, 0x2ee6c9);
  B.box(atmX, 0.85, Z1 - 0.64, 0.5, 0.12, 0.08, 0x5a5f66);
  B.box(atmX, 1.5, Z1 - 0.6, 0.7, 0.18, 0.02, brand);
  solid(atmX, Z1 - 0.35, 0.9, 0.6, 1.8);

  // ---------------------------------------------- corridor and vault
  // Barred security door in the corridor wall.
  for (let k = 0; k < 6; k++) B.box(xCor, 0, zCounter - 0.98 + k * 0.17, 0.04, 2.1, 0.04, DARK);
  B.box(xCor, 2.05, zCounter - 0.55, 0.12, 0.1, 0.95, DARK);
  // Corridor runner and wall lamps.
  const corX = (xCor + (side > 0 ? X1 : X0)) / 2;
  B.box(corX, 0.06, (zVault + zCounter) / 2, corW - 0.3, 0.008, zCounter - zVault - 0.3, 0x7a2f2f);
  const vaultOpen = rng.chance(0.5);
  // The vault door: a round steel slab with a wheel, standing ajar.
  const vz = zVault;
  const ring = new Boxes();
  ring.cyl(0, 0, 0, 1.1, 1.1, 0.3, 0x6a6e74, 20);
  ring.cyl(0, 0.3, 0, 0.95, 0.95, 0.08, 0x9aa0a8, 20);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    ring.box(Math.cos(a) * 0.3, 0.38, Math.sin(a) * 0.3, 0.08, 0.06, 0.08, 0xc8ccd2);
    ring.box(Math.cos(a) * 0.15, 0.38, Math.sin(a) * 0.15, 0.04, 0.04, 0.3, 0xc8ccd2, -a);
  }
  ring.cyl(0, 0.38, 0, 0.1, 0.1, 0.12, 0xe8c060, 10);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ring.box(Math.cos(a) * 1.02, 0.3, Math.sin(a) * 1.02, 0.12, 0.12, 0.12, 0xc8ccd2);
  }
  const ringGeo = ring.build();
  ringGeo.rotateX(Math.PI / 2);
  ringGeo.rotateY(vaultOpen ? -side * 1.2 : 0);
  ringGeo.translate(vaultX + (vaultOpen ? side * 0.9 : 0), 1.12, vz + (vaultOpen ? 0.5 : 0.05));
  // Frame around the opening.
  for (const k of [-1, 1]) {
    B.box(vaultX + k * 1.15, 0, vz, 0.3, 2.4, 0.5, 0x5a5f66);
    solid(vaultX + k * 1.15, vz, 0.32, 0.6, 2.6, true);
  }
  B.box(vaultX, 2.2, vz, 2.6, 0.2, 0.5, 0x5a5f66);
  B.box(vaultX, 0.06, vz, 2.0, 0.04, 0.5, 0x5a5f66);
  // The open door swings into the room: it stands in the way.
  if (vaultOpen) solid(vaultX + side * 0.9, vz + 0.6, 0.6, 1.0, 2.2);
  else solid(vaultX, vz + 0.2, 2.0, 0.4, 2.2);
  // Inside: safe-deposit walls, a cart of cash bricks and gold on a shelf.
  const dep = (x0: number, x1: number, z: number) => {
    B.box((x0 + x1) / 2, 0, z, x1 - x0, 2.2, 0.4, 0x9aa0a8);
    for (let x = x0 + 0.15; x < x1 - 0.1; x += 0.3)
      for (let y = 0.15; y < 2.1; y += 0.25) {
        B.box(x, y, z + 0.205, 0.26, 0.21, 0.01, 0xb8bcc2);
        B.box(x + 0.08, y + 0.08, z + 0.215, 0.03, 0.03, 0.02, GOLD);
      }
    solid((x0 + x1) / 2, z, x1 - x0, 0.45, 2.3, true);
  };
  dep(vx0 + 0.3, vx1 - 0.3, Z0 + 0.25);
  const cz = (Z0 + zVault) / 2 + 0.2;
  B.box(vaultX - 0.8, 0, cz, 1.1, 0.85, 0.6, STEEL);
  for (let i = 0; i < 6; i++) B.box(vaultX - 1.15 + (i % 3) * 0.32, 0.85 + Math.floor(i / 3) * 0.14, cz - 0.12 + (i % 2) * 0.22, 0.28, 0.12, 0.18, i % 2 ? 0x5aae58 : 0x6cc76a);
  for (let i = 0; i < 5; i++) B.box(vaultX + 0.9, 0.85 + Math.floor(i / 3) * 0.07, cz - 0.2 + (i % 3) * 0.15, 0.24, 0.06, 0.1, 0xffd24a);
  B.box(vaultX + 0.9, 0, cz, 0.9, 0.85, 0.6, 0x5a5f66);
  solid(vaultX, cz, 2.6, 0.7, 1);

  // --------------------------------------------------------- outer walls
  const mat = toon({ vertexColors: true });
  const group = new THREE.Group();
  const outer: WallDef[] = [
    { x: 0, z: -hd + 0.1, w: s.w - 0.2, d: 0.14, nx: 0, nz: -1, color: paint },
    { x: -hw + 0.1, z: 0, w: 0.14, d: s.d - 0.2, nx: -1, nz: 0, color: paint },
    { x: hw - 0.1, z: 0, w: 0.14, d: s.d - 0.2, nx: 1, nz: 0, color: paint },
  ];
  const gap = 1.8;
  for (const [a, b] of gapped(-hw + 0.1, hw - 0.1, [{ c: doorX, w: gap }])) outer.push({ x: (a + b) / 2, z: hd - 0.1, w: b - a, d: 0.14, nx: 0, nz: 1, color: paint });
  outer.push({ x: doorX, z: hd - 0.1, w: gap, d: 0.14, nx: 0, nz: 1, y0: 2.5, color: paint });
  const fullH = s.floors > 1 ? 4.2 : s.h;
  const built = buildWalls([...outer, ...parts], mat, fullH, group, 1.15);
  // Wood wainscot all round the public side.
  for (const [x, z, w, d] of [[-hw + 0.2, (zCounter + Z1) / 2, 0.04, Z1 - zCounter], [hw - 0.2, (zCounter + Z1) / 2, 0.04, Z1 - zCounter]] as const) B.box(x, 0, z, w, 0.9, d, wood);
  const mesh = new THREE.Mesh(B.build(), mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const vaultDoor = new THREE.Mesh(ringGeo, mat);
  vaultDoor.castShadow = true;
  group.add(mesh, vaultDoor);

  // ------------------------------------------------------- CCTV cameras
  const cams: THREE.Object3D[] = [];
  const camMat = toon({ vertexColors: true });
  const ledMat = new THREE.MeshBasicMaterial({ color: 0xff2a2a });
  const camGeo = (() => {
    const c = new Boxes();
    c.box(0, -0.08, 0.12, 0.16, 0.14, 0.34, 0xe8e8e8);
    c.box(0, -0.06, 0.3, 0.12, 0.1, 0.04, 0x15151a);
    c.box(0, -0.02, -0.02, 0.05, 0.12, 0.05, 0x8a8f96);
    return c.build();
  })();
  const ledGeo = new THREE.BoxGeometry(0.03, 0.03, 0.03);
  const camAt = (x: number, z: number, y: number, yaw: number) => {
    // A slim mast so the camera doesn't float when the walls are cut low.
    B.box(x, 0, z, 0.06, y, 0.06, 0x8a8f96);
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    const m = new THREE.Mesh(camGeo, camMat);
    m.rotation.x = 0.35;
    const led = new THREE.Mesh(ledGeo, ledMat);
    led.position.set(0.05, -0.02, 0.28);
    led.layers.set(FX_LAYER);
    m.add(led);
    g.add(m);
    g.userData.base = yaw;
    g.userData.led = led;
    group.add(g);
    cams.push(g);
  };
  const ny = 2.5;
  camAt(X0 + 0.2, Z1 - 0.2, ny, Math.PI * 0.75);
  camAt(X1 - 0.2, Z1 - 0.2, ny, -Math.PI * 0.75);
  camAt(side > 0 ? X0 + 0.25 : X1 - 0.25, zCounter + 0.6, ny, side > 0 ? Math.PI * 0.4 : -Math.PI * 0.4);
  camAt(side > 0 ? X1 - 0.25 : X0 + 0.25, zVault + 0.3, ny, Math.PI);
  if (rng.chance(0.6)) camAt(vaultX + side * 1.4, Z0 + 0.6, 2.2, 0);
  // Masts were added to B after it was built: give them their own mesh.
  const mastGeo = B.build();
  const masts = new THREE.Mesh(mastGeo, mat);
  group.add(masts);

  // Brass bank name plaque over the counter.
  const nameTex = plaque(s.sign?.text ?? 'BANK', `#${brand.toString(16).padStart(6, '0')}`, '#f3e3a6', 96, 20, 12);
  const nameMat = new THREE.MeshBasicMaterial({ map: nameTex });
  const name = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.38), nameMat);
  name.position.set(ccx, 2.45, zCounter + 0.13);
  group.add(name);

  // OPEN / CLOSED hours plaque by the door.
  const openTex = plaque('OPEN', '#2ee66c', '#0b2a14');
  const closedTex = plaque('CLOSED', '#5a2a2a', '#f0c0c0');
  const signMat = new THREE.MeshBasicMaterial({ map: openTex });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.34), signMat);
  sign.position.set(1.5, 1.75, hd + 0.13);
  group.add(sign);

  // Guard posts: inside the door, by the corridor gate, down the corridor.
  const guards = [
    { x: side > 0 ? -1.4 : 1.4, z: Z1 - 1.3, face: Math.PI },
    { x: gx + side * 0.2, z: zCounter - 1.4, face: Math.PI },
  ];
  if (s.w * s.d > 230) guards.push({ x: corX, z: (zVault + zCounter) / 2 - 0.4, face: Math.PI });
  const vault = { x: vaultX, z: vz + 1.0, face: 0 };

  return {
    group,
    mat,
    setOpen(open: boolean) {
      signMat.map = open ? openTex : closedTex;
    },
    solids,
    clerk,
    till,
    spots,
    doorX,
    walls: built.walls,
    raise(fx: number, fz: number) {
      raiseWalls(built.walls, fx, fz);
    },
    guards,
    vault,
    cams,
    update(t: number) {
      for (let i = 0; i < cams.length; i++) {
        const c = cams[i];
        c.rotation.y = c.userData.base + Math.sin(t * 0.5 + i * 1.3) * 0.6;
        (c.userData.led as THREE.Object3D).visible = Math.sin(t * 4 + i) > 0;
      }
    },
    dispose() {
      mesh.geometry.dispose();
      mastGeo.dispose();
      ringGeo.dispose();
      for (const g of built.geos) g.dispose();
      camGeo.dispose();
      ledGeo.dispose();
      mat.dispose();
      camMat.dispose();
      ledMat.dispose();
      nameTex.dispose();
      nameMat.dispose();
      name.geometry.dispose();
      openTex.dispose();
      closedTex.dispose();
      signMat.dispose();
      sign.geometry.dispose();
    },
  };
}

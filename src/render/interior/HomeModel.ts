import * as THREE from 'three';
import type { Structure } from '@/world/map/types';
import { Rng } from '@/core/math';
import { toon } from '../Materials';
import { FX_LAYER } from '../PixelRenderer';
import { Boxes, buildWalls, gapped, raiseWalls, type LocalBox, type Wall, type WallDef } from './IKit';
import { homeDoor, homeTier, lootCount, lootValue, rollLoot, LOOT, type DoorSpot, type LootKind, type LootSpot } from '@/world/interiors/homes';

/** A piece of loot in the house, with its mesh (hidden once taken). */
export interface LootItem {
  id: number;
  spot: LootSpot;
  mesh: THREE.Object3D;
  taken: boolean;
}

export interface HomeLayout {
  group: THREE.Group;
  mat: THREE.MeshToonMaterial;
  solids: LocalBox[];
  walls: Wall[];
  door: DoorSpot;
  /** Door centre just inside / just outside (local). */
  inside: { x: number; z: number };
  outside: { x: number; z: number };
  loot: LootItem[];
  /** Where someone at home sits or stands (local), and which way they face. */
  rest: { x: number; z: number; face: number }[];
  /** Interior lights (someone home, or night with nobody in). */
  setLights(on: boolean, night: number): void;
  /** The front door stands open (dark doorway drawn on the outside). */
  setDoorOpen(open: boolean): void;
  raise(fx: number, fz: number): void;
  /** Twinkles on loot that's still there. */
  update(t: number): void;
  dispose(): void;
}

type Side = 'n' | 's' | 'w' | 'e';
type RoomKind = 'living' | 'kitchen' | 'dining' | 'foyer' | 'bed' | 'master' | 'bath' | 'office' | 'den';

interface Room {
  kind: RoomKind;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** Taken stretches of each wall (door gaps, furniture). */
  used: Record<Side, [number, number][]>;
}

interface Anchor {
  x: number;
  y: number;
  z: number;
  /** Kinds that suit this surface (first is preferred). */
  likes: LootKind[];
}

// Palettes ---------------------------------------------------------------

const PAINTS = [0xf2ead8, 0xe8e0cc, 0xdfe8e4, 0xf0e2d8, 0xe4e0ec, 0xf4f0e6, 0xe9dcc4, 0xd8e2ea, 0xece8d0];
const RICH_PAINTS = [0xf4efe2, 0xe9e2d2, 0xd9d2c4, 0xe6dcd0, 0xdcdfe4];
const WOODS: [number, number][] = [
  [0xa8784e, 0x966a44],
  [0x8a5e3c, 0x7c5434],
  [0xc8a072, 0xb8905f],
  [0x6b4a32, 0x5e402a],
  [0xb48a5e, 0xa47a50],
];
const CARPETS = [0x8a9cb0, 0xb89c8a, 0x9cae8a, 0xc0b2a0, 0x7a6a8a, 0xa88a7a];
const FABRICS = [0x3f5a73, 0x8a4b3c, 0x5a6b4a, 0xc8b08a, 0x6b6f78, 0x2f4a6b, 0x9a5a6a, 0x4a3a32, 0xd8c8a8];
const BLANKETS = [0x3f6b9a, 0xc85a5a, 0xe8e0d0, 0x5a8a6a, 0xd8a85a, 0x7a5a9a, 0x2f3540];
const TILES: [number, number][] = [
  [0xe8e8e0, 0xc8ccd0],
  [0xf0ece2, 0x2f3540],
  [0xd8e4e8, 0xb8ccd8],
  [0xe8dcc8, 0xc8a888],
];
const DARK = 0x2a2a30;
const WHITE = 0xf4f2ee;
const STEEL = 0xb8bcc2;
const GOLD = 0xf3d36a;
const BOOKS = [0xd94848, 0x2f6fb5, 0xffd24a, 0x3f9b62, 0xe06a8a, 0xf6f2ea, 0x7a4fb0, 0x6b4a32, 0x2f3540];
const PLANT = [0x3f8f4f, 0x4f9f5a, 0x2f7a42];

/**
 * Builds the inside of a home in the building's local frame: rooms with low
 * partition walls (so the cut-away view reads like a dollhouse), furniture,
 * and valuables left on dressers, tables and desks. Every house is laid out
 * from its seed: room split, open plan or not, colours, furniture and loot.
 */
export function buildHome(s: Structure): HomeLayout {
  const rng = new Rng(s.seed * 97 + 13);
  const door = homeDoor(s);
  const tier = homeTier(s);
  // Work in a frame where the door is on the +z face; trailers turn it a quarter.
  const turn = door.face === 'right' ? Math.PI / 2 : 0;
  const W = door.face === 'right' ? s.d : s.w;
  const D = door.face === 'right' ? s.w : s.d;
  const hw = W / 2;
  const hd = D / 2;
  const fy = door.floor;
  const du = door.face === 'right' ? -door.u : door.u;
  const B = new Boxes();
  const solids: LocalBox[] = [];
  const anchors: Anchor[] = [];
  const rest: { x: number; z: number; face: number }[] = [];
  const rich = tier >= 3;
  const paint = rng.pick(rich ? RICH_PAINTS : PAINTS);
  const wood = rng.pick(WOODS);
  const trim = rich ? 0xf6f2ea : rng.pick([0xf6f2ea, 0x8a6a4a, 0xe8e0d0]);
  const fabric = rng.pick(FABRICS);
  const solid = (x: number, z: number, w: number, d: number, h: number, rot = 0, wall = false) => solids.push({ x, z, hw: w / 2, hd: d / 2, h, rot, wall });

  // ------------------------------------------------------------ rooms
  const IN = 0.17; // inside face of the outer walls
  const X0 = -hw + IN;
  const X1 = hw - IN;
  const Z0 = -hd + IN;
  const Z1 = hd - IN;
  const rooms: Room[] = [];
  const room = (kind: RoomKind, x0: number, x1: number, z0: number, z1: number): Room => {
    const r: Room = { kind, x0, x1, z0, z1, used: { n: [], s: [], w: [], e: [] } };
    rooms.push(r);
    return r;
  };
  const wallDefs: WallDef[] = [];
  const part = (x0: number, z0: number, x1: number, z1: number, gaps: { c: number; w: number }[]) => {
    const alongX = Math.abs(z1 - z0) < 1e-3;
    for (const [a, b] of gapped(alongX ? x0 : z0, alongX ? x1 : z1, gaps)) {
      const c = (a + b) / 2;
      const len = b - a;
      if (alongX) {
        wallDefs.push({ x: c, z: z0, w: len, d: 0.12, nx: 0, nz: 0, color: paint });
        solid(c, z0, len, 0.14, 2.6, 0, true);
      } else {
        wallDefs.push({ x: x0, z: c, w: 0.12, d: len, nx: 0, nz: 0, color: paint });
        solid(x0, c, 0.14, len, 2.6, 0, true);
      }
    }
    // Door frames on each gap.
    for (const g of gaps) {
      for (const k of [-1, 1]) {
        const p = g.c + (k * g.w) / 2;
        if (alongX) B.box(p, fy, z0, 0.08, 1.22, 0.16, trim);
        else B.box(x0, fy, p, 0.16, 1.22, 0.08, trim);
      }
    }
  };
  /** Marks a stretch of a room's wall as taken (door gap, with clearance). */
  const block = (r: Room, side: Side, a: number, b: number) => r.used[side].push([a, b]);

  const trailer = door.face === 'right';
  if (trailer) {
    // One row of rooms along the length: kitchen | living (door) | bath | bed.
    const a = Math.max(X0 + 2.2, du - 2.4);
    const b = Math.min(X1 - 3.6, du + 2.4);
    const c = Math.min(X1 - 2.2, b + 2.0);
    const gz = Z1 - 0.65;
    room('kitchen', X0, a, Z0, Z1);
    room('living', a, b, Z0, Z1);
    room('bath', b, c, Z0, Z1);
    room('bed', c, X1, Z0, Z1);
    part(a, Z0, a, Z1, [{ c: gz, w: 1.0 }]);
    part(b, Z0, b, Z1, [{ c: gz, w: 0.9 }]);
    part(c, Z0, c, Z1, [{ c: gz, w: 0.9 }]);
    for (const r of rooms) {
      block(r, 'w', gz - 0.6, gz + 0.6);
      block(r, 'e', gz - 0.6, gz + 0.6);
    }
  } else {
    const zs = Z0 + (Z1 - Z0) * rng.range(0.42, 0.5);
    // Back band: bedrooms, bath, maybe an office.
    const n = W < 9 ? 2 : W < 13.5 ? 3 : W < 20 ? 4 : 5;
    const kinds: RoomKind[] = ['master', 'bath'];
    const extra: RoomKind[] = tier >= 3 ? ['office', 'bed', 'bath', 'den'] : ['bed', 'office', 'bed'];
    for (let i = 0; kinds.length < n; i++) kinds.push(extra[i % extra.length]);
    // Shuffle a bit but keep a bath next to the master.
    if (rng.chance(0.5)) kinds.reverse();
    const weights = kinds.map((k) => (k === 'bath' ? 0.62 : k === 'master' ? 1.35 : 1));
    const tot = weights.reduce((p, q) => p + q, 0);
    let x = X0;
    const backGaps: { c: number; w: number }[] = [];
    kinds.forEach((k, i) => {
      const x1 = i === kinds.length - 1 ? X1 : x + ((X1 - X0) * weights[i]) / tot;
      const r = room(k, x, x1, Z0, zs);
      // Door into the front rooms, away from the outer corners.
      const gc = THREE.MathUtils.clamp(rng.range(x + 0.9, x1 - 0.9), x + 0.7, x1 - 0.7);
      backGaps.push({ c: gc, w: 0.92 });
      block(r, 's', gc - 0.65, gc + 0.65);
      if (i > 0) part(x, Z0, x, zs, []);
      x = x1;
    });
    part(X0, zs, X1, zs, backGaps);
    // Front band: living by the door, kitchen (and dining) on the far side.
    const kitchenLeft = du > 0;
    const big = W >= 16;
    let front: Room[] = [];
    if (W < 8) {
      front = [room('living', X0, X1, zs, Z1)];
    } else if (big) {
      const f0 = du - 2.3;
      const f1 = du + 2.3;
      const left = room(kitchenLeft ? 'kitchen' : 'living', X0, f0, zs, Z1);
      const foyer = room('foyer', f0, f1, zs, Z1);
      const right = room(kitchenLeft ? 'living' : 'kitchen', f1, X1, zs, Z1);
      front = [left, foyer, right];
      const gz = (zs + Z1) / 2 + rng.range(-0.6, 0.6);
      part(f0, zs, f0, Z1, [{ c: gz, w: 1.8 }]);
      part(f1, zs, f1, Z1, [{ c: gz, w: 1.8 }]);
      for (const r of front) {
        block(r, 'w', gz - 1.1, gz + 1.1);
        block(r, 'e', gz - 1.1, gz + 1.1);
      }
      // A dining room carved off the kitchen side when there's room.
      const k = kitchenLeft ? left : right;
      if (k.x1 - k.x0 > 7) {
        const mid = (k.x0 + k.x1) / 2;
        const dining = room('dining', kitchenLeft ? mid : k.x0, kitchenLeft ? k.x1 : mid, zs, Z1);
        if (kitchenLeft) k.x1 = mid;
        else k.x0 = mid;
        const gz2 = Z1 - 1.3;
        part(mid, zs, mid, Z1, [{ c: gz2, w: 1.6 }]);
        block(k, kitchenLeft ? 'e' : 'w', gz2 - 1, gz2 + 1);
        block(dining, kitchenLeft ? 'w' : 'e', gz2 - 1, gz2 + 1);
        block(dining, kitchenLeft ? 'e' : 'w', gz - 1.1, gz + 1.1);
        front.push(dining);
      }
    } else {
      const kw = THREE.MathUtils.clamp(W * 0.4, 3, 5.6);
      const xk = kitchenLeft ? X0 + kw : X1 - kw;
      const k = room('kitchen', kitchenLeft ? X0 : xk, kitchenLeft ? xk : X1, zs, Z1);
      const l = room('living', kitchenLeft ? xk : X0, kitchenLeft ? X1 : xk, zs, Z1);
      front = [k, l];
      if (rng.chance(0.55)) {
        const gz = (zs + Z1) / 2;
        part(xk, zs, xk, Z1, [{ c: gz, w: 1.6 }]);
        block(k, kitchenLeft ? 'e' : 'w', gz - 1, gz + 1);
        block(l, kitchenLeft ? 'w' : 'e', gz - 1, gz + 1);
      } else {
        // Open plan: a breakfast bar marks the line.
        const bz0 = zs + 1.2;
        const bz1 = Z1 - 1.4;
        if (bz1 - bz0 > 1.2) {
          const bx = xk;
          B.box(bx, fy, (bz0 + bz1) / 2, 0.55, 0.92, bz1 - bz0, wood[1]);
          B.box(bx, fy + 0.92, (bz0 + bz1) / 2, 0.7, 0.05, bz1 - bz0 + 0.1, 0xe8e2d6);
          solid(bx, (bz0 + bz1) / 2, 0.7, bz1 - bz0, 1);
          for (let z = bz0 + 0.4; z < bz1 - 0.2; z += 0.7) {
            const sx = bx + (kitchenLeft ? 0.6 : -0.6);
            B.cyl(sx, fy, z, 0.04, 0.04, 0.62, STEEL);
            B.cyl(sx, fy + 0.62, z, 0.2, 0.2, 0.06, fabric);
          }
          anchors.push({ x: bx, y: fy + 0.97, z: (bz0 + bz1) / 2, likes: ['wallet', 'cash', 'camera'] });
        }
        block(k, kitchenLeft ? 'e' : 'w', zs, Z1);
        block(l, kitchenLeft ? 'w' : 'e', zs, Z1);
      }
    }
    // Keep the back-room doorways clear on the front rooms' back walls.
    for (const g of backGaps) for (const r of front) if (g.c > r.x0 - 0.5 && g.c < r.x1 + 0.5) block(r, 'n', g.c - 0.75, g.c + 0.75);
  }
  // The front door: keep it clear inside.
  for (const r of rooms) if (du > r.x0 - 0.6 && du < r.x1 + 0.6 && r.z1 >= Z1 - 0.01) block(r, 's', du - 0.9, du + 0.9);

  // ----------------------------------------------------------- floors
  for (const r of rooms) floor(B, r, rng, wood, fy);
  // Door mat and a skirting board all round.
  B.box(du, fy + 0.05, Z1 - 0.45, 1.1, 0.02, 0.6, rng.pick([0x6b4a32, 0x3a3a40, 0x8a3a2a]));
  for (const [x, z, w, d] of [[0, Z0 + 0.02, W - 0.4, 0.04], [X0 + 0.02, 0, 0.04, D - 0.4], [X1 - 0.02, 0, 0.04, D - 0.4]] as const) B.box(x, fy, z, w, 0.14, d, trim);

  // -------------------------------------------------------- furniture
  for (const r of rooms) furnish(r);

  function furnish(r: Room): void {
    const w = r.x1 - r.x0;
    const d = r.z1 - r.z0;
    const cx = (r.x0 + r.x1) / 2;
    const cz = (r.z0 + r.z1) / 2;
    switch (r.kind) {
      case 'living':
      case 'den': {
        // TV on one wall, sofa facing it, rug and coffee table between.
        const tvSide: Side = d > w ? 'n' : rng.chance(0.5) ? 'w' : 'e';
        const tv = place(r, tvSide, Math.min(2, (isNS(tvSide) ? w : d) - 0.6), 0.45);
        if (tv) {
          const P = tv.piece;
          P.box(0, 0, 0, tv.len, 0.48, 0.42, wood[1]);
          P.box(0, 0.48, 0, tv.len + 0.04, 0.03, 0.46, wood[0]);
          P.box(0, 0.51, -0.05, 0.26, 0.05, 0.16, DARK);
          P.box(0, 0.56, -0.08, 0.05, 0.1, 0.05, DARK);
          P.box(0, 0.64, -0.08, Math.min(1.5, tv.len - 0.2), 0.78, 0.05, 0x15151a);
          P.box(0, 0.68, -0.05, Math.min(1.5, tv.len - 0.2) - 0.08, 0.7, 0.01, rng.pick([0x1e2a44, 0x23314a, 0x2a2244]));
          P.box(tv.len / 2 - 0.2, 0.51, 0.05, 0.2, 0.32, 0.2, DARK); // speaker
          anchors.push({ ...P.at(-tv.len / 2 + 0.3, 0.51, 0.08), likes: ['console', 'camera', 'watch'] });
          // Sofa across the room, facing the TV.
          const facing = opposite(tvSide);
          const across = isNS(tvSide) ? d : w;
          const sofaLen = Math.min(2.4, (isNS(tvSide) ? w : d) - 1);
          if (across > 3.6) {
            const sofa = place(r, facing, sofaLen, 0.92, tv.c);
            if (sofa) {
              sofaPiece(sofa.piece, sofa.len, fabric, rng);
              const sp = sofa.piece.at(0, 0, 0.9);
              rest.push({ x: sp.x, z: sp.z, face: sofa.rot });
              // Rug and coffee table between the two.
              const mx = (tv.cx + sofa.cx) / 2;
              const mz = (tv.cz + sofa.cz) / 2;
              const along = isNS(tvSide);
              const rugW = along ? Math.min(w - 1, sofaLen + 0.6) : Math.min(across - 1.6, 2.6);
              const rugD = along ? Math.min(across - 1.6, 2.6) : Math.min(d - 1, sofaLen + 0.6);
              rug(B, mx, mz, rugW, rugD, rng.pick(CARPETS), rng.pick(FABRICS), fy);
              const tw = along ? 1.1 : 0.6;
              const td = along ? 0.6 : 1.1;
              B.box(mx, fy, mz, tw, 0.36, td, wood[0]);
              B.box(mx, fy + 0.36, mz, tw + 0.06, 0.05, td + 0.06, wood[1]);
              solid(mx, mz, tw + 0.1, td + 0.1, 0.45);
              anchors.push({ x: mx + (along ? 0.25 : 0), y: fy + 0.41, z: mz + (along ? 0 : 0.25), likes: ['cash', 'wallet', 'watch', 'ring'] });
              B.box(mx - (along ? 0.25 : 0), fy + 0.41, mz - (along ? 0 : 0.25), 0.18, 0.02, 0.12, rng.pick(BOOKS));
            }
          }
          // Armchair on one end if there's room.
          if (w > 4.2 && d > 3.6 && rng.chance(0.7)) {
            const side: Side = tvSide === 'w' || tvSide === 'e' ? (rng.chance(0.5) ? 'n' : 's') : rng.chance(0.5) ? 'w' : 'e';
            const ac = place(r, side, 0.85, 0.85);
            if (ac) armchair(ac.piece, rng.pick(FABRICS));
          }
        }
        // Bookshelf, plants, a lamp.
        const shelf = place(r, rng.pick(['w', 'e', 'n'] as Side[]), Math.min(1.6, Math.max(0.9, w * 0.3)), 0.36);
        if (shelf) {
          bookshelf(shelf.piece, shelf.len, wood, rng);
          anchors.push({ ...shelf.piece.at(shelf.len / 4, 1.13, 0), likes: ['camera', 'watch', 'cash'] });
        }
        if (r.kind === 'living' && (s.kind === 'mansion' || s.kind === 'farmhouse' || (tier >= 2 && rng.chance(0.35)))) {
          const fp = place(r, rng.pick(['w', 'e', 'n'] as Side[]), 1.6, 0.55);
          if (fp) {
            fireplace(fp.piece, rich);
            anchors.push({ ...fp.piece.at(0.5, 1.12, 0.05), likes: ['watch', 'necklace', 'gold'] });
          }
        }
        for (let i = 0; i < (rich ? 3 : 2); i++) {
          const p = corner(r, 0.5);
          if (p) plant(B, p.x, p.z, fy, rng);
        }
        const lamp = corner(r, 0.4);
        if (lamp) floorLamp(B, lamp.x, lamp.z, fy, rng);
        break;
      }
      case 'foyer': {
        rug(B, cx, cz, Math.min(w - 1, 2.6), Math.min(d - 1.2, 4), rich ? 0x7a2f3a : rng.pick(CARPETS), GOLD, fy);
        const t = place(r, 'n', 1.4, 0.45);
        if (t) {
          console_(t.piece, t.len, wood);
          anchors.push({ ...t.piece.at(0.35, 0.82, 0), likes: ['wallet', 'cash', 'watch'] });
          const p = t.piece.at(-0.4, 0.82, 0);
          B.cyl(p.x, p.y, p.z, 0.1, 0.13, 0.3, 0x5a7a9a);
          B.sphere(p.x, p.y + 0.4, p.z, 0.16, rng.pick(PLANT));
        }
        for (const sd of ['w', 'e'] as Side[]) {
          const p = place(r, sd, 0.5, 0.5, r.z0 + 0.6);
          if (p) plant(B, p.cx, p.cz, fy, rng);
        }
        if (s.kind === 'mansion') {
          // A grand piano in the hall.
          const px = cx + (rng.chance(0.5) ? -1 : 1) * Math.max(0, w / 2 - 1.3);
          piano(B, px, r.z0 + 1.6, fy);
          solid(px, r.z0 + 1.6, 1.5, 1.9, 1);
        }
        break;
      }
      case 'kitchen': {
        // Counters along the longest free wall, fridge at one end.
        const side: Side = r.used.n.length === 0 || w >= d ? 'n' : rng.chance(0.5) ? 'w' : 'e';
        const len = Math.min((isNS(side) ? w : d) - 0.4, 4.6);
        const run = place(r, side, len, 0.62);
        if (run) {
          kitchenRun(run.piece, run.len, wood, rng, rich);
          anchors.push({ ...run.piece.at(-run.len / 2 + 1.5, 0.94, 0.05), likes: ['cash', 'wallet', 'camera'] });
          const k = run.piece.at(0, 0, 1.1);
          rest.push({ x: k.x, z: k.z, face: run.rot + Math.PI });
        }
        // A second run on a side wall in bigger kitchens.
        if (d > 3.4 && w > 3) {
          const s2: Side = side === 'n' ? (rng.chance(0.5) ? 'w' : 'e') : 'n';
          const l2 = Math.min((isNS(s2) ? w : d) - 1.4, 2.4);
          if (l2 > 1.1) {
            const r2 = place(r, s2, l2, 0.62);
            if (r2) counters(r2.piece, r2.len, wood, rng);
          }
        }
        // Table and chairs in the middle if there's no dining room.
        if (!rooms.some((q) => q.kind === 'dining') && w > 2.8 && d > 3.2) {
          const tz = Math.min(r.z1 - 1.2, cz + 0.5);
          dining(B, cx, tz, Math.min(1.6, w - 1.8), 0.9, wood, rng, fy, solids);
          anchors.push({ x: cx + 0.3, y: fy + 0.78, z: tz, likes: ['cash', 'wallet', 'ring'] });
        }
        if (rich && w > 4 && d > 4.5) {
          // Island.
          const iz = r.z0 + 2.2;
          B.box(cx, fy, iz, Math.min(2.2, w - 2.2), 0.9, 0.9, wood[1]);
          B.box(cx, fy + 0.9, iz, Math.min(2.2, w - 2.2) + 0.1, 0.05, 1, 0xf2f0ea);
          solid(cx, iz, Math.min(2.2, w - 2.2) + 0.1, 1, 1);
        }
        break;
      }
      case 'dining': {
        const tw = Math.min(2.6, w - 1.8);
        dining(B, cx, cz, tw, Math.min(1.1, d - 2), wood, rng, fy, solids);
        anchors.push({ x: cx - 0.3, y: fy + 0.78, z: cz, likes: ['necklace', 'watch', 'cash'] });
        const sb = place(r, 'n', Math.min(1.8, w - 1), 0.45);
        if (sb) {
          console_(sb.piece, sb.len, wood);
          anchors.push({ ...sb.piece.at(-0.3, 0.82, 0), likes: ['jewels', 'necklace', 'gold'] });
        }
        const p = corner(r, 0.5);
        if (p) plant(B, p.x, p.z, fy, rng);
        break;
      }
      case 'master':
      case 'bed': {
        const master = r.kind === 'master';
        const bw = master ? (w > 3.4 ? 1.8 : 1.5) : w > 2.8 ? 1.3 : 1;
        const side: Side = d >= 2.9 ? 'n' : rng.chance(0.5) ? 'w' : 'e';
        const bed = place(r, side, bw + (w > bw + 1.4 ? 1.1 : 0), 2.1);
        if (bed) {
          bedPiece(bed.piece, bw, rng.pick(BLANKETS), wood, rng);
          if (bed.len > bw + 0.5) {
            for (const k of [-1, 1]) {
              const nx = k * (bw / 2 + 0.3);
              nightstand(bed.piece, nx, -1.05 + 0.25, wood, rng);
              anchors.push({ ...bed.piece.at(nx + 0.08, 0.56, -0.8), likes: ['ring', 'watch', 'wallet', 'cash'] });
            }
          }
          const bp = bed.piece.at(bw / 2 + 0.4, 0, 0.2);
          rest.push({ x: bp.x, z: bp.z, face: bed.rot });
        }
        const ward = place(r, rng.pick(['w', 'e', 's', 'n'] as Side[]), master ? 1.6 : 1.1, 0.6);
        if (ward) wardrobe(ward.piece, ward.len, wood, rng);
        const dr = place(r, rng.pick(['s', 'w', 'e'] as Side[]), 1.1, 0.48);
        if (dr) {
          dresser(dr.piece, dr.len, wood, rng);
          anchors.push({ ...dr.piece.at(0.25, 0.86, 0.02), likes: master ? ['jewels', 'necklace', 'bracelet', 'ring'] : ['bracelet', 'watch', 'cash'] });
          anchors.push({ ...dr.piece.at(-0.3, 0.86, 0.04), likes: ['necklace', 'bracelet', 'ring', 'cash'] });
        }
        if (!master && rng.chance(0.5)) {
          const dk = place(r, rng.pick(['w', 'e', 's'] as Side[]), 1.1, 0.55);
          if (dk) {
            desk(dk.piece, dk.len, wood, fabric);
            anchors.push({ ...dk.piece.at(0.1, 0.76, 0), likes: ['laptop', 'console', 'camera'] });
          }
        }
        rugUnder(r);
        break;
      }
      case 'bath': {
        const tub = place(r, rng.pick(['n', 'w', 'e'] as Side[]), 1.7, 0.78);
        if (tub) bathtub(tub.piece, rng.chance(0.4));
        const wc = place(r, rng.pick(['w', 'e', 'n', 's'] as Side[]), 0.5, 0.7);
        if (wc) toilet(wc.piece);
        const vn = place(r, rng.pick(['s', 'w', 'e', 'n'] as Side[]), 0.9, 0.5);
        if (vn) {
          vanity(vn.piece, vn.len, rich);
          anchors.push({ ...vn.piece.at(0.3, 0.86, 0.06), likes: ['ring', 'watch', 'bracelet'] });
        }
        B.box(cx, fy + 0.05, cz, Math.min(0.9, w - 0.6), 0.02, 0.55, rng.pick([0x5ab8ff, 0xe06a8a, 0xf6f2ea, 0x9cae8a]));
        break;
      }
      case 'office': {
        const dk = place(r, rng.pick(['n', 'w', 'e'] as Side[]), Math.min(1.6, w - 0.8), 0.7);
        if (dk) {
          desk(dk.piece, dk.len, wood, fabric, true);
          anchors.push({ ...dk.piece.at(-0.3, 0.76, 0), likes: ['laptop', 'camera', 'watch'] });
          anchors.push({ ...dk.piece.at(dk.len / 2 - 0.25, 0.76, 0.05), likes: ['cash', 'wallet', 'gold'] });
        }
        const sh = place(r, rng.pick(['w', 'e', 's'] as Side[]), Math.min(1.8, d - 0.8), 0.36);
        if (sh) bookshelf(sh.piece, sh.len, wood, rng);
        const p = corner(r, 0.5);
        if (p) plant(B, p.x, p.z, fy, rng);
        rugUnder(r);
        break;
      }
    }
  }

  function rugUnder(r: Room): void {
    const w = r.x1 - r.x0;
    const d = r.z1 - r.z0;
    if (w > 2.4 && d > 2.4 && rng.chance(0.6)) rug(B, (r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2 + 0.3, Math.min(2.4, w - 1.2), Math.min(1.6, d - 1.4), rng.pick(CARPETS), rng.pick(FABRICS), fy);
  }

  // -------------------------------------------- placing against walls
  interface Placed {
    piece: Piece;
    cx: number;
    cz: number;
    rot: number;
    len: number;
    c: number;
  }
  /**
   * Finds `len` metres of free wall on `side` of the room (closest to `near`
   * along the wall), marks it taken and returns a piece frame whose +z faces
   * into the room.
   */
  function place(r: Room, side: Side, len: number, depth: number, near?: number): Placed | null {
    const alongX = isNS(side);
    const a = (alongX ? r.x0 : r.z0) + 0.08;
    const b = (alongX ? r.x1 : r.z1) - 0.08;
    if (b - a < len + 0.05) len = b - a - 0.05;
    if (len < 0.4) return null;
    const used = [...r.used[side]].sort((p, q) => p[0] - q[0]);
    // Also keep clear of furniture already on the two neighbouring walls.
    const free: [number, number][] = [];
    let cur = a;
    for (const [u0, u1] of used) {
      if (u0 > cur) free.push([cur, Math.min(u0, b)]);
      cur = Math.max(cur, u1);
    }
    if (cur < b) free.push([cur, b]);
    const target = near ?? (a + b) / 2;
    let best: number | null = null;
    let bd = Infinity;
    for (const [f0, f1] of free) {
      if (f1 - f0 < len) continue;
      const c = THREE.MathUtils.clamp(target, f0 + len / 2, f1 - len / 2);
      const dd = Math.abs(c - target);
      if (dd < bd) {
        bd = dd;
        best = c;
      }
    }
    if (best === null) return null;
    r.used[side].push([best - len / 2 - 0.05, best + len / 2 + 0.05]);
    // Corners: furniture deep against this wall blocks the ends of the side walls.
    const edge = (sd: Side, from: number, to: number) => r.used[sd].push([from, to]);
    let cx: number;
    let cz: number;
    let rot: number;
    switch (side) {
      case 'n':
        cx = best;
        cz = r.z0 + depth / 2;
        rot = 0;
        if (best - len / 2 < r.x0 + 0.6) edge('w', r.z0, r.z0 + depth + 0.1);
        if (best + len / 2 > r.x1 - 0.6) edge('e', r.z0, r.z0 + depth + 0.1);
        break;
      case 's':
        cx = best;
        cz = r.z1 - depth / 2;
        rot = Math.PI;
        if (best - len / 2 < r.x0 + 0.6) edge('w', r.z1 - depth - 0.1, r.z1);
        if (best + len / 2 > r.x1 - 0.6) edge('e', r.z1 - depth - 0.1, r.z1);
        break;
      case 'w':
        cx = r.x0 + depth / 2;
        cz = best;
        rot = Math.PI / 2;
        if (best - len / 2 < r.z0 + 0.6) edge('n', r.x0, r.x0 + depth + 0.1);
        if (best + len / 2 > r.z1 - 0.6) edge('s', r.x0, r.x0 + depth + 0.1);
        break;
      default:
        cx = r.x1 - depth / 2;
        cz = best;
        rot = -Math.PI / 2;
        if (best - len / 2 < r.z0 + 0.6) edge('n', r.x1 - depth - 0.1, r.x1);
        if (best + len / 2 > r.z1 - 0.6) edge('s', r.x1 - depth - 0.1, r.x1);
    }
    solid(cx, cz, alongX ? len : depth, alongX ? depth : len, 1);
    return { piece: new Piece(B, cx, fy, cz, rot), cx, cz, rot, len, c: best };
  }

  /** A free corner of the room (for plants and lamps). */
  function corner(r: Room, size: number): { x: number; z: number } | null {
    const opts: [Side, Side, number, number][] = [
      ['n', 'w', r.x0 + size / 2 + 0.1, r.z0 + size / 2 + 0.1],
      ['n', 'e', r.x1 - size / 2 - 0.1, r.z0 + size / 2 + 0.1],
      ['s', 'w', r.x0 + size / 2 + 0.1, r.z1 - size / 2 - 0.1],
      ['s', 'e', r.x1 - size / 2 - 0.1, r.z1 - size / 2 - 0.1],
    ];
    const k0 = Math.floor(rng.next() * 4);
    for (let k = 0; k < 4; k++) {
      const [a, b, x, z] = opts[(k + k0) % 4];
      const alongA = isNS(a) ? x : z;
      const alongB = isNS(b) ? x : z;
      const hit = (sd: Side, v: number) => r.used[sd].some(([u0, u1]) => v + size / 2 > u0 && v - size / 2 < u1);
      if (hit(a, alongA) || hit(b, alongB)) continue;
      r.used[a].push([alongA - size / 2, alongA + size / 2]);
      r.used[b].push([alongB - size / 2, alongB + size / 2]);
      solid(x, z, size, size, 1);
      return { x, z };
    }
    return null;
  }

  // ------------------------------------------------------------- loot
  const lootRng = new Rng(s.seed * 7 + 1);
  const count = Math.min(anchors.length, lootCount(tier, s.w * s.d));
  const pool = [...anchors];
  const loot: LootItem[] = [];
  const lootGroup = new THREE.Group();
  const glints: THREE.Mesh[] = [];
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xfff6c8 });
  const glintGeo = new THREE.OctahedronGeometry(0.045, 0);
  const lootMat = toon({ vertexColors: true });
  for (let i = 0; i < count && pool.length; i++) {
    const a = pool.splice(Math.floor(lootRng.next() * pool.length), 1)[0];
    let kind = rollLoot(lootRng, tier);
    if (lootRng.chance(0.55)) kind = a.likes[Math.floor(lootRng.next() * a.likes.length)];
    if (kind === 'gold' && tier < 4) kind = 'watch';
    if (kind === 'jewels' && tier < 2) kind = 'bracelet';
    const spot: LootSpot = { kind, x: a.x, y: a.y, z: a.z, value: lootValue(lootRng, kind, s) };
    const mesh = lootMesh(kind, lootMat);
    mesh.position.set(a.x, a.y, a.z);
    mesh.rotation.y = lootRng.next() * Math.PI * 2;
    lootGroup.add(mesh);
    const g = new THREE.Mesh(glintGeo, glintMat);
    g.position.set(0, 0.22, 0);
    g.layers.set(FX_LAYER);
    mesh.add(g);
    glints.push(g);
    loot.push({ id: i, spot, mesh, taken: false });
  }
  // A safe in the master bedroom or office of the big houses.
  if (tier >= 4 || (tier >= 3 && lootRng.chance(0.45))) {
    const r = rooms.find((q) => q.kind === 'office') ?? rooms.find((q) => q.kind === 'master');
    if (r) {
      const p = place(r, rng.pick(['w', 'e', 'n', 's'] as Side[]), 0.62, 0.55);
      if (p) {
        const mesh = lootMesh('safe', lootMat);
        mesh.position.set(p.cx, fy, p.cz);
        mesh.rotation.y = p.rot;
        lootGroup.add(mesh);
        const val = lootValue(lootRng, 'safe', s);
        const front = p.piece.at(0, 0, 0.55);
        loot.push({ id: loot.length, spot: { kind: 'safe', x: front.x, y: fy + 0.5, z: front.z, value: val }, mesh, taken: false });
      }
    }
  }

  // ------------------------------------------------------ assemble
  const mat = toon({ vertexColors: true });
  const group = new THREE.Group();
  const inner = new THREE.Group();
  inner.rotation.y = turn;
  group.add(inner);
  const mesh = new THREE.Mesh(B.build(), mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  inner.add(mesh, lootGroup);
  // Outer walls with the front door gap; the far ones rise to full height.
  const t = 0.14;
  const outer: WallDef[] = [
    { x: 0, z: -hd + 0.1, w: W - 0.2, d: t, nx: 0, nz: -1, color: paint },
    { x: -hw + 0.1, z: 0, w: t, d: D - 0.2, nx: -1, nz: 0, color: paint },
    { x: hw - 0.1, z: 0, w: t, d: D - 0.2, nx: 1, nz: 0, color: paint },
  ];
  for (const [a, b] of gapped(-hw + 0.1, hw - 0.1, [{ c: du, w: 1.05 }])) outer.push({ x: (a + b) / 2, z: hd - 0.1, w: b - a, d: t, nx: 0, nz: 1, color: paint });
  outer.push({ x: du, z: hd - 0.1, w: 1.05, d: t, nx: 0, nz: 1, y0: 2.2, color: paint });
  const fullH = (s.floors > 1 ? (s.kind === 'mansion' ? 3.7 : 3.1) : s.h) - 0.02;
  // Partitions (nx = nz = 0) are merged and stay low.
  const built = buildWalls([...outer, ...wallDefs].map((w) => ({ ...w, base: fy })), mat, fullH - fy, inner, 1.15);
  // Wall normals into the building's real frame.
  const ct = Math.cos(turn);
  const st = Math.sin(turn);
  for (const w of built.walls) {
    const nx = w.nx * ct + w.nz * st;
    const nz = -w.nx * st + w.nz * ct;
    w.nx = nx;
    w.nz = nz;
  }
  // Dark doorway on the outside while the door stands open.
  const doorway = new THREE.Mesh(new THREE.PlaneGeometry(1, 2.1), new THREE.MeshBasicMaterial({ color: 0x14121a }));
  doorway.position.set(du, fy + 1.05, hd + 0.2);
  doorway.visible = false;
  inner.add(doorway);

  // Everything into the real local frame.
  const toL = (x: number, z: number) => ({ x: x * ct + z * st, z: -x * st + z * ct });
  const swap = Math.abs(st) > 0.5;
  const outSolids = solids.map((b) => {
    const p = toL(b.x, b.z);
    return { ...b, x: p.x, z: p.z, hw: swap && !b.rot ? b.hd : b.hw, hd: swap && !b.rot ? b.hw : b.hd, rot: b.rot ? b.rot + turn : 0 };
  });
  for (const l of loot) {
    const p = toL(l.spot.x, l.spot.z);
    l.spot.x = p.x;
    l.spot.z = p.z;
  }
  const outRest = rest.map((r) => ({ ...toL(r.x, r.z), face: r.face + turn }));
  const inside = toL(du, hd - 0.9);
  const outside = toL(du, hd + (trailer ? 1.6 : 1.1));
  let lightsOn = true;
  let lastNight = -1;

  return {
    group,
    mat,
    solids: outSolids,
    walls: built.walls,
    door,
    inside,
    outside,
    loot,
    rest: outRest,
    setLights(on: boolean, night: number) {
      if (on === lightsOn && Math.abs(night - lastNight) < 0.02) return;
      lightsOn = on;
      lastNight = night;
      const k = on ? 1 : 1 - night * 0.62;
      mat.color.setRGB(k, k * (on ? 1 : 1.02), k * (on ? 1 : 1.2));
      lootMat.color.copy(mat.color);
    },
    setDoorOpen(open: boolean) {
      doorway.visible = open;
    },
    raise(fx: number, fz: number) {
      raiseWalls(built.walls, fx, fz);
    },
    update(time: number) {
      for (let i = 0; i < loot.length; i++) {
        const g = glints[i];
        if (!g) continue;
        g.visible = !loot[i].taken && Math.sin(time * 3 + i * 1.7) > 0.2;
        g.rotation.y = time * 2;
      }
    },
    dispose() {
      mesh.geometry.dispose();
      for (const g of built.geos) g.dispose();
      mat.dispose();
      lootMat.dispose();
      glintMat.dispose();
      glintGeo.dispose();
      doorway.geometry.dispose();
      (doorway.material as THREE.Material).dispose();
      lootGroup.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && m.geometry !== glintGeo) m.geometry.dispose();
      });
    },
  };
}

// ---------------------------------------------------------------- pieces

const isNS = (s: Side): boolean => s === 'n' || s === 's';
const opposite = (s: Side): Side => (s === 'n' ? 's' : s === 's' ? 'n' : s === 'w' ? 'e' : 'w');

/** Furniture frame: origin on the floor at the piece's centre, +z facing out. */
class Piece {
  private c: number;
  private s: number;
  constructor(
    private B: Boxes,
    readonly x: number,
    readonly y: number,
    readonly z: number,
    readonly rot: number,
  ) {
    this.c = Math.cos(rot);
    this.s = Math.sin(rot);
  }
  at(px: number, py: number, pz: number): { x: number; y: number; z: number } {
    return { x: this.x + px * this.c + pz * this.s, y: this.y + py, z: this.z - px * this.s + pz * this.c };
  }
  box(px: number, py: number, pz: number, w: number, h: number, d: number, color: number): void {
    const p = this.at(px, py, pz);
    this.B.box(p.x, p.y, p.z, w, h, d, color, this.rot);
  }
  cyl(px: number, py: number, pz: number, r0: number, r1: number, h: number, color: number, seg = 8): void {
    const p = this.at(px, py, pz);
    this.B.cyl(p.x, p.y, p.z, r0, r1, h, color, seg);
  }
}

function floor(B: Boxes, r: Room, rng: Rng, wood: [number, number], fy: number): void {
  const w = r.x1 - r.x0;
  const d = r.z1 - r.z0;
  const cx = (r.x0 + r.x1) / 2;
  const cz = (r.z0 + r.z1) / 2;
  const y = fy;
  switch (r.kind) {
    case 'kitchen':
    case 'bath': {
      const [a, b] = rng.pick(TILES);
      const t = r.kind === 'bath' ? 0.36 : 0.5;
      B.box(cx, y, cz, w + 0.05, 0.05, d + 0.05, a);
      for (let x = r.x0; x < r.x1 - 0.01; x += t)
        for (let z = r.z0; z < r.z1 - 0.01; z += t) {
          const i = Math.round((x - r.x0) / t) + Math.round((z - r.z0) / t);
          if (i % 2) B.box(Math.min(x + t / 2, r.x1 - t / 2), y + 0.05, Math.min(z + t / 2, r.z1 - t / 2), Math.min(t, w), 0.004, Math.min(t, d), b);
        }
      break;
    }
    default: {
      if ((r.kind === 'bed' || r.kind === 'master' || r.kind === 'office') && rng.chance(0.55)) {
        B.box(cx, y, cz, w + 0.05, 0.06, d + 0.05, rng.pick(CARPETS));
        break;
      }
      B.box(cx, y, cz, w + 0.05, 0.05, d + 0.05, wood[0]);
      const plank = 0.2;
      for (let x = r.x0 + plank / 2, i = 0; x < r.x1; x += plank, i++) if (i % 2) B.box(x, y + 0.05, cz, plank * 0.96, 0.004, d, wood[1]);
    }
  }
}

function rug(B: Boxes, x: number, z: number, w: number, d: number, c: number, border: number, fy: number): void {
  if (w < 0.6 || d < 0.6) return;
  B.box(x, fy + 0.05, z, w, 0.02, d, border);
  B.box(x, fy + 0.07, z, w - 0.16, 0.006, d - 0.16, c);
}

function sofaPiece(P: Piece, len: number, fabric: number, rng: Rng): void {
  const dark = shade(fabric, 0.8);
  P.box(0, 0.06, 0, len, 0.36, 0.9, dark);
  for (const k of [-1, 1]) P.box(k * (len / 2 - 0.09), 0.06, 0.02, 0.18, 0.62, 0.86, fabric);
  P.box(0, 0.42, -0.33, len - 0.36, 0.48, 0.22, fabric);
  const n = len > 1.9 ? 3 : 2;
  const cw = (len - 0.36) / n;
  for (let i = 0; i < n; i++) P.box(-len / 2 + 0.18 + cw * (i + 0.5), 0.42, 0.08, cw - 0.04, 0.12, 0.6, shade(fabric, 1.08));
  for (const k of [-1, 1]) P.box(k * (len / 2 - 0.4), 0.54, -0.16, 0.36, 0.3, 0.12, rng.pick(BLANKETS));
  for (const k of [-1, 1]) for (const j of [-1, 1]) P.box(k * (len / 2 - 0.1), 0, j * 0.36, 0.06, 0.06, 0.06, DARK);
}

function armchair(P: Piece, fabric: number): void {
  P.box(0, 0.06, 0, 0.82, 0.36, 0.82, shade(fabric, 0.8));
  for (const k of [-1, 1]) P.box(k * 0.33, 0.06, 0.02, 0.16, 0.6, 0.78, fabric);
  P.box(0, 0.42, -0.3, 0.5, 0.5, 0.2, fabric);
  P.box(0, 0.42, 0.08, 0.5, 0.12, 0.56, shade(fabric, 1.08));
}

function bookshelf(P: Piece, len: number, wood: [number, number], rng: Rng): void {
  const h = 1.9;
  P.box(0, 0, 0, len, h, 0.34, wood[1]);
  P.box(0, 0.06, 0.02, len - 0.08, h - 0.1, 0.3, shade(wood[1], 0.55));
  for (let y = 0.4; y < h - 0.1; y += 0.38) {
    P.box(0, y, 0.02, len - 0.08, 0.03, 0.31, wood[0]);
    let x = -len / 2 + 0.08;
    while (x < len / 2 - 0.12) {
      const bw = 0.04 + rng.next() * 0.05;
      if (rng.chance(0.85)) P.box(x + bw / 2, y + 0.03, 0.04, bw, 0.2 + rng.next() * 0.1, 0.22, rng.pick(BOOKS));
      x += bw + 0.005;
    }
  }
  P.box(0, h, 0, len + 0.04, 0.04, 0.38, wood[0]);
}

function fireplace(P: Piece, rich: boolean): void {
  const brick = rich ? 0xe8e2d6 : 0xa65a46;
  P.box(0, 0, 0, 1.6, 1.1, 0.55, brick);
  P.box(0, 0.12, 0.18, 0.86, 0.7, 0.2, 0x1a1414);
  P.box(0, 0.12, 0.2, 0.6, 0.12, 0.12, 0x6b4a32);
  P.box(0, 0.24, 0.2, 0.3, 0.14, 0.1, 0xff8a3d);
  P.box(0, 1.1, 0.02, 1.8, 0.07, 0.62, rich ? 0xf6f2ea : 0x6b4a32);
  P.box(0, 0, 0.42, 1.8, 0.05, 0.36, 0x5a5a5a);
  P.box(0.55, 1.17, 0, 0.05, 0.3, 0.05, GOLD);
  P.box(-0.5, 1.17, 0, 0.2, 0.26, 0.04, 0x2f4a6b);
}

function console_(P: Piece, len: number, wood: [number, number]): void {
  P.box(0, 0, 0, len, 0.78, 0.42, wood[1]);
  P.box(0, 0.78, 0, len + 0.04, 0.04, 0.46, wood[0]);
  for (let i = 0; i < 3; i++) P.box(-len / 3 + (i * len) / 3, 0.5, 0.215, len / 3 - 0.06, 0.18, 0.01, shade(wood[1], 0.8));
}

function kitchenRun(P: Piece, len: number, wood: [number, number], rng: Rng, rich: boolean): void {
  const top = rich ? 0xf2f0ea : rng.pick([0xe8e2d6, 0x3a3a40, 0xd8c8a8, 0xf2f0ea]);
  const cab = rng.pick([wood[1], 0xf2f0ea, 0x5a7a8a, 0x8a9a7a, 0xe8dcc0]);
  // Fridge at the left end.
  const fl = -len / 2 + 0.42;
  P.box(fl, 0, 0, 0.8, 1.88, 0.66, rich ? STEEL : 0xeceae4);
  P.box(fl, 1.22, 0.335, 0.76, 0.02, 0.01, 0x8a8f96);
  P.box(fl + 0.3, 0.6, 0.34, 0.03, 0.5, 0.03, 0x6a6e74);
  // Base units and worktop.
  const x0 = fl + 0.42;
  const runLen = len / 2 - x0;
  const mid = x0 + runLen / 2;
  P.box(mid, 0, 0, runLen, 0.86, 0.6, cab);
  P.box(mid, 0, 0.28, runLen, 0.1, 0.05, 0x2a2a30);
  P.box(mid, 0.86, 0.01, runLen + 0.02, 0.05, 0.64, top);
  for (let x = x0 + 0.3; x < len / 2 - 0.1; x += 0.6) {
    P.box(x, 0.12, 0.305, 0.55, 0.7, 0.01, shade(cab, 0.92));
    P.box(x, 0.72, 0.315, 0.16, 0.02, 0.02, 0x8a8f96);
  }
  // Sink and stove.
  const sx = x0 + runLen * 0.3;
  P.box(sx, 0.88, 0.02, 0.6, 0.02, 0.42, 0x9aa0a8);
  P.box(sx, 0.9, -0.22, 0.04, 0.24, 0.04, STEEL);
  const ox = x0 + runLen * 0.72;
  P.box(ox, 0.91, 0, 0.6, 0.01, 0.56, 0x1f1f24);
  for (const [bx, bz] of [[-0.14, -0.12], [0.14, -0.12], [-0.14, 0.13], [0.14, 0.13]]) P.cyl(ox + bx, 0.92, bz, 0.08, 0.08, 0.01, 0x3a3a40);
  P.box(ox, 0.1, 0.305, 0.56, 0.58, 0.01, 0x1f1f24);
  // A pot on the stove, a kettle, a bowl of fruit.
  P.cyl(ox - 0.14, 0.92, -0.12, 0.1, 0.1, 0.12, STEEL);
  P.cyl(sx + 0.55, 0.91, -0.05, 0.12, 0.08, 0.06, 0xf6f2ea);
  for (const [fx, fz, fc] of [[0.03, 0, 0xffb347], [-0.04, 0.03, 0xd94848], [0, -0.04, 0xffd24a]] as const) P.cyl(sx + 0.55 + fx, 0.96, -0.05 + fz, 0.035, 0.035, 0.05, fc, 6);
  // Wall cabinets and a hood.
  P.box(mid, 1.45, -0.12, runLen, 0.7, 0.36, cab);
  for (let x = x0 + 0.3; x < len / 2 - 0.1; x += 0.6) P.box(x, 1.5, 0.065, 0.55, 0.6, 0.01, shade(cab, 0.92));
  P.box(ox, 1.3, -0.08, 0.66, 0.15, 0.46, rich ? STEEL : 0xd8d8d8);
}

function counters(P: Piece, len: number, wood: [number, number], rng: Rng): void {
  const cab = rng.pick([wood[1], 0xf2f0ea, 0x8a9a7a]);
  P.box(0, 0, 0, len, 0.86, 0.6, cab);
  P.box(0, 0.86, 0.01, len + 0.02, 0.05, 0.64, 0xe8e2d6);
  for (let x = -len / 2 + 0.3; x < len / 2 - 0.1; x += 0.6) P.box(x, 0.12, 0.305, 0.55, 0.7, 0.01, shade(cab, 0.92));
  P.box(len / 2 - 0.35, 0.91, -0.05, 0.4, 0.26, 0.3, 0xe8e8e8); // microwave
  P.box(len / 2 - 0.35, 0.95, 0.105, 0.28, 0.18, 0.01, 0x1f1f24);
}

function dining(B: Boxes, x: number, z: number, w: number, d: number, wood: [number, number], rng: Rng, fy: number, solids: LocalBox[]): void {
  if (w < 0.8) return;
  for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B.box(x + lx * (w / 2 - 0.08), fy, z + lz * (d / 2 - 0.08), 0.07, 0.72, 0.07, wood[1]);
  B.box(x, fy + 0.72, z, w, 0.05, d, wood[0]);
  const chair = rng.pick([wood[1], 0xf2f0ea, 0x3a3a40]);
  const n = Math.max(1, Math.floor(w / 0.65));
  for (let i = 0; i < n; i++) {
    const cx = x - w / 2 + (w / n) * (i + 0.5);
    for (const k of [-1, 1]) {
      const cz = z + k * (d / 2 + 0.28);
      B.box(cx, fy, cz, 0.42, 0.45, 0.42, chair);
      B.box(cx, fy + 0.45, cz + k * 0.18, 0.42, 0.45, 0.06, chair);
    }
  }
  B.cyl(x, fy + 0.77, z, 0.12, 0.1, 0.06, 0xf6f2ea);
  solids.push({ x, z, hw: w / 2 + 0.1, hd: d / 2 + 0.5, h: 0.8 });
}

function bedPiece(P: Piece, bw: number, blanket: number, wood: [number, number], rng: Rng): void {
  const L = 2.05;
  // Frame and headboard (against the wall at -z).
  P.box(0, 0, 0, bw + 0.08, 0.28, L, wood[1]);
  P.box(0, 0, -L / 2 + 0.05, bw + 0.12, 1.05, 0.08, wood[0]);
  P.box(0, 0.28, 0.01, bw, 0.22, L - 0.08, 0xf6f2ea);
  P.box(0, 0.5, 0.25, bw + 0.04, 0.05, L * 0.62, blanket);
  P.box(0, 0.42, 0.25 - L * 0.31, bw + 0.04, 0.12, 0.08, shade(blanket, 0.9));
  for (const k of bw > 1.2 ? [-1, 1] : [0]) P.box((k * bw) / 4, 0.5, -L / 2 + 0.3, bw > 1.2 ? bw / 2 - 0.12 : bw - 0.2, 0.12, 0.34, rng.chance(0.5) ? 0xffffff : shade(blanket, 1.3));
  P.box(0, 0.28, L / 2 - 0.1, bw + 0.08, 0.2, 0.06, wood[0]);
}

function nightstand(P: Piece, x: number, z: number, wood: [number, number], rng: Rng): void {
  P.box(x, 0, z, 0.45, 0.5, 0.4, wood[1]);
  P.box(x, 0.5, z, 0.47, 0.03, 0.42, wood[0]);
  P.box(x, 0.3, z + 0.2, 0.36, 0.14, 0.01, shade(wood[1], 0.8));
  P.cyl(x - 0.08, 0.53, z - 0.05, 0.06, 0.06, 0.2, 0x8a8f96, 6);
  P.cyl(x - 0.08, 0.73, z - 0.05, 0.14, 0.08, 0.16, rng.pick([0xfff2c8, 0xf6e3c0, 0xe8e0d0]), 8);
}

function wardrobe(P: Piece, len: number, wood: [number, number], rng: Rng): void {
  const c = rng.pick([wood[1], 0xf2f0ea, 0xe8dcc0]);
  P.box(0, 0, 0, len, 2.0, 0.58, c);
  P.box(0, 2.0, 0, len + 0.04, 0.04, 0.6, shade(c, 0.85));
  const n = len > 1.2 ? 3 : 2;
  for (let i = 1; i < n; i++) P.box(-len / 2 + (len / n) * i, 0.06, 0.295, 0.015, 1.88, 0.01, shade(c, 0.7));
  for (let i = 0; i < n; i++) P.box(-len / 2 + (len / n) * (i + 0.5) + 0.12, 1.0, 0.3, 0.02, 0.16, 0.02, 0x8a8f96);
}

function dresser(P: Piece, len: number, wood: [number, number], rng: Rng): void {
  P.box(0, 0, 0, len, 0.82, 0.46, wood[1]);
  P.box(0, 0.82, 0, len + 0.03, 0.04, 0.48, wood[0]);
  for (let y = 0.1; y < 0.8; y += 0.24)
    for (const k of [-1, 1]) {
      P.box((k * len) / 4, y, 0.235, len / 2 - 0.06, 0.2, 0.01, shade(wood[1], 0.85));
      P.box((k * len) / 4, y + 0.1, 0.245, 0.1, 0.02, 0.02, GOLD);
    }
  // Mirror and a little clutter.
  P.box(0, 0.86, -0.18, len * 0.7, 0.6, 0.03, shade(wood[0], 0.9));
  P.box(0, 0.9, -0.16, len * 0.6, 0.5, 0.01, 0xc8dce8);
  P.cyl(-len / 2 + 0.12, 0.86, 0.05, 0.04, 0.03, 0.14, rng.pick([0xe06a8a, 0x5ab8ff, 0xffd24a]), 6);
}

function desk(P: Piece, len: number, wood: [number, number], fabric: number, office = false): void {
  P.box(0, 0, 0, len, 0.74, office ? 0.7 : 0.55, wood[1]);
  P.box(0, 0.74, 0, len + 0.04, 0.03, (office ? 0.7 : 0.55) + 0.04, wood[0]);
  P.box(-len / 2 + 0.22, 0.06, 0.02, 0.36, 0.62, (office ? 0.7 : 0.55) - 0.06, shade(wood[1], 0.85));
  // Monitor and a lamp.
  P.box(0.2, 0.77, -0.18, 0.06, 0.12, 0.06, DARK);
  P.box(0.2, 0.89, -0.18, 0.56, 0.34, 0.04, 0x15151a);
  P.box(0.2, 0.91, -0.155, 0.5, 0.28, 0.01, 0x23314a);
  P.box(0.2, 0.77, 0.08, 0.44, 0.02, 0.14, 0x2a2a30);
  // Chair, pulled out.
  P.cyl(0, 0, 0.62, 0.05, 0.05, 0.42, 0x3a3a40, 6);
  P.box(0, 0.42, 0.62, 0.48, 0.08, 0.46, fabric);
  P.box(0, 0.5, 0.86, 0.46, 0.5, 0.06, fabric);
}

function bathtub(P: Piece, shower: boolean): void {
  if (shower) {
    P.box(-0.45, 0, 0, 0.8, 0.12, 0.74, WHITE);
    P.box(-0.45, 0.12, 0.36, 0.8, 1.7, 0.02, 0xbfe4f0);
    P.box(-0.06, 0.12, 0, 0.02, 1.7, 0.74, 0xbfe4f0);
    P.box(-0.45, 1.75, -0.3, 0.06, 0.06, 0.16, STEEL);
    return;
  }
  P.box(0, 0, 0, 1.7, 0.55, 0.76, WHITE);
  P.box(0, 0.3, 0, 1.5, 0.26, 0.56, 0x9fd8f0);
  P.box(-0.72, 0.55, -0.25, 0.06, 0.16, 0.06, STEEL);
}

function toilet(P: Piece): void {
  P.box(0, 0, -0.27, 0.42, 0.72, 0.18, WHITE);
  P.cyl(0, 0, 0.04, 0.16, 0.19, 0.4, WHITE, 8);
  P.box(0, 0.4, 0.06, 0.38, 0.04, 0.46, 0xf0ede6);
}

function vanity(P: Piece, len: number, rich: boolean): void {
  P.box(0, 0, 0, len, 0.82, 0.48, rich ? 0x5a3a26 : 0xf2f0ea);
  P.box(0, 0.82, 0, len + 0.02, 0.04, 0.5, rich ? 0xe8e2d6 : 0xd8d8d8);
  P.box(-0.1, 0.84, 0.02, 0.42, 0.04, 0.32, WHITE);
  P.box(-0.1, 0.86, -0.18, 0.03, 0.18, 0.03, STEEL);
  P.box(0, 0.98, -0.22, len * 0.85, 0.7, 0.03, 0xc8dce8);
}

function plant(B: Boxes, x: number, z: number, fy: number, rng: Rng): void {
  const pot = rng.pick([0xc96f5a, 0xf6f2ea, 0x3a3a40, 0x5a7a9a]);
  B.cyl(x, fy, z, 0.13, 0.17, 0.32, pot);
  const tall = rng.chance(0.5);
  if (tall) {
    B.cyl(x, fy + 0.3, z, 0.02, 0.02, 0.6, 0x6b4a32, 5);
    for (let i = 0; i < 4; i++) B.sphere(x + Math.cos(i * 1.7) * 0.14, fy + 0.85 + i * 0.12, z + Math.sin(i * 1.7) * 0.14, 0.17, rng.pick(PLANT), 0.8);
  } else for (let i = 0; i < 5; i++) B.sphere(x + Math.cos(i * 1.3) * 0.12, fy + 0.42 + (i % 2) * 0.1, z + Math.sin(i * 1.3) * 0.12, 0.15, rng.pick(PLANT), 0.7);
}

function floorLamp(B: Boxes, x: number, z: number, fy: number, rng: Rng): void {
  B.cyl(x, fy, z, 0.16, 0.16, 0.03, DARK);
  B.cyl(x, fy + 0.03, z, 0.02, 0.02, 1.45, 0x8a8f96, 5);
  B.cyl(x, fy + 1.42, z, 0.24, 0.14, 0.3, rng.pick([0xfff2c8, 0xf6e3c0, 0xe8e0d0]));
}

function piano(B: Boxes, x: number, z: number, fy: number): void {
  for (const [lx, lz] of [[-0.6, -0.7], [0.6, -0.7], [0, 0.7]]) B.box(x + lx, fy, z + lz, 0.1, 0.62, 0.1, 0x111114);
  B.box(x, fy + 0.62, z, 1.45, 0.3, 1.8, 0x111114);
  B.box(x, fy + 0.62, z - 0.95, 1.4, 0.12, 0.25, 0xf6f2ea);
  B.box(x + 0.1, fy + 0.95, z + 0.2, 1.2, 0.03, 1.2, 0x1a1a20);
  B.box(x, fy, z - 1.4, 0.9, 0.48, 0.38, 0x111114);
}

function shade(c: number, k: number): number {
  const r = Math.min(255, Math.round(((c >> 16) & 255) * k));
  const g = Math.min(255, Math.round(((c >> 8) & 255) * k));
  const b = Math.min(255, Math.round((c & 255) * k));
  return (r << 16) | (g << 8) | b;
}

/** Small models for the things worth stealing. */
export function lootMesh(kind: LootKind, mat: THREE.Material): THREE.Object3D {
  const B = new Boxes();
  const c = LOOT[kind].color;
  switch (kind) {
    case 'cash':
      for (let i = 0; i < 3; i++) B.box((i - 1) * 0.05, i * 0.025, (i % 2) * 0.03, 0.17, 0.025, 0.08, i % 2 ? 0x5aae58 : c);
      B.box(0, 0.05, 0.015, 0.04, 0.03, 0.09, 0xf2e6c2);
      break;
    case 'wallet':
      B.box(0, 0, 0, 0.12, 0.03, 0.09, c);
      B.box(0.01, 0.03, 0, 0.1, 0.005, 0.07, 0x5aae58);
      break;
    case 'necklace':
      for (let i = 0; i < 9; i++) {
        const a = (i / 8) * Math.PI;
        B.box(Math.cos(a) * 0.1, 0, Math.sin(a) * 0.08, 0.025, 0.015, 0.025, c);
      }
      B.box(0, 0, 0.1, 0.04, 0.025, 0.04, 0xd94848);
      break;
    case 'bracelet':
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        B.box(Math.cos(a) * 0.05, 0, Math.sin(a) * 0.05, 0.025, 0.02, 0.025, c);
      }
      break;
    case 'ring':
      B.cyl(0, 0, 0, 0.03, 0.03, 0.02, c, 8);
      B.box(0, 0.02, 0, 0.025, 0.025, 0.025, 0x9fe8ff);
      break;
    case 'watch':
      B.box(0, 0, 0, 0.04, 0.01, 0.16, 0x3a3a40);
      B.cyl(0, 0.01, 0, 0.035, 0.035, 0.02, c, 8);
      B.box(0, 0.03, 0, 0.04, 0.004, 0.04, 0xf6f2ea);
      break;
    case 'jewels':
      B.box(0, 0, 0, 0.26, 0.1, 0.18, c);
      B.box(0, 0.1, -0.08, 0.26, 0.14, 0.02, c);
      B.box(0, 0.1, 0, 0.22, 0.01, 0.14, 0xe8c8d8);
      for (const [x, z, k] of [[-0.06, 0.02, 0x9fe8ff], [0.03, -0.02, 0xd94848], [0.07, 0.04, GOLD]] as const) B.box(x, 0.105, z, 0.035, 0.03, 0.035, k);
      break;
    case 'laptop':
      B.box(0, 0, 0, 0.34, 0.02, 0.24, 0x8a8f96);
      B.box(0, 0.02, -0.11, 0.34, 0.22, 0.015, 0x6a6e74);
      B.box(0, 0.035, -0.1, 0.3, 0.18, 0.004, 0x23314a);
      break;
    case 'console':
      B.box(0, 0, 0, 0.3, 0.07, 0.24, c);
      B.box(0.09, 0.07, 0.06, 0.03, 0.005, 0.1, 0x2ee6c9);
      B.box(-0.08, 0, 0.2, 0.14, 0.03, 0.08, 0x3a3a40);
      break;
    case 'camera':
      B.box(0, 0, 0, 0.14, 0.09, 0.07, c);
      B.cyl(0.02, 0.02, 0.06, 0.035, 0.035, 0.06, 0x111114, 8);
      B.box(-0.04, 0.09, 0, 0.04, 0.02, 0.04, 0x3a3a40);
      break;
    case 'gold':
      B.box(0, 0, 0, 0.24, 0.06, 0.1, c);
      B.box(0, 0.06, 0, 0.2, 0.012, 0.07, 0xffe78a);
      break;
    case 'safe':
      B.box(0, 0, 0, 0.6, 0.62, 0.55, 0x4a4f56);
      B.box(0, 0.05, 0.276, 0.5, 0.52, 0.01, 0x5a5f66);
      B.box(0.08, 0.24, 0.285, 0.13, 0.13, 0.02, 0xc8ccd2);
      B.box(-0.15, 0.3, 0.29, 0.04, 0.14, 0.03, 0xc8ccd2);
      break;
  }
  const g = B.build();
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true;
  return m;
}

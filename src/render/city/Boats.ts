import { hex, type RGB } from '../MeshBuilder';
import type { StaticBoat } from '@/world/CityData';
import { Kit, darken, GLASS, type BoxRef } from './Kit';

/** Water surface height; hulls sit in it. */
export const WATERLINE = -1.1;

const WHITE: RGB = hex(0xf4f1ea);
const DARK: RGB = hex(0x2a2a30);
const STEEL: RGB = hex(0x9aa3ad);
const WOOD: RGB = hex(0xb08a62);

type P = { x: number; z: number };

/** Vertical extrusion of a convex outline with a coloured top cap. */
function extrude(kit: Kit, outline: P[], y0: number, y1: number, side: RGB, top: RGB, key: 'plain' | 'wood' = 'plain'): void {
  const mb = kit.g('plain');
  let cx = 0;
  let cz = 0;
  for (const p of outline) {
    cx += p.x / outline.length;
    cz += p.z / outline.length;
  }
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % outline.length];
    let nx = b.z - a.z;
    let nz = -(b.x - a.x);
    const l = Math.hypot(nx, nz) || 1;
    nx /= l;
    nz /= l;
    const mx = (a.x + b.x) / 2 - cx;
    const mz = (a.z + b.z) / 2 - cz;
    const outward = nx * mx + nz * mz > 0;
    const [p, q] = outward ? [b, a] : [a, b];
    const n = outward ? { x: nx, y: 0, z: nz } : { x: -nx, y: 0, z: -nz };
    // Slight tumblehome: the bottom is tucked in towards the centre.
    const tuck = (v: P, k: number) => ({ x: cx + (v.x - cx) * k, z: cz + (v.z - cz) * k });
    const pb = tuck(p, 0.86);
    const qb = tuck(q, 0.86);
    mb.quad({ x: pb.x, y: y0, z: pb.z }, { x: qb.x, y: y0, z: qb.z }, { x: q.x, y: y1, z: q.z }, { x: p.x, y: y1, z: p.z }, n, [0, 0, 0, 0, 0, 0, 0, 0], side);
  }
  const deck = kit.g(key);
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % outline.length];
    // Fan triangle; flip to face up.
    const cross = (a.x - cx) * (b.z - cz) - (a.z - cz) * (b.x - cx);
    const [p, q] = cross < 0 ? [a, b] : [b, a];
    deck.quad({ x: cx, y: y1, z: cz }, { x: p.x, y: y1, z: p.z }, { x: q.x, y: y1, z: q.z }, { x: q.x, y: y1, z: q.z }, { x: 0, y: 1, z: 0 }, [cx / 8, cz / 8, p.x / 8, p.z / 8, q.x / 8, q.z / 8, q.x / 8, q.z / 8], top);
  }
}

function hullOutline(L: number, B: number, bow: number, sternRound = 0): P[] {
  const h = L / 2;
  const pts: P[] = [
    { x: -h, z: -B / 2 + sternRound },
    { x: -h + sternRound, z: -B / 2 },
    { x: h - bow, z: -B / 2 },
    { x: h - bow * 0.35, z: -B * 0.3 },
    { x: h, z: 0 },
    { x: h - bow * 0.35, z: B * 0.3 },
    { x: h - bow, z: B / 2 },
    { x: -h + sternRound, z: B / 2 },
    { x: -h, z: B / 2 - sternRound },
  ];
  return pts;
}

/** Static moored boat at real scale, built along +x (bow) in local space. */
export function buildBoat(b: StaticBoat, kit: Kit): void {
  const L = b.len;
  const hull = hex(b.color);
  const y0 = WATERLINE - 0.6;
  switch (b.kind) {
    case 'skiff': {
      const B = L * 0.38;
      const deck = WATERLINE + 0.7;
      extrude(kit, hullOutline(L, B, L * 0.3, 0.2), y0, deck, hull, hex(0xe8e4dc));
      kit.cbox('plain', 0.2, 0, 0.45, 0.4, deck, deck + 0.9, WHITE);
      kit.cbox('glass', 0.62, 0, 0.04, 0.38, deck + 0.9, deck + 1.3, GLASS);
      kit.cbox('plain', -L / 2 - 0.25, 0, 0.25, 0.22, deck - 0.6, deck + 0.6, DARK);
      break;
    }
    case 'trawler': {
      const B = L * 0.3;
      const deck = WATERLINE + 1.5;
      extrude(kit, hullOutline(L, B, L * 0.22, 0.5), y0, deck, hull, hex(0x9a8a74), 'wood');
      kit.cbox('plain', 0, 0, L / 2, B / 2 + 0.02, deck - 0.4, deck - 0.2, WHITE);
      const wh: BoxRef = { cx: L * 0.15, cz: 0, hw: L * 0.12, hd: B * 0.32 };
      kit.cbox('plain', wh.cx, 0, wh.hw, wh.hd, deck, deck + 2.4, WHITE);
      kit.panel('glass', 'right', wh, 0, deck + 1.3, wh.hd * 1.6, 0.8, GLASS);
      kit.panel('glass', 'left', wh, 0, deck + 1.3, wh.hd * 1.6, 0.8, GLASS);
      kit.cbox('plain', wh.cx, 0, wh.hw + 0.2, wh.hd + 0.2, deck + 2.4, deck + 2.6, hull);
      // Mast, outrigger booms and the net drum.
      kit.cbox('plain', -L * 0.05, 0, 0.12, 0.12, deck, deck + L * 0.45, STEEL);
      for (const s of [-1, 1]) kit.g('plain').rotatedBox(-L * 0.05, deck + L * 0.32, s * (B / 2 + L * 0.12), 0.12, 0.12, L * 0.3, 0, STEEL);
      kit.g('plain').prism(-L * 0.32, 0, deck + 0.9, deck + 0.95, 0.9, 0.9, 10, darken(hull, 0.7));
      kit.cbox('plain', -L * 0.32, 0, 0.2, B * 0.35, deck, deck + 1.4, DARK);
      for (let i = 0; i < 3; i++) kit.cbox('plain', -L * 0.4 + i * 0.6, B * 0.25, 0.25, 0.25, deck, deck + 0.5, hex(0xff8a3d));
      break;
    }
    case 'tug': {
      const B = L * 0.36;
      const deck = WATERLINE + 1.4;
      extrude(kit, hullOutline(L, B, L * 0.2, 1.2), y0, deck, hull, hex(0x8a8a86));
      kit.cbox('plain', 0, 0, L / 2 - 0.4, B / 2 + 0.05, deck - 0.6, deck - 0.2, DARK);
      const wh: BoxRef = { cx: L * 0.08, cz: 0, hw: L * 0.16, hd: B * 0.34 };
      kit.cbox('plain', wh.cx, 0, wh.hw, wh.hd, deck, deck + 2.2, WHITE);
      kit.cbox('plain', wh.cx + 0.6, 0, wh.hw * 0.6, wh.hd * 0.9, deck + 2.2, deck + 4.2, WHITE);
      kit.panel('glass', 'right', { cx: wh.cx + 0.6, cz: 0, hw: wh.hw * 0.6, hd: wh.hd * 0.9 }, 0, deck + 3, wh.hw, 0.8, GLASS);
      kit.g('plain').prism(wh.cx - wh.hw * 0.4, 0, deck + 2.2, deck + 5.2, 0.6, 0.6, 8, hex(0xd94848));
      for (let i = -3; i <= 3; i++) kit.cbox('plain', i * (L / 8), B / 2 + 0.2, 0.35, 0.2, deck - 1, deck - 0.4, DARK);
      break;
    }
    case 'sail': {
      const B = L * 0.3;
      const deck = WATERLINE + 0.9;
      extrude(kit, hullOutline(L, B, L * 0.35, 0.3), y0, deck, WHITE, hex(0xd8c8a8), 'wood');
      kit.cbox('plain', 0, 0, L / 2 - 0.2, B / 2 + 0.03, deck - 0.3, deck - 0.15, hull);
      kit.cbox('plain', -L * 0.05, 0, L * 0.18, B * 0.28, deck, deck + 0.8, WHITE);
      kit.cbox('glass', -L * 0.05, 0, L * 0.16, B * 0.29, deck + 0.4, deck + 0.6, GLASS);
      kit.cbox('plain', L * 0.12, 0, 0.08, 0.08, deck, deck + L * 1.25, hex(0xd8d8d8));
      kit.cbox('plain', -L * 0.12, 0, L * 0.24, 0.07, deck + 1.3, deck + 1.42, STEEL);
      kit.cbox('plain', -L * 0.12, 0, L * 0.22, 0.16, deck + 1.42, deck + 1.75, hex(0x2f4a6b));
      break;
    }
    case 'cruiser':
    case 'yacht': {
      const B = L * 0.3;
      const deck = WATERLINE + (b.kind === 'yacht' ? 1.6 : 1.1);
      extrude(kit, hullOutline(L, B, L * 0.3, 0.6), y0, deck, WHITE, WOOD, 'wood');
      kit.cbox('plain', 0, 0, L / 2 - 0.5, B / 2 + 0.03, deck - 0.55, deck - 0.3, hull === WHITE ? hex(0x1f2a3a) : hull);
      const levels = b.kind === 'yacht' ? 3 : 1;
      for (let k = 0; k < levels; k++) {
        const hw = L * (0.28 - k * 0.06);
        const cx = -L * 0.05 - k * L * 0.03;
        const hd = B * (0.4 - k * 0.04);
        const y = deck + k * 2.1;
        kit.cbox('plain', cx, 0, hw, hd, y, y + 2.1, WHITE);
        kit.cbox('glass', cx + 0.1, 0, hw - 0.2, hd + 0.02, y + 0.9, y + 1.6, hex(0x1a2430));
      }
      if (b.kind === 'yacht') kit.cbox('plain', -L * 0.12, 0, 0.1, 0.1, deck + 6.3, deck + 8, STEEL);
      kit.cbox('plain', -L / 2 - 0.8, 0, 0.8, B * 0.42, WATERLINE + 0.1, WATERLINE + 0.25, WOOD);
      break;
    }
    case 'ferry': {
      const B = L * 0.26;
      const deck = WATERLINE + 2;
      extrude(kit, hullOutline(L, B, L * 0.14, 2), y0, deck, hex(0x2f4a6b), hex(0x8a8a86));
      kit.cbox('plain', 0, 0, L / 2 - 1, B / 2 + 0.05, deck - 0.4, deck, WHITE);
      for (let k = 0; k < 2; k++) {
        const box: BoxRef = { cx: -L * 0.04 * k, cz: 0, hw: L * (0.36 - k * 0.1), hd: B * (0.46 - k * 0.04) };
        const y = deck + k * 2.8;
        kit.cbox('plain', box.cx, 0, box.hw, box.hd, y, y + 2.8, WHITE);
        for (const face of ['left', 'right'] as const) kit.panel('glass', face, box, 0, y + 1.1, box.hw * 1.8, 1, GLASS);
      }
      kit.cbox('plain', -L * 0.08, 0, 1.2, 1.2, deck + 5.6, deck + 8.4, hex(0xffb347));
      kit.cbox('plain', -L * 0.08, 0, 1.3, 1.3, deck + 8.4, deck + 8.8, DARK);
      for (let i = -4; i <= 4; i++) kit.cbox('plain', i * (L / 10), 0, 0.3, B * 0.5, deck + 5.6, deck + 5.8, hex(0xd94848));
      break;
    }
  }
}

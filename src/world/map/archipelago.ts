import type { Generator } from './generate';
import type { CoastRing, Prop } from './types';
import { ISLANDS, ISLAND_NODES, ISLAND_WAYS } from './islands';
import { NODES } from './layout';
import { INTL, AURELIA_AIRPORT } from '@/world/airport/plan';
import { ISLAND as RALLY } from '@/world/rally/track';
import { obbContains, type OBB } from './geom';

type Frame = { x: number; z: number; rot: number };

/**
 * Second pass of the generator: the islands around the bay. Runs after the
 * main island is complete, so everything here is appended (roads, lots,
 * parking spots, props) and the city keeps every index it had.
 */
export function buildArchipelago(g: Generator, rings: CoastRing[]): void {
  const firstRoad = g.roads.length;
  g.coasts.push(...rings);
  g.buildRoads(ISLAND_WAYS, { ...NODES, ...ISLAND_NODES });
  const roads = g.roads.slice(firstRoad);
  clearCorridors(g, roads);
  closeMainlandBridge(g);
  intl(g);
  aurelia(g);
  cinder(g);
  mosswood(g);
  fortBell(g);
  coquina(g);
  gilded(g);
  pelican(g);
  g.lots(roads);
  g.streetFurniture(roads, 121);
  g.beaches(rings, 131);
  ISLANDS.forEach((d, i) => {
    const b = d.box;
    const area = (b.x1 - b.x0) * (b.z1 - b.z0);
    g.wilds(b, Math.round(area * (d.id === 'mosswood' ? 0.016 : 0.008)), 141 + i);
  });
}

/** The new causeway runs through a few rocks and trees on the Verde Valley shore. */
function clearCorridors(g: Generator, roads: Generator['roads']): void {
  const boxes: OBB[] = [];
  for (const r of roads)
    for (let i = 0; i < r.pts.length - 1; i++) {
      const a = r.pts[i];
      const b = r.pts[i + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len > 0.01) boxes.push({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, hw: len / 2 + 1, hd: r.half + r.sidewalk + 1, rot: Math.atan2(-(b.z - a.z), b.x - a.x) });
    }
  const keep = (p: Prop) => !boxes.some((o) => obbContains(o, p.x, p.z));
  for (let i = g.props.length - 1; i >= 0; i--) if (!keep(g.props[i])) g.props.splice(i, 1);
}

/** Route 9's old bridge to the mainland ends in open water: barriers well before the end. */
function closeMainlandBridge(g: Generator): void {
  const f: Frame = { x: -230, z: -1080, rot: 0 };
  g.S(f, 0, 0, { kind: 'billboard', w: 26, d: 1.2, h: 3.2, solid: true, enterable: false, sign: { text: 'BRIDGE CLOSED', bg: 0xd94848, fg: 0xffffff } }, false);
  for (let k = -5; k <= 5; k++) g.P('cone', f, k * 2.2, 6, 0, 1, 0xff7a3d, 0);
  for (const u of [-12, 12]) g.P('barrel', f, u, 3, 0, 1, 0xff7a3d, 0);
}

// ------------------------------------------------------------------ airports

/** Runway pavement, markings and edge lights between two ends. */
function runway(g: Generator, a: { x: number; z: number }, b: { x: number; z: number }, w: number, paved: boolean): void {
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const f: Frame = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, rot: Math.atan2(-(b.z - a.z), b.x - a.x) };
  g.pad(paved ? 'asphalt' : 'gravel', f, 0, 0, len, w, 3, { reserve: true, rot: 0 });
  if (paved) {
    const bars = Math.floor(w / 5);
    for (const end of [-1, 1]) {
      const ue = (end * len) / 2;
      for (let k = -bars; k <= bars; k++) if (k !== 0) g.mark(f, ue - end * 8, k * 2.2, 14, 1.1);
      g.mark(f, ue - end * 90, -w * 0.22, 22, 3);
      g.mark(f, ue - end * 90, w * 0.22, 22, 3);
    }
    for (let u = -len / 2 + 40; u < len / 2 - 40; u += 34) g.mark(f, u, 0, 16, 0.9);
    g.mark(f, 0, -w / 2 + 1, len - 4, 0.5);
    g.mark(f, 0, w / 2 - 1, len - 4, 0.5);
  } else {
    // Painted tyres along a grass or gravel strip.
    for (let u = -len / 2 + 6; u <= len / 2 - 6; u += 30) for (const v of [-w / 2 - 1, w / 2 + 1]) g.P('tire', f, u, v, 0, 1, 0xf4f1ea, 0);
  }
  for (let u = -len / 2 + 4; u <= len / 2 - 4; u += paved ? 30 : 40) for (const v of [-w / 2 - 1.5, w / 2 + 1.5]) g.P('runwayLight', f, u, v, 0, 1);
  g.P('windsock', f, len / 2 - 40, w / 2 + 14, 0, 1);
  g.P('windsock', f, -len / 2 + 40, -w / 2 - 14, 0, 1);
}

/** A straight taxiway with a yellow centre line. */
function taxi(g: Generator, x0: number, z0: number, x1: number, z1: number, w: number): void {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const f: Frame = { x: (x0 + x1) / 2, z: (z0 + z1) / 2, rot: Math.atan2(-(z1 - z0), x1 - x0) };
  g.pad('asphalt', f, 0, 0, len, w, 3, { reserve: true });
  for (let u = -len / 2 + 3; u < len / 2 - 3; u += 8) g.mark(f, u, 0, 4, 0.3, 0xf2c14a);
}

function rect(g: Generator, kind: Parameters<Generator['pad']>[0], x0: number, z0: number, x1: number, z1: number, layer: number, reserve = true, tint?: number): void {
  g.pad(kind, { x: (x0 + x1) / 2, z: (z0 + z1) / 2, rot: 0 }, 0, 0, x1 - x0, z1 - z0, layer, { reserve, tint });
}

function intl(g: Generator): void {
  const A = INTL;
  // Nothing grows airside or where the terminal stands.
  g.reserve({ x: -1495, z: -545, hw: 510, hd: 185, rot: 0 });
  g.pads.push({ kind: 'lawn', poly: [{ x: -1990, z: -720 }, { x: -1000, z: -720 }, { x: -1000, z: -440 }, { x: -1990, z: -440 }], layer: 1, tint: 0xe4ecc0 });
  runway(g, { x: A.runway.x0, z: A.runway.z }, { x: A.runway.x1, z: A.runway.z }, A.runway.w, true);
  taxi(g, A.taxiway.x0, A.taxiway.z, A.taxiway.x1, A.taxiway.z, A.taxiway.w);
  for (const x of A.links) taxi(g, x, A.runway.z + A.runway.w / 2 - 2, x, A.taxiway.z + A.taxiway.w / 2 - 2, A.taxiway.w);
  // Apron, the lane behind the stands and a lead-in line to every gate.
  rect(g, 'concrete', A.apron.x0, A.apron.z0, A.apron.x1, A.apron.z1, 3);
  taxi(g, A.apron.x0 - 10, A.taxiway.z, A.apron.x0 - 10, A.taxilane.z, 18);
  const lf: Frame = { x: (A.taxilane.x0 + A.taxilane.x1) / 2, z: A.taxilane.z, rot: 0 };
  for (let u = -(A.taxilane.x1 - A.taxilane.x0) / 2; u < (A.taxilane.x1 - A.taxilane.x0) / 2; u += 8) g.mark(lf, u, 0, 4, 0.3, 0xf2c14a);
  A.gates.forEach((gx) => {
    const sx = gx - 9;
    const sf: Frame = { x: sx, z: (A.taxilane.z - 458) / 2, rot: Math.PI / 2 };
    g.mark(sf, 0, 0, Math.abs(A.taxilane.z + 458), 0.35, 0xf2c14a);
    g.mark({ x: sx, z: -459, rot: 0 }, 0, 0, 6, 0.5, 0xf4f1ea);
  });
  // Landside: forecourt, lawns, the car park inside the loop.
  rect(g, 'plaza', A.hall.x0 - 30, A.hall.z1, A.hall.x1 + 30, -324, 2);
  rect(g, 'lawn', A.concourse.x0, A.concourse.z1, A.hall.x0, A.hall.z1 + 8, 2, true, 0xc8e0a0);
  rect(g, 'lawn', A.hall.x1, A.concourse.z1, A.concourse.x1, A.hall.z1 + 8, 2, true, 0xc8e0a0);
  rect(g, 'concrete', A.hall.x0, A.hall.z0 - 2, A.hall.x1, A.hall.z1 + 2, 3, true);
  rect(g, 'concrete', A.concourse.x0, A.concourse.z0 - 2, A.concourse.x1, A.concourse.z1, 3, true);
  g.parking({ x: -1400, z: -271, rot: 0 }, 0, 0, 280, 46, 0.5);
  for (let x = A.hall.x0 - 26; x <= A.hall.x1 + 26; x += 13) g.Pw('palm', x, -330, 0, 1.1);
  for (const x of [A.hall.x0 - 20, A.hall.x1 + 20]) g.Pw('flagpole', x, -340, 0, 1.4);
  // Airside buildings.
  g.S({ x: A.tower.x, z: A.tower.z, rot: Math.PI }, 0, 0, { kind: 'tower', w: 10, d: 10, h: 34, wall: 0xe8e4dc, roofColor: 0x2f3540, accent: 0x7ec8ff });
  for (const [k, x] of [-1790, -1720].entries())
    g.S({ x, z: -500, rot: Math.PI }, 0, 0, { kind: 'hangar', w: 56, d: 44, h: 15, roof: 'gable', wall: k ? 0xc9d4dc : 0xd6dee4, roofColor: 0x6b7a88, accent: 0x2f6fb5, sign: k === 0 ? { text: 'SOLMERA AIR', bg: 0x2f6fb5, fg: 0xffffff } : undefined });
  for (let k = 0; k < 4; k++) g.S({ x: -1880 + (k % 2) * 12, z: -470 - Math.floor(k / 2) * 12, rot: 0 }, 0, 0, { kind: 'tank', w: 8, d: 8, h: 7, wall: 0xf0ede4, enterable: false });
  g.S({ x: -1110, z: -500, rot: Math.PI }, 0, 0, { kind: 'fire', w: 30, d: 20, h: 8, wall: 0xc96f5a, roofColor: 0x6b6b70, accent: 0xd94848, sign: { text: 'AIRPORT FIRE', bg: 0xd94848, fg: 0xffffff } });
  // Airside fence (the terminal is the only way through on foot).
  g.fences.push({ pts: [{ x: -1990, z: -432 }, { x: A.concourse.x0, z: -432 }], kind: 'chain', h: 2.6 });
  g.fences.push({ pts: [{ x: A.concourse.x1, z: -432 }, { x: -1000, z: -432 }], kind: 'chain', h: 2.6 });
  g.S({ x: -1060, z: -350, rot: -Math.PI / 2 }, 0, 0, { kind: 'sign', w: 3, d: 1, h: 9, solid: true, enterable: false, sign: { text: 'SOLMERA INTL', bg: 0x2f6fb5, fg: 0xffffff, at: 'pole' } }, false);
}

function aurelia(g: Generator): void {
  const A = AURELIA_AIRPORT;
  g.reserve({ x: (A.runway.x0 + A.runway.x1) / 2, z: 520, hw: (A.runway.x1 - A.runway.x0) / 2 + 30, hd: 80, rot: 0 });
  g.pads.push({ kind: 'lawn', poly: [{ x: 1500, z: 440 }, { x: 2330, z: 440 }, { x: 2330, z: 610 }, { x: 1500, z: 610 }], layer: 1, tint: 0xe4ecc0 });
  runway(g, { x: A.runway.x0, z: A.runway.z }, { x: A.runway.x1, z: A.runway.z }, A.runway.w, true);
  taxi(g, A.taxiway.x0, A.taxiway.z, A.taxiway.x1, A.taxiway.z, A.taxiway.w);
  for (const x of A.links) taxi(g, x, A.runway.z - A.runway.w / 2 + 2, x, A.taxiway.z - 2, A.taxiway.w);
  rect(g, 'concrete', A.apron.x0, A.apron.z0, A.apron.x1, A.apron.z1, 3);
  const t = A.terminal;
  g.S({ x: t.x, z: t.z, rot: Math.PI }, 0, 0, { kind: 'terminal', w: t.w, d: t.d, h: 7, wall: 0xf3ead8, roofColor: 0x6b7a88, accent: 0xe0a030, sign: { text: 'AURELIA REGIONAL', bg: 0xe0a030, fg: 0x1f1f24 } });
  g.S({ x: 2030, z: 430, rot: Math.PI }, 0, 0, { kind: 'tower', w: 7, d: 7, h: 20, wall: 0xe8e0d0, roofColor: 0x3a3f4a, accent: 0xffcf7a });
  g.S({ x: 1700, z: 478, rot: -Math.PI / 2 }, 0, 0, { kind: 'hangar', w: 30, d: 24, h: 9, roof: 'gable', wall: 0xc9d4dc, roofColor: 0x7a8794, accent: 0xe0a030 });
  g.parking({ x: 1935, z: 388, rot: 0 }, 0, 0, 56, 22, 0.4);
  // Harbour: a ferry quay and finger piers on the north shore.
  for (const x of [1680, 1740]) g.decks.push({ x, z: -232, rot: 0, w: 8, d: 64, y: 1.4, kind: 'wood', rails: true });
  g.boats.push({ kind: 'ferry', x: 1860, z: -250, rot: 0, color: 0xf4f1ea, len: 46 });
  g.boats.push({ kind: 'trawler', x: 1710, z: -246, rot: Math.PI / 2, color: 0x3f6b8a, len: 14 });
  g.boats.push({ kind: 'sail', x: 1650, z: -238, rot: Math.PI / 2, color: 0xffffff, len: 10 });
  g.S({ x: 2412, z: 476, rot: -Math.PI / 2 }, 0, 0, { kind: 'lighthouse', w: 6, d: 6, h: 20, wall: 0xf6f2ea, accent: 0x2f6fb5, roofColor: 0x333a44, enterable: false });
}

function cinder(g: Generator): void {
  // Nothing wild on the rally park: it has its own scenery.
  g.reserve({ x: (RALLY.x0 + RALLY.x1) / 2, z: (RALLY.z0 + RALLY.z1) / 2, hw: (RALLY.x1 - RALLY.x0) / 2 + 4, hd: (RALLY.z1 - RALLY.z0) / 2 + 4, rot: 0 });
  runway(g, { x: 300, z: -1720 }, { x: 300, z: -1300 }, 20, false);
  rect(g, 'gravel', 315, -1330, 400, -1282, 3);
  g.S({ x: 360, z: -1345, rot: 0 }, 0, 0, { kind: 'shack', w: 8, d: 6, h: 3, wall: 0xe8d4a0, roofColor: 0x5a5f6b, accent: 0xff8a3c, sign: { text: 'CINDER STRIP', bg: 0xff8a3c, fg: 0x1f1f24 } });
  g.S({ x: 380, z: -1360, rot: 0 }, 0, 0, { kind: 'tank', w: 4, d: 4, h: 3.5, wall: 0xf0ede4, enterable: false });
  // Cars left by the strip for whoever flies in (no road reaches the island).
  g.parking({ x: 372, z: -1298, rot: 0 }, 0, 0, 28, 13, 0.45);
}

function mosswood(g: Generator): void {
  runway(g, { x: -1460, z: 1200 }, { x: -1060, z: 1200 }, 18, false);
  g.S({ x: -1100, z: 1262, rot: Math.PI }, 0, 0, { kind: 'cottage', w: 14, d: 10, h: 3.6, roof: 'gable', wall: 0x8a6a4a, roofColor: 0x3f5a3a, accent: 0x5fbf6a, sign: { text: 'RANGER STATION', bg: 0x3f5a3a, fg: 0xf3e3a6 } });
  g.S({ x: -1300, z: 1430, rot: 0 }, 0, 0, { kind: 'watertower', w: 6, d: 6, h: 16, wall: 0x6b4a2e, roofColor: 0x3f5a3a, enterable: false });
  const cabins: [number, number, number][] = [
    [-1400, 1340, 0.3],
    [-1340, 1380, -0.2],
    [-1200, 1400, 0.5],
    [-1150, 1340, 2.8],
  ];
  for (const [x, z, r] of cabins) {
    g.S({ x, z, rot: r }, 0, 0, { kind: 'cottage', w: 9, d: 7, h: 3, roof: 'gable', wall: 0x9a7a52, roofColor: 0x4a3a2a, accent: 0x5fbf6a });
    g.P('picnic', { x, z, rot: r }, 0, 7, 0, 1);
  }
  // Where the mail plane came down in '78: a sign and what's left.
  const w: Frame = { x: -1480, z: 1420, rot: 0.6 };
  g.S(w, 0, -8, { kind: 'sign', w: 3, d: 1, h: 3, solid: true, enterable: false, sign: { text: 'CRASH SITE 1978', bg: 0x3f3a2a, fg: 0xf3e3a6, at: 'pole' } }, false);
  for (let k = 0; k < 10; k++) g.P(k % 3 ? 'crate' : 'tire', w, (k - 5) * 2.4, (k % 4) * 1.6, k, 1, 0x8a8f96, 0);
}

/** A star fort: stone curtain walls with bastions, a magazine and a later helipad. */
function fortBell(g: Generator): void {
  const cx = -160;
  const cz = 1360;
  const pts = [];
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    const r = k % 2 ? 34 : 52;
    pts.push({ x: cx + Math.cos(a) * r, z: cz + Math.sin(a) * r });
  }
  g.fences.push({ pts, kind: 'stone', closed: true, h: 3.2, color: 0xb8a07a });
  g.reserve({ x: cx, z: cz, hw: 54, hd: 54, rot: 0 });
  g.disc('gravel', cx, cz, 40, 2);
  g.S({ x: cx, z: cz - 8, rot: 0 }, 0, 0, { kind: 'shed', w: 12, d: 8, h: 3.4, roof: 'flat', wall: 0xb8a07a, roofColor: 0x8a7a5a, accent: 0x5a3a2a, sign: { text: 'POWDER MAGAZINE', bg: 0x5a3a2a, fg: 0xf3e3a6 } });
  g.P('flagpole', { x: cx + 10, z: cz + 10, rot: 0 }, 0, 0, 0, 1.4);
  g.S({ x: cx - 14, z: cz + 14, rot: 0 }, 0, 0, { kind: 'cottage', w: 10, d: 7, h: 3.2, roof: 'gable', wall: 0xc9b48a, roofColor: 0x6b4a3a, accent: 0x5a3a2a, sign: { text: 'KEEPER', bg: 0x5a3a2a, fg: 0xf3e3a6 } });
  for (let k = 0; k < 10; k += 2) {
    const a = (k / 10) * Math.PI * 2;
    g.Pw('barrel', cx + Math.cos(a) * 46, cz + Math.sin(a) * 46, a, 1.4, 0x2f3540);
  }
  helipad(g, cx + 90, cz - 10);
}

function coquina(g: Generator): void {
  const cx = 1150;
  const cz = 1250;
  g.S({ x: cx, z: cz + 40, rot: 0 }, 0, 0, { kind: 'bar', w: 16, d: 10, h: 3.6, roof: 'hip', wall: 0xe8d4a0, roofColor: 0xc9a050, accent: 0x2ee6c9, sign: { text: 'REEF BAR', bg: 0x2ee6c9, fg: 0x1f1f24 } });
  for (let k = 0; k < 5; k++) g.S({ x: cx - 100 + k * 34, z: cz + 70 - Math.abs(k - 2) * 8, rot: 0 }, 0, 0, { kind: 'shack', w: 7, d: 6, h: 3, roof: 'hip', wall: 0xf6f1e6, roofColor: 0xc9a050, accent: 0xff8a3c });
  // Seaplane dock out from the north shore.
  g.decks.push({ x: cx + 20, z: cz - 150, rot: 0, w: 6, d: 60, y: 1.2, kind: 'wood', rails: false });
  g.decks.push({ x: cx + 34, z: cz - 176, rot: 0, w: 28, d: 8, y: 1.2, kind: 'wood', rails: false });
  g.boats.push({ kind: 'skiff', x: cx + 8, z: cz - 162, rot: 0, color: 0xff8a3c, len: 6 });
  g.boats.push({ kind: 'skiff', x: cx + 30, z: cz - 168, rot: Math.PI / 2, color: 0x2ee6c9, len: 6 });
  helipad(g, cx - 40, cz - 30);
}

function gilded(g: Generator): void {
  const cx = -1500;
  const cz = -1440;
  g.reserve({ x: cx, z: cz, hw: 70, hd: 60, rot: 0 });
  g.S({ x: cx - 10, z: cz + 10, rot: 0 }, 0, 0, { kind: 'mansion', w: 40, d: 26, h: 9, floors: 2, roof: 'flat', wall: 0xf6f2ea, roofColor: 0xd6d0c4, trim: 0xffd24a, accent: 0xffd24a });
  g.fenceRect({ x: cx - 10, z: cz + 14, rot: 0 }, 0, 0, 90, 70, 'wall', ['front'], 0xf6f2ea);
  rect(g, 'lawn', cx - 55, cz - 21, cx + 35, cz + 49, 2, false, 0xb8e0a0);
  helipad(g, cx + 70, cz - 50);
  g.S({ x: cx + 92, z: cz - 52, rot: 0.8 }, 0, 0, { kind: 'shed', w: 12, d: 8, h: 4, roof: 'flat', wall: 0xf6f2ea, roofColor: 0xd6d0c4, accent: 0xffd24a, sign: { text: 'BOATHOUSE', bg: 0xffd24a, fg: 0x1f1f24 } });
  g.decks.push({ x: cx + 110, z: cz - 70, rot: 0.8, w: 8, d: 44, y: 1.2, kind: 'wood', rails: true });
  g.boats.push({ kind: 'yacht', x: cx + 132, z: cz - 92, rot: 0.8, color: 0xffffff, len: 26 });
}

function pelican(g: Generator): void {
  g.S({ x: 1520, z: -905, rot: 0 }, 0, 0, { kind: 'lighthouse', w: 7, d: 7, h: 24, wall: 0xf6f2ea, accent: 0xff6f9a, roofColor: 0x333a44 });
  g.S({ x: 1532, z: -884, rot: Math.PI }, 0, 0, { kind: 'cottage', w: 8, d: 6, h: 3, roof: 'gable', wall: 0xf6f1e6, roofColor: 0xff6f9a });
}

function helipad(g: Generator, x: number, z: number): void {
  g.disc('concrete', x, z, 11, 3);
  const f: Frame = { x, z, rot: 0 };
  g.mark(f, -3, 0, 1, 8);
  g.mark(f, 3, 0, 1, 8);
  g.mark(f, 0, 0, 6, 1);
  g.reserve({ x, z, hw: 13, hd: 13, rot: 0 });
}

/** For tests: how much of each island is really land. */
export function landShare(isLand: (x: number, z: number) => boolean, b: { x0: number; z0: number; x1: number; z1: number }): number {
  let n = 0;
  let t = 0;
  for (let x = b.x0; x < b.x1; x += 16)
    for (let z = b.z0; z < b.z1; z += 16) {
      t++;
      if (isLand(x, z)) n++;
    }
  return n / t;
}


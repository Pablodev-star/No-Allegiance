import { TRACK_W, track } from '@/world/rally/track';
import { INTL } from '@/world/airport/plan';
import { HALF, WORLD_SIZE, MASK_RES, MASK_CELL, DISTRICT_LIST, type CityData, type GroundKind } from '@/world/CityData';
import { obbCorners, type P2 } from '@/world/map/geom';
import { beachFrames } from '@/render/city/Ground';

export const MAP_PX = 2; // detail map pixels per world unit
/** Detail tiles: world metres per side. */
const TILE = 512;
/** Overview of the whole world (pixels per metre), used when zoomed far out. */
const OVERVIEW_PX = 0.4;
/** Detail tiles kept in memory at once. */
const MAX_TILES = 28;

const C = {
  deep: '#0a1730',
  waterLine: '#0f2140',
  shallow: '#12385a',
  surf: '#2a6f8f',
  land: '#1d1936',
  sand: '#5a4a34',
  walk: '#3a3466',
  road: '#8d84bd',
  highway: '#b0a8de',
  roadEdge: '#5d558f',
  dirt: '#5a4a3e',
  building: '#3f3878',
  buildingTop: '#4c4490',
  buildingEdge: '#14112a',
  pier: '#7a5a3e',
  landmark: '#ff3e6c',
  reserve: '#ffd24a',
};

const PAD: Record<GroundKind, string> = {
  grass: '#1f3a33',
  park: '#1f4a35',
  lawn: '#22472f',
  sand: '#5a4a34',
  dirt: '#3a3030',
  field: '#3a4a2a',
  concrete: '#2e2a4a',
  asphalt: '#2a2640',
  plaza: '#3a3466',
  gravel: '#35303f',
  court: '#2a4a48',
  track: '#4a2a3a',
  water: '#12385a',
};

const LANDMARK_KINDS = new Set(['lighthouse', 'ferris', 'church', 'civic', 'mall', 'hangar', 'terminal', 'tower', 'school', 'mansion', 'hotel', 'police', 'fire']);

/**
 * Renders the stylised map: a coarse overview of the whole world, and detail
 * tiles drawn the first time they come into view (open sea is never drawn,
 * it is just the background). Minimap and full map sample from it.
 */
export class MapRenderer {
  private overview: HTMLCanvasElement;
  private tiles = new Map<string, { c: HTMLCanvasElement | null; used: number }>();
  private frame = 0;
  /** Tiles with something other than open sea in them. */
  private busy = new Set<string>();

  constructor(private city: CityData) {
    this.overview = document.createElement('canvas');
    this.overview.width = Math.ceil(WORLD_SIZE * OVERVIEW_PX);
    this.overview.height = this.overview.width;
    this.draw(this.overview.getContext('2d')!, -HALF, -HALF, WORLD_SIZE, OVERVIEW_PX);
    const mark = (x: number, z: number) => this.busy.add(`${Math.floor((x + HALF) / TILE)},${Math.floor((z + HALF) / TILE)}`);
    for (const ring of city.coasts) for (const p of ring.pts) for (const dx of [-60, 0, 60]) for (const dz of [-60, 0, 60]) mark(p.x + dx, p.z + dz);
    for (let j = 0; j < MASK_RES; j += 8) for (let i = 0; i < MASK_RES; i += 8) if (city.land[j * MASK_RES + i]) mark(-HALF + i * MASK_CELL, -HALF + j * MASK_CELL);
    for (const r of city.roads) for (const p of r.pts) mark(p.x, p.z);
  }

  /** The detail tile (i, j), drawn on first use; null for open sea. */
  private tile(i: number, j: number): HTMLCanvasElement | null {
    const key = `${i},${j}`;
    let t = this.tiles.get(key);
    if (!t) {
      let c: HTMLCanvasElement | null = null;
      if (this.busy.has(key)) {
        c = document.createElement('canvas');
        c.width = c.height = TILE * MAP_PX;
        this.draw(c.getContext('2d')!, -HALF + i * TILE, -HALF + j * TILE, TILE, MAP_PX);
      }
      t = { c, used: this.frame };
      this.tiles.set(key, t);
      // Forget the least recently used tiles.
      const drawn = [...this.tiles.entries()].filter(([, v]) => v.c);
      if (drawn.length > MAX_TILES) {
        drawn.sort((a, b) => a[1].used - b[1].used);
        for (const [k] of drawn.slice(0, drawn.length - MAX_TILES)) this.tiles.delete(k);
      }
    }
    t.used = this.frame;
    return t.c;
  }

  /** Draws the square (ox, oz)-(ox + size, oz + size) of the world at `MP` pixels per metre. */
  private draw(ctx: CanvasRenderingContext2D, ox: number, oz: number, size: number, MP: number): void {
    ctx.imageSmoothingEnabled = false;
    const S = size * MP;
    const { land, shore } = this.city;
    const cellPx = MASK_CELL * MP;
    const PX = (v: number) => (v - ox) * MP;
    const PZ = (v: number) => (v - oz) * MP;
    const lineTo = (x: number, z: number) => ctx.lineTo(PX(x), PZ(z));
    const moveTo = (x: number, z: number) => ctx.moveTo(PX(x), PZ(z));
    const MAP_PX = MP;
    const path = (pts: P2[], close = true) => {
      ctx.beginPath();
      pts.forEach((p, i) => (i ? lineTo(p.x, p.z) : moveTo(p.x, p.z)));
      if (close) ctx.closePath();
    };

    // Water with a subtle diagonal line pattern and shallows.
    ctx.fillStyle = C.deep;
    ctx.fillRect(0, 0, S, S);
    ctx.fillStyle = C.waterLine;
    if (MP >= 1) for (let k = -S; k < S; k += 10) for (let y = 0; y < S; y += 2) ctx.fillRect(k + y, y, 1, 1);
    const i0 = Math.max(0, Math.floor((ox + HALF) / MASK_CELL));
    const j0 = Math.max(0, Math.floor((oz + HALF) / MASK_CELL));
    const i1 = Math.min(MASK_RES, Math.ceil((ox + size + HALF) / MASK_CELL));
    const j1 = Math.min(MASK_RES, Math.ceil((oz + size + HALF) / MASK_CELL));
    for (let j = j0; j < j1; j++)
      for (let i = i0; i < i1; i++) {
        const k = j * MASK_RES + i;
        if (land[k]) continue;
        if (shore[k] < 6) ctx.fillStyle = C.surf;
        else if (shore[k] < 24) ctx.fillStyle = C.shallow;
        else continue;
        ctx.fillRect(PX(-HALF + i * MASK_CELL), PZ(-HALF + j * MASK_CELL), Math.ceil(cellPx), Math.ceil(cellPx));
      }

    // Land, with a faint wash of each district's colour.
    ctx.fillStyle = C.land;
    for (const ring of this.city.coasts) {
      path(ring.pts);
      ctx.fill();
    }
    ctx.save();
    ctx.beginPath();
    for (const ring of this.city.coasts) ring.pts.forEach((p, i) => (i ? lineTo(p.x, p.z) : moveTo(p.x, p.z)));
    ctx.clip();
    ctx.globalAlpha = 0.09;
    for (const d of [...DISTRICT_LIST].reverse()) {
      ctx.fillStyle = d.color;
      path(d.poly);
      ctx.fill();
    }
    ctx.restore();

    // Gravel Point's stage on Cinder Isle.
    ctx.strokeStyle = '#b98a56';
    ctx.lineWidth = TRACK_W * MAP_PX;
    path(track().pts);
    ctx.stroke();

    // Beaches.
    ctx.fillStyle = C.sand;
    for (const ring of this.city.coasts) {
      const fr = beachFrames(ring.pts, ring.depth);
      const n = ring.pts.length;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        if (!fr[i].d && !fr[j].d) continue;
        const a = ring.pts[i];
        const b = ring.pts[j];
        ctx.beginPath();
        moveTo(a.x, a.z);
        lineTo(b.x, b.z);
        lineTo(b.x + fr[j].nx * fr[j].d, b.z + fr[j].nz * fr[j].d);
        lineTo(a.x + fr[i].nx * fr[i].d, a.z + fr[i].nz * fr[i].d);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Ground pads in layer order.
    const pads = this.city.pads.map((p, i) => ({ p, i })).sort((a, b) => a.p.layer - b.p.layer || a.i - b.i);
    for (const { p } of pads) {
      ctx.fillStyle = PAD[p.kind];
      path(p.poly);
      ctx.fill();
    }

    // Reserved plots for later phases: hatched with a dashed edge.
    for (const r of this.city.reserves) {
      ctx.save();
      path(r.poly);
      ctx.clip();
      ctx.fillStyle = 'rgba(255,210,74,0.12)';
      for (let k = -S; k < S; k += 12) {
        ctx.beginPath();
        ctx.moveTo(k, 0);
        ctx.lineTo(k + S, S);
        ctx.lineTo(k + S + 4, S);
        ctx.lineTo(k + 4, 0);
        ctx.fill();
      }
      ctx.restore();
      ctx.strokeStyle = C.reserve;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      path(r.poly);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Roads: pavement, edge, carriageway.
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const stroke = (pts: P2[], w: number, c: string) => {
      ctx.strokeStyle = c;
      ctx.lineWidth = w * MAP_PX;
      path(pts, false);
      ctx.stroke();
    };
    for (const r of this.city.roads) if (r.sidewalk > 0) stroke(r.pts, (r.half + r.sidewalk) * 2, C.walk);
    for (const j of this.city.junctions)
      if (j.walk > 0) {
        ctx.fillStyle = C.walk;
        ctx.beginPath();
        ctx.arc(PX(j.x), PZ(j.z), (j.r + j.walk) * MAP_PX, 0, Math.PI * 2);
        ctx.fill();
      }
    for (const r of this.city.roads) stroke(r.pts, r.half * 2 + 1, r.type === 'dirt' ? C.dirt : C.roadEdge);
    for (const j of this.city.junctions) {
      ctx.fillStyle = C.roadEdge;
      ctx.beginPath();
      ctx.arc(PX(j.x), PZ(j.z), (j.r + 0.5) * MAP_PX, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const r of this.city.roads) if (r.type !== 'dirt') stroke(r.pts, r.half * 2 - 1, r.type === 'highway' ? C.highway : C.road);
    for (const j of this.city.junctions) {
      ctx.fillStyle = C.road;
      ctx.beginPath();
      ctx.arc(PX(j.x), PZ(j.z), (j.r - 0.5) * MAP_PX, 0, Math.PI * 2);
      ctx.fill();
      if (j.island > 0) {
        ctx.fillStyle = PAD.park;
        ctx.beginPath();
        ctx.arc(PX(j.x), PZ(j.z), j.island * MAP_PX, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    for (const r of this.city.roads) if (r.type === 'highway') stroke(r.pts, 2, PAD.park);

    // Decks, piers and docks.
    ctx.fillStyle = C.pier;
    for (const d of this.city.decks) {
      if (d.kind === 'concrete') continue;
      path(obbCorners({ x: d.x, z: d.z, hw: d.w / 2, hd: d.d / 2, rot: d.rot }));
      ctx.fill();
    }
    // Boats as small light hulls.
    ctx.fillStyle = '#c8c4d8';
    for (const b of this.city.boats) {
      path(obbCorners({ x: b.x, z: b.z, hw: b.len / 2, hd: b.len * 0.16, rot: b.rot }));
      ctx.fill();
    }

    // Buildings with a hard drop shadow (fake height).
    const solids = this.city.structures.filter((s) => s.kind !== 'sign' && s.kind !== 'billboard');
    for (const s of solids) {
      const lift = Math.min(5, 1 + s.h / 6);
      const c = obbCorners({ x: s.x, z: s.z, hw: s.w / 2, hd: s.d / 2, rot: s.rot });
      ctx.fillStyle = C.buildingEdge;
      ctx.beginPath();
      c.forEach((p, i) => (i ? ctx.lineTo(PX(p.x) + lift, PZ(p.z) + lift) : ctx.moveTo(PX(p.x) + lift, PZ(p.z) + lift)));
      ctx.closePath();
      ctx.fill();
    }
    for (const s of solids) {
      const c = obbCorners({ x: s.x, z: s.z, hw: s.w / 2, hd: s.d / 2, rot: s.rot });
      ctx.fillStyle = LANDMARK_KINDS.has(s.kind) ? '#4f4296' : C.building;
      path(c);
      ctx.fill();
      ctx.strokeStyle = s.sign ? `#${s.sign.bg.toString(16).padStart(6, '0')}` : C.buildingTop;
      ctx.lineWidth = s.sign ? 2 : 1;
      path(c);
      ctx.stroke();
    }

    // Landmarks.
    const L = this.city.landmarks;
    ctx.strokeStyle = C.landmark;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(PX(L.wheel.x), PZ(L.wheel.z), L.wheel.r * MAP_PX * 0.6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#ffd24a';
    ctx.fillRect(PX(L.lighthouse.x) - 5, PZ(L.lighthouse.z) - 5, 10, 10);
    // Runway centre lines.
    ctx.fillStyle = '#e8e4dc';
    for (const r of [L.runway, INTL.runway])
      for (let x = r.x0 + 10; x < r.x1 - 10; x += 16) ctx.fillRect(PX(x), PZ(r.z) - 1, 8 * MAP_PX, 2);
    // Solmera International's terminal (built by its own module, not the generator).
    ctx.fillStyle = '#4f4296';
    ctx.strokeStyle = '#7ec8ff';
    ctx.lineWidth = 2;
    for (const b of [INTL.hall, INTL.concourse]) {
      ctx.fillRect(PX(b.x0), PZ(b.z0), (b.x1 - b.x0) * MAP_PX, (b.z1 - b.z0) * MAP_PX);
      ctx.strokeRect(PX(b.x0), PZ(b.z0), (b.x1 - b.x0) * MAP_PX, (b.z1 - b.z0) * MAP_PX);
    }
  }

  /**
   * Draws the map into `ctx` (w x h) centred on (cx, cz), with `scale` output
   * pixels per world unit, rotated so that `rotation` (radians) points up.
   */
  drawView(ctx: CanvasRenderingContext2D, w: number, h: number, cx: number, cz: number, scale: number, rotation = 0): void {
    this.frame++;
    ctx.save();
    ctx.fillStyle = C.deep;
    ctx.fillRect(0, 0, w, h);
    ctx.translate(Math.round(w / 2), Math.round(h / 2));
    ctx.rotate(rotation);
    // Far out: the whole-world overview.
    if (scale < 0.75) {
      const k = scale / OVERVIEW_PX;
      ctx.imageSmoothingEnabled = k < 1;
      ctx.imageSmoothingQuality = 'high';
      ctx.scale(k, k);
      ctx.drawImage(this.overview, -(cx + HALF) * OVERVIEW_PX, -(cz + HALF) * OVERVIEW_PX);
      ctx.restore();
      return;
    }
    const k = scale / MAP_PX;
    ctx.imageSmoothingEnabled = k < 0.5;
    ctx.imageSmoothingQuality = 'high';
    ctx.scale(k, k);
    // Tiles under the (possibly rotated) view.
    const r = Math.hypot(w, h) / 2 / scale + 4;
    const n = WORLD_SIZE / TILE - 1;
    const ti0 = Math.max(0, Math.floor((cx - r + HALF) / TILE));
    const ti1 = Math.min(n, Math.floor((cx + r + HALF) / TILE));
    const tj0 = Math.max(0, Math.floor((cz - r + HALF) / TILE));
    const tj1 = Math.min(n, Math.floor((cz + r + HALF) / TILE));
    for (let j = tj0; j <= tj1; j++)
      for (let i = ti0; i <= ti1; i++) {
        const c = this.tile(i, j);
        if (!c) continue;
        ctx.drawImage(c, (-HALF + i * TILE - cx) * MAP_PX, (-HALF + j * TILE - cz) * MAP_PX);
      }
    ctx.restore();
  }

  /** World → output pixel for a view drawn with drawView. */
  static project(x: number, z: number, w: number, h: number, cx: number, cz: number, scale: number, rotation = 0): [number, number] {
    const dx = (x - cx) * scale;
    const dz = (z - cz) * scale;
    const c = Math.cos(rotation);
    const s = Math.sin(rotation);
    return [w / 2 + dx * c - dz * s, h / 2 + dx * s + dz * c];
  }

  static unproject(px: number, py: number, w: number, h: number, cx: number, cz: number, scale: number, rotation = 0): [number, number] {
    const dx = px - w / 2;
    const dy = py - h / 2;
    const c = Math.cos(-rotation);
    const s = Math.sin(-rotation);
    return [cx + (dx * c - dy * s) / scale, cz + (dx * s + dy * c) / scale];
  }
}

/** Pixel sprites for blips. */
export function drawBlip(ctx: CanvasRenderingContext2D, kind: 'player' | 'waypoint' | 'mission' | 'npc' | 'shop', x: number, y: number, angle = 0, s = 1): void {
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  const px = (a: number, b: number, c: string, w = 1, h = 1) => {
    ctx.fillStyle = c;
    ctx.fillRect(a * s, b * s, w * s, h * s);
  };
  switch (kind) {
    case 'player': {
      ctx.rotate(angle);
      ctx.fillStyle = '#07060d';
      ctx.beginPath();
      ctx.moveTo(0, -6 * s);
      ctx.lineTo(5 * s, 5 * s);
      ctx.lineTo(0, 2.5 * s);
      ctx.lineTo(-5 * s, 5 * s);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(0, -4 * s);
      ctx.lineTo(3.4 * s, 3.4 * s);
      ctx.lineTo(0, 1.6 * s);
      ctx.lineTo(-3.4 * s, 3.4 * s);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'waypoint':
      px(-3, -8, '#07060d', 7, 7);
      px(-2, -7, '#ff3e6c', 5, 5);
      px(-1, -2, '#07060d', 3, 3);
      px(0, -2, '#ff3e6c', 1, 2);
      px(-1, -6, '#ffd0dc', 2, 1);
      break;
    case 'mission':
      px(-4, -4, '#07060d', 9, 9);
      px(-3, -3, '#ffd24a', 7, 7);
      px(-1, -2, '#07060d', 3, 1);
      px(0, -2, '#07060d', 1, 5);
      break;
    case 'npc':
      px(-2, -2, '#07060d', 5, 5);
      px(-1, -1, '#2ee6c9', 3, 3);
      break;
    case 'shop':
      px(-3, -3, '#07060d', 7, 7);
      px(-2, -2, '#5ab8ff', 5, 5);
      break;
  }
  ctx.restore();
}

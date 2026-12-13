import { HALF, WORLD_SIZE, MASK_RES, MASK_CELL, ROAD_W, type CityData } from '@/world/CityData';

export const MAP_PX = 2; // base map pixels per world unit

const C = {
  deep: '#0a1730',
  waterLine: '#0f2140',
  shallow: '#12385a',
  surf: '#2a6f8f',
  land: '#1d1936',
  lot: '#25204a',
  sand: '#5a4a34',
  park: '#1f4a35',
  concrete: '#2e2a4a',
  walk: '#3a3466',
  road: '#8d84bd',
  roadEdge: '#5d558f',
  building: '#3f3878',
  buildingTop: '#4c4490',
  buildingEdge: '#14112a',
  pier: '#7a5a3e',
  bridge: '#8f88b8',
  landmark: '#ff3e6c',
};

/** Renders the stylised city map once; minimap and full map sample from it. */
export class MapRenderer {
  readonly base: HTMLCanvasElement;

  constructor(private city: CityData) {
    this.base = document.createElement('canvas');
    this.base.width = WORLD_SIZE * MAP_PX;
    this.base.height = WORLD_SIZE * MAP_PX;
    this.draw();
  }

  /** World → base-canvas pixel. */
  static toMap(x: number, z: number): [number, number] {
    return [(x + HALF) * MAP_PX, (z + HALF) * MAP_PX];
  }

  private draw(): void {
    const ctx = this.base.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    const S = WORLD_SIZE * MAP_PX;
    const { land, shore, ground } = this.city;
    const cellPx = MASK_CELL * MAP_PX;

    // Water with a subtle diagonal line pattern.
    ctx.fillStyle = C.deep;
    ctx.fillRect(0, 0, S, S);
    ctx.fillStyle = C.waterLine;
    for (let k = -S; k < S; k += 10) {
      for (let y = 0; y < S; y += 2) ctx.fillRect(k + y, y, 1, 1);
    }
    for (let j = 0; j < MASK_RES; j++)
      for (let i = 0; i < MASK_RES; i++) {
        const k = j * MASK_RES + i;
        const x = i * cellPx;
        const y = j * cellPx;
        if (!land[k]) {
          if (shore[k] < 6) ctx.fillStyle = C.surf;
          else if (shore[k] < 24) ctx.fillStyle = C.shallow;
          else continue;
          ctx.fillRect(x, y, cellPx, cellPx);
          continue;
        }
        const g = ground[k];
        ctx.fillStyle = g === 'sand' ? C.sand : g === 'park' ? C.park : g === 'concrete' || g === 'dirt' ? C.concrete : g === 'plaza' || g === 'lawn' ? C.lot : C.land;
        ctx.fillRect(x, y, cellPx, cellPx);
      }

    const P = (v: number) => (v + HALF) * MAP_PX;
    // Sidewalk rings.
    ctx.fillStyle = C.walk;
    for (const b of this.city.blocks) {
      if (b.kind === 'beach') continue;
      ctx.fillRect(P(b.x0), P(b.z0), (b.x1 - b.x0) * MAP_PX, (b.z1 - b.z0) * MAP_PX);
      ctx.fillStyle = b.kind === 'park' ? C.park : C.lot;
      ctx.fillRect(P(b.x0 + 3), P(b.z0 + 3), (b.x1 - b.x0 - 6) * MAP_PX, (b.z1 - b.z0 - 6) * MAP_PX);
      ctx.fillStyle = C.walk;
    }
    // Roads.
    const hw = ROAD_W / 2;
    ctx.fillStyle = C.roadEdge;
    for (const r of this.city.roads) {
      if (r.axis === 'x') ctx.fillRect(P(r.x0 - hw), P(r.z0 - hw), (r.x1 - r.x0 + ROAD_W) * MAP_PX, ROAD_W * MAP_PX);
      else ctx.fillRect(P(r.x0 - hw), P(r.z0 - hw), ROAD_W * MAP_PX, (r.z1 - r.z0 + ROAD_W) * MAP_PX);
    }
    ctx.fillStyle = C.road;
    for (const r of this.city.roads) {
      if (r.axis === 'x') ctx.fillRect(P(r.x0 - hw + 1), P(r.z0 - hw + 1), (r.x1 - r.x0 + ROAD_W - 2) * MAP_PX, (ROAD_W - 2) * MAP_PX);
      else ctx.fillRect(P(r.x0 - hw + 1), P(r.z0 - hw + 1), (ROAD_W - 2) * MAP_PX, (r.z1 - r.z0 + ROAD_W - 2) * MAP_PX);
    }
    // Park pond.
    ctx.fillStyle = C.shallow;
    ctx.beginPath();
    ctx.arc(P(-30), P(60), 12 * MAP_PX, 0, Math.PI * 2);
    ctx.fill();

    // Buildings with a hard drop shadow (fake height).
    for (const b of this.city.buildings) {
      const x = P(b.x - b.w / 2);
      const y = P(b.z - b.d / 2);
      const w = b.w * MAP_PX;
      const d = b.d * MAP_PX;
      const lift = Math.min(6, 1 + b.h / 20);
      ctx.fillStyle = C.buildingEdge;
      ctx.fillRect(Math.round(x + lift), Math.round(y + lift), Math.round(w), Math.round(d));
      ctx.fillStyle = C.building;
      ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(d));
      ctx.fillStyle = C.buildingTop;
      ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), 2);
      ctx.fillRect(Math.round(x), Math.round(y), 2, Math.round(d));
    }

    // Landmarks.
    const L = this.city.landmarks;
    ctx.fillStyle = C.pier;
    ctx.fillRect(P(L.pier.x0), P(L.pier.z - L.pier.w / 2), (L.pier.x1 - L.pier.x0) * MAP_PX, L.pier.w * MAP_PX);
    ctx.fillStyle = C.bridge;
    ctx.fillRect(P(L.bridge.x0), P(L.bridge.z - 6), (L.bridge.x1 - L.bridge.x0) * MAP_PX, 12 * MAP_PX);
    ctx.fillStyle = '#5a566a';
    ctx.fillRect(P(L.jetty.x0), P(L.jetty.z - 3), (L.jetty.x1 - L.jetty.x0) * MAP_PX, 6 * MAP_PX);
    ctx.fillStyle = C.concrete;
    ctx.fillRect(P(L.quay.x0), P(L.quay.z0), (L.quay.x1 - L.quay.x0) * MAP_PX, (L.quay.z1 - L.quay.z0) * MAP_PX);
    ctx.strokeStyle = C.landmark;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(P(L.wheel.x), P(L.wheel.z), L.wheel.r * MAP_PX * 0.6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#ffd24a';
    ctx.fillRect(P(L.lighthouse.x) - 4, P(L.lighthouse.z) - 4, 8, 8);
  }

  /**
   * Draws the map into `ctx` (w x h) centred on (cx, cz), with `scale` output
   * pixels per world unit, rotated so that `rotation` (radians) points up.
   */
  drawView(ctx: CanvasRenderingContext2D, w: number, h: number, cx: number, cz: number, scale: number, rotation = 0): void {
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = C.deep;
    ctx.fillRect(0, 0, w, h);
    ctx.translate(Math.round(w / 2), Math.round(h / 2));
    ctx.rotate(rotation);
    const k = scale / MAP_PX;
    ctx.scale(k, k);
    const [mx, my] = MapRenderer.toMap(cx, cz);
    ctx.drawImage(this.base, -mx, -my);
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

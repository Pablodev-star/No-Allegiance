import * as THREE from 'three';
import { hash2 } from '@/core/math';
import { drawPixelText, textWidth } from './pixelFont';
import type { CityData, GroundKind } from '@/world/CityData';
import { MASK_RES } from '@/world/CityData';

/**
 * Every world texture is painted at 4 texels per metre so the whole city has
 * one consistent pixel density. Tiles repeat seamlessly; colour variety comes
 * from vertex tints.
 */
export const TEXELS_PER_M = 4;

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return [c, ctx];
}

export function pixelTexture(c: HTMLCanvasElement, opts: { repeat?: boolean; color?: boolean; mips?: boolean } = {}): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = opts.mips === false ? THREE.NearestFilter : THREE.NearestMipmapNearestFilter;
  t.generateMipmaps = opts.mips !== false;
  t.colorSpace = opts.color === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  if (opts.repeat !== false) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
  }
  t.needsUpdate = true;
  return t;
}

type RGB3 = [number, number, number];

/** Seamless value noise with the given period (in texels). */
function pnoise(x: number, y: number, cell: number, period: number, seed: number): number {
  const n = period / cell;
  const gx = x / cell;
  const gy = y / cell;
  const xi = Math.floor(gx);
  const yi = Math.floor(gy);
  const xf = gx - xi;
  const yf = gy - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const h = (a: number, b: number) => hash2(((a % n) + n) % n, ((b % n) + n) % n, seed);
  const a = h(xi, yi);
  const b = h(xi + 1, yi);
  const c = h(xi, yi + 1);
  const d = h(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Paints a tile pixel by pixel. `fn` returns an RGB colour for texel (x, y). */
function tile(w: number, h: number, fn: (x: number, y: number) => RGB3): THREE.CanvasTexture {
  const [c, ctx] = canvas(w, h);
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = fn(x, y);
      const k = (y * w + x) * 4;
      img.data[k] = Math.max(0, Math.min(255, r));
      img.data[k + 1] = Math.max(0, Math.min(255, g));
      img.data[k + 2] = Math.max(0, Math.min(255, b));
      img.data[k + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  return pixelTexture(c);
}

const add = (c: RGB3, v: number, k = 1): RGB3 => [c[0] + v, c[1] + v, c[2] + v * k];
const mix = (a: RGB3, b: RGB3, t: number): RGB3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const q = (v: number, steps: number) => Math.round(v * steps) / steps;

/** Size in metres covered by one repeat of each ground tile. */
export const GROUND_TILE_M: Record<GroundKind, number> = {
  grass: 32,
  lawn: 16,
  park: 32,
  sand: 32,
  dirt: 16,
  field: 16,
  concrete: 16,
  asphalt: 16,
  plaza: 8,
  gravel: 8,
  court: 8,
  track: 8,
  water: 16,
};

export function makeGroundTile(kind: GroundKind): THREE.CanvasTexture {
  const S = GROUND_TILE_M[kind] * TEXELS_PER_M;
  switch (kind) {
    case 'grass':
    case 'park': {
      const base: RGB3 = kind === 'park' ? [92, 152, 74] : [108, 162, 80];
      const dark: RGB3 = [84, 136, 66];
      const dry: RGB3 = [138, 170, 86];
      return tile(S, S, (x, y) => {
        const n = pnoise(x, y, 16, S, 3);
        const m = pnoise(x, y, 32, S, 9);
        let c = mix(base, dark, q(Math.max(0, n - 0.45) * 1.8, 3));
        c = mix(c, dry, q(Math.max(0, m - 0.6) * 2, 2));
        const h = hash2(x, y, 7);
        if (h > 0.985) return [214, 210, 120];
        if (h > 0.97) return add(c, -16);
        if (h < 0.04) return add(c, 14);
        return add(c, (hash2(x, y, 1) - 0.5) * 8);
      });
    }
    case 'lawn':
      return tile(S, S, (x, y) => {
        const stripe = Math.floor(x / 8) % 2 ? 8 : -2;
        const h = hash2(x, y, 11);
        return add([116, 178, 86], stripe + (h - 0.5) * 10 + (h > 0.97 ? -14 : 0), 0.7);
      });
    case 'sand':
      return tile(S, S, (x, y) => {
        const n = pnoise(x, y, 16, S, 5);
        const h = hash2(x, y, 13);
        const ripple = Math.sin((x * 0.35 + y * 0.9 + n * 6) * 0.9) > 0.92 ? -10 : 0;
        return add([238, 216, 164], (n - 0.5) * 10 + ripple + (h > 0.985 ? -30 : h < 0.01 ? 14 : 0), 0.8);
      });
    case 'dirt':
      return tile(S, S, (x, y) => {
        const n = pnoise(x, y, 8, S, 6);
        const h = hash2(x, y, 17);
        return add([196, 182, 160], (n - 0.5) * 24 + (h > 0.96 ? -24 : 0) + (h < 0.02 ? 18 : 0), 0.9);
      });
    case 'field':
      // Grey crop rows; the pad tint colours them.
      return tile(S, S, (x, y) => {
        const row = y % 4 < 2;
        const h = hash2(x, y, 19);
        return add(row ? [236, 236, 236] : [168, 168, 168], (h - 0.5) * 22 + (row && h > 0.9 ? -20 : 0));
      });
    case 'concrete':
      return tile(S, S, (x, y) => {
        const joint = x % 16 === 0 || y % 16 === 0;
        const h = hash2(x, y, 23);
        const n = pnoise(x, y, 16, S, 2);
        return add([184, 182, 174], (joint ? -26 : 0) + (h - 0.5) * 8 + (n - 0.5) * 10 + (h > 0.99 ? -18 : 0));
      });
    case 'asphalt':
      return tile(S, S, (x, y) => {
        const h = hash2(x, y, 9);
        const n = pnoise(x, y, 16, S, 4);
        return add([96, 94, 108], (h - 0.5) * 12 + (n - 0.5) * 10 + (h > 0.99 ? 22 : 0), 1);
      });
    case 'plaza':
      return tile(S, S, (x, y) => {
        const yy = y % 8;
        const off = Math.floor(y / 8) % 2 ? 4 : 0;
        const joint = yy === 0 || (x + off) % 8 === 0;
        const tileN = hash2(Math.floor((x + off) / 8), Math.floor(y / 8), 29);
        return add([214, 204, 186], (joint ? -30 : 0) + (tileN - 0.5) * 16 + (hash2(x, y, 3) - 0.5) * 6, 0.9);
      });
    case 'gravel':
      return tile(S, S, (x, y) => {
        const h = hash2(x, y, 31);
        return add([204, 198, 186], (h - 0.5) * 46, 0.9);
      });
    case 'court':
      return tile(S, S, (x, y) => add([84, 140, 126], (hash2(x, y, 37) - 0.5) * 8));
    case 'track':
      return tile(S, S, (x, y) => add([184, 92, 70], (hash2(x, y, 41) - 0.5) * 12 + (y % 8 === 0 ? 40 : 0)));
    case 'water':
      return tile(S, S, (x, y) => add([70, 170, 200], (hash2(x, y, 43) > 0.97 ? 50 : 0) + (pnoise(x, y, 8, S, 5) - 0.5) * 20));
  }
}

export type WallFinish = 'stucco' | 'siding' | 'brick' | 'metal' | 'wood' | 'stone';

/** Wall finishes, light grey so vertex colours tint them. 32 px = 8 m. */
export function makeWallTexture(kind: WallFinish): THREE.CanvasTexture {
  const S = 32;
  switch (kind) {
    case 'stucco':
      return tile(S, S, (x, y) => add([238, 238, 236], (hash2(x, y, 51) - 0.5) * 10 + (pnoise(x, y, 8, S, 2) - 0.5) * 8));
    case 'siding':
      return tile(S, S, (x, y) => add([244, 244, 242], (y % 3 === 0 ? -26 : y % 3 === 1 ? 6 : 0) + (hash2(x, y, 52) - 0.5) * 6));
    case 'brick':
      return tile(S, S, (x, y) => {
        const row = Math.floor(y / 3);
        const off = row % 2 ? 4 : 0;
        const mortar = y % 3 === 0 || (x + off) % 8 === 0;
        const b = hash2(Math.floor((x + off) / 8), row, 53);
        return mortar ? [236, 232, 224] : add([210, 206, 204], (b - 0.5) * 36 + (hash2(x, y, 54) - 0.5) * 8);
      });
    case 'metal':
      return tile(S, S, (x, y) => add([236, 236, 236], (x % 2 === 0 ? -22 : 6) + (hash2(x, y, 55) > 0.98 ? -30 : 0) + (y === 31 ? -10 : 0)));
    case 'wood':
      return tile(S, S, (x, y) => {
        const plank = Math.floor(x / 4);
        const seam = x % 4 === 0 || (y + plank * 11) % 24 === 0;
        return add([232, 228, 222], (seam ? -40 : 0) + (hash2(plank, y >> 2, 56) - 0.5) * 18 + (hash2(x, y, 57) - 0.5) * 8);
      });
    case 'stone':
      return tile(S, S, (x, y) => {
        const cx = Math.floor(x / 6 + (Math.floor(y / 5) % 2) * 0.5);
        const joint = y % 5 === 0 || (x + (Math.floor(y / 5) % 2) * 3) % 6 === 0;
        return add([220, 216, 208], (joint ? -50 : 0) + (hash2(cx, Math.floor(y / 5), 58) - 0.5) * 30);
      });
  }
}

/** Shingle rows (u along the eave, v up the slope). 32 px = 8 m. */
export function makeShingleTexture(): THREE.CanvasTexture {
  return tile(32, 32, (x, y) => {
    const row = Math.floor(y / 3);
    const off = (row * 5) % 4;
    const edge = y % 3 === 0;
    const joint = (x + off) % 4 === 0 && y % 3 === 1;
    const s = hash2(Math.floor((x + off) / 4), row, 61);
    return add([232, 232, 232], (edge ? -48 : 0) + (joint ? -30 : 0) + (s - 0.5) * 22);
  });
}

export function makeFlatRoofTexture(): THREE.CanvasTexture {
  return tile(32, 32, (x, y) => {
    const h = hash2(x, y, 3);
    const seam = x % 16 === 0;
    return add([226, 224, 220], (h - 0.5) * 26 + (seam ? -16 : 0));
  });
}

/** Distance-to-shore field for the water shader (R channel, 0..1 over 48 m). */
export function makeShoreTexture(city: CityData): THREE.DataTexture {
  const data = new Uint8Array(MASK_RES * MASK_RES * 4);
  for (let k = 0; k < MASK_RES * MASK_RES; k++) {
    const d = Math.max(0, Math.min(1, city.shore[k] / 48));
    data[k * 4] = Math.round(d * 255);
    data[k * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(data, MASK_RES, MASK_RES, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}

export function gradientMap(steps: number[] = [0.32, 0.58, 0.82, 1]): THREE.DataTexture {
  const data = new Uint8Array(steps.length * 4);
  steps.forEach((s, i) => {
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = Math.round(s * 255);
    data[i * 4 + 3] = 255;
  });
  const t = new THREE.DataTexture(data, steps.length, 1, THREE.RGBAFormat);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

/** Soft stepped radial blob used for light pools and glows. */
/**
 * A soft round light: smooth falloff, filtered (not stepped), so lamps and
 * headlights glow like the light that picks out the character instead of
 * showing as a few flat pixel rings. `steps` is kept for old callers.
 */
export function makeGlowTexture(_steps = 4): THREE.CanvasTexture {
  const S = 128;
  const [c, ctx] = canvas(S, S);
  const img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const d = Math.hypot(x - S / 2 + 0.5, y - S / 2 + 0.5) / (S / 2);
      const a = Math.max(0, 1 - d);
      // Bright core, long soft tail.
      const v = a * a * (3 - 2 * a) * a;
      const i = (y * S + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.round(Math.min(1, v * 1.25) * 255);
    }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

export interface SignRect {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  /** Aspect ratio width / height. */
  aspect: number;
}

const hexCss = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

/**
 * Packs every shop sign, billboard and pylon into one texture so all the
 * city's lettering is a single material. Text uses the 3x5 pixel font.
 */
export class SignAtlas {
  readonly W = 1024;
  readonly H = 1024;
  private c: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private x = 0;
  private y = 0;
  private rowH = 0;
  private cache = new Map<string, SignRect>();
  private tex: THREE.CanvasTexture | null = null;

  constructor() {
    [this.c, this.ctx] = canvas(this.W, this.H);
  }

  get(text: string, bg: number, fg: number, style: 'board' | 'billboard' = 'board'): SignRect {
    const key = `${text}|${bg}|${fg}|${style}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const scale = style === 'billboard' ? 2 : 1;
    const tw = textWidth(text, scale);
    const w = tw + (style === 'billboard' ? 12 : 6);
    const h = style === 'billboard' ? 24 : 9;
    if (this.x + w + 1 > this.W) {
      this.x = 0;
      this.y += this.rowH + 1;
      this.rowH = 0;
    }
    if (this.y + h > this.H) return this.cache.values().next().value as SignRect;
    const ctx = this.ctx;
    const x = this.x;
    const y = this.y;
    ctx.fillStyle = hexCss(bg);
    ctx.fillRect(x, y, w, h);
    if (style === 'billboard') {
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(x, y + h - 3, w, 3);
      ctx.fillStyle = hexCss(fg);
      ctx.fillRect(x + 2, y + 2, 3, 3);
      ctx.fillRect(x + w - 5, y + 2, 3, 3);
    } else {
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(x, y + h - 1, w, 1);
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.fillRect(x, y, w, 1);
    }
    drawPixelText(ctx, text, x + (w - tw) / 2, y + (h - 5 * scale) / 2, hexCss(fg), scale);
    this.x += w + 1;
    this.rowH = Math.max(this.rowH, h);
    const r: SignRect = { u0: (x + 0.5) / this.W, u1: (x + w - 0.5) / this.W, v0: 1 - (y + h - 0.5) / this.H, v1: 1 - (y + 0.5) / this.H, aspect: w / h };
    this.cache.set(key, r);
    return r;
  }

  texture(): THREE.CanvasTexture {
    if (!this.tex) this.tex = pixelTexture(this.c, { repeat: false, mips: false });
    return this.tex;
  }
}

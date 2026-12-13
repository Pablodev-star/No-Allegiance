import * as THREE from 'three';
import { Rng, hash2 } from '@/core/math';
import { drawPixelText, textWidth } from './pixelFont';
import type { CityData, FacadeStyle, GroundKind } from '@/world/CityData';
import { MASK_RES, MASK_CELL, WORLD_SIZE, HALF } from '@/world/CityData';

/** Facade cells: one window bay per 4 m horizontally, one floor per 3.5 m. */
export const CELL_W = 4;
export const FLOOR_H = 3.5;
export const FACADE_CELLS = 8;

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

const rgb = (r: number, g: number, b: number) => `rgb(${r | 0},${g | 0},${b | 0})`;
const jitter = (base: [number, number, number], amt: number, n: number): string =>
  rgb(base[0] + (n - 0.5) * amt, base[1] + (n - 0.5) * amt, base[2] + (n - 0.5) * amt);

export interface FacadeTextures {
  map: THREE.CanvasTexture;
  emissive: THREE.CanvasTexture;
}

/** Paints a 8x8-bay facade atlas plus its night-time lit-window emissive map. */
export function makeFacade(style: FacadeStyle, seed: number): FacadeTextures {
  const S = 16;
  const N = FACADE_CELLS;
  const [c, ctx] = canvas(S * N, S * N);
  const [e, ectx] = canvas(S * N, S * N);
  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, S * N, S * N);
  const rng = new Rng(seed);
  const litColors = ['#ffd27a', '#ffe7a8', '#fff2d0', '#bfe3ff', '#ffb36b'];

  for (let cy = 0; cy < N; cy++)
    for (let cx = 0; cx < N; cx++) {
      const x = cx * S;
      // Canvas y grows downward; texture v grows upward. Floors are symmetric so it doesn't matter.
      const y = cy * S;
      const lit = rng.chance(style === 'metal' ? 0.15 : 0.38);
      const litColor = rng.pick(litColors);
      switch (style) {
        case 'glass': {
          ctx.fillStyle = '#c9d3dc';
          ctx.fillRect(x, y, S, S);
          for (let py = 0; py < 13; py++) {
            const t = py / 13;
            ctx.fillStyle = rgb(110 - t * 50, 168 - t * 60, 205 - t * 55);
            ctx.fillRect(x, y + py, S, 1);
          }
          ctx.fillStyle = '#2b4f6e';
          ctx.fillRect(x + 7, y, 1, 13); // mullion
          ctx.fillStyle = 'rgba(255,255,255,0.35)';
          if ((cx + cy) % 3 === 0) ctx.fillRect(x + 2, y + 2, 1, 4);
          ctx.fillStyle = '#e9eef2';
          ctx.fillRect(x, y + 13, S, 1);
          ctx.fillStyle = '#8b98a5';
          ctx.fillRect(x, y + 14, S, 2);
          if (lit) {
            ectx.fillStyle = litColor;
            ectx.fillRect(x, y, 7, 13);
            if (rng.chance(0.7)) ectx.fillRect(x + 8, y, 8, 13);
          }
          break;
        }
        case 'concrete': {
          for (let py = 0; py < S; py++)
            for (let px = 0; px < S; px++) {
              ctx.fillStyle = jitter([214, 208, 198], 16, hash2(x + px, y + py, seed));
              ctx.fillRect(x + px, y + py, 1, 1);
            }
          ctx.fillStyle = '#3a4656';
          ctx.fillRect(x + 3, y + 3, 10, 8);
          ctx.fillStyle = '#5c7088';
          ctx.fillRect(x + 3, y + 3, 10, 2);
          ctx.fillStyle = '#7f8ea0';
          ctx.fillRect(x + 8, y + 3, 1, 8);
          ctx.fillStyle = '#f1ece4';
          ctx.fillRect(x + 2, y + 11, 12, 1);
          ctx.fillStyle = '#b3aca1';
          ctx.fillRect(x, y + 15, S, 1);
          if (lit) {
            ectx.fillStyle = litColor;
            ectx.fillRect(x + 3, y + 3, 10, 8);
          }
          break;
        }
        case 'stucco': {
          ctx.fillStyle = '#f7f2ea';
          ctx.fillRect(x, y, S, S);
          ctx.fillStyle = '#e8dfd2';
          ctx.fillRect(x, y + 15, S, 1);
          const balcony = cy % 2 === 0 && rng.chance(0.5);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(x + 4, y + 2, 8, 10);
          ctx.fillStyle = '#2f5d6b';
          ctx.fillRect(x + 5, y + 3, 6, 8);
          ctx.fillStyle = '#4f8d9c';
          ctx.fillRect(x + 5, y + 3, 6, 2);
          if ((cx * 7 + seed) % 5 === 0) {
            ctx.fillStyle = ['#4aa3a2', '#e0795f', '#6b8bd6', '#e6b84f'][(cx + seed) % 4];
            ctx.fillRect(x + 2, y + 2, 2, 10);
            ctx.fillRect(x + 12, y + 2, 2, 10);
          }
          if (balcony) {
            ctx.fillStyle = '#d6cfc4';
            ctx.fillRect(x + 1, y + 12, 14, 2);
            ctx.fillStyle = '#9aa3a8';
            for (let k = 1; k < 15; k += 2) ctx.fillRect(x + k, y + 10, 1, 2);
          }
          if (lit) {
            ectx.fillStyle = litColor;
            ectx.fillRect(x + 5, y + 3, 6, 8);
          }
          break;
        }
        case 'brick': {
          for (let py = 0; py < S; py++)
            for (let px = 0; px < S; px++) {
              const mortarRow = py % 3 === 2;
              const off = Math.floor((y + py) / 3) % 2 === 0 ? 0 : 3;
              const mortarCol = (px + off) % 6 === 5;
              ctx.fillStyle = mortarRow || mortarCol ? '#8a7766' : jitter([165, 86, 63], 26, hash2(Math.floor((x + px + off) / 6), y + py, seed));
              ctx.fillRect(x + px, y + py, 1, 1);
            }
          ctx.fillStyle = '#d9c9b0';
          ctx.fillRect(x + 4, y + 2, 8, 1);
          ctx.fillStyle = '#26303a';
          ctx.fillRect(x + 4, y + 3, 8, 9);
          ctx.fillStyle = '#c7b9a3';
          ctx.fillRect(x + 7, y + 3, 2, 9);
          ctx.fillRect(x + 4, y + 7, 8, 1);
          ctx.fillStyle = '#cbbda8';
          ctx.fillRect(x + 3, y + 12, 10, 1);
          if (lit) {
            ectx.fillStyle = litColor;
            ectx.fillRect(x + 4, y + 3, 3, 4);
            ectx.fillRect(x + 9, y + 3, 3, 4);
            ectx.fillRect(x + 4, y + 8, 3, 4);
            ectx.fillRect(x + 9, y + 8, 3, 4);
          }
          break;
        }
        case 'metal': {
          for (let px = 0; px < S; px++) {
            ctx.fillStyle = px % 2 === 0 ? '#e9edf0' : '#c4ccd3';
            ctx.fillRect(x + px, y, 1, S);
          }
          if (cy % 3 === 0) {
            ctx.fillStyle = '#334455';
            ctx.fillRect(x, y + 2, S, 4);
            ctx.fillStyle = '#6b8299';
            ctx.fillRect(x, y + 2, S, 1);
            if (lit) {
              ectx.fillStyle = litColor;
              ectx.fillRect(x, y + 2, S, 4);
            }
          }
          ctx.fillStyle = '#9aa5ae';
          ctx.fillRect(x, y + 15, S, 1);
          break;
        }
      }
    }
  return { map: pixelTexture(c), emissive: pixelTexture(e) };
}

export function makeRoofTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(32, 32);
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 32; x++) {
      ctx.fillStyle = jitter([150, 148, 146], 30, hash2(x, y, 3));
      ctx.fillRect(x, y, 1, 1);
    }
  return pixelTexture(c);
}

export function makeRoadTexture(): THREE.CanvasTexture {
  // 32 px across the 10 m road, 32 px per 10 m along it.
  const [c, ctx] = canvas(32, 32);
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 32; x++) {
      ctx.fillStyle = jitter([94, 92, 108], 14, hash2(x, y, 9));
      ctx.fillRect(x, y, 1, 1);
    }
  ctx.fillStyle = '#d8d4c8';
  ctx.fillRect(2, 0, 1, 32);
  ctx.fillRect(29, 0, 1, 32);
  ctx.fillStyle = '#e8b84a';
  ctx.fillRect(15, 0, 1, 32);
  ctx.fillRect(16, 0, 1, 32);
  // Tyre wear.
  ctx.fillStyle = 'rgba(30,30,36,0.35)';
  ctx.fillRect(7, 0, 2, 32);
  ctx.fillRect(23, 0, 2, 32);
  return pixelTexture(c);
}

export function makeAsphaltTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(32, 32);
  for (let y = 0; y < 32; y++)
    for (let x = 0; x < 32; x++) {
      ctx.fillStyle = jitter([94, 92, 108], 14, hash2(x, y, 9));
      ctx.fillRect(x, y, 1, 1);
    }
  return pixelTexture(c);
}

export function makeCrosswalkTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(32, 8);
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 32; x++) {
      ctx.fillStyle = jitter([94, 92, 108], 14, hash2(x, y, 9));
      ctx.fillRect(x, y, 1, 1);
    }
  ctx.fillStyle = '#e6e2d8';
  for (let x = 2; x < 30; x += 4) ctx.fillRect(x, 1, 2, 6);
  return pixelTexture(c);
}

export function makeSidewalkTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(16, 16);
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 16; x++) {
      const line = x % 8 === 0 || y % 8 === 0;
      ctx.fillStyle = line ? '#a9a296' : jitter([206, 200, 188], 12, hash2(x, y, 4));
      ctx.fillRect(x, y, 1, 1);
    }
  return pixelTexture(c);
}

const GROUND_COLORS: Record<GroundKind, [number, number, number]> = {
  grass: [104, 160, 82],
  park: [86, 148, 72],
  lawn: [118, 176, 88],
  sand: [236, 214, 160],
  plaza: [206, 198, 184],
  dirt: [156, 134, 104],
  concrete: [168, 166, 158],
};

/** Terrain colour map, 2 px per world unit. */
export function makeGroundTexture(city: CityData): THREE.CanvasTexture {
  const PX = 2;
  const size = WORLD_SIZE * PX;
  const [c, ctx] = canvas(size, size);
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const ci = Math.floor(x / (MASK_CELL * PX));
      const cj = Math.floor(y / (MASK_CELL * PX));
      const kind = city.ground[cj * MASK_RES + ci] ?? 'grass';
      const base = GROUND_COLORS[kind];
      const n = hash2(x, y, 77);
      let v = (n - 0.5) * (kind === 'sand' ? 14 : kind === 'plaza' || kind === 'concrete' ? 10 : 22);
      if (kind === 'plaza' && (x % 8 === 0 || y % 8 === 0)) v -= 18;
      if ((kind === 'grass' || kind === 'park' || kind === 'lawn') && n > 0.93) v += 26; // flowers/highlights
      const k = (y * size + x) * 4;
      img.data[k] = base[0] + v;
      img.data[k + 1] = base[1] + v;
      img.data[k + 2] = base[2] + v * 0.8;
      img.data[k + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  const t = pixelTexture(c, { repeat: false });
  return t;
}

/** Shore distance field for the water shader (R channel, 0..1 over 48 m). */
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
export function makeGlowTexture(steps = 4): THREE.CanvasTexture {
  const S = 32;
  const [c, ctx] = canvas(S, S);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const d = Math.hypot(x - S / 2 + 0.5, y - S / 2 + 0.5) / (S / 2);
      const a = Math.max(0, 1 - d);
      const q = Math.ceil(a * steps) / steps;
      ctx.fillStyle = `rgba(255,255,255,${(q * q).toFixed(3)})`;
      ctx.fillRect(x, y, 1, 1);
    }
  return pixelTexture(c, { repeat: false, mips: false });
}

const BILLBOARD_STYLES: Record<string, { bg: string; fg: string; accent: string }> = {
  'KAIJU COLA': { bg: '#d8283c', fg: '#ffffff', accent: '#ffd24a' },
  'BLUEFIN BANK': { bg: '#173a6b', fg: '#e9f4ff', accent: '#2ee6c9' },
  'PALMWAVE FM': { bg: '#ff8a3d', fg: '#2b1240', accent: '#ffe08a' },
  'ZEST MOTEL': { bg: '#2ec4a8', fg: '#ffffff', accent: '#ff3e6c' },
  'VANTA PHONE': { bg: '#111118', fg: '#f6ead7', accent: '#b18cff' },
  SOLMERA: { bg: '#ffd24a', fg: '#1a1033', accent: '#ff3e6c' },
};

export function makeBillboardTexture(text: string): THREE.CanvasTexture {
  const st = BILLBOARD_STYLES[text] ?? { bg: '#333', fg: '#fff', accent: '#f0f' };
  const W = 64;
  const H = 24;
  const [c, ctx] = canvas(W, H);
  ctx.fillStyle = st.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = st.accent;
  ctx.fillRect(0, H - 4, W, 2);
  ctx.fillRect(2, 2, 4, 4);
  ctx.fillStyle = '#222';
  ctx.fillRect(0, 0, W, 1);
  ctx.fillRect(0, H - 1, W, 1);
  const scale = textWidth(text, 2) <= W - 6 ? 2 : 1;
  const tw = textWidth(text, scale);
  drawPixelText(ctx, text, (W - tw) / 2, (H - 5 * scale) / 2 - 1, st.fg, scale);
  return pixelTexture(c, { repeat: false });
}

/** Neon sign: text on black, used as both colour map and emissive map. */
export function makeSignTexture(text: string, color: string, vertical: boolean): THREE.CanvasTexture {
  const letters = text.split('');
  const W = vertical ? 7 : textWidth(text) + 4;
  const H = vertical ? letters.length * 6 + 3 : 9;
  const [c, ctx] = canvas(W, H);
  ctx.fillStyle = '#120a18';
  ctx.fillRect(0, 0, W, H);
  if (vertical) letters.forEach((ch, i) => drawPixelText(ctx, ch, 2, 2 + i * 6, color));
  else drawPixelText(ctx, text, 2, 2, color);
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.6;
  ctx.strokeRect(0.5, 0.5, W - 1, H - 1);
  return pixelTexture(c, { repeat: false, mips: false });
}

export const worldToGroundUV = (x: number, z: number): [number, number] => [(x + HALF) / WORLD_SIZE, 1 - (z + HALF) / WORLD_SIZE];

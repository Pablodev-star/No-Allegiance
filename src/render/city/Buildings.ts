import { homeDoor } from '@/world/interiors/homes';
import { GARAGE_DOOR_H, GARAGE_WALL, garageBays, garageWalls, isHomeGarage } from '@/world/homes/garageGeom';
import * as THREE from 'three';
import { Rng } from '@/core/math';
import { hex, type RGB } from '../MeshBuilder';
import type { SignAtlas } from '../Textures';
import type { Structure } from '@/world/CityData';
import { Kit, darken, lighten, type BoxRef, type Face, type MatKey, GLASS } from './Kit';

const BRICKS = new Set([0xa65a46, 0xb86d52, 0x8f4f40, 0xc27a5a, 0xc96f5a]);
const CONCRETE: RGB = hex(0xc9c4ba);
const DARK: RGB = hex(0x2a2a30);
const STEEL: RGB = hex(0x9aa3ad);
const WHITE: RGB = hex(0xf6f2ea);

function finishOf(s: Structure, rng: Rng): MatKey {
  switch (s.kind) {
    case 'hangar':
    case 'carwash':
    case 'tank':
    case 'silo':
      return 'metal';
    case 'warehouse':
      return s.variant === 1 ? 'metal' : 'brick';
    case 'barn':
    case 'shack':
    case 'kiosk':
    case 'cottage':
    case 'shed':
      return 'wood';
    case 'trailer':
      return 'metal';
    case 'church':
      return 'stone';
    case 'house':
    case 'bungalow':
    case 'farmhouse':
      return rng.chance(0.6) ? 'siding' : 'stucco';
    default:
      return BRICKS.has(s.wall) ? 'brick' : 'stucco';
  }
}

/**
 * Builds one structure in local space (front = +z, centred on the origin) at
 * real-world scale: doors are 2.1 m, storeys 3.1–3.4 m, so the same shells can
 * later be opened up for interiors.
 */
export function buildStructure(s: Structure, kit: Kit, atlas: SignAtlas): void {
  const rng = new Rng(s.seed);
  const wall = hex(s.wall);
  const roof = hex(s.roofColor);
  const trim = hex(s.trim);
  const accent = hex(s.accent);
  const fin = finishOf(s, rng);
  const b: BoxRef = { cx: 0, cz: 0, hw: s.w / 2, hd: s.d / 2 };
  const lit = () => rng.next();
  const sign = s.sign ? atlas.get(s.sign.text, s.sign.bg, s.sign.fg, s.kind === 'billboard' ? 'billboard' : 'board') : null;

  const walls = (bb: BoxRef, y0: number, y1: number, col = wall, k = fin) => kit.cbox(k, bb.cx, bb.cz, bb.hw, bb.hd, y0, y1, col, { top: false });
  const plinth = (bb: BoxRef, col = darken(wall, 0.72)) => kit.cbox('plain', bb.cx, bb.cz, bb.hw + 0.06, bb.hd + 0.06, 0, 0.32, col, { top: false });
  const roofOn = (bb: BoxRef, y: number) => {
    const m = Math.min(bb.hw, bb.hd);
    switch (s.roof) {
      case 'gable':
        kit.gable(bb, y, m * 0.62, 0.5, roof, wall, fin);
        break;
      case 'hip':
        kit.hip(bb, y, m * 0.55, 0.55, roof);
        break;
      case 'gambrel':
        kit.gambrel(bb, y, m * 0.95, 0.5, roof, wall, fin);
        break;
      case 'shed':
        kit.shed(bb, y, Math.min(1.4, bb.hd * 0.3), 0.35, roof, wall, fin);
        break;
      case 'flat':
        kit.flat(bb, y, lighten(roof, 0.35), darken(wall, 0.86));
        if (bb.hw > 3 && bb.hd > 3) clutter(bb, y);
        break;
      case 'none':
        break;
    }
  };
  const clutter = (bb: BoxRef, y: number) => {
    const n = Math.min(5, Math.floor((bb.hw * bb.hd) / 40) + 1);
    for (let i = 0; i < n; i++) {
      const x = bb.cx + rng.range(-bb.hw + 1.4, bb.hw - 1.4);
      const z = bb.cz + rng.range(-bb.hd + 1.4, bb.hd - 1.4);
      const k = rng.next();
      if (k < 0.55) {
        kit.cbox('plain', x, z, 0.8, 0.6, y, y + 0.9, hex(0xc8ccd0));
        kit.cbox('plain', x, z, 0.45, 0.45, y + 0.9, y + 0.95, hex(0x40444a));
      } else if (k < 0.8) kit.g('plain').prism(x, z, y, y + 1.2, 0.18, 0.18, 6, hex(0x9aa0a8));
      else {
        kit.cbox('plain', x, z, 0.6, 0.6, y, y + 0.5, hex(0xb8bcc0));
        kit.g('plain').prism(x, z, y + 0.5, y + 0.6, 0.5, 0.5, 6, hex(0xe8e8e8));
      }
    }
  };
  const signOn = (face: Face, bb: BoxRef, u: number, y0: number, h: number, maxW: number, out = 0.12) => {
    if (sign) kit.sign(face, bb, u, y0, h, sign, maxW, out);
  };

  switch (s.kind) {
    // ------------------------------------------------------------ homes
    case 'house':
    case 'bungalow':
    case 'cottage':
    case 'farmhouse':
    case 'mansion': {
      const fh = s.kind === 'mansion' ? 3.7 : 3.1;
      const floors = s.floors;
      plinth(b);
      walls(b, 0.32, s.h);
      const doorU = homeDoor(s).u;
      const winW = s.kind === 'mansion' ? 1.3 : rng.pick([1.1, 1.3, 1.6]);
      const winH = s.kind === 'mansion' ? 2 : 1.4;
      const spacing = s.kind === 'mansion' ? 3 : rng.range(2.8, 3.6);
      for (const face of ['front', 'back', 'left', 'right'] as Face[])
        kit.windowRows(face, b, floors, fh, { w: winW, h: winH, spacing, margin: 1.1, trim, litChance: 0.35, rand: lit, skip: (u, f) => face === 'front' && f === 0 && Math.abs(u - doorU) < 1.4 });
      kit.door('front', b, doorU, 1.0, 2.15, accent, trim, s.kind !== 'cottage');
      // Steps / porch.
      kit.faceBox('plain', 'front', b, doorU, 0, 2.2, 0.3, 1.3, CONCRETE);
      if (s.kind === 'bungalow' || s.kind === 'farmhouse' || (s.kind === 'house' && s.variant === 1)) {
        const pw = s.kind === 'house' ? 4 : s.w - 1;
        const pu = s.kind === 'house' ? doorU : 0;
        const depth = 2.2;
        kit.faceBox('wood', 'front', b, pu, 0, pw, 0.35, depth, hex(0xb89a78));
        for (const k of [-1, 1]) kit.faceBox('plain', 'front', b, pu + (k * pw) / 2 - k * 0.2, 0.35, 0.22, 2.4, depth - 0.1, trim, -depth + 0.25);
        kit.faceBox('plain', 'front', b, pu, 2.75, pw + 0.4, 0.22, depth + 0.3, darken(roof, 0.9));
        kit.faceBox('plain', 'front', b, pu, 0.35, pw, 0.9, 0.06, trim, -depth + 0.06);
      }
      if (s.kind === 'mansion') {
        // Columned portico with a balcony above.
        const pw = Math.min(10, s.w * 0.4);
        kit.faceBox('plain', 'front', b, 0, 0, pw + 1, 0.4, 3.4, CONCRETE);
        for (let i = 0; i < 4; i++) {
          const u = -pw / 2 + (pw * i) / 3;
          const F = { cx: u, cz: b.hd + 2.8 };
          kit.g('plain').prism(F.cx, F.cz, 0.4, fh * 2 - 0.4, 0.28, 0.24, 8, WHITE);
        }
        kit.faceBox('plain', 'front', b, 0, fh * 2 - 0.4, pw + 1, 0.4, 3.4, WHITE);
        kit.faceBox('plain', 'front', b, 0, fh, pw, 0.25, 3.2, WHITE);
        kit.faceBox('plain', 'front', b, 0, fh + 0.25, pw, 0.9, 0.08, WHITE, -3.1);
        kit.door('front', b, 0, 1.8, 2.6, hex(0x5a3a2a), trim, true);
      }
      roofOn(b, s.h);
      if ((s.roof === 'gable' || s.roof === 'hip') && rng.chance(0.55)) {
        const cx = b.hw * rng.range(0.3, 0.6) * (rng.chance(0.5) ? 1 : -1);
        const cz = -b.hd * 0.2;
        const top = s.h + Math.min(b.hw, b.hd) * 0.62 + 0.6;
        kit.cbox('brick', cx, cz, 0.45, 0.45, s.h - 0.5, top, hex(0xa65a46));
        kit.cbox('plain', cx, cz, 0.55, 0.55, top, top + 0.15, hex(0x5a5a5a));
      }
      if (s.roof === 'flat' && rng.chance(0.3)) {
        // Solar panels.
        for (let i = 0; i < 3; i++) kit.cbox('glass', -b.hw * 0.5 + i * 1.8, 0, 0.8, 1.2, s.h + 0.2, s.h + 0.35, hex(0x23314a));
      }
      break;
    }
    // ---------------------------------------------------------- workshop
    case 'workshop': {
      plinth(b, CONCRETE);
      walls(b, 0.32, s.h);
      const bayW = 4.4;
      const pitch = 5.6;
      const bays = Math.max(2, Math.min(3, Math.floor((s.w - 8) / pitch)));
      const x0 = -b.hw + 1.6 + bayW / 2;
      const dark = hex(0x14151a);
      const steelC = hex(0xb8bec6);
      // Fascia band carrying the sign, and a stripe in the shop colour.
      kit.panel('plain', 'front', b, 0, s.h - 1.55, s.w, 1.55, accent, 0.05);
      kit.panel('plain', 'front', b, 0, s.h - 1.7, s.w, 0.16, darken(accent, 0.6), 0.07);
      kit.panel('plain', 'front', b, 0, 0.32, s.w, 0.45, darken(wall, 0.7), 0.05);
      for (let i = 0; i < bays; i++) {
        const u = x0 + i * pitch;
        // Frame, the dark bay, a lit strip, a roller shutter rolled up at the top, and a car lift.
        kit.panel('plain', 'front', b, u, 0, bayW + 0.6, 4.1, darken(wall, 0.55), 0.04);
        kit.panel('plain', 'front', b, u, 0.05, bayW, 3.7, dark, 0.06);
        kit.panel('lit', 'front', b, u, 3.3, bayW - 0.6, 0.12, hex(0xfff3d0), 0.08);
        kit.faceBox('metal', 'front', b, u, 3.0, bayW, 0.7, 0.35, steelC, 0.1);
        for (let k = 0; k < 4; k++) kit.panel('plain', 'front', b, u, 3.05 + k * 0.16, bayW - 0.1, 0.05, darken(steelC, 0.7), 0.46);
        for (const sx of [-1, 1]) kit.faceBox('plain', 'front', b, u + sx * 1.5, 0.05, 0.32, 2.3, 0.4, hex(0xf2c14a), 0.05);
        kit.faceBox('plain', 'front', b, u, 1.5, 3.0, 0.14, 0.36, hex(0xf2c14a), 0.05);
        kit.faceBox('plain', 'front', b, u, 0.05, bayW - 1.6, 0.18, 0.38, hex(0x4a4d55), 0.04);
        kit.faceBox('plain', 'front', b, u - bayW / 2 - 0.55, 0.05, 0.14, 4.1, 0.14, hex(0xf2c14a), 0.0);
      }
      // Office at the end: big glass and a door.
      const ou = x0 + (bays - 1) * pitch + pitch / 2 + 2.2;
      if (ou + 1.9 < b.hw) {
        kit.window('front', b, ou - 1.1, 0.9, 2.4, 1.9, hex(0x2a2d33), true);
        kit.door('front', b, ou + 1.45, 1.1, 2.1, accent, hex(0x2a2d33), true);
        kit.awning('front', b, ou + 0.2, 4.6, 2.8, 1.3, darken(accent, 0.8), s.variant ? hex(0xf6f2ea) : null);
      }
      kit.windowRows('left', b, 1, 0, { w: 1.6, h: 0.8, spacing: 4.5, margin: 2, trim, litChance: 0.3, rand: lit, sill: s.h - 2.4 });
      kit.windowRows('right', b, 1, 0, { w: 1.6, h: 0.8, spacing: 4.5, margin: 2, trim, litChance: 0.3, rand: lit, sill: s.h - 2.4 });
      kit.flat(b, s.h, lighten(roof, 0.3), darken(wall, 0.8), 0.5);
      clutter(b, s.h);
      // A rooftop tyre sign and a wrench pole by the front corner.
      kit.cbox('plain', b.hw - 1.5, b.hd - 1.2, 0.12, 0.12, s.h, s.h + 2.8, hex(0x4a4d55));
      kit.g('plain').prism(b.hw - 1.5, b.hd - 1.2, s.h + 2.8, s.h + 3.0, 0.9, 0.9, 12, accent);
      kit.g('lit').prism(b.hw - 1.5, b.hd - 1.2, s.h + 3.0, s.h + 3.1, 0.7, 0.7, 12, hex(0xfff3d0));
      if (sign) signOn('front', b, 0, s.h - 1.5, 1.2, s.w * 0.6, 0.14);
      break;
    }

    case 'garage': {
      if (isHomeGarage(s)) {
        // Hollow: floor, three walls, pillars between bays and a header over the doors (the roller doors are live meshes).
        kit.cbox('plain', 0, 0, b.hw - 0.05, b.hd - 0.05, 0, 0.04, hex(0x5a5c62), { top: true });
        for (const p of garageWalls(s)) kit.cbox(fin, p.x, p.z, p.hw, p.hd, 0, p.h, wall, { top: true });
        kit.cbox(fin, 0, b.hd - GARAGE_WALL / 2, b.hw, GARAGE_WALL / 2, GARAGE_DOOR_H, s.h, wall, { top: true });
        for (const bay of garageBays(s)) {
          // Door frame, a strip light inside and a shelf on the back wall.
          kit.cbox('plain', bay.u - bay.w / 2 - 0.02, b.hd - 0.02, 0.06, 0.06, 0, GARAGE_DOOR_H, trim, { top: true });
          kit.cbox('plain', bay.u + bay.w / 2 + 0.02, b.hd - 0.02, 0.06, 0.06, 0, GARAGE_DOOR_H, trim, { top: true });
          kit.cbox('lit', bay.u, 0, 0.08, 1.2, s.h - 0.14, s.h - 0.06, hex(0xfff3d0), { top: true, bottom: true });
          kit.cbox('wood', bay.u, -b.hd + GARAGE_WALL + 0.25, bay.w * 0.35, 0.22, 1.1, 1.16, hex(0x8a6a4a), { top: true });
          kit.cbox('plain', bay.u - bay.w * 0.2, -b.hd + GARAGE_WALL + 0.25, 0.25, 0.18, 1.16, 1.5, hex(0xd94848), { top: true });
        }
        kit.flat(b, s.h, lighten(roof, 0.35), darken(wall, 0.86), 0.3);
        break;
      }
      plinth(b);
      walls(b, 0.32, s.h);
      const doors = Math.max(1, Math.floor(s.w / 4.2));
      for (let i = 0; i < doors; i++) {
        const u = -((doors - 1) * 4.2) / 2 + i * 4.2;
        kit.panel('metal', 'front', b, u, 0, Math.min(3.4, s.w - 0.6), Math.min(2.6, s.h - 0.6), hex(0xe4e2dc), 0.05);
      }
      if (s.variant === 2) kit.door('right', b, 0, 1, 2.1, accent, trim, true);
      if (sign) signOn('front', b, 0, s.h - 1.1, 0.9, s.w * 0.8);
      kit.flat(b, s.h, lighten(roof, 0.35), darken(wall, 0.86), 0.3);
      break;
    }

    // ------------------------------------------------------- commercial
    case 'shop':
    case 'townhouse':
    case 'restaurant':
    case 'bar':
    case 'store':
    case 'strip':
    case 'terminal':
    case 'police':
    case 'diner': {
      const h0 = s.floors > 1 ? 4.2 : s.h;
      plinth(b, darken(wall, 0.6));
      walls(b, 0.32, s.h);
      const sfw = s.w * (s.kind === 'diner' ? 0.85 : 0.72);
      const sfTop = Math.min(h0 - 1.3, 3.2);
      // Storefront: glazing with mullions and a glass door.
      kit.panel('plain', 'front', b, 0, 0.3, sfw + 0.3, sfTop, trim, 0.03);
      kit.panel(rng.chance(0.6) ? 'lit' : 'glass', 'front', b, 0, 0.5, sfw, sfTop - 0.35, hex(0x37506a), 0.05);
      const mull = Math.max(1, Math.round(sfw / 2.2));
      for (let i = 1; i < mull; i++) kit.panel('plain', 'front', b, -sfw / 2 + (sfw * i) / mull, 0.5, 0.1, sfTop - 0.35, trim, 0.07);
      const du = s.kind === 'strip' ? sfw / 2 - 1 : 0;
      kit.panel('plain', 'front', b, du, 0, 1.3, 2.3, darken(trim, 0.85), 0.08);
      kit.panel('glass', 'front', b, du, 0.1, 1.0, 2.05, GLASS, 0.1);
      // Side and back windows / service doors.
      kit.windowRows('left', b, 1, h0, { w: 1.1, h: 1.2, spacing: 4.5, margin: 2, trim, litChance: 0.3, rand: lit, sill: 1.2 });
      kit.windowRows('right', b, 1, h0, { w: 1.1, h: 1.2, spacing: 4.5, margin: 2, trim, litChance: 0.3, rand: lit, sill: 1.2 });
      kit.door('back', b, rng.range(-b.hw * 0.5, b.hw * 0.5), 1.0, 2.1, hex(0x5a5f66), trim);
      if (s.floors > 1) {
        for (const face of ['front', 'back'] as Face[]) kit.windowRows(face, b, s.floors - 1, 3.4, { w: 1.2, h: 1.6, spacing: 2.6, margin: 1, trim, litChance: 0.4, rand: lit, base: h0, sill: 0.9 });
        kit.panel('plain', 'front', b, 0, h0 - 0.25, s.w, 0.25, darken(wall, 0.8), 0.05);
      }
      if (s.kind === 'strip') {
        kit.faceBox('plain', 'front', b, 0, h0 - 0.9, s.w, 0.5, 2.6, darken(wall, 0.9));
        for (const k of [-1, 1]) kit.faceBox('plain', 'front', b, (k * s.w) / 2 - k * 0.3, 0, 0.25, h0 - 0.9, 2.4, trim, -2.15);
      } else if (s.kind !== 'diner' && s.kind !== 'police' && s.kind !== 'terminal' && rng.chance(0.65)) {
        kit.awning('front', b, 0, sfw + 0.6, sfTop + 0.75, rng.range(1.2, 1.8), accent, rng.chance(0.5) ? WHITE : null);
      }
      if (s.kind === 'diner') {
        for (const y of [0.45, sfTop + 0.4]) for (const face of ['front', 'left', 'right'] as Face[]) kit.panel('plain', face, b, 0, y, face === 'front' ? s.w : s.d, 0.18, hex(0xdfe4ea), 0.06);
        kit.panel('neon', 'front', b, 0, s.h - 0.35, s.w, 0.12, accent, 0.07);
      }
      if (s.kind === 'bar') kit.panel('neon', 'front', b, 0, sfTop + 0.15, sfw, 0.1, accent, 0.07);
      if (s.kind === 'police' || s.kind === 'terminal') kit.faceBox('plain', 'front', b, 0, 2.9, 6, 0.3, 2.6, trim);
      if (sign) {
        const at = s.sign?.at ?? 'fascia';
        if (at === 'roof' || s.kind === 'diner') {
          const sw = Math.min(s.w * 0.8, 1.6 * sign.aspect);
          const sh = sw / sign.aspect;
          kit.cbox('plain', -sw / 3, 0, 0.08, 0.08, s.h, s.h + 0.8, STEEL);
          kit.cbox('plain', sw / 3, 0, 0.08, 0.08, s.h, s.h + 0.8, STEEL);
          kit.sign('front', { cx: 0, cz: 0, hw: sw / 2, hd: 0.05 }, 0, s.h + 0.8, sh, sign, sw, 0.0);
        } else signOn('front', b, 0, sfTop + (s.kind === 'strip' ? 0.95 : 0.55), Math.min(1.1, h0 - sfTop - 0.4), sfw);
      }
      kit.flat(b, s.h, lighten(roof, 0.35), darken(wall, 0.86));
      clutter(b, s.h);
      break;
    }
    case 'market':
    case 'kiosk':
    case 'shack':
    case 'restroom': {
      plinth(b);
      walls(b, 0.32, s.h);
      if (s.kind === 'restroom') {
        kit.door('front', b, -b.hw * 0.45, 0.9, 2.1, hex(0x2f6fb5), trim);
        kit.door('front', b, b.hw * 0.45, 0.9, 2.1, hex(0xd94848), trim);
      } else if (s.kind === 'market') {
        for (let i = -1; i <= 1; i++) kit.panel('plain', 'front', b, i * (s.w / 3.2), 0, 4, 3.6, hex(0x3a3a40), 0.05);
        kit.panel('metal', 'front', b, 0, 3.6, s.w - 1, 0.4, hex(0xd8d8d8), 0.06);
      } else {
        // Service hatch with a counter.
        kit.panel('plain', 'front', b, 0, 1.1, s.w * 0.65, 1.3, hex(0x3a3a40), 0.05);
        kit.panel(rng.chance(0.7) ? 'lit' : 'glass', 'front', b, 0, 1.15, s.w * 0.6, 1.2, hex(0x5a4a3a), 0.06);
        kit.faceBox('plain', 'front', b, 0, 1.0, s.w * 0.7, 0.12, 0.6, trim);
        kit.awning('front', b, 0, s.w * 0.75, 2.75, 1.1, accent, WHITE);
        kit.door('right', b, 0, 0.9, 2.05, darken(wall, 0.7), trim);
      }
      roofOn(b, s.h);
      if (sign) signOn('front', b, 0, s.h - (s.kind === 'kiosk' ? 0.35 : 0.95), 0.75, s.w * 0.9);
      break;
    }
    case 'motel': {
      const office = s.variant === 1;
      const fh = 3.2;
      plinth(b);
      walls(b, 0.32, s.h);
      const units = Math.max(1, Math.floor(s.w / 4));
      const uw = s.w / units;
      for (let f = 0; f < (office ? 1 : 2); f++)
        for (let i = 0; i < units; i++) {
          const u = -s.w / 2 + uw * (i + 0.5);
          if (f === 0) kit.door('front', b, u - 0.9, 0.9, 2.1, accent, trim);
          kit.window('front', b, u + 0.7, f * fh + 1.0, 1.2, 1.1, trim, rng.chance(0.45));
        }
      if (!office) {
        // Upper-floor doors (offset box so door() sits at y = fh).
        for (let i = 0; i < units; i++) {
          const u = -s.w / 2 + uw * (i + 0.5) - 0.9;
          kit.panel('plain', 'front', b, u, fh, 1.2, 2.25, trim, 0.03);
          kit.panel('plain', 'front', b, u, fh, 0.9, 2.1, accent, 0.05);
        }
        // Balcony walkway, railing and posts.
        kit.faceBox('plain', 'front', b, 0, fh - 0.25, s.w, 0.25, 1.7, CONCRETE);
        kit.faceBox('plain', 'front', b, 0, fh + 0.95, s.w, 0.08, 0.06, WHITE, -1.68);
        for (let i = 0; i <= units; i++) kit.faceBox('plain', 'front', b, -s.w / 2 + uw * i + (i === units ? -0.1 : 0.1), 0, 0.16, fh + 1, 0.16, WHITE, -1.55);
        // Stairs at the end.
        for (let k = 0; k < 10; k++) kit.box('plain', b.hw + 0.1, k * 0.32, b.hd + 0.2 - k * 0.3 - 0.3, b.hw + 1.3, k * 0.32 + 0.32, b.hd + 0.2 - k * 0.3, CONCRETE);
      } else kit.panel('lit', 'front', b, 1.5, 0.6, 3, 1.6, GLASS, 0.06);
      kit.windowRows('back', b, office ? 1 : 2, fh, { w: 0.7, h: 0.6, spacing: uw, margin: 1, trim, litChance: 0.2, rand: lit, sill: 1.7 });
      // Overhanging coloured roof fascia.
      kit.cbox('plain', 0, 0.9, b.hw + 0.5, b.hd + 1.1, s.h, s.h + 0.45, roof);
      kit.flat({ cx: 0, cz: 0.9, hw: b.hw + 0.5, hd: b.hd + 1.1 }, s.h + 0.45, lighten(roof, 0.5), null);
      if (sign) signOn('front', { cx: 0, cz: 0.9, hw: b.hw + 0.5, hd: b.hd + 1.1 }, 0, s.h + 0.5, 1.1, s.w * 0.6, 0.02);
      break;
    }
    case 'hotel': {
      const g = 4.4;
      const fh = 3.4;
      plinth(b);
      walls(b, 0.32, s.h);
      kit.panel('lit', 'front', b, 0, 0.4, s.w * 0.5, 3.2, GLASS, 0.05);
      kit.faceBox('plain', 'front', b, 0, 3.6, s.w * 0.5 + 2, 0.35, 4, WHITE);
      for (const k of [-1, 1]) kit.faceBox('plain', 'front', b, k * (s.w * 0.25 + 0.6), 0, 0.3, 3.6, 3.8, WHITE, -3.6);
      for (const face of ['left', 'right', 'back'] as Face[]) kit.windowRows(face, b, s.floors, fh, { w: 1.3, h: 1.6, spacing: 3.6, margin: 1.4, trim, litChance: 0.4, rand: lit, base: face === 'back' ? 0 : 0, sill: 1 });
      const bays = Math.floor((s.w - 2) / 4);
      for (let f = 1; f < s.floors; f++) {
        const y = g + (f - 1) * fh;
        kit.panel('plain', 'front', b, 0, y - 0.3, s.w, 0.3, accent, 0.04);
        for (let i = 0; i < bays; i++) {
          const u = -((bays - 1) * 4) / 2 + i * 4;
          kit.panel(rng.chance(0.4) ? 'lit' : 'glass', 'front', b, u, y + 0.2, 2.4, 2.3, hex(0x37506a), 0.05);
          kit.faceBox('plain', 'front', b, u, y, 3.4, 0.18, 1.3, WHITE);
          kit.faceBox('glass', 'front', b, u, y + 0.18, 3.4, 0.9, 0.05, hex(0x9cc8d8), -1.25);
        }
      }
      kit.flat(b, s.h, lighten(roof, 0.35), darken(wall, 0.86), 0.9);
      clutter(b, s.h);
      if (sign) {
        const sw = Math.min(s.w * 0.7, 2.6 * sign.aspect);
        const sh = sw / sign.aspect;
        kit.cbox('plain', -sw / 3, b.hd - 1, 0.1, 0.1, s.h, s.h + 1, STEEL);
        kit.cbox('plain', sw / 3, b.hd - 1, 0.1, 0.1, s.h, s.h + 1, STEEL);
        kit.sign('front', { cx: 0, cz: b.hd - 1.1, hw: sw / 2, hd: 0.05 }, 0, s.h + 1, sh, sign, sw, 0);
      }
      break;
    }

    // ------------------------------------------------------------ civic
    case 'civic':
    case 'school':
    case 'fire':
    case 'church': {
      const fh = s.kind === 'civic' ? 4.2 : 3.6;
      plinth(b, CONCRETE);
      walls(b, 0.32, s.h);
      if (s.kind === 'church') {
        kit.door('front', b, 0, 1.8, 3, hex(0x6b3a2a), trim);
        for (const face of ['left', 'right'] as Face[]) kit.windowRows(face, b, 1, 0, { w: 1.1, h: 3.6, spacing: 4, margin: 2, trim, litChance: 0.5, rand: lit, sill: 2 });
        roofOn(b, s.h);
        // Steeple.
        const st: BoxRef = { cx: 0, cz: b.hd + 2, hw: 2.4, hd: 2.4 };
        walls(st, 0, s.h + 7);
        kit.door('front', st, 0, 1.6, 2.8, hex(0x6b3a2a), trim);
        kit.window('front', st, 0, s.h + 3, 1, 2, trim, false);
        kit.g('shingle').prism(st.cx, st.cz, s.h + 7, s.h + 15, 2.7, 0.05, 4, roof);
        kit.cbox('plain', st.cx, st.cz, 0.08, 0.08, s.h + 15, s.h + 17, hex(0xd8c070));
        kit.cbox('plain', st.cx, st.cz, 0.6, 0.08, s.h + 16, s.h + 16.2, hex(0xd8c070));
        break;
      }
      if (s.kind === 'fire') {
        for (let i = -1; i <= 1; i++) {
          kit.panel('plain', 'front', b, i * 7, 0, 5.4, 4.6, trim, 0.03);
          kit.panel('metal', 'front', b, i * 7, 0, 5, 4.4, accent, 0.05);
        }
        kit.windowRows('front', b, 1, fh, { w: 1.4, h: 1.5, spacing: 3, trim, litChance: 0.5, rand: lit, base: 4.6, sill: 0.7 });
        kit.flat(b, s.h, lighten(roof, 0.35), darken(wall, 0.86));
        signOn('front', b, 0, 4.7, 0.9, s.w * 0.6);
        kit.cbox('plain', b.hw - 2, -b.hd + 2, 1.2, 1.2, s.h, s.h + 5, wall);
        break;
      }
      const entry = s.kind === 'civic' ? 0 : -b.hw * 0.2;
      for (const face of ['front', 'back', 'left', 'right'] as Face[])
        kit.windowRows(face, b, s.floors, fh, { w: s.kind === 'school' ? 2 : 1.3, h: s.kind === 'school' ? 1.6 : 2.2, spacing: s.kind === 'school' ? 2.6 : 3.2, margin: 1.2, trim, litChance: 0.35, rand: lit, skip: (u, f) => face === 'front' && f === 0 && Math.abs(u - entry) < 3 });
      kit.door('front', b, entry - 0.75, 1.4, 2.6, hex(0x4a3a2a), trim, true);
      kit.door('front', b, entry + 0.75, 1.4, 2.6, hex(0x4a3a2a), trim, true);
      if (s.kind === 'civic') {
        // Portico, pediment and a cupola.
        const pw = 14;
        kit.faceBox('plain', 'front', b, 0, 0, pw + 2, 0.5, 4.4, CONCRETE);
        for (let i = 0; i < 6; i++) kit.g('plain').prism(-pw / 2 + (pw * i) / 5, b.hd + 3.6, 0.5, s.h - 0.5, 0.42, 0.36, 10, WHITE);
        kit.faceBox('plain', 'front', b, 0, s.h - 0.6, pw + 1.6, 0.6, 4.4, WHITE);
        kit.gable({ cx: 0, cz: b.hd + 2.2, hw: pw / 2 + 0.8, hd: 2.2 }, s.h, 2.2, 0.2, WHITE, WHITE, 'plain', false);
        roofOn(b, s.h);
        const cu: BoxRef = { cx: 0, cz: 0, hw: 2.2, hd: 2.2 };
        walls(cu, s.h + 2, s.h + 5.5, WHITE, 'stucco');
        for (const face of ['front', 'back', 'left', 'right'] as Face[]) kit.panel('plain', face, cu, 0, s.h + 3.6, 1.4, 1.4, hex(0xf0ead8), 0.05);
        kit.panel('plain', 'front', cu, 0, s.h + 4.2, 0.08, 0.6, DARK, 0.07);
        kit.hip(cu, s.h + 5.5, 2.2, 0.3, roof);
      } else {
        kit.faceBox('plain', 'front', b, entry, 3, 7, 0.35, 3, trim);
        roofOn(b, s.h);
        signOn('front', b, entry, 3.35, 0.9, 12, 0.12);
      }
      if (s.kind === 'civic') signOn('front', b, 0, s.h - 1.4, 0.7, 8, 4.45);
      break;
    }
    case 'mall': {
      plinth(b, CONCRETE);
      walls(b, 0.32, s.h);
      for (const face of ['front', 'back', 'left', 'right'] as Face[]) {
        const len = face === 'front' || face === 'back' ? s.w : s.d;
        for (let u = -len / 2 + 5; u < len / 2; u += 10) kit.faceBox('plain', face, b, u, 0, 0.8, s.h + 0.4, 0.4, darken(wall, 0.85));
        kit.panel('plain', face, b, 0, s.h - 1.2, len, 0.5, accent, 0.05);
      }
      for (const u of [-s.w / 3, 0, s.w / 3]) {
        const big = u === 0;
        const pw = big ? 16 : 8;
        kit.faceBox('plain', 'front', b, u, 0, pw + 1.2, s.h + (big ? 2.5 : 1), 1.2, big ? accent : WHITE);
        kit.panel('lit', 'front', b, u, 0.3, pw, s.h - 3, GLASS, 1.25);
        kit.faceBox('plain', 'front', b, u, 3.6, pw + 3, 0.4, 4, WHITE);
      }
      for (let i = -1; i <= 1; i += 2) kit.door('back', b, i * s.w * 0.3, 3.6, 3.4, STEEL, trim);
      if (sign) kit.sign('front', b, 0, s.h - 0.2, 2.2, sign, 22, 1.3);
      kit.flat(b, s.h, lighten(roof, 0.4), darken(wall, 0.86), 1);
      for (let x = -b.hw + 10; x < b.hw - 6; x += 16)
        for (let z = -b.hd + 10; z < b.hd - 6; z += 14) {
          kit.cbox('glass', x, z, 3, 2, s.h, s.h + 0.5, hex(0x5a8fb8));
          kit.cbox('plain', x + 5, z + 4, 1.2, 0.9, s.h, s.h + 1.2, hex(0xc8ccd0));
        }
      break;
    }

    // ------------------------------------------------------- industrial
    case 'warehouse':
    case 'hangar':
    case 'carwash': {
      plinth(b, CONCRETE);
      walls(b, 0.32, s.h);
      if (s.kind === 'hangar') {
        kit.panel('plain', 'front', b, 0, 0, s.w - 2, s.h - 1, darken(wall, 0.6), 0.03);
        kit.panel('metal', 'front', b, 0, 0.1, s.w - 2.4, s.h - 1.3, lighten(wall, 0.2), 0.05);
        kit.panel('plain', 'front', b, 0, s.h - 2.4, s.w - 2.4, 0.4, accent, 0.07);
      } else {
        const doors = s.kind === 'carwash' ? 2 : Math.max(1, Math.floor(s.w / 9));
        for (let i = 0; i < doors; i++) {
          const u = -((doors - 1) * 8) / 2 + i * 8;
          kit.panel('plain', 'front', b, u, 0, 4.6, 4.4, darken(wall, 0.6), 0.03);
          kit.panel('metal', 'front', b, u, 0, 4.2, 4.2, s.kind === 'carwash' ? hex(0x5ab8ff) : hex(0xd8d6d0), 0.05);
        }
        kit.door('front', b, b.hw - 1.6, 1, 2.1, accent, trim);
        kit.windowRows('left', b, 1, 0, { w: 1.6, h: 0.8, spacing: 5, margin: 2, trim, litChance: 0.2, rand: lit, sill: s.h - 2 });
        kit.windowRows('right', b, 1, 0, { w: 1.6, h: 0.8, spacing: 5, margin: 2, trim, litChance: 0.2, rand: lit, sill: s.h - 2 });
      }
      if (s.roof === 'gable') kit.gable(b, s.h, Math.min(b.hw, b.hd) * 0.22, 0.4, roof, wall, fin, false);
      else {
        kit.flat(b, s.h, lighten(roof, 0.35), darken(wall, 0.86), 0.4);
        clutter(b, s.h);
      }
      if (sign) signOn('front', b, 0, s.h - (s.kind === 'hangar' ? 0.9 : 1.6), 1.1, s.w * 0.7);
      break;
    }
    case 'barn': {
      plinth(b, hex(0x8a8070));
      walls(b, 0.32, s.h);
      kit.panel('plain', 'front', b, 0, 0, 5.4, 4.4, WHITE, 0.03);
      kit.panel('wood', 'front', b, 0, 0.1, 5, 4.2, darken(wall, 0.85), 0.05);
      kit.panel('plain', 'front', b, 0, 2.1, 5, 0.18, WHITE, 0.07);
      kit.panel('plain', 'front', b, 0, s.h + 1.5, 2, 2, WHITE, 0.03);
      kit.panel('wood', 'front', b, 0, s.h + 1.6, 1.7, 1.8, darken(wall, 0.8), 0.05);
      kit.panel('plain', 'back', b, 0, 0, 4, 3.6, WHITE, 0.03);
      kit.windowRows('left', b, 1, 0, { w: 1, h: 1, spacing: 5, margin: 3, trim: WHITE, litChance: 0.1, rand: lit, sill: 2.4 });
      kit.windowRows('right', b, 1, 0, { w: 1, h: 1, spacing: 5, margin: 3, trim: WHITE, litChance: 0.1, rand: lit, sill: 2.4 });
      kit.gambrel(b, s.h, Math.min(b.hw, b.hd) * 0.95, 0.5, roof, wall, fin);
      break;
    }
    case 'silo':
    case 'tank': {
      const r = s.w / 2;
      kit.g('metal').prism(0, 0, 0, s.h, r, r, 14, (i) => (i % 2 ? wall : darken(wall, 0.92)), false);
      for (let y = 2; y < s.h; y += 3) kit.g('plain').prism(0, 0, y, y + 0.12, r + 0.05, r + 0.05, 14, darken(wall, 0.75), false);
      kit.g('plain').prism(0, 0, s.h, s.h + (s.kind === 'silo' ? r * 0.8 : 0.4), r + 0.1, s.kind === 'silo' ? 0.3 : r, 14, roof);
      if (s.kind === 'silo') for (let y = 0; y < s.h; y += 0.6) kit.cbox('plain', r + 0.15, 0, 0.05, 0.3, y, y + 0.06, DARK);
      break;
    }
    case 'shed': {
      walls(b, 0, s.h);
      kit.door('front', b, 0, Math.min(1.6, s.w - 0.6), Math.min(2, s.h - 0.3), darken(wall, 0.75), trim);
      roofOn(b, s.h);
      break;
    }
    case 'trailer': {
      if (s.variant === 9) {
        // Semi-trailer parked at the truck stop.
        kit.cbox('metal', 0, 0, b.hw, b.hd, 1.3, s.h, wall);
        for (const z of [-b.hd + 1.2, -b.hd + 2.6]) for (const x of [-b.hw + 0.3, b.hw - 0.3]) kit.cbox('plain', x, z, 0.25, 0.55, 0, 1.1, DARK);
        kit.cbox('plain', 0, b.hd - 2, 0.1, 0.1, 0, 1.3, STEEL);
        kit.panel('plain', 'left', b, 0, 2.4, s.d * 0.7, 1, accent, 0.05);
        break;
      }
      kit.cbox('plain', 0, 0, b.hw - 0.1, b.hd - 0.1, 0, 0.65, darken(wall, 0.55), { top: false });
      walls(b, 0.65, s.h, wall, 'metal');
      kit.panel('plain', 'left', b, 0, 1.6, s.d, 0.18, accent, 0.05);
      kit.panel('plain', 'right', b, 0, 1.6, s.d, 0.18, accent, 0.05);
      for (const face of ['left', 'right'] as Face[]) kit.windowRows(face, b, 1, 0, { w: 1.1, h: 0.9, spacing: 3.2, margin: 1.6, trim: WHITE, litChance: 0.35, rand: lit, sill: 1.5, skip: (u) => face === 'right' && Math.abs(u) < 1.4 });
      kit.window('front', b, 0, 1.5, 1.1, 0.9, WHITE, rng.chance(0.3));
      kit.panel('plain', 'right', b, 0, 0.65, 0.9, 2, darken(wall, 0.7), 0.05);
      for (let k = 0; k < 3; k++) kit.box('wood', b.hw + 0.05, 0, -0.7, b.hw + 1.3 - k * 0.4, 0.65 - k * 0.2, 0.7, hex(0xa08060));
      if (s.roof === 'shed') kit.shed(b, s.h, 0.5, 0.25, roof, wall, 'metal');
      else kit.flat(b, s.h, lighten(roof, 0.4), null);
      kit.cbox('plain', 0, -b.hd * 0.4, 0.55, 0.55, s.h, s.h + 0.6, hex(0xc8ccd0));
      if (sign) signOn('front', b, 0, s.h - 0.9, 0.6, s.w * 0.9);
      break;
    }
    case 'lifeguard': {
      for (const x of [-1, 1]) for (const z of [-1, 1]) kit.cbox('plain', x * 1.2, z * 1.2, 0.1, 0.1, 0, 2.4, WHITE);
      kit.cbox('wood', 0, 0, 1.7, 1.7, 2.2, 2.4, hex(0xc8a878));
      kit.cbox('plain', 0, -0.3, 1.2, 1.0, 2.4, 3.9, hex(0xf2ede0));
      kit.panel('glass', 'front', { cx: 0, cz: -0.3, hw: 1.2, hd: 1.0 }, 0, 2.9, 1.8, 0.7, GLASS);
      kit.cbox('plain', 0, -0.3, 1.5, 1.3, 3.9, 4.05, roof);
      kit.g('plain').prism(0, -0.3, 4.05, 4.7, 1.7, 0.05, 4, roof);
      for (let k = 0; k < 7; k++) kit.cbox('wood', 0, 1.9 + k * 0.38, 0.5, 0.18, 2.2 - k * 0.32 - 0.08, 2.2 - k * 0.32, hex(0xc8a878));
      kit.cbox('plain', 1.25, 0, 0.05, 0.4, 3.6, 4.4, accent);
      break;
    }
    case 'canopy': {
      const y = s.h;
      for (const x of [-b.hw + 2, b.hw - 2]) for (const z of [-b.hd + 2.5, b.hd - 2.5]) kit.cbox('plain', x, z, 0.3, 0.3, 0, y - 0.9, WHITE);
      kit.cbox('plain', 0, 0, b.hw, b.hd, y - 0.9, y, WHITE, { bottom: true });
      for (const face of ['front', 'back', 'left', 'right'] as Face[]) kit.panel('plain', face, b, 0, y - 0.75, face === 'front' || face === 'back' ? s.w : s.d, 0.5, accent, 0.03);
      kit.flat(b, y, hex(0xe8e8e8), null);
      for (let i = 0; i < 4; i++) kit.g('neon').floor(-b.hw + 3 + i * ((s.w - 6) / 3) - 1, -0.6, -b.hw + 3 + i * ((s.w - 6) / 3) + 1, 0.6, y - 0.92, [0, 0, 0, 0], hex(0xfff2c8));
      if (sign) {
        signOn('front', b, 0, y - 0.85, 0.75, s.w * 0.5, 0.06);
        signOn('back', b, 0, y - 0.85, 0.75, s.w * 0.5, 0.06);
      }
      break;
    }
    case 'billboard': {
      const top = s.h;
      const bh = 3.6;
      for (const x of [-b.hw * 0.55, b.hw * 0.55]) kit.cbox('plain', x, 0, 0.18, 0.18, 0, top - bh + 0.2, hex(0x6a6a72));
      kit.cbox('plain', 0, 0, b.hw + 0.15, 0.2, top - bh - 0.15, top + 0.15, hex(0x3a3a42));
      kit.cbox('plain', 0, 0.6, b.hw, 0.4, top - bh - 0.3, top - bh - 0.2, hex(0x6a6a72));
      if (sign) {
        const board: BoxRef = { cx: 0, cz: 0, hw: b.hw, hd: 0.2 };
        kit.panel('sign', 'front', board, 0, top - bh, s.w, bh, [1, 1, 1], 0.02, [sign.u0, sign.v0, sign.u1, sign.v0, sign.u1, sign.v1, sign.u0, sign.v1]);
        kit.panel('sign', 'back', board, 0, top - bh, s.w, bh, [1, 1, 1], 0.02, [sign.u0, sign.v0, sign.u1, sign.v0, sign.u1, sign.v1, sign.u0, sign.v1]);
      }
      for (const x of [-b.hw * 0.5, b.hw * 0.5]) kit.cbox('neon', x, 0.9, 0.2, 0.2, top + 0.15, top + 0.35, hex(0xfff2c8));
      break;
    }
    case 'sign': {
      if (!sign) break;
      const at = s.sign?.at ?? 'pole';
      if (at === 'roof') {
        const sw = Math.min(s.w, 1.6 * sign.aspect);
        const sh = sw / sign.aspect;
        for (const x of [-sw / 3, sw / 3]) kit.cbox('plain', x, 0, 0.12, 0.12, 0, s.h - sh, STEEL);
        const board: BoxRef = { cx: 0, cz: 0, hw: sw / 2, hd: 0.12 };
        kit.cbox('plain', 0, 0, sw / 2 + 0.1, 0.12, s.h - sh - 0.1, s.h + 0.1, DARK);
        kit.sign('front', board, 0, s.h - sh, sh, sign, sw, 0.01, null);
        kit.sign('back', board, 0, s.h - sh, sh, sign, sw, 0.01, null);
        break;
      }
      const sw = Math.min(5.5, 1.4 * sign.aspect);
      const sh = sw / sign.aspect;
      kit.cbox('plain', 0, 0, 0.22, 0.22, 0, s.h - sh, hex(0x6a6a72));
      const board: BoxRef = { cx: 0, cz: 0, hw: sw / 2, hd: 0.25 };
      kit.cbox('plain', 0, 0, sw / 2 + 0.12, 0.25, s.h - sh - 0.12, s.h + 0.12, DARK);
      kit.sign('front', board, 0, s.h - sh, sh, sign, sw, 0.01, null);
      kit.sign('back', board, 0, s.h - sh, sh, sign, sw, 0.01, null);
      break;
    }
    case 'windmill': {
      for (const x of [-1, 1]) for (const z of [-1, 1]) kit.g('plain').prism(x * 1.2, z * 1.2, 0, s.h, 0.12, 0.08, 4, hex(0x9aa0a8), false);
      for (let y = 2; y < s.h; y += 3) kit.cbox('plain', 0, 0, 1.3 - y * 0.03, 1.3 - y * 0.03, y, y + 0.08, hex(0x9aa0a8));
      kit.cbox('plain', 0, 0, 0.5, 0.8, s.h, s.h + 0.8, hex(0x8a8f96));
      for (let k = 0; k < 14; k++) {
        const a = (k / 14) * Math.PI * 2;
        const tmp = new Kit();
        tmp.box('plain', 0.3, -0.12, 0, 2.6, 0.12, 0.05, hex(0xd8dce0));
        rotZMerge(tmp, kit, a, 0, s.h + 0.4, 0.85);
      }
      kit.cbox('plain', 0, -1.6, 0.04, 0.8, s.h + 0.2, s.h + 1.2, hex(0xd94848));
      break;
    }
    case 'fountain':
    case 'bandstand':
    case 'gazebo': {
      const r = s.w / 2;
      if (s.kind === 'fountain') {
        kit.g('stone').prism(0, 0, 0, 0.6, r, r, 12, hex(0xd8d0c2));
        kit.g('plain').prism(0, 0, 0.6, 0.62, r - 0.35, r - 0.35, 12, hex(0x48b8d0));
        kit.g('stone').prism(0, 0, 0.6, s.h * 0.85, r * 0.12, r * 0.1, 8, hex(0xd8d0c2));
        kit.g('stone').prism(0, 0, s.h * 0.85, s.h, r * 0.35, r * 0.35, 10, hex(0xd8d0c2));
        kit.g('plain').prism(0, 0, s.h, s.h + 0.02, r * 0.3, r * 0.3, 10, hex(0x7ad0e0));
        break;
      }
      kit.g('wood').prism(0, 0, 0, 0.6, r, r, 8, hex(0xc8b89a));
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
        kit.cbox('plain', Math.cos(a) * (r - 0.4), Math.sin(a) * (r - 0.4), 0.12, 0.12, 0.6, s.h, WHITE);
      }
      kit.g('plain').prism(0, 0, s.h, s.h + 0.3, r + 0.3, r + 0.3, 8, WHITE);
      kit.g('shingle').prism(0, 0, s.h + 0.3, s.h + 2.4, r + 0.4, 0.1, 8, roof);
      break;
    }
    case 'tower': {
      kit.cbox('stucco', 0, 0, 2, 2, 0, s.h - 4, wall, { top: false });
      kit.door('front', { cx: 0, cz: 0, hw: 2, hd: 2 }, 0, 1, 2.1, STEEL, WHITE);
      kit.cbox('plain', 0, 0, 3.4, 3.4, s.h - 4.3, s.h - 4, CONCRETE);
      kit.cbox('lit', 0, 0, 3.2, 3.2, s.h - 4, s.h - 1, hex(0x37506a), { top: false });
      for (const x of [-1, 1]) for (const z of [-1, 1]) kit.cbox('plain', x * 3.1, z * 3.1, 0.12, 0.12, s.h - 4, s.h - 1, DARK);
      kit.cbox('plain', 0, 0, 3.6, 3.6, s.h - 1, s.h - 0.6, roof);
      kit.cbox('plain', 1.5, 1.5, 0.06, 0.06, s.h - 0.6, s.h + 3, STEEL);
      kit.cbox('neon', 1.5, 1.5, 0.2, 0.2, s.h + 3, s.h + 3.3, [1, 0.15, 0.15]);
      break;
    }
    case 'lighthouse': {
      const red = accent;
      kit.g('stone').prism(0, 0, 0, 2.6, 5.2, 5.2, 10, hex(0xb9b4aa));
      kit.g('stucco').prism(0, 0, 2.6, s.h, 3, 2.1, 12, (i) => (i % 2 ? wall : darken(wall, 0.95)), false);
      for (let k = 0; k < 4; k++) {
        const y0 = 2.6 + 1.5 + k * 5.2;
        const t0 = (y0 - 2.6) / (s.h - 2.6);
        const t1 = (y0 + 2.6 - 2.6) / (s.h - 2.6);
        kit.g('plain').prism(0, 0, y0, y0 + 2.6, 3.02 - 0.9 * t0, 3.02 - 0.9 * t1, 12, red, false);
      }
      kit.g('plain').prism(0, 0, s.h, s.h + 0.4, 3, 3, 12, hex(0x333a44));
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        kit.cbox('plain', Math.cos(a) * 2.85, Math.sin(a) * 2.85, 0.06, 0.06, s.h + 0.4, s.h + 1.4, hex(0x333a44));
      }
      kit.g('plain').prism(0, 0, s.h + 1.35, s.h + 1.45, 2.95, 2.95, 12, hex(0x333a44), false);
      kit.g('plain').prism(0, 0, s.h + 0.4, s.h + 3.4, 1.8, 1.8, 10, hex(0x333a44), false);
      kit.g('plain').prism(0, 0, s.h + 3.4, s.h + 3.7, 2.1, 2.1, 10, red);
      kit.g('plain').prism(0, 0, s.h + 3.7, s.h + 5.2, 2.1, 0.15, 10, red);
      kit.cbox('plain', 0, 0, 0.05, 0.05, s.h + 5.2, s.h + 6.4, hex(0x333a44));
      kit.door('front', { cx: 0, cz: 0, hw: 3, hd: 3.05 }, 0, 1.1, 2.2, red, WHITE);
      for (let k = 0; k < 3; k++) kit.panel('glass', 'front', { cx: 0, cz: 0, hw: 2.6, hd: 2.7 - k * 0.2 }, 0, 7 + k * 6, 0.7, 1.1, GLASS, 0.05);
      break;
    }
    default:
      walls(b, 0, s.h);
      roofOn(b, s.h);
  }
}

/** Merges `src` into `dst` rotated about the local Z axis and translated. */
function rotZMerge(src: Kit, dst: Kit, a: number, x: number, y: number, z: number): void {
  src.merge(dst, new THREE.Matrix4().makeRotationZ(a).setPosition(x, y, z));
}

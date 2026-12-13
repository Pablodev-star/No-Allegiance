import * as THREE from 'three';
import { MeshBuilder, hex, type RGB } from '../MeshBuilder';
import type { PropKind } from '@/world/CityData';

/**
 * Geometry for every decoration kind. `base` keeps its own vertex colours,
 * `tint` is multiplied by the per-instance colour (cars, umbrellas, towels...).
 * `lamp` parts glow at night.
 */
export interface PropGeo {
  base?: MeshBuilder;
  tint?: MeshBuilder;
  lamp?: MeshBuilder;
  glow?: number; // radius of the night light pool, if any
  glowAt?: [number, number]; // local x/z of the pool
}

const WHITE: RGB = [1, 1, 1];
const TRUNK = hex(0x7a5a3e);
const TRUNK_D = hex(0x5e4630);
const LEAF = hex(0x5aa84f);
const LEAF_D = hex(0x3f8a42);
const LEAF_L = hex(0x78c060);
const METAL = hex(0x3a3f4a);
const STEEL = hex(0x9aa3ad);
const WOOD = hex(0x9b7653);
const CONC = hex(0xc9c4ba);

/** Faceted blob from an icosahedron, top faces lighter. */
function blob(mb: MeshBuilder, x: number, y: number, z: number, r: number, top: RGB, side: RGB, sy = 1, detail = 0): void {
  const g = new THREE.IcosahedronGeometry(r, detail);
  const pos = g.getAttribute('position');
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    for (const v of [a, b, c]) v.set(v.x + x, v.y * sy + y, v.z + z);
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
    mb.quad(a, b, c, c, n, [0, 0, 0, 0, 0, 0, 0, 0], n.y > 0.35 ? top : side);
  }
  g.dispose();
}

function rot(mb: MeshBuilder, into: MeshBuilder, m: THREE.Matrix4): void {
  into.merge(mb, m);
}

function palm(trunkH: number, fronds: number, crownScale: number): MeshBuilder {
  const p = new MeshBuilder();
  const seg = Math.round(trunkH / 1.4);
  const sh = trunkH / seg;
  const lean = trunkH * 0.14;
  for (let k = 0; k < seg; k++) {
    const y0 = k * sh;
    const o0 = Math.pow(k / seg, 2) * lean;
    const o1 = Math.pow((k + 1) / seg, 2) * lean;
    const col = k % 2 ? TRUNK : TRUNK_D;
    const r0 = 0.27 - k * 0.008;
    const r1 = r0 - 0.008;
    p.quad({ x: o0 - r0, y: y0, z: r0 }, { x: o0 + r0, y: y0, z: r0 }, { x: o1 + r1, y: y0 + sh, z: r1 }, { x: o1 - r1, y: y0 + sh, z: r1 }, { x: 0, y: 0, z: 1 }, [0, 0, 0, 0, 0, 0, 0, 0], col);
    p.quad({ x: o0 + r0, y: y0, z: -r0 }, { x: o0 - r0, y: y0, z: -r0 }, { x: o1 - r1, y: y0 + sh, z: -r1 }, { x: o1 + r1, y: y0 + sh, z: -r1 }, { x: 0, y: 0, z: -1 }, [0, 0, 0, 0, 0, 0, 0, 0], col);
    p.quad({ x: o0 + r0, y: y0, z: r0 }, { x: o0 + r0, y: y0, z: -r0 }, { x: o1 + r1, y: y0 + sh, z: -r1 }, { x: o1 + r1, y: y0 + sh, z: r1 }, { x: 1, y: 0, z: 0 }, [0, 0, 0, 0, 0, 0, 0, 0], k % 2 ? TRUNK_D : TRUNK);
    p.quad({ x: o0 - r0, y: y0, z: -r0 }, { x: o0 - r0, y: y0, z: r0 }, { x: o1 - r1, y: y0 + sh, z: r1 }, { x: o1 - r1, y: y0 + sh, z: -r1 }, { x: -1, y: 0, z: 0 }, [0, 0, 0, 0, 0, 0, 0, 0], k % 2 ? TRUNK_D : TRUNK);
  }
  const crown = new THREE.Vector3(lean, trunkH, 0);
  const greens = [hex(0x3f9b4a), hex(0x57b356), hex(0x2f7f3e)];
  for (let k = 0; k < fronds; k++) {
    const a = (k / fronds) * Math.PI * 2 + 0.3;
    const f = new MeshBuilder();
    f.box(0, -0.08, -0.5, 2.1, 0.08, 0.5, { color: greens[k % 3] });
    f.box(1.9, -0.55, -0.38, 3.6, -0.42, 0.38, { color: greens[(k + 1) % 3] });
    f.box(3.4, -1.2, -0.2, 4.3, -1.08, 0.2, { color: greens[(k + 2) % 3] });
    const m = new THREE.Matrix4().makeTranslation(crown.x, crown.y, crown.z).multiply(new THREE.Matrix4().makeRotationY(a)).multiply(new THREE.Matrix4().makeRotationZ(-0.22 + (k % 2) * 0.18)).multiply(new THREE.Matrix4().makeScale(crownScale, 1, crownScale));
    p.merge(f, m);
  }
  p.box(crown.x - 0.42, crown.y - 0.7, -0.42, crown.x + 0.42, crown.y + 0.15, 0.42, { color: hex(0x6b4f2f) });
  // Coconuts.
  for (let k = 0; k < 3; k++) p.box(crown.x - 0.5 + k * 0.32, crown.y - 0.9, -0.12, crown.x - 0.3 + k * 0.32, crown.y - 0.62, 0.12, { color: hex(0x5a4a2a) });
  return p;
}

export function buildCarGeo(): { body: MeshBuilder; fixed: MeshBuilder } {
  const body = new MeshBuilder();
  const fixed = new MeshBuilder();
  const glass = hex(0x22303f);
  const tire = hex(0x15151a);
  body.box(-2.15, 0.38, -0.92, 2.15, 1.05, 0.92, { color: WHITE });
  body.box(-1.05, 1.05, -0.82, 0.95, 1.62, 0.82, { color: WHITE });
  fixed.box(-1.0, 1.06, -0.84, 0.9, 1.56, 0.84, { color: glass, top: false });
  fixed.box(0.9, 1.06, -0.75, 1.32, 1.5, 0.75, { color: glass, top: false });
  fixed.box(-1.4, 1.06, -0.75, -1.0, 1.5, 0.75, { color: glass, top: false });
  for (const x of [-1.35, 1.35]) for (const z of [-0.93, 0.93]) fixed.box(x - 0.38, 0, z - 0.12, x + 0.38, 0.72, z + 0.12, { color: tire });
  fixed.box(2.14, 0.62, -0.8, 2.18, 0.86, -0.45, { color: hex(0xfff3c4) });
  fixed.box(2.14, 0.62, 0.45, 2.18, 0.86, 0.8, { color: hex(0xfff3c4) });
  fixed.box(-2.18, 0.62, -0.8, -2.14, 0.86, -0.45, { color: hex(0xc83030) });
  fixed.box(-2.18, 0.62, 0.45, -2.14, 0.86, 0.8, { color: hex(0xc83030) });
  fixed.box(2.12, 0.32, -0.95, 2.22, 0.5, 0.95, { color: STEEL });
  fixed.box(-2.22, 0.32, -0.95, -2.12, 0.5, 0.95, { color: STEEL });
  return { body, fixed };
}

function lampHead(base: MeshBuilder, lamp: MeshBuilder, h: number, arm: number): void {
  base.box(-0.12, 0, -0.12, 0.12, h, 0.12, { color: METAL });
  base.box(-0.09, h - 0.2, -0.09, 0.09, h, arm, { color: METAL });
  base.box(-0.3, h - 0.32, arm - 0.5, 0.3, h - 0.08, arm + 0.25, { color: METAL });
  lamp.box(-0.24, h - 0.36, arm - 0.45, 0.24, h - 0.3, arm + 0.2, { color: hex(0xffe2a8) });
}

export function propGeo(k: PropKind): PropGeo {
  const base = new MeshBuilder();
  const tint = new MeshBuilder();
  const lamp = new MeshBuilder();
  const out: PropGeo = {};
  switch (k) {
    case 'tree':
      base.prism(0, 0, 0, 2.6, 0.3, 0.22, 6, TRUNK_D, false);
      blob(base, 0, 3.6, 0, 2.1, LEAF, LEAF_D, 0.85);
      blob(base, 1.1, 4.4, 0.6, 1.5, LEAF_L, LEAF, 0.85);
      blob(base, -0.9, 4.2, -0.7, 1.4, LEAF, LEAF_D, 0.9);
      break;
    case 'treeTall':
      base.prism(0, 0, 0, 2, 0.24, 0.18, 6, TRUNK_D, false);
      blob(base, 0, 4.6, 0, 1.5, hex(0x4f9a48), hex(0x35783a), 2.2);
      break;
    case 'pine':
      base.prism(0, 0, 0, 1.6, 0.28, 0.22, 6, TRUNK_D, false);
      base.prism(0, 0, 1.2, 4.2, 2.4, 0.4, 7, hex(0x2f6b3e));
      base.prism(0, 0, 3.2, 6, 1.9, 0.3, 7, hex(0x3a7c46));
      base.prism(0, 0, 5, 7.8, 1.3, 0.05, 7, hex(0x468a50));
      break;
    case 'treeFlower':
      base.prism(0, 0, 0, 2.2, 0.28, 0.2, 6, TRUNK_D, false);
      blob(base, 0, 3.2, 0, 1.9, hex(0xe0506a), hex(0xb83a52), 0.8);
      blob(base, 0.9, 3.8, 0.5, 1.3, hex(0xf07088), hex(0xd04860), 0.85);
      break;
    case 'treeFruit':
      base.prism(0, 0, 0, 1.3, 0.18, 0.14, 5, TRUNK_D, false);
      blob(base, 0, 2.1, 0, 1.3, hex(0x4f9a48), hex(0x3a7c3a), 0.85);
      for (let i = 0; i < 6; i++) {
        const a = i * 1.1;
        base.box(Math.cos(a) * 1.1 - 0.1, 1.8 + (i % 3) * 0.35, Math.sin(a) * 1.1 - 0.1, Math.cos(a) * 1.1 + 0.1, 2 + (i % 3) * 0.35, Math.sin(a) * 1.1 + 0.1, { color: hex(0xff9a2a) });
      }
      break;
    case 'palm':
      base.merge(palm(8.6, 8, 1), new THREE.Matrix4());
      break;
    case 'palmShort':
      base.merge(palm(4.2, 7, 0.8), new THREE.Matrix4());
      break;
    case 'bush':
      blob(base, 0, 0.5, 0, 0.9, LEAF, LEAF_D, 0.7);
      blob(base, 0.7, 0.45, 0.3, 0.65, LEAF_L, LEAF, 0.7);
      break;
    case 'bushFlower':
      blob(base, 0, 0.5, 0, 0.85, LEAF, LEAF_D, 0.7);
      for (let i = 0; i < 7; i++) {
        const a = i * 0.9;
        tint.box(Math.cos(a) * 0.6 - 0.1, 0.75 + (i % 2) * 0.2, Math.sin(a) * 0.6 - 0.1, Math.cos(a) * 0.6 + 0.1, 0.95 + (i % 2) * 0.2, Math.sin(a) * 0.6 + 0.1, { color: WHITE });
      }
      break;
    case 'hedge':
      base.box(-1, 0, -0.5, 1, 1.2, 0.5, { color: LEAF_D, topColor: LEAF });
      break;
    case 'rock':
      blob(base, 0, 0.25, 0, 0.9, hex(0x9a958c), hex(0x7d786f), 0.6);
      blob(base, 0.6, 0.15, 0.3, 0.5, hex(0xa8a399), hex(0x8a857c), 0.7);
      break;
    case 'grassTuft':
      for (let i = 0; i < 5; i++) {
        const a = i * 1.3;
        const x = Math.cos(a) * 0.25;
        const z = Math.sin(a) * 0.25;
        base.rotatedBox(x, 0.25, z, 0.08, 0.5 + (i % 2) * 0.2, 0.04, a, i % 2 ? hex(0x5f9e46) : hex(0x7ab85a));
      }
      break;
    case 'flowers':
      for (let i = 0; i < 6; i++) {
        const a = i * 1.05;
        const x = Math.cos(a) * 0.4;
        const z = Math.sin(a) * 0.4;
        base.box(x - 0.03, 0, z - 0.03, x + 0.03, 0.35, z + 0.03, { color: hex(0x4f8a3a) });
        tint.box(x - 0.1, 0.35, z - 0.1, x + 0.1, 0.48, z + 0.1, { color: WHITE });
      }
      break;
    case 'streetlight':
      lampHead(base, lamp, 5.4, 1.6);
      out.glow = 9;
      out.glowAt = [0, 1.6];
      break;
    case 'lampPost':
      base.box(-0.14, 0, -0.14, 0.14, 0.5, 0.14, { color: METAL });
      base.box(-0.08, 0.5, -0.08, 0.08, 4, 0.08, { color: METAL });
      base.box(-0.3, 4, -0.3, 0.3, 4.1, 0.3, { color: METAL });
      lamp.box(-0.22, 4.1, -0.22, 0.22, 4.6, 0.22, { color: hex(0xffe8b8) });
      base.box(-0.3, 4.6, -0.3, 0.3, 4.75, 0.3, { color: METAL });
      out.glow = 7;
      out.glowAt = [0, 0];
      break;
    case 'pole':
      base.prism(0, 0, 0, 8.5, 0.16, 0.13, 6, hex(0x6e5238), false);
      base.box(-1.2, 7.7, -0.08, 1.2, 7.9, 0.08, { color: hex(0x6e5238) });
      for (const x of [-1, 0.2, 1]) base.box(x - 0.05, 7.9, -0.05, x + 0.05, 8.15, 0.05, { color: hex(0xd8d4c8) });
      base.prism(0.35, 0, 6.6, 7.3, 0.22, 0.22, 6, hex(0x8a8f96));
      break;
    case 'mailbox':
      base.box(-0.04, 0, -0.04, 0.04, 1.05, 0.04, { color: hex(0x6e5238) });
      tint.box(-0.22, 1.0, -0.12, 0.22, 1.28, 0.12, { color: WHITE });
      break;
    case 'bin':
      tint.prism(0, 0, 0, 1, 0.32, 0.35, 8, WHITE);
      base.prism(0, 0, 1, 1.06, 0.37, 0.37, 8, hex(0x2a2a30));
      break;
    case 'dumpster':
      tint.box(-1, 0.1, -0.65, 1, 1.25, 0.65, { color: WHITE });
      base.box(-1.02, 1.25, -0.68, 1.02, 1.35, 0.68, { color: hex(0x2a2a30) });
      for (const x of [-0.8, 0.8]) base.box(x - 0.1, 0, -0.5, x + 0.1, 0.12, 0.5, { color: METAL });
      break;
    case 'bench':
      base.box(-0.95, 0.42, -0.25, 0.95, 0.52, 0.22, { color: WOOD });
      base.box(-0.95, 0.55, -0.3, 0.95, 0.95, -0.22, { color: WOOD });
      for (const x of [-0.8, 0.8]) base.box(x - 0.05, 0, -0.25, x + 0.05, 0.42, 0.2, { color: METAL });
      break;
    case 'hydrant':
      base.prism(0, 0, 0, 0.7, 0.16, 0.14, 8, hex(0xd94848));
      base.prism(0, 0, 0.7, 0.82, 0.12, 0.04, 8, hex(0xd94848));
      base.box(-0.22, 0.42, -0.06, 0.22, 0.52, 0.06, { color: hex(0xd94848) });
      break;
    case 'busStop':
      base.box(-1.8, 0, -0.65, 1.8, 0.08, 0.65, { color: CONC });
      for (const x of [-1.7, 1.7]) base.box(x - 0.06, 0, -0.6, x + 0.06, 2.4, -0.48, { color: STEEL });
      base.box(-1.9, 2.4, -0.7, 1.9, 2.55, 0.7, { color: hex(0x2f6fb5) });
      base.box(-1.7, 0.4, -0.62, 1.7, 2.3, -0.56, { color: hex(0x9cc8d8) });
      base.box(-1.2, 0.45, -0.5, 1.2, 0.55, -0.1, { color: WOOD });
      base.box(1.85, 1.6, -0.62, 1.95, 2.3, 0.1, { color: hex(0xffd24a) });
      break;
    case 'umbrella':
      base.box(-0.04, 0, -0.04, 0.04, 2.3, 0.04, { color: hex(0xe8e8e8) });
      tint.prism(0, 0, 2.05, 2.7, 1.6, 0.05, 8, (i) => (i % 2 ? WHITE : [0.92, 0.92, 0.92]));
      break;
    case 'towel':
      tint.box(-0.45, 0.02, -0.95, 0.45, 0.06, 0.95, { color: WHITE });
      base.box(-0.45, 0.02, 0.6, 0.45, 0.065, 0.75, { color: hex(0xffffff) });
      break;
    case 'lounger':
      tint.box(-0.35, 0.3, -0.95, 0.35, 0.38, 0.6, { color: WHITE });
      tint.rotatedBox(0, 0.6, 0.85, 0.7, 0.08, 0.7, 0, WHITE);
      for (const z of [-0.85, 0.6]) base.box(-0.32, 0, z - 0.04, 0.32, 0.3, z + 0.04, { color: STEEL });
      break;
    case 'lifeguardChair':
      for (const x of [-0.5, 0.5]) base.box(x - 0.05, 0, -0.4, x + 0.05, 1.8, -0.3, { color: WHITE });
      base.box(-0.55, 1.8, -0.5, 0.55, 1.9, 0.5, { color: WHITE });
      break;
    case 'picnic':
      base.box(-1, 0.72, -0.45, 1, 0.8, 0.45, { color: WOOD });
      for (const z of [-0.75, 0.75]) base.box(-1, 0.42, z - 0.15, 1, 0.48, z + 0.15, { color: WOOD });
      for (const x of [-0.8, 0.8]) base.box(x - 0.06, 0, -0.75, x + 0.06, 0.72, 0.75, { color: TRUNK_D });
      break;
    case 'cafeTable':
      base.prism(0, 0, 0, 0.75, 0.05, 0.05, 4, METAL, false);
      base.prism(0, 0, 0.72, 0.78, 0.45, 0.45, 8, hex(0xf0ede4));
      for (const a of [0, Math.PI]) base.box(Math.cos(a) * 0.75 - 0.2, 0, Math.sin(a) * 0.75 - 0.2, Math.cos(a) * 0.75 + 0.2, 0.45, Math.sin(a) * 0.75 + 0.2, { color: METAL });
      base.box(-0.03, 0.78, -0.03, 0.03, 2.1, 0.03, { color: hex(0xe8e8e8) });
      tint.prism(0, 0, 1.9, 2.4, 1.3, 0.05, 8, (i) => (i % 2 ? WHITE : [0.9, 0.9, 0.9]));
      break;
    case 'crate':
      base.box(-0.6, 0, -0.6, 0.6, 1.1, 0.6, { color: hex(0xb08a5a), topColor: hex(0xc49c6a) });
      base.box(-0.62, 0.5, -0.62, 0.62, 0.6, 0.62, { color: hex(0x8a6a44) });
      break;
    case 'barrel':
      tint.prism(0, 0, 0, 1, 0.38, 0.38, 8, WHITE);
      base.prism(0, 0, 0.3, 0.36, 0.39, 0.39, 8, hex(0x3a3a40), false);
      base.prism(0, 0, 0.66, 0.72, 0.39, 0.39, 8, hex(0x3a3a40), false);
      break;
    case 'pallet':
      base.box(-0.6, 0, -0.5, 0.6, 0.15, 0.5, { color: hex(0xb89a70) });
      base.box(-0.55, 0.15, -0.45, 0.55, 0.75, 0.45, { color: hex(0xd8d2c4) });
      break;
    case 'buoy':
      tint.prism(0, 0, 0, 0.6, 0.35, 0.3, 8, WHITE);
      base.prism(0, 0, 0.6, 0.7, 0.3, 0.1, 8, hex(0xffffff));
      break;
    case 'bollard':
      base.prism(0, 0, 0, 0.6, 0.22, 0.2, 8, hex(0x3a3a40));
      base.prism(0, 0, 0.6, 0.7, 0.3, 0.3, 8, hex(0x3a3a40));
      break;
    case 'hay': {
      const h = new MeshBuilder();
      h.prism(0, 0, -0.65, 0.65, 0.72, 0.72, 10, (i) => (i % 2 ? hex(0xd8c070) : hex(0xc8b060)));
      rot(h, base, new THREE.Matrix4().makeTranslation(0, 0.72, 0).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)));
      break;
    }
    case 'cow':
      tint.box(-0.9, 0.7, -0.35, 0.7, 1.4, 0.35, { color: WHITE });
      base.box(0.7, 0.95, -0.22, 1.2, 1.45, 0.22, { color: hex(0xeee6dc) });
      base.box(1.15, 1.0, -0.18, 1.3, 1.25, 0.18, { color: hex(0xe8a0a0) });
      for (const x of [-0.7, 0.5]) for (const z of [-0.22, 0.22]) base.box(x - 0.08, 0, z - 0.08, x + 0.08, 0.72, z + 0.08, { color: hex(0x3a3030) });
      base.box(-0.4, 0.8, -0.36, 0.1, 1.2, 0.36, { color: hex(0x2a2424) });
      break;
    case 'tractor':
      tint.box(-1.2, 0.9, -0.7, 1.0, 1.7, 0.7, { color: WHITE });
      tint.box(-1.2, 1.7, -0.6, -0.2, 2.6, 0.6, { color: WHITE });
      base.box(-1.1, 1.75, -0.55, -0.3, 2.5, 0.55, { color: hex(0x22303f), top: false });
      for (const z of [-0.85, 0.85]) {
        const w = new MeshBuilder();
        w.prism(0, 0, -0.25, 0.25, 0.85, 0.85, 10, hex(0x1f1f24));
        rot(w, base, new THREE.Matrix4().makeTranslation(-0.8, 0.85, z).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)));
        const f = new MeshBuilder();
        f.prism(0, 0, -0.15, 0.15, 0.5, 0.5, 8, hex(0x1f1f24));
        rot(f, base, new THREE.Matrix4().makeTranslation(0.8, 0.5, z).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)));
      }
      base.box(0.7, 1.7, -0.08, 0.86, 2.4, 0.08, { color: hex(0x3a3a40) });
      break;
    case 'windsock':
      base.box(-0.06, 0, -0.06, 0.06, 5.5, 0.06, { color: STEEL });
      for (let i = 0; i < 4; i++) {
        const r = 0.45 - i * 0.08;
        const x0 = 0.1 + i * 0.6;
        tint.box(x0, 5.5 - r, -r, x0 + 0.6, 5.5 + r, r, { color: i % 2 ? WHITE : [1, 0.45, 0.15] });
      }
      break;
    case 'runwayLight':
      base.box(-0.1, 0, -0.1, 0.1, 0.35, 0.1, { color: METAL });
      lamp.box(-0.14, 0.35, -0.14, 0.14, 0.5, 0.14, { color: hex(0xffe0a0) });
      break;
    case 'pump':
      base.box(-0.9, 0, -0.5, 0.9, 0.2, 0.5, { color: CONC });
      tint.box(-0.35, 0.2, -0.3, 0.35, 1.8, 0.3, { color: WHITE });
      base.box(-0.3, 1.2, 0.31, 0.3, 1.6, 0.33, { color: hex(0x1f2a3a) });
      base.box(0.36, 0.7, -0.08, 0.46, 1.1, 0.08, { color: hex(0x1f1f24) });
      break;
    case 'car': {
      const g = buildCarGeo();
      tint.merge(g.body, new THREE.Matrix4());
      base.merge(g.fixed, new THREE.Matrix4());
      break;
    }
    case 'boatTrailer':
      base.box(-3, 0.25, -0.9, 3, 0.4, 0.9, { color: STEEL });
      for (const z of [-0.95, 0.95]) base.box(-0.8, 0, z - 0.12, 0.2, 0.6, z + 0.12, { color: hex(0x1f1f24) });
      tint.box(-2.8, 0.5, -1, 2.2, 1.4, 1, { color: WHITE });
      tint.quad({ x: 2.2, y: 0.5, z: 1 }, { x: 3.4, y: 1.4, z: 0 }, { x: 2.2, y: 1.4, z: 1 }, { x: 2.2, y: 1.4, z: 1 }, { x: 0.6, y: 0, z: 0.8 }, [0, 0, 0, 0, 0, 0, 0, 0], WHITE);
      tint.quad({ x: 2.2, y: 1.4, z: -1 }, { x: 3.4, y: 1.4, z: 0 }, { x: 2.2, y: 0.5, z: -1 }, { x: 2.2, y: 0.5, z: -1 }, { x: 0.6, y: 0, z: -0.8 }, [0, 0, 0, 0, 0, 0, 0, 0], WHITE);
      base.floor(2.2, -1, 3.4, 1, 1.4, [0, 0, 1, 1], hex(0xe8e4dc));
      base.box(-2.8, 1.38, -1.02, 2.2, 1.45, 1.02, { color: hex(0xf4f1ea) });
      base.box(-1.6, 1.45, -0.6, -0.4, 2.1, 0.6, { color: hex(0xf4f1ea) });
      base.box(-2.9, 1, -0.3, -2.6, 1.9, 0.3, { color: hex(0x2a2a30) });
      break;
    case 'cone':
      base.box(-0.25, 0, -0.25, 0.25, 0.05, 0.25, { color: hex(0xff7a3d) });
      base.prism(0, 0, 0.05, 0.75, 0.2, 0.03, 8, (i) => (i % 2 ? hex(0xff7a3d) : hex(0xff8a4d)));
      base.prism(0, 0, 0.35, 0.45, 0.13, 0.11, 8, hex(0xffffff), false);
      break;
    case 'swing':
      for (const x of [-1.5, 1.5]) {
        base.rotatedBox(x, 1.1, -0.5, 0.1, 2.4, 0.1, 0, hex(0xd94848));
        base.rotatedBox(x, 1.1, 0.5, 0.1, 2.4, 0.1, 0, hex(0xd94848));
      }
      base.box(-1.6, 2.25, -0.06, 1.6, 2.35, 0.06, { color: hex(0xd94848) });
      for (const x of [-0.7, 0.7]) {
        base.box(x - 0.02, 0.5, -0.02, x + 0.02, 2.25, 0.02, { color: STEEL });
        base.box(x - 0.3, 0.45, -0.15, x + 0.3, 0.52, 0.15, { color: hex(0x2f6fb5) });
      }
      break;
    case 'hoop':
      base.box(-0.08, 0, -0.08, 0.08, 3.05, 0.08, { color: STEEL });
      base.box(-0.9, 2.9, 0.1, 0.9, 3.95, 0.16, { color: hex(0xffffff) });
      base.prism(0, 0.5, 3.0, 3.06, 0.25, 0.25, 8, hex(0xff7a3d), false);
      break;
    case 'goal':
      for (const z of [-3.6, 3.6]) base.box(-0.06, 0, z - 0.06, 0.06, 2.4, z + 0.06, { color: WHITE });
      base.box(-0.06, 2.34, -3.6, 0.06, 2.46, 3.6, { color: WHITE });
      base.box(-1.6, 0, -3.6, -1.5, 2.3, 3.6, { color: hex(0xd8d8d8) });
      break;
    case 'volley':
      for (const x of [-4.5, 4.5]) base.box(x - 0.06, 0, -0.06, x + 0.06, 2.5, 0.06, { color: STEEL });
      base.box(-4.5, 1.6, -0.02, 4.5, 2.45, 0.02, { color: hex(0xf0f0f0) });
      break;
    case 'surfRack':
      base.box(-1.2, 0, -0.3, 1.2, 0.1, 0.3, { color: WOOD });
      for (let i = 0; i < 5; i++) {
        const x = -1 + i * 0.5;
        base.rotatedBox(x, 1, 0, 0.45, 2, 0.08, 0.15, [hex(0xff3e6c), hex(0x2ee6c9), hex(0xffd24a), hex(0x5ab8ff), hex(0xffffff)][i]);
      }
      break;
    case 'stopSign':
      base.box(-0.04, 0, -0.04, 0.04, 2.2, 0.04, { color: STEEL });
      base.prism(0, 0.06, 2.05, 2.65, 0.4, 0.4, 8, hex(0xd94848));
      break;
    case 'phone':
      base.box(-0.45, 0, -0.45, 0.45, 2.2, 0.45, { color: hex(0x2f6fb5) });
      base.box(-0.38, 0.2, 0.44, 0.38, 2, 0.46, { color: hex(0x9cc8d8) });
      break;
    case 'vending':
      tint.box(-0.5, 0, -0.4, 0.5, 1.9, 0.4, { color: WHITE });
      lamp.box(-0.4, 0.8, 0.4, 0.4, 1.75, 0.42, { color: hex(0xf8f4e8) });
      break;
    case 'flagpole':
      base.box(-0.05, 0, -0.05, 0.05, 8, 0.05, { color: STEEL });
      base.box(0.05, 6.6, -0.02, 1.9, 7.8, 0.02, { color: hex(0xd94848) });
      base.box(0.05, 7.2, -0.025, 1.0, 7.8, 0.025, { color: hex(0x2f4a8a) });
      break;
    case 'acUnit':
      base.box(-0.5, 0, -0.4, 0.5, 0.9, 0.4, { color: hex(0xc8ccd0) });
      break;
    case 'grill':
      base.box(-0.4, 0.75, -0.3, 0.4, 1, 0.3, { color: hex(0x2a2a30) });
      for (const x of [-0.3, 0.3]) base.box(x - 0.03, 0, -0.03, x + 0.03, 0.75, 0.03, { color: METAL });
      break;
    case 'cart':
      base.box(-0.5, 0.3, -0.35, 0.5, 0.9, 0.35, { color: STEEL });
      break;
    case 'trough':
      base.box(-1.2, 0, -0.45, 1.2, 0.7, 0.45, { color: hex(0x8a8f96) });
      base.floor(-1.1, -0.35, 1.1, 0.35, 0.6, [0, 0, 1, 1], hex(0x3a8fb0));
      break;
    case 'scarecrow':
      base.box(-0.05, 0, -0.05, 0.05, 2, 0.05, { color: WOOD });
      base.box(-0.8, 1.45, -0.05, 0.8, 1.55, 0.05, { color: WOOD });
      base.box(-0.3, 1, -0.2, 0.3, 1.7, 0.2, { color: hex(0x5a7ab8) });
      base.box(-0.2, 1.7, -0.2, 0.2, 2.05, 0.2, { color: hex(0xe8d090) });
      base.prism(0, 0, 2.05, 2.35, 0.45, 0.1, 8, hex(0xc8a050));
      break;
    case 'tire':
      base.prism(0, 0, 0, 0.3, 0.42, 0.42, 10, hex(0x1f1f24));
      break;
    case 'statue':
      base.box(-1, 0, -1, 1, 1.4, 1, { color: CONC });
      base.box(-0.3, 1.4, -0.25, 0.3, 2.6, 0.25, { color: hex(0x6a8a7a) });
      base.box(-0.2, 2.6, -0.2, 0.2, 3, 0.2, { color: hex(0x6a8a7a) });
      base.rotatedBox(0.45, 2.7, 0, 0.12, 0.9, 0.12, 0.5, hex(0x6a8a7a));
      break;
  }
  if (!base.empty) out.base = base;
  if (!tint.empty) out.tint = tint;
  if (!lamp.empty) out.lamp = lamp;
  return out;
}

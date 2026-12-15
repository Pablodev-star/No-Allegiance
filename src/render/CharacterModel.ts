import * as THREE from 'three';
import { toon } from './Materials';
import { pixelTexture } from './Textures';
import {
  type Appearance,
  SKIN_TONES,
  HAIR_COLORS,
  EYE_COLORS,
  CLOTH_COLORS,
} from '@/data/appearance';

const shade = (hex: string, k: number): string => {
  const c = new THREE.Color(hex);
  c.offsetHSL(0, 0, k);
  return '#' + c.getHexString();
};

/**
 * Draws the 16x16 pixel face used on the 3D head and (scaled) in portraits.
 * (ox, oy) is the top-left corner; `s` the pixel scale.
 */
export function drawFace(ctx: CanvasRenderingContext2D, a: Appearance, ox: number, oy: number, s: number): void {
  const skin = SKIN_TONES[a.skin];
  const dark = shade(skin, -0.12);
  const darker = shade(skin, -0.25);
  const hair = HAIR_COLORS[a.hairColor];
  const eye = EYE_COLORS[a.eyeColor];
  const px = (x: number, y: number, c: string, w = 1, h = 1) => {
    ctx.fillStyle = c;
    ctx.fillRect(ox + x * s, oy + y * s, w * s, h * s);
  };
  px(0, 0, skin, 16, 16);
  px(0, 15, dark, 16, 1);
  px(0, 0, dark, 1, 16);
  px(15, 0, dark, 1, 16);

  // Brows (row 5).
  const browRows: Record<number, (x: number) => void> = {
    0: (x) => px(x, 5, hair, 3, 1),
    1: (x) => {
      px(x, 5, hair, 3, 1);
      px(x + 1, 4, hair, 1, 1);
    },
    2: (x) => px(x, 4, hair, 3, 2),
    3: (x) => {
      const inner = x < 8 ? x + 2 : x;
      px(x, 4, hair, 3, 1);
      px(inner, 5, hair, 1, 1);
    },
    4: (x) => px(x + 1, 5, hair, 2, 1),
  };
  browRows[a.brows]?.(3);
  browRows[a.brows]?.(10);

  // Eyes (rows 6-8).
  const eyeAt = (x: number) => {
    switch (a.eyes) {
      case 1:
        px(x, 7, '#ffffff', 3, 1);
        px(x + 1, 7, eye, 1, 1);
        break;
      case 2:
        px(x, 6, '#ffffff', 3, 2);
        px(x + 1, 6, eye, 1, 2);
        px(x + 1, 6, '#111', 1, 1);
        break;
      case 3:
        px(x, 7, '#ffffff', 3, 1);
        px(x + 1, 7, eye, 1, 1);
        px(x, 8, darker, 3, 1);
        break;
      case 4:
        px(x, 7, '#ffffff', 3, 1);
        px(x + (x < 8 ? 2 : 0), 7, eye, 1, 1);
        px(x, 6, darker, 3, 1);
        break;
      default:
        px(x, 6, '#ffffff', 3, 2);
        px(x + 1, 6, eye, 1, 2);
    }
  };
  eyeAt(3);
  eyeAt(10);

  // Nose.
  px(7, 9, dark, 2, 1);
  px(8, 8, dark, 1, 1);

  // Mouth (rows 11-12).
  const lip = shade(skin, -0.22);
  switch (a.mouth) {
    case 1:
      px(6, 11, lip, 3, 1);
      px(9, 10, lip, 1, 1);
      break;
    case 2:
      px(6, 11, lip, 4, 1);
      px(5, 12, lip, 1, 1);
      px(10, 12, lip, 1, 1);
      break;
    case 3:
      px(5, 11, lip, 6, 1);
      px(6, 12, '#ffffff', 4, 1);
      px(5, 10, lip, 1, 1);
      px(10, 10, lip, 1, 1);
      break;
    case 4:
      px(6, 11, '#b8566a', 4, 2);
      break;
    default:
      px(6, 11, lip, 4, 1);
  }

  // Facial hair.
  const fh = hair;
  switch (a.facialHair) {
    case 1:
      // Shadowed jaw with sparse darker flecks.
      for (let y = 10; y < 15; y++)
        for (let x = 2; x < 14; x++) {
          if (!(y > 12 || x < 5 || x > 10)) continue;
          px(x, y, shade(skin, -0.16));
          if ((x * 3 + y * 5) % 4 === 0) px(x, y, shade(fh, 0.12));
        }
      break;
    case 2:
      px(5, 10, fh, 6, 1);
      break;
    case 3:
      px(5, 10, fh, 6, 1);
      px(6, 12, fh, 4, 3);
      break;
    case 4:
      px(1, 9, fh, 2, 6);
      px(13, 9, fh, 2, 6);
      px(3, 12, fh, 10, 3);
      px(5, 10, fh, 6, 1);
      px(3, 11, fh, 2, 1);
      px(11, 11, fh, 2, 1);
      break;
  }

  // Marks.
  switch (a.marks) {
    case 1:
      for (const [x, y] of [[3, 9], [5, 10], [11, 9], [12, 10], [4, 10], [10, 10]]) px(x, y, shade(skin, -0.18));
      break;
    case 2:
      px(12, 9, '#c98a7a', 1, 3);
      px(11, 10, '#c98a7a', 1, 1);
      break;
    case 3:
      px(4, 4, '#c98a7a', 1, 5);
      break;
    case 4:
      px(12, 9, '#2b3a6a', 1, 2);
      break;
    case 5:
      px(11, 11, '#3a2416', 1, 1);
      break;
  }
}

function faceTexture(a: Appearance): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 16;
  drawFace(c.getContext('2d')!, a, 0, 0, 1);
  return pixelTexture(c, { repeat: false, mips: false });
}

/** 16x16 torso texture (front view) with the selected top style. */
function topTexture(a: Appearance, front: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 16;
  const ctx = c.getContext('2d')!;
  const col = CLOTH_COLORS[a.topColor];
  const dk = shade(col, -0.12);
  const lt = shade(col, 0.1);
  const skin = SKIN_TONES[a.skin];
  const px = (x: number, y: number, cc: string, w = 1, h = 1) => {
    ctx.fillStyle = cc;
    ctx.fillRect(x, y, w, h);
  };
  px(0, 0, col, 16, 16);
  px(0, 14, dk, 16, 2);
  switch (a.top) {
    case 0: // tee
      if (front) px(6, 0, skin, 4, 2);
      break;
    case 1: // tank
      px(0, 0, skin, 3, 4);
      px(13, 0, skin, 3, 4);
      if (front) px(5, 0, skin, 6, 3);
      break;
    case 2: // hoodie
      px(0, 0, dk, 16, 2);
      if (front) {
        px(4, 9, dk, 8, 4);
        px(6, 2, '#eeeeee', 1, 4);
        px(9, 2, '#eeeeee', 1, 4);
      }
      break;
    case 3: // bomber
      px(0, 13, '#2a2a2a', 16, 3);
      if (front) {
        px(7, 0, '#d0d0d0', 2, 13);
        px(2, 6, dk, 3, 1);
      }
      px(0, 0, '#2a2a2a', 16, 1);
      break;
    case 4: // hawaiian
      for (let y = 0; y < 16; y += 4)
        for (let x = (y / 4) % 2 ? 2 : 0; x < 16; x += 4) {
          px(x, y, '#fff3c4', 2, 1);
          px(x, y + 1, '#ff6f61', 1, 1);
          px(x + 1, y + 1, lt, 1, 1);
        }
      if (front) {
        px(7, 0, dk, 2, 16);
        px(6, 0, skin, 4, 2);
      }
      break;
    case 5: // suit
      if (front) {
        px(5, 0, '#f4f1ea', 6, 16);
        px(7, 1, '#9e1f2a', 2, 11);
        px(4, 0, dk, 2, 9);
        px(10, 0, dk, 2, 9);
        px(5, 9, col, 6, 7);
      }
      break;
    case 6: // leather
      px(0, 0, dk, 16, 2);
      if (front) {
        px(8, 0, '#c0c0c0', 1, 14);
        px(3, 1, lt, 2, 6);
        px(11, 1, lt, 2, 6);
      }
      px(0, 12, '#151515', 16, 1);
      break;
  }
  return pixelTexture(c, { repeat: false, mips: false });
}

interface Rig {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  torso: THREE.Mesh;
}

const BODY: Record<Appearance['body'], { w: number; d: number; arm: number; leg: number; belly: number }> = {
  slim: { w: 0.88, d: 0.9, arm: 0.88, leg: 0.9, belly: 0 },
  average: { w: 1, d: 1, arm: 1, leg: 1, belly: 0 },
  athletic: { w: 1.14, d: 1.05, arm: 1.18, leg: 1.08, belly: 0 },
  heavy: { w: 1.18, d: 1.25, arm: 1.12, leg: 1.12, belly: 0.1 },
};

/**
 * Chunky, readable humanoid built from boxes. Designed to read at ~30 px tall
 * in gameplay and to look like crafted voxel art up close in the creator.
 */
export class CharacterModel {
  readonly root = new THREE.Group();
  private rig!: Rig;
  private materials: THREE.Material[] = [];
  private textures: THREE.Texture[] = [];
  private phase = 0;
  private idleT = Math.random() * 10;
  appearance!: Appearance;
  /** Right hand: weapons are parented here (barrel along +z before the hand turn). */
  private hand = new THREE.Group();
  private held: THREE.Object3D | null = null;
  private act: { kind: CharAction; t: number; dur: number; dir: number } | null = null;
  /** Held pose layered over walking/idle. */
  pose: CharPose = 'none';
  /** Hip height (for sitting down). */
  private hipY = 0.9;
  /**
   * Calling someone, layered over everything else: taking the phone out,
   * thumbing in a number, then holding it to the ear.
   */
  phone: PhoneStage = 'none';
  private phoneMesh: THREE.Group | null = null;
  private phoneScreen: THREE.MeshBasicMaterial | null = null;
  /** 0..1, how far a rider tucks in (sport bikes, speed). */
  rideLean = 0;
  private fall = 0;
  private opacity = 1;

  constructor(a: Appearance) {
    this.set(a);
  }

  private mat(color: string, map?: THREE.Texture): THREE.MeshToonMaterial {
    const m = map ? toon({ color: 0xffffff, map }) : toon({ color });
    this.materials.push(m);
    return m;
  }

  private box(parent: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, material: THREE.Material | THREE.Material[]): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  dispose(): void {
    if (this.held) this.hand.remove(this.held);
    this.root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.materials.forEach((m) => m.dispose());
    this.textures.forEach((t) => t.dispose());
    this.phoneScreen?.dispose();
    this.materials = [];
    this.textures = [];
    this.root.clear();
  }

  set(a: Appearance): void {
    this.dispose();
    this.appearance = { ...a };
    const B = BODY[a.body];
    const skinHex = SKIN_TONES[a.skin];
    const skin = this.mat(skinHex);
    const hairM = this.mat(HAIR_COLORS[a.hairColor]);
    const topCol = CLOTH_COLORS[a.topColor];
    const topM = this.mat(topCol);
    const pantsM = this.mat(CLOTH_COLORS[a.bottomColor]);
    const shoeM = this.mat(CLOTH_COLORS[a.shoesColor]);
    const soleM = this.mat('#f2efe8');
    const ft = faceTexture(a);
    const tf = topTexture(a, true);
    const tb = topTexture(a, false);
    this.textures.push(ft, tf, tb);
    const faceM = this.mat(skinHex, ft);
    const topFront = this.mat(topCol, tf);
    const topBack = this.mat(topCol, tb);

    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);
    root.scale.setScalar(a.height);

    const hipY = 0.9 * B.leg;
    this.hipY = hipY;
    // Legs.
    const mkLeg = (side: number) => {
      const g = new THREE.Group();
      g.position.set(side * 0.13 * B.w, hipY, 0);
      const lw = 0.2 * B.w;
      const shorts = a.bottom === 2;
      const skirt = a.bottom === 4;
      if (shorts || skirt) {
        this.box(g, lw, 0.36, 0.22, 0, -0.18, 0, shorts ? pantsM : skin);
        this.box(g, lw * 0.92, hipY - 0.36 - 0.1, 0.2, 0, -0.36 - (hipY - 0.46) / 2, 0, skin);
      } else {
        this.box(g, lw, hipY - 0.1, 0.22, 0, -(hipY - 0.1) / 2, 0, pantsM);
        if (a.bottom === 1) this.box(g, lw + 0.04, 0.16, 0.14, side * 0.02, -0.42, 0.02, this.mat(shade(CLOTH_COLORS[a.bottomColor], -0.1)));
        if (a.bottom === 3) this.box(g, 0.02, hipY - 0.12, 0.23, side * (lw / 2), -(hipY - 0.1) / 2, 0, soleM);
      }
      // Shoe.
      const shoeH = a.shoes === 1 ? 0.24 : a.shoes === 3 ? 0.2 : 0.12;
      const shoeMat = a.shoes === 4 ? skin : shoeM;
      this.box(g, lw + 0.04, shoeH, 0.34, 0, -hipY + shoeH / 2 + 0.03, 0.05, shoeMat);
      this.box(g, lw + 0.05, 0.04, 0.35, 0, -hipY + 0.02, 0.05, a.shoes === 2 ? shoeM : a.shoes === 4 ? this.mat('#8a6a48') : soleM);
      body.add(g);
      return g;
    };
    const legL = mkLeg(1);
    const legR = mkLeg(-1);

    // Hips / skirt.
    this.box(body, 0.48 * B.w, 0.16, 0.26 * B.d, 0, hipY + 0.02, 0, a.bottom === 4 ? this.mat(CLOTH_COLORS[a.bottomColor]) : pantsM);
    if (a.bottom === 4) this.box(body, 0.54 * B.w, 0.3, 0.32 * B.d, 0, hipY - 0.12, 0, this.mat(CLOTH_COLORS[a.bottomColor]));

    // Torso: [px, nx, py, ny, pz(front), nz(back)].
    const torsoH = 0.6;
    const tw = 0.52 * B.w;
    const td = (0.28 + B.belly) * B.d;
    const torso = this.box(body, tw, torsoH, td, 0, hipY + 0.08 + torsoH / 2, B.belly * 0.3, [topM, topM, topM, topM, topFront, topBack]);
    const shoulderY = hipY + 0.08 + torsoH - 0.06;
    if (a.top === 2) this.box(body, tw * 0.7, 0.18, 0.12, 0, shoulderY + 0.02, -td / 2 - 0.04, topM); // hood
    if (a.top === 5 || a.top === 3 || a.top === 6) this.box(body, tw * 0.55, 0.08, td + 0.02, 0, shoulderY + 0.05, 0, this.mat(shade(topCol, -0.12))); // collar

    // Arms.
    const mkArm = (side: number) => {
      const g = new THREE.Group();
      g.position.set(side * (tw / 2 + 0.09 * B.arm), shoulderY, 0);
      const aw = 0.15 * B.arm;
      const sleeve = a.top === 1 ? skin : topM;
      const fore = a.top === 0 || a.top === 1 || a.top === 4 ? skin : topM;
      this.box(g, aw, 0.3, 0.17, 0, -0.15, 0, sleeve);
      this.box(g, aw * 0.95, 0.28, 0.16, 0, -0.44, 0, fore);
      this.box(g, aw * 0.9, 0.1, 0.15, 0, -0.62, 0.01, skin);
      if (a.watch && side === 1) this.box(g, aw + 0.02, 0.05, 0.18, 0, -0.55, 0, this.mat('#e0b040'));
      body.add(g);
      return g;
    };
    const armL = mkArm(1);
    const armR = mkArm(-1);
    this.hand = new THREE.Group();
    this.phoneMesh = null;
    this.hand.position.set(0, -0.64, 0.03);
    this.hand.rotation.x = Math.PI / 2;
    armR.add(this.hand);
    if (this.held) this.hand.add(this.held);

    // Neck + head.
    this.box(body, 0.16, 0.08, 0.16, 0, shoulderY + 0.1, 0, skin);
    if (a.chain) this.box(body, 0.22, 0.03, 0.02, 0, shoulderY + 0.02, td / 2 + 0.01, this.mat('#f2c14a'));
    const head = new THREE.Group();
    head.position.set(0, shoulderY + 0.14, 0);
    body.add(head);
    const H = 0.42;
    this.box(head, 0.4, H, 0.38, 0, H / 2, 0, [skin, skin, skin, skin, faceM, skin]);
    this.box(head, 0.06, 0.1, 0.06, 0.22, H * 0.48, 0, skin); // ears
    this.box(head, 0.06, 0.1, 0.06, -0.22, H * 0.48, 0, skin);
    if (a.facialHair === 4) this.box(head, 0.36, 0.1, 0.32, 0, 0.02, 0.04, hairM);

    // Hair.
    const top = H;
    switch (a.hair) {
      case 0:
        this.box(head, 0.42, 0.04, 0.4, 0, top + 0.01, 0, hairM);
        this.box(head, 0.42, 0.18, 0.06, 0, top - 0.08, -0.18, hairM);
        break;
      case 1:
        this.box(head, 0.44, 0.1, 0.42, 0, top + 0.03, -0.01, hairM);
        this.box(head, 0.44, 0.2, 0.08, 0, top - 0.1, -0.18, hairM);
        this.box(head, 0.44, 0.06, 0.08, 0, top - 0.02, 0.18, hairM);
        break;
      case 2:
        this.box(head, 0.44, 0.1, 0.46, 0, top + 0.04, -0.03, hairM);
        this.box(head, 0.44, 0.3, 0.08, 0, top - 0.12, -0.2, hairM);
        break;
      case 3:
        for (let i = 0; i < 9; i++) this.box(head, 0.16, 0.14, 0.16, ((i % 3) - 1) * 0.14, top + 0.05 + (i % 2) * 0.03, (Math.floor(i / 3) - 1) * 0.13, hairM);
        this.box(head, 0.44, 0.2, 0.08, 0, top - 0.1, -0.18, hairM);
        break;
      case 4:
        this.box(head, 0.1, 0.22, 0.44, 0, top + 0.1, -0.02, hairM);
        this.box(head, 0.42, 0.03, 0.4, 0, top, 0, this.mat(shade(skinHex, -0.08)));
        break;
      case 5:
        this.box(head, 0.44, 0.1, 0.42, 0, top + 0.03, -0.01, hairM);
        this.box(head, 0.46, 0.62, 0.1, 0, top - 0.3, -0.19, hairM);
        this.box(head, 0.06, 0.45, 0.3, 0.22, top - 0.2, -0.04, hairM);
        this.box(head, 0.06, 0.45, 0.3, -0.22, top - 0.2, -0.04, hairM);
        break;
      case 6:
        this.box(head, 0.44, 0.1, 0.42, 0, top + 0.03, -0.01, hairM);
        this.box(head, 0.44, 0.24, 0.08, 0, top - 0.1, -0.18, hairM);
        this.box(head, 0.12, 0.36, 0.12, 0, top - 0.2, -0.28, hairM);
        break;
      case 7:
        this.box(head, 0.62, 0.42, 0.58, 0, top + 0.04, -0.04, hairM);
        break;
      case 8:
        this.box(head, 0.44, 0.08, 0.42, 0, top + 0.02, -0.01, hairM);
        this.box(head, 0.2, 0.18, 0.2, 0, top + 0.14, -0.08, hairM);
        this.box(head, 0.44, 0.2, 0.08, 0, top - 0.1, -0.18, hairM);
        break;
      default:
        break;
    }

    // Hats.
    const hatM = this.mat(CLOTH_COLORS[(a.topColor + 7) % CLOTH_COLORS.length]);
    const hatTop = a.hair === 7 ? top + 0.2 : top;
    switch (a.hat) {
      case 1:
        this.box(head, 0.46, 0.14, 0.44, 0, hatTop + 0.05, -0.01, hatM);
        this.box(head, 0.36, 0.03, 0.2, 0, hatTop - 0.01, 0.3, hatM);
        break;
      case 2:
        this.box(head, 0.46, 0.22, 0.44, 0, hatTop + 0.06, -0.01, hatM);
        this.box(head, 0.47, 0.06, 0.45, 0, hatTop - 0.04, -0.01, this.mat(shade(CLOTH_COLORS[(a.topColor + 7) % CLOTH_COLORS.length], -0.1)));
        break;
      case 3:
        this.box(head, 0.44, 0.16, 0.42, 0, hatTop + 0.06, -0.01, hatM);
        this.box(head, 0.6, 0.03, 0.58, 0, hatTop - 0.02, -0.01, hatM);
        break;
      case 4:
        this.box(head, 0.4, 0.18, 0.38, 0, hatTop + 0.09, -0.01, this.mat('#2a2a30'));
        this.box(head, 0.41, 0.05, 0.39, 0, hatTop + 0.02, -0.01, this.mat('#9e1f2a'));
        this.box(head, 0.66, 0.03, 0.62, 0, hatTop - 0.01, -0.01, this.mat('#2a2a30'));
        break;
    }

    // Glasses.
    if (a.glasses > 0) {
      const gy = H * 0.58;
      if (a.glasses === 4) this.box(head, 0.44, 0.08, 0.04, 0, gy, 0.2, this.mat('#2ee6c9'));
      else {
        const lens = this.mat(a.glasses === 3 ? '#cfe8ff' : '#151520');
        const frame = this.mat(a.glasses === 1 ? '#e0b040' : '#151520');
        this.box(head, 0.42, 0.03, 0.03, 0, gy + 0.04, 0.2, frame);
        this.box(head, 0.14, a.glasses === 3 ? 0.08 : 0.07, 0.02, 0.09, gy, 0.2, lens);
        this.box(head, 0.14, a.glasses === 3 ? 0.08 : 0.07, 0.02, -0.09, gy, 0.2, lens);
      }
    }

    this.rig = { root, body, head, armL, armR, legL, legR, torso };
    this.root.add(root);
  }

  /** Animate. `speed` 0 = idle, ~1 = walk, ~2 = sprint. */
  update(dt: number, speed: number): void {
    const r = this.rig;
    this.idleT += dt;
    // Dead or knocked flat: fall on the back and lie still.
    const down = this.pose === 'dead';
    this.fall = down ? Math.min(1, this.fall + dt * 2.2) : Math.max(0, this.fall - dt * 3);
    if (this.fall > 0 || r.root.rotation.x !== 0) {
      const e = this.fall < 1 ? 1 - (1 - this.fall) ** 3 : 1;
      r.root.rotation.x = -Math.PI / 2 * e;
      r.root.position.y = 0.16 * e;
      if (down) {
        const k = 1 - Math.exp(-dt * 6);
        r.armL.rotation.x += (-2.6 - r.armL.rotation.x) * k;
        r.armR.rotation.x += (-0.4 - r.armR.rotation.x) * k;
        r.armL.rotation.z += (0.5 - r.armL.rotation.z) * k;
        r.armR.rotation.z += (-0.9 - r.armR.rotation.z) * k;
        r.legL.rotation.x += (-0.25 - r.legL.rotation.x) * k;
        r.legR.rotation.x += (0.1 - r.legR.rotation.x) * k;
        r.legL.rotation.z = 0.12;
        r.legR.rotation.z = -0.18;
        r.body.position.y = 0;
        r.body.rotation.set(0, 0, 0);
        r.head.rotation.y += (0.6 - r.head.rotation.y) * k;
        return;
      }
      if (this.fall === 0) {
        r.root.rotation.x = 0;
        r.root.position.y = 0;
        r.legL.rotation.z = r.legR.rotation.z = 0;
      }
    }
    if (speed > 0.05) {
      this.phase += dt * (5 + speed * 3.5);
      const swing = Math.min(1, speed) * 0.7 + Math.max(0, speed - 1) * 0.25;
      const s = Math.sin(this.phase);
      r.legL.rotation.x = s * swing;
      r.legR.rotation.x = -s * swing;
      r.armL.rotation.x = -s * swing * 0.9;
      r.armR.rotation.x = s * swing * 0.9;
      r.armL.rotation.z = 0.05;
      r.armR.rotation.z = -0.05;
      r.body.position.y = Math.abs(Math.cos(this.phase)) * 0.06 * Math.min(1.5, speed);
      r.body.rotation.x = Math.min(0.18, speed * 0.06);
      r.head.rotation.y = 0;
    } else {
      // Idle: breathe, sway, glance around now and then.
      const t = this.idleT;
      const k = 1 - Math.exp(-dt * 8);
      r.legL.rotation.x += (0 - r.legL.rotation.x) * k;
      r.legR.rotation.x += (0 - r.legR.rotation.x) * k;
      r.armL.rotation.x += (Math.sin(t * 1.3) * 0.04 - r.armL.rotation.x) * k;
      r.armR.rotation.x += (-Math.sin(t * 1.3) * 0.04 - r.armR.rotation.x) * k;
      r.armL.rotation.z = 0.06 + Math.sin(t * 1.6) * 0.02;
      r.armR.rotation.z = -0.06 - Math.sin(t * 1.6) * 0.02;
      r.body.position.y += (Math.sin(t * 1.6) * 0.012 - r.body.position.y) * k;
      r.body.rotation.x += (0 - r.body.rotation.x) * k;
      const glance = Math.sin(t * 0.35) > 0.85 ? Math.sin(t * 0.7) * 0.5 : 0;
      r.head.rotation.y += (glance - r.head.rotation.y) * k * 0.5;
    }
    r.torso.scale.y = 1 + Math.sin(this.idleT * 1.6) * 0.012;
    r.body.rotation.y = 0;
    r.body.rotation.z = 0;
    r.root.rotation.z = 0;
    r.head.rotation.x = 0;
    r.head.rotation.z = 0;
    if (r.root.rotation.x === 0) r.root.position.y = 0;
    if (this.pose !== 'ride' && this.pose !== 'sit') r.legL.rotation.z = r.legR.rotation.z = 0;
    this.applyPose();
    this.applyAction(dt);
    this.applyPhone();
  }

  private applyPhone(): void {
    const on = this.phone !== 'none';
    if (on && !this.phoneMesh) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.12, 0.016), this.mat('#1d1f26'));
      this.phoneScreen = new THREE.MeshBasicMaterial({ color: 0x8fd8ff });
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.052, 0.098), this.phoneScreen);
      screen.position.z = 0.009;
      g.add(body, screen);
      g.position.set(0, 0.02, 0.04);
      g.rotation.x = -Math.PI / 2;
      this.phoneMesh = g;
      this.hand.add(g);
    }
    if (this.phoneMesh) this.phoneMesh.visible = on;
    if (!on) return;
    const r = this.rig;
    if (this.phone === 'ear') {
      // Hand up at the side of the head, head tilted into it.
      r.armR.rotation.x = -2.55;
      r.armR.rotation.z = 0.62;
      r.head.rotation.z = 0.12;
      if (this.phoneScreen) this.phoneScreen.color.setHex(0x2a3a48);
    } else {
      // Phone held in front of the chest, eyes on the screen.
      r.armR.rotation.x = -1.05;
      r.armR.rotation.z = 0.38;
      r.head.rotation.x = 0.32;
      if (this.phoneScreen) this.phoneScreen.color.setHex(this.phone === 'dial' && Math.floor(this.idleT * 6) % 2 ? 0xbfeaff : 0x8fd8ff);
    }
  }

  /** Hip height above the feet (m), for seating the character. */
  get hipHeight(): number {
    return this.rig.legL.position.y * this.rig.root.scale.y;
  }

  /** Starts a one-shot move. `dir` picks a side for dives and throws (+1 left, −1 right). */
  play(kind: CharAction, dir = 1): void {
    this.act = { kind, t: 0, dur: ACTION_TIME[kind], dir };
  }

  get acting(): CharAction | null {
    return this.act?.kind ?? null;
  }

  /** Puts something in the right hand (or empties it). The object is not disposed here. */
  hold(obj: THREE.Object3D | null): void {
    if (this.held === obj) return;
    if (this.held) this.hand.remove(this.held);
    this.held = obj;
    if (obj) this.hand.add(obj);
  }

  /** Fades the whole character (dead bodies melt away). */
  setOpacity(o: number): void {
    if (o === this.opacity) return;
    this.opacity = o;
    for (const m of this.materials) {
      m.transparent = o < 1;
      m.opacity = o;
      m.depthWrite = o >= 1;
    }
  }

  private applyPose(): void {
    const r = this.rig;
    switch (this.pose) {
      case 'aim':
        r.armR.rotation.x = -1.5;
        r.armR.rotation.z = 0.08;
        break;
      case 'aim2':
        r.armR.rotation.x = -1.45;
        r.armR.rotation.z = 0.12;
        r.armL.rotation.x = -1.35;
        r.armL.rotation.z = -0.5;
        r.body.rotation.y = 0.12;
        break;
      case 'hands':
        r.armR.rotation.x = r.armL.rotation.x = -2.9;
        r.armR.rotation.z = -0.25;
        r.armL.rotation.z = 0.25;
        break;
      case 'cuffed':
        r.armR.rotation.x = r.armL.rotation.x = 0.45;
        r.armR.rotation.z = 0.3;
        r.armL.rotation.z = -0.3;
        r.body.rotation.x = 0.15;
        break;
      case 'ride':
        // Astride: thighs forward and apart, hands on the bars, leaning in.
        r.legL.rotation.x = r.legR.rotation.x = -1.25 - this.rideLean * 0.15;
        r.legL.rotation.z = 0.32;
        r.legR.rotation.z = -0.32;
        r.armL.rotation.x = r.armR.rotation.x = -1.15 - this.rideLean * 0.3;
        r.armL.rotation.z = -0.28;
        r.armR.rotation.z = 0.28;
        r.body.rotation.x = 0.18 + this.rideLean * 0.35;
        r.body.position.y = 0;
        r.head.rotation.y = 0;
        break;
      case 'sit':
        // On a seat about half a metre up: thighs forward, hands in the lap.
        r.legL.rotation.x = r.legR.rotation.x = -1.45;
        r.legL.rotation.z = 0.06;
        r.legR.rotation.z = -0.06;
        r.armL.rotation.x = r.armR.rotation.x = -0.5;
        r.armL.rotation.z = -0.12;
        r.armR.rotation.z = 0.12;
        r.body.rotation.x = -0.05;
        r.body.position.y = 0.5 - this.hipY;
        break;
      case 'brace':
        r.armR.rotation.x = r.armL.rotation.x = -1.1;
        r.armR.rotation.z = 0.5;
        r.armL.rotation.z = -0.5;
        break;
    }
  }

  private applyAction(dt: number): void {
    const a = this.act;
    if (!a) return;
    a.t += dt;
    const u = Math.min(1, a.t / a.dur);
    if (u >= 1) {
      this.act = null;
      return;
    }
    const r = this.rig;
    const bump = Math.sin(Math.PI * u);
    // Quick in, slower out.
    const snap = u < 0.35 ? u / 0.35 : 1 - (u - 0.35) / 0.65;
    switch (a.kind) {
      case 'slap':
        r.armR.rotation.x = -1.2 * bump;
        r.armR.rotation.z = (-1.3 + 2 * u) * bump;
        r.body.rotation.y = (-0.35 + 0.7 * u) * bump;
        break;
      case 'punch':
        r.armR.rotation.x = -1.6 * snap;
        r.armR.rotation.z = 0.15 * snap;
        r.armL.rotation.x = -0.9;
        r.body.rotation.y = -0.45 * snap;
        r.body.rotation.x = 0.12 * snap;
        break;
      case 'kick':
        r.legR.rotation.x = -1.55 * snap;
        r.legL.rotation.x = 0.15 * snap;
        r.body.rotation.x = -0.28 * snap;
        r.armL.rotation.z = 0.5 * snap;
        r.armR.rotation.z = -0.5 * snap;
        break;
      case 'swing':
        r.armR.rotation.x = -1.3 * bump;
        r.armL.rotation.x = -1.1 * bump;
        r.armR.rotation.z = (-1.4 + 2.2 * u) * bump;
        r.body.rotation.y = (-0.8 + 1.4 * u) * bump;
        break;
      case 'stab':
        r.armR.rotation.x = -1.4 * snap;
        r.body.rotation.x = 0.2 * snap;
        break;
      case 'shoot':
        r.armR.rotation.x += 0.3 * (1 - u);
        r.armL.rotation.x += this.pose === 'aim2' ? 0.2 * (1 - u) : 0;
        break;
      case 'throw':
        r.armR.rotation.x = u < 0.45 ? 2.6 * (u / 0.45) : 2.6 - 3.9 * ((u - 0.45) / 0.55);
        r.body.rotation.y = -0.3 * bump;
        break;
      case 'hit':
        r.body.rotation.x = -0.35 * bump;
        r.head.rotation.x = -0.35 * bump;
        r.armL.rotation.z = 0.4 * bump;
        r.armR.rotation.z = -0.4 * bump;
        break;
      case 'dive': {
        // Leap forward, land on the belly, push back up.
        const k = u < 0.3 ? u / 0.3 : u < 0.7 ? 1 : 1 - (u - 0.7) / 0.3;
        r.root.rotation.x = 1.35 * k;
        r.root.position.y = 0.35 * Math.sin(Math.PI * Math.min(1, u / 0.6));
        r.armL.rotation.x = r.armR.rotation.x = -2.4 * k;
        break;
      }
      case 'thrown': {
        const k = u < 0.25 ? u / 0.25 : u < 0.65 ? 1 : 1 - (u - 0.65) / 0.35;
        r.root.rotation.z = -a.dir * 1.45 * k;
        r.root.position.y = 0.2 * k;
        r.armL.rotation.z = 1.2 * k;
        r.armR.rotation.z = -1.2 * k;
        break;
      }
      case 'grab':
        r.armR.rotation.x = r.armL.rotation.x = -1.5 * bump;
        r.armR.rotation.z = 0.25 * bump;
        r.armL.rotation.z = -0.25 * bump;
        r.body.rotation.x = 0.2 * bump;
        break;
    }
  }
}

export type CharAction = 'slap' | 'punch' | 'kick' | 'swing' | 'stab' | 'shoot' | 'throw' | 'hit' | 'dive' | 'thrown' | 'grab';
/** Held poses: one-handed aim, two-handed aim, hands up, cuffed, guard. `dead` lies flat. */
/** Steps of a phone call: phone out, dialling, at the ear. */
export type PhoneStage = 'none' | 'out' | 'dial' | 'ear';

export type CharPose = 'none' | 'aim' | 'aim2' | 'hands' | 'cuffed' | 'brace' | 'dead' | 'ride' | 'sit';

const ACTION_TIME: Record<CharAction, number> = {
  slap: 0.38,
  punch: 0.32,
  kick: 0.5,
  swing: 0.48,
  stab: 0.3,
  shoot: 0.14,
  throw: 0.5,
  hit: 0.35,
  dive: 0.95,
  thrown: 1.1,
  grab: 0.6,
};

/** Head-and-shoulders pixel portrait (48x48) for dialogue boxes, saves and the phone. */
export function drawPortrait(a: Appearance, size = 48, bg = '#2c2752'): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  const S = size / 48;
  const px = (x: number, y: number, col: string, w = 1, h = 1) => {
    ctx.fillStyle = col;
    ctx.fillRect(Math.round(x * S), Math.round(y * S), Math.ceil(w * S), Math.ceil(h * S));
  };
  // Background with dithered gradient.
  px(0, 0, bg, 48, 48);
  const lit = shade(bg, 0.08);
  for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) if ((x + y) % 2 === 0 && y < 20 - (x % 7)) px(x, y, lit);
  const hair = HAIR_COLORS[a.hairColor];
  const skin = SKIN_TONES[a.skin];
  const top = CLOTH_COLORS[a.topColor];
  // Shoulders.
  px(6, 40, top, 36, 8);
  px(8, 38, top, 32, 2);
  px(6, 46, shade(top, -0.15), 36, 2);
  px(20, 36, skin, 8, 4);
  if (a.top === 5) {
    px(20, 38, '#f4f1ea', 8, 10);
    px(23, 39, '#9e1f2a', 2, 9);
  }
  if (a.chain) px(20, 40, '#f2c14a', 8, 1);
  // Hair behind head.
  if (a.hair === 5) px(10, 12, hair, 28, 28);
  if (a.hair === 7) px(6, 2, hair, 36, 26);
  if (a.hair === 6) {
    // Ponytail swung over the shoulder.
    px(36, 12, hair, 6, 22);
    px(37, 34, hair, 4, 5);
    px(38, 39, shade(hair, -0.2), 2, 2);
  }
  // Head: 16x16 face at scale 2 → 32 wide; crop to 28 by placing at x=8.
  const faceCanvas = document.createElement('canvas');
  faceCanvas.width = 16;
  faceCanvas.height = 16;
  drawFace(faceCanvas.getContext('2d')!, a, 0, 0, 1);
  ctx.drawImage(faceCanvas, Math.round(10 * S), Math.round(8 * S), Math.round(28 * S), Math.round(28 * S));
  px(8, 18, skin, 2, 6);
  px(38, 18, skin, 2, 6);
  // Hair on top.
  switch (a.hair) {
    case 0:
      px(10, 6, hair, 28, 3);
      break;
    case 1:
    case 6:
    case 8:
      px(9, 4, hair, 30, 6);
      px(9, 10, hair, 3, 6);
      px(36, 10, hair, 3, 6);
      if (a.hair === 8) px(19, 0, hair, 10, 5);
      if (a.hair === 6) {
        px(11, 10, hair, 10, 2); // side-swept fringe
        px(36, 12, shade(hair, 0.35), 4, 2); // hair tie
      }
      break;
    case 2:
      px(9, 4, hair, 30, 6);
      px(12, 3, shade(hair, 0.12), 20, 1);
      break;
    case 3:
      for (let i = 0; i < 8; i++) px(9 + i * 4, 1 + (i % 2) * 2, hair, 5, 8);
      break;
    case 4:
      px(21, 0, hair, 6, 9);
      break;
    case 5:
      px(9, 4, hair, 30, 6);
      px(9, 10, hair, 3, 26);
      px(36, 10, hair, 3, 26);
      break;
    case 7:
      break;
  }
  // Hat.
  const hatC = CLOTH_COLORS[(a.topColor + 7) % CLOTH_COLORS.length];
  if (a.hat === 1) {
    px(9, 2, hatC, 30, 7);
    px(24, 8, hatC, 18, 2);
  } else if (a.hat === 2) {
    px(9, 1, hatC, 30, 9);
    px(9, 8, shade(hatC, -0.1), 30, 3);
  } else if (a.hat === 3) {
    px(11, 1, hatC, 26, 7);
    px(5, 7, hatC, 38, 3);
  } else if (a.hat === 4) {
    px(12, 0, '#2a2a30', 24, 8);
    px(12, 6, '#9e1f2a', 24, 2);
    px(4, 8, '#2a2a30', 40, 2);
  }
  // Glasses.
  if (a.glasses > 0) {
    const y = 19;
    if (a.glasses === 4) px(9, y, '#2ee6c9', 30, 4);
    else {
      const lens = a.glasses === 3 ? '#cfe8ff' : '#151520';
      px(14, y, lens, 8, 4);
      px(26, y, lens, 8, 4);
      px(9, y, a.glasses === 1 ? '#e0b040' : '#151520', 30, 1);
    }
  }
  return c;
}

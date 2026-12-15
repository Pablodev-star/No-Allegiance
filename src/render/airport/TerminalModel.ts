import * as THREE from 'three';
import { toon } from '../Materials';
import { Boxes } from '../interior/IKit';
import { drawPixelText, textWidth } from '../pixelFont';
import { applyCutawayTree } from '../Cutaway';
import { INTL } from '@/world/airport/plan';

/** A solid in world space (walls, counters, jetway sides). */
export interface TBox {
  x: number;
  z: number;
  hw: number;
  hd: number;
  h: number;
}

/** A walking surface in world space (jetway ramps). */
export interface TDeck {
  x: number;
  z: number;
  hw: number;
  hd: number;
  y: number;
}

/** A pixel screen in the terminal: departure boards, gate monitors. */
export class Screen {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly tex: THREE.CanvasTexture;
  readonly mesh: THREE.Mesh;
  private last = '';

  constructor(
    readonly w: number,
    readonly h: number,
    readonly px: number,
    readonly py: number,
  ) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = px;
    this.canvas.height = py;
    this.ctx = this.canvas.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.magFilter = THREE.NearestFilter;
    this.tex.minFilter = THREE.NearestFilter;
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: this.tex, toneMapped: false }));
  }

  /**
   * Paints rows of text cells. Each row is a list of [text, x (px), colour];
   * nothing is redrawn when the content hasn't changed.
   */
  draw(title: string, rows: [string, number, string][][], accent = '#ffd24a'): void {
    const key = title + JSON.stringify(rows);
    if (key === this.last) return;
    this.last = key;
    const g = this.ctx;
    g.fillStyle = '#0d1620';
    g.fillRect(0, 0, this.px, this.py);
    g.fillStyle = '#1d3048';
    g.fillRect(0, 0, this.px, 9);
    drawPixelText(g, title, 3, 2, accent);
    rows.forEach((r, i) => {
      const y = 12 + i * 7;
      if (i % 2) {
        g.fillStyle = '#132232';
        g.fillRect(0, y - 1, this.px, 7);
      }
      for (const [t, x, c] of r) drawPixelText(g, t, x, y, c);
    });
    this.tex.needsUpdate = true;
  }

  /** One big message (gate monitors between flights). */
  message(top: string, big: string, color = '#ffffff'): void {
    const key = top + '|' + big + color;
    if (key === this.last) return;
    this.last = key;
    const g = this.ctx;
    g.fillStyle = '#0d1620';
    g.fillRect(0, 0, this.px, this.py);
    g.fillStyle = '#1d3048';
    g.fillRect(0, 0, this.px, 9);
    drawPixelText(g, top, 3, 2, '#ffd24a');
    const s = Math.max(1, Math.min(3, Math.floor((this.px - 6) / Math.max(1, textWidth(big)))));
    drawPixelText(g, big, (this.px - textWidth(big, s)) / 2, 12 + (this.py - 12 - 5 * s) / 2, color, s);
    this.tex.needsUpdate = true;
  }

  dispose(): void {
    this.tex.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/** One gate's moving parts. */
export interface GateParts {
  /** The glass door into the jetway (slides aside when open). */
  door: THREE.Mesh;
  doorBox: TBox;
  /** Jetway roof (hidden while you're in it). */
  roof: THREE.Object3D;
  /** Where the agent stands, and where you hand over the ticket. */
  agent: { x: number; z: number; face: number };
  desk: { x: number; z: number };
  /** The cab's end, by the aircraft door. */
  cab: { x: number; z: number; y: number };
  monitor: Screen;
  /** Inside the jetway (x/z box). */
  tube: { x0: number; x1: number; z0: number; z1: number }[];
}

export interface TerminalBuild {
  group: THREE.Group;
  /** Roof and upper walls: hidden while you're inside. */
  shell: THREE.Group;
  solids: TBox[];
  decks: TDeck[];
  boards: Screen[];
  gates: GateParts[];
  /** Check-in agents' posts (behind the counter) and the spot in front. */
  desks: { agent: { x: number; z: number; face: number }; front: { x: number; z: number } }[];
  /** Security: the walk-through arches, the barrier at each lane and the arrivals exit. */
  lanes: { x: number; z: number; barrier: THREE.Mesh; box: TBox; light: THREE.Mesh }[];
  exit: { x: number; z: number; door: THREE.Mesh; box: TBox };
  /** Places people sit or stand (landside, airside). */
  seatsLand: { x: number; z: number; face: number }[];
  seatsAir: { x: number; z: number; face: number }[];
  /** Guard posts. */
  guards: { x: number; z: number; face: number }[];
  dispose(): void;
}

const LOW = 3.0;
const T = 0.4;
const FLOOR = 0xd8d6cf;
const TERRAZZO = 0xc9c6be;
const CARPET = 0x3c5470;
const WALL = 0xeeeae2;
const PANEL = 0xd2d8de;
const STEEL = 0x9aa3ac;
const DARKS = 0x30363e;
const BRAND = 0x2f6fb5;
const GLASS = 0xa9d4e6;
const WOOD = 0x8a6a4a;
const SEAT = 0x2f4f7a;

/**
 * Solmera International's terminal, built in world space on the airport plan:
 * a tall landside hall (check-in, information, café), the security line with
 * two walk-through arches and an arrivals exit, the airside half of the hall
 * (duty free, lounge) and a long concourse with six gate lounges whose glass
 * doors open onto jetways that climb to the aircraft door.
 */
export function buildTerminal(): TerminalBuild {
  const A = INTL;
  const H = A.hall;
  const C = A.concourse;
  const HH = A.height;
  const CH = 7;
  const low = new Boxes();
  const top = new Boxes();
  const glassLow = new Boxes();
  const glassTop = new Boxes();
  const solids: TBox[] = [];
  const decks: TDeck[] = [];
  const group = new THREE.Group();
  const shell = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const solid = (x0: number, z0: number, x1: number, z1: number, h: number) => solids.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, hw: Math.abs(x1 - x0) / 2, hd: Math.abs(z1 - z0) / 2, h });
  /** Box between two corners, from y0 to y1, into one of the builders. */
  const bx = (b: Boxes, x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, c: number) => b.box((x0 + x1) / 2, y0, (z0 + z1) / 2, Math.abs(x1 - x0), y1 - y0, Math.abs(z1 - z0), c);

  /** A wall along x (at z) or z (at x) with door gaps; low part inside, the rest in the shell. */
  const wallX = (z: number, x0: number, x1: number, gaps: { c: number; w: number }[], h: number, glass: boolean) => {
    let a = x0;
    const cuts = [...gaps].sort((p, q) => p.c - q.c);
    const runs: [number, number][] = [];
    for (const g of cuts) {
      runs.push([a, g.c - g.w / 2]);
      a = g.c + g.w / 2;
    }
    runs.push([a, x1]);
    for (const [r0, r1] of runs) {
      if (r1 - r0 < 0.05) continue;
      solid(r0, z - T / 2, r1, z + T / 2, h);
      if (glass) {
        bx(low, r0, z - T / 2, r1, z + T / 2, 0, 0.5, PANEL);
        bx(glassLow, r0, z - 0.06, r1, z + 0.06, 0.5, LOW, GLASS);
        for (let x = r0; x <= r1 + 0.01; x += 2.5) bx(low, x - 0.07, z - 0.12, x + 0.07, z + 0.12, 0.5, LOW, DARKS);
      } else bx(low, r0, z - T / 2, r1, z + T / 2, 0, LOW, WALL);
      // Over the doors as well: the wall continues above them.
    }
    if (glass) {
      bx(glassTop, x0, z - 0.06, x1, z + 0.06, LOW, h - 0.6, GLASS);
      for (let x = x0; x <= x1 + 0.01; x += 2.5) bx(top, x - 0.08, z - 0.14, x + 0.08, z + 0.14, LOW, h, DARKS);
      for (let y = LOW + 2.2; y < h - 0.6; y += 2.2) bx(top, x0, z - 0.14, x1, z + 0.14, y - 0.06, y + 0.06, DARKS);
      bx(top, x0, z - T / 2, x1, z + T / 2, h - 0.6, h, WALL);
    } else bx(top, x0, z - T / 2, x1, z + T / 2, LOW, h, WALL);
    for (const g of gaps) bx(low, g.c - g.w / 2, z - T / 2, g.c + g.w / 2, z + T / 2, 2.6, LOW, glass ? DARKS : WALL);
  };
  const wallZ = (x: number, z0: number, z1: number, h: number, glass = false) => {
    solid(x - T / 2, z0, x + T / 2, z1, h);
    if (glass) {
      bx(low, x - T / 2, z0, x + T / 2, z1, 0, 0.5, PANEL);
      bx(glassLow, x - 0.06, z0, x + 0.06, z1, 0.5, LOW, GLASS);
      bx(glassTop, x - 0.06, z0, x + 0.06, z1, LOW, h - 0.6, GLASS);
      for (let z = z0; z <= z1 + 0.01; z += 2.5) {
        bx(low, x - 0.12, z - 0.07, x + 0.12, z + 0.07, 0.5, LOW, DARKS);
        bx(top, x - 0.14, z - 0.08, x + 0.14, z + 0.08, LOW, h, DARKS);
      }
      bx(top, x - T / 2, z0, x + T / 2, z1, h - 0.6, h, WALL);
    } else {
      bx(low, x - T / 2, z0, x + T / 2, z1, 0, LOW, WALL);
      bx(top, x - T / 2, z0, x + T / 2, z1, LOW, h, WALL);
    }
  };

  // ------------------------------------------------------------ floors
  bx(low, H.x0, H.z0, H.x1, H.z1, 0, 0.06, FLOOR);
  bx(low, C.x0, C.z0, C.x1, C.z1, 0, 0.06, FLOOR);
  // Terrazzo bands and a big compass rose in the hall.
  for (let x = H.x0 + 5; x < H.x1; x += 10) bx(low, x - 0.15, H.z0 + 0.5, x + 0.15, H.z1 - 0.5, 0.06, 0.065, TERRAZZO);
  low.cyl((H.x0 + H.x1) / 2, 0.06, -368, 4, 4, 0.008, TERRAZZO, 24);
  low.cyl((H.x0 + H.x1) / 2, 0.065, -368, 2.6, 2.6, 0.008, BRAND, 24);
  low.box((H.x0 + H.x1) / 2, 0.07, -368, 0.5, 0.006, 5, 0xffd24a);
  low.box((H.x0 + H.x1) / 2, 0.07, -368, 5, 0.006, 0.5, 0xffd24a);
  // Gate lounges are carpeted.
  for (const gx of A.gates) bx(low, gx - 14, C.z0 + 1, gx + 14, -424, 0.06, 0.07, CARPET);
  // Entrance mats.
  for (const dx of [-1412, -1388]) bx(low, dx - 3, H.z1 - 3, dx + 3, H.z1 - 0.3, 0.06, 0.08, DARKS);

  // ------------------------------------------------------------ outer walls
  const doors = [
    { c: -1412, w: 6 },
    { c: -1388, w: 6 },
  ];
  wallX(H.z1, H.x0, H.x1, doors, HH, true);
  wallZ(H.x0, H.z0, H.z1, HH, true);
  wallZ(H.x1, H.z0, H.z1, HH, true);
  wallX(C.z1, C.x0, H.x0, [], CH, false);
  wallX(C.z1, H.x1, C.x1, [], CH, false);
  wallZ(C.x0, C.z0, C.z1, CH, false);
  wallZ(C.x1, C.z0, C.z1, CH, false);
  wallX(C.z0, C.x0, C.x1, A.gates.map((gx) => ({ c: gx, w: 2.4 })), CH, true);
  // Sliding entrance doors (always open for people: they're automatic).
  for (const d of doors) {
    bx(glassLow, d.c - 3.2, H.z1 + 0.15, d.c - 1.6, H.z1 + 0.25, 0, 2.6, GLASS);
    bx(glassLow, d.c + 1.6, H.z1 + 0.15, d.c + 3.2, H.z1 + 0.25, 0, 2.6, GLASS);
  }
  // Entrance canopy and the name across the front.
  bx(top, H.x0 - 4, H.z1, H.x1 + 4, H.z1 + 7, 5.6, 6.0, 0xf2f0ea);
  for (const x of [H.x0 - 2, -1400, H.x1 + 2]) bx(top, x - 0.2, H.z1 + 6.2, x + 0.2, H.z1 + 6.6, 0, 5.6, STEEL);

  // ------------------------------------------------------------ roof
  bx(top, H.x0 - 0.6, H.z0 - 0.6, H.x1 + 0.6, H.z1 + 0.6, HH, HH + 0.5, 0xb8c0c8);
  for (let x = H.x0 + 10; x < H.x1 - 5; x += 20) bx(glassTop, x - 3, H.z0 + 6, x + 3, H.z1 - 6, HH + 0.5, HH + 0.9, GLASS);
  bx(top, C.x0 - 0.4, C.z0 - 0.4, C.x1 + 0.4, C.z1 + 0.4, CH, CH + 0.4, 0xb8c0c8);
  for (let x = C.x0 + 20; x < C.x1; x += 40) {
    bx(top, x - 2, C.z0 + 8, x + 2, C.z0 + 12, CH + 0.4, CH + 1.6, 0x8a929a);
    bx(top, x - 1.2, C.z0 + 9, x + 1.2, C.z0 + 11, CH + 1.6, CH + 1.8, DARKS);
  }
  // Ceiling lights hung from the roof (part of the shell).
  for (let x = H.x0 + 6; x < H.x1; x += 12) for (let z = H.z0 + 6; z < H.z1; z += 12) bx(top, x - 1.5, z - 0.2, x + 1.5, z + 0.2, HH - 1.4, HH - 1.2, 0xfff4d8);

  // ------------------------------------------------------------ check-in
  const desks: TerminalBuild['desks'] = [];
  const ckZ = -385;
  bx(low, -1447, ckZ - 4, -1417, ckZ - 3.6, 0, LOW, 0xf4f1ea);
  bx(low, -1447, ckZ - 3.55, -1417, ckZ - 3.5, 1.4, 2.8, BRAND);
  solid(-1447, ckZ - 4, -1417, ckZ - 3.5, LOW);
  for (let k = 0; k < 4; k++) {
    const x = -1442 + k * 7;
    bx(low, x - 2.4, ckZ - 0.6, x + 2.4, ckZ + 0.6, 0, 1.1, WOOD);
    bx(low, x - 2.5, ckZ - 0.7, x + 2.5, ckZ + 0.7, 1.1, 1.18, 0xf4f1ea);
    // Scale and belt beside the desk.
    bx(low, x + 2.5, ckZ - 0.5, x + 3.8, ckZ + 0.5, 0, 0.35, STEEL);
    bx(low, x + 2.6, ckZ - 0.4, x + 3.7, ckZ + 0.4, 0.35, 0.4, DARKS);
    // Monitor and number board.
    bx(low, x - 0.4, ckZ - 0.3, x + 0.4, ckZ - 0.25, 1.18, 1.65, DARKS);
    bx(low, x - 0.6, ckZ - 3.4, x + 0.6, ckZ - 3.3, 2.2, 2.7, 0xffd24a);
    desks.push({ agent: { x, z: ckZ - 1.8, face: 0 }, front: { x, z: ckZ + 1.5 } });
  }
  solid(-1445, ckZ - 0.7, -1413, ckZ + 0.7, 1.2);
  // Queue posts with belts.
  for (let x = -1445; x <= -1415; x += 3) {
    low.cyl(x, 0, ckZ + 4, 0.08, 0.08, 1, STEEL, 6);
    if (x < -1415) bx(low, x, ckZ + 3.97, x + 3, ckZ + 4.03, 0.85, 0.95, BRAND);
  }

  // ------------------------------------------------------------ landside extras
  // Information desk.
  low.cyl(-1400, 0, -374, 2.2, 2.2, 1.1, WOOD, 16);
  low.cyl(-1400, 1.1, -374, 2.35, 2.35, 0.08, 0xf4f1ea, 16);
  bx(low, -1401, -374.5, -1399, -374.2, 1.18, 1.6, DARKS);
  solid(-1402.2, -376.2, -1397.8, -371.8, 1.2);
  // Café on the east side.
  bx(low, -1376, -392, -1358, -390.6, 0, 1.1, 0x6b4a32);
  bx(low, -1376.2, -392.1, -1357.8, -390.5, 1.1, 1.18, 0xf4f1ea);
  bx(low, -1376, -394.6, -1358, -394, 0, 2.4, 0x6b4a32);
  for (let x = -1374; x < -1358; x += 2.2) low.cyl(x, 1.18, -391.2, 0.12, 0.1, 0.25, [0xd94848, 0xffd24a, 0x3f9b62][Math.round(x) % 3 & 3] ?? 0xd94848, 6);
  solid(-1376, -394.6, -1358, -390.5, 1.2);
  const tables: [number, number][] = [];
  for (let x = -1374; x <= -1360; x += 5) for (const z of [-385, -380]) tables.push([x, z]);
  for (const [x, z] of tables) {
    low.cyl(x, 0, z, 0.06, 0.06, 0.75, STEEL, 6);
    low.cyl(x, 0.75, z, 0.6, 0.6, 0.05, 0xf4f1ea, 10);
    for (const s of [-1, 1]) low.box(x + s * 0.95, 0, z, 0.45, 0.45, 0.45, 0xd94848);
    solid(x - 1.2, z - 0.7, x + 1.2, z + 0.7, 0.8);
  }
  const seatsLand: TerminalBuild['seatsLand'] = [];
  // Benches along the west wall and by the doors.
  const bench = (x0: number, z: number, len: number, face: number, out: { x: number; z: number; face: number }[]) => {
    // Seats along x, people facing +z (face 0) or -z (face π).
    bx(low, x0, z - 0.3, x0 + len, z + 0.3, 0, 0.42, STEEL);
    for (let x = x0 + 0.35; x < x0 + len; x += 0.7) {
      bx(low, x - 0.3, z - 0.28, x + 0.3, z + 0.28, 0.42, 0.5, SEAT);
      bx(low, x - 0.3, face === 0 ? z - 0.3 : z + 0.24, x + 0.3, face === 0 ? z - 0.24 : z + 0.3, 0.5, 0.95, SEAT);
    }
    solid(x0, z - 0.35, x0 + len, z + 0.35, 0.6);
    for (let x = x0 + 0.7; x < x0 + len - 0.3; x += 2.1) out.push({ x, z: z + (face === 0 ? 0.55 : -0.55), face });
  };
  for (const z of [-372, -366]) bench(-1446, z, 12, 0, seatsLand);
  for (const z of [-372, -366]) bench(-1372, z, 12, 0, seatsLand);
  // Potted palms.
  for (const [x, z] of [
    [-1447, -360],
    [-1353, -360],
    [-1421, -360],
    [-1379, -360],
  ])
    plant(low, x, z, solids);

  // ------------------------------------------------------------ boards
  const boards: Screen[] = [];
  const boardAt = (x: number, z: number, face: number, w = 7.2) => {
    const s = new Screen(w, 2.2, 192, 60);
    s.mesh.position.set(x, 1.85, z + Math.cos(face) * 0.13);
    s.mesh.rotation.y = face;
    group.add(s.mesh);
    bx(low, x - w / 2 - 0.15, z - 0.1, x + w / 2 + 0.15, z + 0.1, 0.65, 3.0, DARKS);
    for (const sx of [-1, 1]) bx(low, x + (sx * w) / 3 - 0.1, z - 0.1, x + (sx * w) / 3 + 0.1, z + 0.1, 0, 0.65, STEEL);
    solid(x - w / 2, z - 0.15, x + w / 2, z + 0.15, 0.6);
    boards.push(s);
    disposables.push(s);
  };
  boardAt(-1404, -389.5, 0); // departures, facing the hall
  boardAt(-1394.4, -389.5, 0, 6.6); // arrivals
  boardAt(-1300, -416.2, Math.PI, 7.2); // airside, on the concourse wall
  boardAt(-1500, -416.2, Math.PI, 7.2);

  // ------------------------------------------------------------ security
  const secZ = A.securityZ;
  const lanes: TerminalBuild['lanes'] = [];
  const laneXs = [-1414, -1402];
  const exitX = -1362;
  const gaps = [...laneXs.map((c) => ({ c, w: 1.6 })), { c: exitX, w: 2.4 }];
  // The security line: a low glass screen with steel posts, right across the hall.
  {
    let a = H.x0;
    for (const g of [...gaps].sort((p, q) => p.c - q.c)) {
      const r1 = g.c - g.w / 2;
      if (r1 > a) {
        solid(a, secZ - 0.15, r1, secZ + 0.15, LOW);
        bx(low, a, secZ - 0.12, r1, secZ + 0.12, 0, 0.3, STEEL);
        bx(glassLow, a, secZ - 0.05, r1, secZ + 0.05, 0.3, 2.6, GLASS);
        for (let x = a; x <= r1; x += 2) bx(low, x - 0.06, secZ - 0.08, x + 0.06, secZ + 0.08, 0, 2.7, STEEL);
      }
      a = g.c + g.w / 2;
    }
    solid(a, secZ - 0.15, H.x1, secZ + 0.15, LOW);
    bx(low, a, secZ - 0.12, H.x1, secZ + 0.12, 0, 0.3, STEEL);
    bx(glassLow, a, secZ - 0.05, H.x1, secZ + 0.05, 0.3, 2.6, GLASS);
    // A sign over the line.
    const sign = plaqueMesh('SECURITY  ·  BOARDING PASS REQUIRED', 10, 0.6, '#2f6fb5', '#ffffff');
    sign.position.set(-1408, 2.75, secZ + 0.2);
    group.add(sign);
    disposables.push(disposer(sign));
    const ex = plaqueMesh('ARRIVALS EXIT  ·  NO ENTRY', 4.8, 0.5, '#d94848', '#ffffff');
    ex.position.set(exitX, 2.75, secZ + 0.2);
    group.add(ex);
    disposables.push(disposer(ex));
  }
  const barrierMat = new THREE.MeshLambertMaterial({ color: 0xd94848 });
  const lightMat = () => new THREE.MeshBasicMaterial({ color: 0x3fdc6a, toneMapped: false });
  for (const x of laneXs) {
    // Walk-through arch.
    bx(low, x - 0.95, secZ - 0.5, x - 0.8, secZ + 0.5, 0, 2.3, 0xcfd6dc);
    bx(low, x + 0.8, secZ - 0.5, x + 0.95, secZ + 0.5, 0, 2.3, 0xcfd6dc);
    bx(low, x - 0.95, secZ - 0.5, x + 0.95, secZ + 0.5, 2.3, 2.55, 0xcfd6dc);
    const light = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.12), lightMat());
    light.position.set(x, 2.62, secZ + 0.45);
    group.add(light);
    // X-ray machine and belt on the west side of the arch, the tray table in front.
    bx(low, x - 3.2, secZ - 3, x - 1.3, secZ + 4, 0, 0.85, STEEL);
    bx(low, x - 3.0, secZ - 1.2, x - 1.5, secZ + 1.2, 0.85, 1.9, 0x5a6470);
    bx(low, x - 3.05, secZ - 1.25, x - 1.45, secZ + 1.25, 1.9, 1.95, DARKS);
    for (let z = secZ + 1.4; z < secZ + 4; z += 0.6) bx(low, x - 3.1, z, x - 1.4, z + 0.4, 0.85, 0.9, DARKS);
    solid(x - 3.3, secZ - 3, x - 1.2, secZ + 4, 1.4);
    // Lane barrier: lifts for a valid boarding pass.
    const bar = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.12, 0.12), barrierMat);
    bar.position.set(x - 0.2, 1.0, secZ + 3.6);
    group.add(bar);
    bx(low, x + 0.75, secZ + 3.5, x + 0.95, secZ + 3.7, 0, 1.15, DARKS);
    const box: TBox = { x: x - 0.2, z: secZ + 3.6, hw: 1.1, hd: 0.1, h: 1.1 };
    lanes.push({ x, z: secZ, barrier: bar, box, light });
    // Queue rail on the east side.
    bx(low, x + 0.95, secZ + 0.2, x + 1.1, secZ + 4.2, 0, 1.0, STEEL);
    solid(x + 0.9, secZ + 0.2, x + 1.15, secZ + 4.2, 1.0);
  }
  // The exit lane: a one-way glass door, opens from airside only.
  const exitDoor = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.5, 0.08), new THREE.MeshLambertMaterial({ color: GLASS, transparent: true, opacity: 0.55 }));
  exitDoor.position.set(exitX, 1.25, secZ);
  group.add(exitDoor);
  const exitBox: TBox = { x: exitX, z: secZ, hw: 1.2, hd: 0.12, h: LOW };
  for (const s of [-1, 1]) {
    bx(low, exitX + s * 1.35, secZ - 6, exitX + s * 1.5, secZ, 0, 1.1, STEEL);
    solid(exitX + s * 1.3, secZ - 6, exitX + s * 1.55, secZ, 1.1);
  }
  const guards = [
    { x: -1408, z: secZ - 2, face: 0 },
    { x: exitX + 2.4, z: secZ - 1.5, face: 0 },
    { x: -1420, z: secZ + 6, face: Math.PI / 2 },
  ];

  // ------------------------------------------------------------ airside: duty free and lounge
  bx(low, -1448, -413, -1424, -402, 0.06, 0.08, 0xe8e0cc);
  for (let x = -1446; x < -1426; x += 4) {
    bx(low, x, -411, x + 2.6, -410.2, 0, 1.9, 0xf4f1ea);
    for (let y = 0.4; y < 1.9; y += 0.45) for (let k = 0; k < 5; k++) low.box(x + 0.3 + k * 0.5, y, -410.6, 0.3, 0.32, 0.3, [0xd94848, 0x2f6fb5, 0xffd24a, 0x3f9b62, 0xb04ad9][(k + Math.round(y * 3)) % 5]);
    solid(x, -411, x + 2.6, -410.2, 1.9);
  }
  bx(low, -1436, -405, -1430, -404, 0, 1.0, WOOD);
  solid(-1436, -405, -1430, -404, 1.0);
  const dfSign = plaqueMesh('DUTY FREE', 4, 0.6, '#1f1f24', '#ffd24a');
  dfSign.position.set(-1436, 2.6, -401.9);
  group.add(dfSign);
  disposables.push(disposer(dfSign));
  const seatsAir: TerminalBuild['seatsAir'] = [];
  for (const z of [-410, -404]) bench(-1392, z, 14, Math.PI, seatsAir);

  // ------------------------------------------------------------ gates
  const gates: GateParts[] = [];
  const doorMat = new THREE.MeshLambertMaterial({ color: GLASS, transparent: true, opacity: 0.55 });
  const tubeMat = toon({ vertexColors: true });
  A.gates.forEach((gx, gi) => {
    // Lounge: two rows of seats facing the windows, the desk and a monitor.
    for (const z of [-432, -428]) {
      bench(gx - 12, z, 9, Math.PI, seatsAir);
      bench(gx + 3, z, 9, Math.PI, seatsAir);
    }
    const desk = { x: gx + 4.5, z: -441.6 };
    bx(low, desk.x - 1.3, desk.z - 0.45, desk.x + 1.3, desk.z + 0.45, 0, 1.1, BRAND);
    bx(low, desk.x - 1.4, desk.z - 0.5, desk.x + 1.4, desk.z + 0.5, 1.1, 1.16, 0xf4f1ea);
    bx(low, desk.x - 0.3, desk.z - 0.3, desk.x + 0.3, desk.z - 0.25, 1.16, 1.5, DARKS);
    solid(desk.x - 1.4, desk.z - 0.5, desk.x + 1.4, desk.z + 0.5, 1.2);
    // Rope from the desk to the door: you go through the gate, not round it.
    bx(low, gx + 1.25, -445.8, gx + 1.35, desk.z - 0.5, 0, 1.0, STEEL);
    solid(gx + 1.2, -445.8, gx + 1.4, desk.z - 0.5, 1.0);
    const mon = new Screen(2.2, 1.2, 96, 52);
    mon.mesh.position.set(gx - 3.6, 2.3, C.z0 + 0.6);
    group.add(mon.mesh);
    bx(low, gx - 4.8, C.z0 + 0.3, gx - 2.4, C.z0 + 0.5, 1.6, 3.0, DARKS);
    disposables.push(mon);
    const gn = plaqueMesh(`GATE A${gi + 1}`, 2.2, 0.5, '#ffd24a', '#1f1f24');
    gn.position.set(gx, 2.75, C.z0 + 0.25);
    group.add(gn);
    disposables.push(disposer(gn));
    // The glass gate door.
    const door = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.6, 0.08), doorMat);
    door.position.set(gx, 1.3, C.z0);
    group.add(door);
    const doorBox: TBox = { x: gx, z: C.z0, hw: 1.2, hd: 0.15, h: LOW };

    // ---------------------------------------------- the jetway
    // Straight out from the gate, rising to the door sill, then a short turn to the cab.
    const zR = -462.45;
    const sill = 2.9;
    const tb = new Boxes();
    const roofB = new Boxes();
    const n = 10;
    const z0 = C.z0;
    const len = z0 - (zR + 1.5);
    for (let k = 0; k < n; k++) {
      const za = z0 - (len * k) / n;
      const zb = z0 - (len * (k + 1)) / n;
      const y = (sill * (k + 0.5)) / n;
      decks.push({ x: gx, z: (za + zb) / 2, hw: 1.3, hd: Math.abs(za - zb) / 2 + 0.02, y });
      bx(tb, gx - 1.4, zb, gx + 1.4, za, y - 0.12, y, 0x6b7480);
      bx(tb, gx - 1.3, zb, gx + 1.3, za, y, y + 0.02, 0x4a5868);
    }
    // Rotunda and cab: flat at the sill.
    decks.push({ x: gx - 1.65, z: zR, hw: 3.15, hd: 1.5, y: sill });
    bx(tb, gx - 4.8, zR - 1.6, gx + 1.5, zR + 1.6, sill - 0.12, sill + 0.02, 0x4a5868);
    // Walls with a band of windows; roof separately.
    const wall = (x0: number, z0w: number, x1: number, z1w: number, ya: number, yb: number) => {
      bx(tb, x0, z0w, x1, z1w, ya, ya + 1.0, 0xd8dde2);
      bx(tb, x0, z0w, x1, z1w, ya + 1.0, ya + 1.9, 0x3a4a5a);
      bx(tb, x0, z0w, x1, z1w, ya + 1.9, yb, 0xd8dde2);
    };
    for (let k = 0; k < n; k++) {
      const za = z0 - (len * k) / n;
      const zb = z0 - (len * (k + 1)) / n;
      const y = (sill * (k + 0.5)) / n;
      wall(gx - 1.5, zb, gx - 1.3, za, y, y + 2.5);
      wall(gx + 1.3, zb, gx + 1.5, za, y, y + 2.5);
      bx(roofB, gx - 1.5, zb, gx + 1.5, za, y + 2.5, y + 2.7, 0xb8c0c8);
    }
    wall(gx + 1.3, zR - 1.6, gx + 1.5, zR + 1.6, sill, sill + 2.5);
    wall(gx - 4.8, zR - 1.6, gx + 1.5, zR - 1.4, sill, sill + 2.5);
    wall(gx - 4.8, zR + 1.4, gx - 1.3, zR + 1.6, sill, sill + 2.5);
    bx(roofB, gx - 4.8, zR - 1.6, gx + 1.5, zR + 1.6, sill + 2.5, sill + 2.7, 0xb8c0c8);
    // The cab's bellows against the fuselage, and its wheeled leg.
    bx(tb, gx - 5.4, zR - 1.4, gx - 4.8, zR + 1.4, sill - 0.1, sill + 2.4, 0x2a2a30);
    bx(tb, gx - 3.6, zR - 1.0, gx - 2.8, zR + 1.0, 0, sill - 0.12, STEEL);
    bx(tb, gx - 4.2, zR - 1.4, gx - 2.2, zR + 1.4, 0, 0.6, DARKS);
    bx(tb, gx - 0.4, -449, gx + 0.4, -448, 0, 0.6, STEEL);
    solid(gx - 1.55, zR + 1.4, gx - 1.3, z0, 6);
    solid(gx + 1.3, zR - 1.6, gx + 1.55, z0, 6);
    solid(gx - 4.9, zR - 1.65, gx + 1.5, zR - 1.4, 6);
    solid(gx - 4.9, zR + 1.4, gx - 1.3, zR + 1.65, 6);
    solid(gx - 5.3, zR - 1.4, gx - 4.8, zR + 1.4, 6);
    const tube = new THREE.Mesh(tb.build(), tubeMat);
    tube.castShadow = true;
    tube.receiveShadow = true;
    group.add(tube);
    const roof = new THREE.Mesh(roofB.build(), tubeMat);
    roof.castShadow = true;
    group.add(roof);
    disposables.push(tube.geometry, roof.geometry);
    gates.push({
      door,
      doorBox,
      roof,
      agent: { x: desk.x, z: desk.z - 1.2, face: Math.PI },
      desk: { x: desk.x, z: desk.z + 1.1 },
      cab: { x: gx - 4.4, z: zR, y: sill },
      monitor: mon,
      tube: [
        { x0: gx - 1.3, x1: gx + 1.3, z0: zR - 1.4, z1: z0 },
        { x0: gx - 4.8, x1: gx + 1.3, z0: zR - 1.4, z1: zR + 1.4 },
      ],
    });
  });
  // Concourse ends: restrooms and a play area for decoration.
  for (const x of [C.x0 + 4, C.x1 - 4]) {
    bx(low, x - 3, -420, x + 3, -419.6, 0, LOW, 0xd2dce4);
    solid(x - 3, -420, x + 3, -419.6, LOW);
  }

  // ------------------------------------------------------------ meshes
  const mat = toon({ vertexColors: true });
  const glassMat = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.42, depthWrite: false });
  const lowMesh = new THREE.Mesh(low.build(), mat);
  lowMesh.receiveShadow = true;
  lowMesh.castShadow = true;
  group.add(lowMesh);
  const gl = new THREE.Mesh(glassLow.build(), glassMat);
  gl.renderOrder = 2;
  group.add(gl);
  const topMesh = new THREE.Mesh(top.build(), mat.clone());
  topMesh.castShadow = true;
  topMesh.receiveShadow = true;
  shell.add(topMesh);
  const gt = new THREE.Mesh(glassTop.build(), glassMat.clone());
  gt.renderOrder = 2;
  shell.add(gt);
  // The name over the entrance.
  const name = plaqueMesh('SOLMERA INTERNATIONAL', 30, 2.4, '#2f6fb5', '#ffffff');
  name.position.set(-1400, 7.8, H.z1 + 0.35);
  shell.add(name);
  disposables.push(disposer(name));
  applyCutawayTree(shell);
  group.add(shell);
  disposables.push(lowMesh.geometry, gl.geometry, topMesh.geometry, gt.geometry, mat, glassMat, barrierMat, doorMat, tubeMat, topMesh.material as THREE.Material, gt.material as THREE.Material);
  for (const l of lanes) disposables.push(l.light.geometry, l.light.material as THREE.Material, l.barrier.geometry);
  disposables.push(exitDoor.geometry, exitDoor.material as THREE.Material);
  for (const g of gates) disposables.push(g.door.geometry);

  return {
    group,
    shell,
    solids,
    decks,
    boards,
    gates,
    desks,
    lanes,
    exit: { x: exitX, z: secZ, door: exitDoor, box: exitBox },
    seatsLand,
    seatsAir,
    guards,
    dispose() {
      for (const d of disposables) d.dispose();
      group.removeFromParent();
    },
  };
}

function plant(b: Boxes, x: number, z: number, solids: TBox[]): void {
  b.cyl(x, 0, z, 0.55, 0.45, 0.7, 0x8a6a4a, 8);
  b.cyl(x, 0.7, z, 0.08, 0.08, 1.4, 0x6b4a2e, 5);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    b.box(x + Math.cos(a) * 0.55, 1.9, z + Math.sin(a) * 0.55, 1.2, 0.12, 0.4, 0x3f8f4a, a);
  }
  b.sphere(x, 2.1, z, 0.4, 0x3f8f4a);
  solids.push({ x, z, hw: 0.55, hd: 0.55, h: 1.2 });
}

/** A flat sign with pixel text. */
function plaqueMesh(text: string, w: number, h: number, bg: string, fg: string): THREE.Mesh {
  const px = Math.max(textWidth(text) + 8, Math.round(w * 6));
  const py = Math.max(9, Math.round((px * h) / w));
  const c = document.createElement('canvas');
  c.width = px;
  c.height = py;
  const g = c.getContext('2d')!;
  g.fillStyle = bg;
  g.fillRect(0, 0, px, py);
  const s = Math.max(1, Math.floor(Math.min((px - 4) / Math.max(1, textWidth(text)), (py - 2) / 5)));
  drawPixelText(g, text, (px - textWidth(text, s)) / 2, (py - 5 * s) / 2, fg, s);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, toneMapped: false }));
}

const disposer = (m: THREE.Mesh) => ({
  dispose() {
    m.geometry.dispose();
    const mat = m.material as THREE.MeshBasicMaterial;
    mat.map?.dispose();
    mat.dispose();
  },
});

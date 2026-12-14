import * as THREE from 'three';
import { CharacterModel } from '@/render/CharacterModel';
import { toon } from '@/render/Materials';
import { MeshBuilder, hex } from '@/render/MeshBuilder';
import { FX_LAYER } from '@/render/PixelRenderer';
import { randomAppearance, type Appearance } from '@/data/appearance';
import { angleLerp } from '@/core/math';

/**
 * Stealth: walls you can't see through, guards who walk routes with a
 * flashlight, cameras that sweep, places to hide and a detection meter. Built
 * as a small self-contained level (a prison, a bank's back rooms) that sits
 * on its own floor somewhere quiet; the mission swaps the player into it.
 */

export interface Box {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Height: anything under 1.4 m blocks feet but not eyes. */
  h: number;
}

export interface Door extends Box {
  id: string;
  open: boolean;
  mesh: THREE.Mesh;
}

export interface RoutePoint {
  x: number;
  z: number;
  /** Seconds to stand here. */
  wait?: number;
  /** Look this way while standing (radians). */
  look?: number;
}

type GuardState = 'patrol' | 'wait' | 'search' | 'look' | 'back';

export class Guard {
  readonly model: CharacterModel;
  readonly cone: THREE.Mesh;
  readonly mark: THREE.Sprite;
  x: number;
  z: number;
  heading: number;
  meter = 0;
  state: GuardState = 'patrol';
  i = 0;
  t = 0;
  /** Where something was heard or glimpsed. */
  goal = { x: 0, z: 0 };
  /** Sweeps the view around while standing (static posts). */
  scan = 0;
  /** Has had its pocket picked. */
  picked = false;

  constructor(
    readonly route: RoutePoint[],
    readonly speed: number,
    readonly range: number,
    readonly fov: number,
    look: Appearance,
    coneMat: THREE.Material,
    markMat: THREE.SpriteMaterial,
  ) {
    this.model = new CharacterModel(look);
    this.x = route[0].x;
    this.z = route[0].z;
    this.heading = route[0].look ?? 0;
    const g = new THREE.CircleGeometry(range, 18, Math.PI / 2 - fov, fov * 2);
    g.rotateX(-Math.PI / 2);
    this.cone = new THREE.Mesh(g, coneMat);
    this.cone.renderOrder = 3;
    this.cone.layers.set(FX_LAYER);
    this.mark = new THREE.Sprite(markMat);
    this.mark.scale.set(0.9, 0.9, 1);
    this.mark.visible = false;
    this.mark.layers.set(FX_LAYER);
  }
}

export interface Cam {
  x: number;
  z: number;
  yaw: number;
  sweep: number;
  period: number;
  range: number;
  fov: number;
  t: number;
  meter: number;
  root: THREE.Group;
  cone: THREE.Mesh;
}

export interface Hide {
  x: number;
  z: number;
}

export interface StealthPlayer {
  x: number;
  z: number;
  /** Moving fast enough to be heard. */
  loud: number;
  hidden: boolean;
}

const GUARD_LOOK = (rand: () => number): Appearance => ({
  ...randomAppearance(rand),
  top: 5,
  topColor: 2,
  bottom: 5,
  bottomColor: 1,
  shoes: 1,
  shoesColor: 1,
  hat: 1,
  glasses: 0,
  chain: false,
});

function markTexture(text: string, color: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = '#07060d';
    g.beginPath();
    g.arc(16, 16, 14, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = color;
    g.font = 'bold 22px monospace';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 16, 17);
  }
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  return t;
}

/** A floor, walls, doors, guards and cameras, built at (ox, oz). */
export class StealthArea {
  readonly group = new THREE.Group();
  readonly boxes: Box[] = [];
  readonly doors = new Map<string, Door>();
  readonly guards: Guard[] = [];
  readonly cams: Cam[] = [];
  readonly hides: Hide[] = [];
  /** Highest detection of any watcher (0..1). */
  meter = 0;
  /** Cameras looped from the security office. */
  camsOff = 0;
  private mb = new MeshBuilder();
  private coneCalm = new THREE.MeshBasicMaterial({ color: 0xfff1b0, transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending });
  private coneAlert = new THREE.MeshBasicMaterial({ color: 0xff3e3e, transparent: true, opacity: 0.26, depthWrite: false, blending: THREE.AdditiveBlending });
  private camMat = new THREE.MeshBasicMaterial({ color: 0x8fe8ff, transparent: true, opacity: 0.14, depthWrite: false, blending: THREE.AdditiveBlending });
  private markQ = new THREE.SpriteMaterial({ map: markTexture('?', '#ffd24a'), depthTest: false });
  private markX = new THREE.SpriteMaterial({ map: markTexture('!', '#ff3e3e'), depthTest: false });
  private seed = 1;
  private built = false;

  constructor(
    readonly ox: number,
    readonly oz: number,
  ) {}

  private rand = (): number => {
    this.seed = (this.seed * 16807) % 2147483647;
    return (this.seed - 1) / 2147483646;
  };

  /** Local to world. */
  w(x: number, z: number): { x: number; z: number } {
    return { x: this.ox + x, z: this.oz + z };
  }

  // ------------------------------------------------------------ building

  /** A plain slab under everything. */
  floor(x0: number, z0: number, x1: number, z1: number, color: number, y = 0): void {
    this.mb.box(this.ox + x0, y - 0.4, this.oz + z0, this.ox + x1, y, this.oz + z1, { color: hex(color) });
  }

  /** A solid block (walls, counters, machines). Visual and collision. */
  block(x0: number, z0: number, x1: number, z1: number, h: number, color: number, top?: number): void {
    const a = this.w(Math.min(x0, x1), Math.min(z0, z1));
    const b = this.w(Math.max(x0, x1), Math.max(z0, z1));
    this.boxes.push({ x0: a.x, z0: a.z, x1: b.x, z1: b.z, h });
    this.mb.box(a.x, 0, a.z, b.x, h, b.z, { color: hex(color), topColor: hex(top ?? color) });
  }

  /** Just looks (no collision). */
  deco(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, color: number): void {
    this.mb.box(this.ox + x0, y0, this.oz + z0, this.ox + x1, y1, this.oz + z1, { color: hex(color) });
  }

  /** A wall line with an optional gap (a door) between g0 and g1 along it. */
  wall(x0: number, z0: number, x1: number, z1: number, color: number, gaps: [number, number][] = [], h = 2.8): void {
    const t = 0.15;
    const horiz = Math.abs(z1 - z0) < 0.01;
    const lo = horiz ? Math.min(x0, x1) : Math.min(z0, z1);
    const hi = horiz ? Math.max(x0, x1) : Math.max(z0, z1);
    const parts: [number, number][] = [];
    let at = lo;
    for (const [g0, g1] of [...gaps].sort((a, b) => a[0] - b[0])) {
      parts.push([at, g0]);
      // A lintel over each doorway.
      if (horiz) this.deco(g0, h - 0.4, z0 - t, g1, h, z0 + t, 0x4a4f5a);
      else this.deco(x0 - t, h - 0.4, g0, x0 + t, h, g1, 0x4a4f5a);
      at = g1;
    }
    parts.push([at, hi]);
    for (const [a, b] of parts) {
      if (b - a < 0.05) continue;
      if (horiz) this.block(a, z0 - t, b, z0 + t, h, color, 0x2a2733);
      else this.block(x0 - t, a, x0 + t, b, h, color, 0x2a2733);
    }
  }

  /** A door filling a gap: shut, it blocks like a wall. */
  door(id: string, x0: number, z0: number, x1: number, z1: number, color: number, open = false): Door {
    const a = this.w(Math.min(x0, x1), Math.min(z0, z1));
    const b = this.w(Math.max(x0, x1), Math.max(z0, z1));
    const geo = new THREE.BoxGeometry(Math.max(0.12, b.x - a.x), 2.4, Math.max(0.12, b.z - a.z));
    geo.translate(0, 1.2, 0);
    const mesh = new THREE.Mesh(geo, toon({ color }));
    mesh.castShadow = true;
    mesh.position.set((a.x + b.x) / 2, 0, (a.z + b.z) / 2);
    this.group.add(mesh);
    const d: Door = { id, x0: a.x, z0: a.z, x1: b.x, z1: b.z, h: 2.4, open, mesh };
    this.doors.set(id, d);
    this.setDoor(id, open);
    return d;
  }

  setDoor(id: string, open: boolean): void {
    const d = this.doors.get(id);
    if (!d) return;
    d.open = open;
    d.mesh.visible = !open;
  }

  hide(x: number, z: number): Hide {
    const p = this.w(x, z);
    const h = { x: p.x, z: p.z };
    this.hides.push(h);
    return h;
  }

  guard(route: RoutePoint[], opts: { speed?: number; range?: number; fov?: number } = {}): Guard {
    const r = route.map((p) => ({ ...p, ...this.w(p.x, p.z) }));
    const g = new Guard(r, opts.speed ?? 1.5, opts.range ?? 9, opts.fov ?? 0.55, GUARD_LOOK(this.rand), this.coneCalm, this.markQ);
    g.model.root.position.set(g.x, 0, g.z);
    this.group.add(g.model.root, g.cone, g.mark);
    this.guards.push(g);
    return g;
  }

  cam(x: number, z: number, yaw: number, sweep: number, period: number, range = 11): Cam {
    const p = this.w(x, z);
    const root = new THREE.Group();
    root.position.set(p.x, 2.5, p.z);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.25, 0.55), toon({ color: 0xd8d8e0 }));
    body.position.z = 0.2;
    const lens = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.06), new THREE.MeshBasicMaterial({ color: 0xff3e3e }));
    lens.position.set(0, 0, 0.5);
    root.add(body, lens);
    const fov = 0.42;
    const g = new THREE.CircleGeometry(range, 14, Math.PI / 2 - fov, fov * 2);
    g.rotateX(-Math.PI / 2);
    const cone = new THREE.Mesh(g, this.camMat);
    cone.position.set(p.x, 0.06, p.z);
    cone.renderOrder = 3;
    cone.layers.set(FX_LAYER);
    this.group.add(root, cone);
    const c: Cam = { x: p.x, z: p.z, yaw, sweep, period, range, fov, t: 0, meter: 0, root, cone };
    this.cams.push(c);
    return c;
  }

  /** Bakes the static geometry. */
  finish(): void {
    if (this.built) return;
    this.built = true;
    const mesh = new THREE.Mesh(this.mb.build(), toon({ vertexColors: true }));
    mesh.castShadow = mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  // ------------------------------------------------------------ queries

  private solids(): Box[] {
    const out = this.boxes.slice();
    for (const d of this.doors.values()) if (!d.open) out.push(d);
    return out;
  }

  /** Pushes a circle out of walls and shut doors. */
  resolve(nx: number, nz: number, r: number): { x: number; z: number } {
    let x = nx;
    let z = nz;
    const list = this.solids();
    for (let it = 0; it < 3; it++) {
      for (const b of list) {
        const cx = Math.max(b.x0, Math.min(x, b.x1));
        const cz = Math.max(b.z0, Math.min(z, b.z1));
        const dx = x - cx;
        const dz = z - cz;
        const d = Math.hypot(dx, dz);
        if (d >= r) continue;
        if (d > 1e-6) {
          x = cx + (dx / d) * r;
          z = cz + (dz / d) * r;
        } else {
          // Centre inside the box: out through the nearest face.
          const l = x - b.x0;
          const rr = b.x1 - x;
          const t = z - b.z0;
          const bt = b.z1 - z;
          const m = Math.min(l, rr, t, bt);
          if (m === l) x = b.x0 - r;
          else if (m === rr) x = b.x1 + r;
          else if (m === t) z = b.z0 - r;
          else z = b.z1 + r;
        }
      }
    }
    return { x, z };
  }

  /** A wall or shut door between two points (at eye height). */
  blocked(ax: number, az: number, bx: number, bz: number): boolean {
    const dx = bx - ax;
    const dz = bz - az;
    for (const b of this.solids()) {
      if (b.h < 1.4) continue;
      let t0 = 0;
      let t1 = 1;
      let hit = true;
      for (const [p, d, lo, hi] of [
        [ax, dx, b.x0, b.x1],
        [az, dz, b.z0, b.z1],
      ] as const) {
        if (Math.abs(d) < 1e-9) {
          if (p < lo || p > hi) {
            hit = false;
            break;
          }
          continue;
        }
        let ta = (lo - p) / d;
        let tb = (hi - p) / d;
        if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta);
        t1 = Math.min(t1, tb);
        if (t0 > t1) {
          hit = false;
          break;
        }
      }
      if (hit && t1 > 0.02 && t0 < 0.98) return true;
    }
    return false;
  }

  /** Can this watcher see (x, z)? */
  private sees(wx: number, wz: number, yaw: number, range: number, fov: number, x: number, z: number): number {
    const dx = x - wx;
    const dz = z - wz;
    const d = Math.hypot(dx, dz);
    if (d > range) return 0;
    let a = Math.atan2(dx, dz) - yaw;
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    // Right up close, they notice you even a little outside the beam.
    if (Math.abs(a) > fov && !(d < 1.6 && Math.abs(a) < 1.6)) return 0;
    if (this.blocked(wx, wz, x, z)) return 0;
    return 1 - (d / range) * 0.75;
  }

  /** Behind this guard and close: you can lift something off their belt. */
  canPick(g: Guard, x: number, z: number): boolean {
    if (g.picked || g.state === 'search' || g.state === 'look') return false;
    const dx = x - g.x;
    const dz = z - g.z;
    if (Math.hypot(dx, dz) > 1.7) return false;
    let a = Math.atan2(dx, dz) - g.heading;
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return Math.abs(a) > 1.9;
  }

  // ------------------------------------------------------------ update

  /** Returns true when the player is caught. */
  update(dt: number, p: StealthPlayer, night: number): boolean {
    let worst = 0;
    for (const g of this.guards) {
      this.moveGuard(g, dt);
      const see = p.hidden ? 0 : this.sees(g.x, g.z, g.heading, g.range, g.fov, p.x, p.z);
      if (see > 0) {
        g.meter = Math.min(1, g.meter + dt * (0.55 + see * 1.6));
        if (g.meter > 0.3) {
          g.state = 'search';
          g.goal.x = p.x;
          g.goal.z = p.z;
        }
      } else {
        g.meter = Math.max(0, g.meter - dt * 0.25);
        // Footsteps: running near a guard makes them turn round.
        const d = Math.hypot(p.x - g.x, p.z - g.z);
        if (!p.hidden && p.loud > 0 && d < 2.6 + p.loud * 4.5 && g.state !== 'search') {
          g.state = 'search';
          g.goal.x = p.x;
          g.goal.z = p.z;
          g.meter = Math.max(g.meter, 0.15);
        }
      }
      worst = Math.max(worst, g.meter);
      g.cone.material = g.meter > 0.3 || g.state === 'search' ? this.coneAlert : this.coneCalm;
      g.cone.position.set(g.x, 0.05, g.z);
      g.cone.rotation.y = g.heading;
      g.cone.visible = true;
      (this.coneCalm as THREE.MeshBasicMaterial).opacity = 0.1 + night * 0.12;
      g.mark.visible = g.meter > 0.08 || g.state === 'search' || g.state === 'look';
      g.mark.material = g.meter > 0.6 ? this.markX : this.markQ;
      g.mark.position.set(g.x, 2.75, g.z);
      g.model.root.position.set(g.x, 0, g.z);
      g.model.root.rotation.y = g.heading;
      const moving = g.state === 'patrol' || g.state === 'search' || g.state === 'back';
      g.model.update(dt, moving ? (g.state === 'search' ? 2.4 : g.speed) / 4.6 : 0);
    }
    this.camsOff = Math.max(0, this.camsOff - dt);
    for (const c of this.cams) {
      c.t += dt;
      const yaw = c.yaw + Math.sin((c.t / c.period) * Math.PI * 2) * c.sweep;
      c.root.rotation.y = yaw;
      c.cone.rotation.y = yaw;
      c.cone.visible = this.camsOff <= 0;
      const see = this.camsOff > 0 || p.hidden ? 0 : this.sees(c.x, c.z, yaw, c.range, c.fov, p.x, p.z);
      c.meter = see > 0 ? Math.min(1, c.meter + dt * (0.7 + see)) : Math.max(0, c.meter - dt * 0.4);
      worst = Math.max(worst, c.meter);
    }
    this.meter = worst;
    return worst >= 1;
  }

  private moveGuard(g: Guard, dt: number): void {
    const walk = (tx: number, tz: number, sp: number): boolean => {
      const dx = tx - g.x;
      const dz = tz - g.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.15) return true;
      g.heading = angleLerp(g.heading, Math.atan2(dx, dz), Math.min(1, dt * 6));
      const st = Math.min(d, sp * dt);
      const r = this.resolve(g.x + (dx / d) * st, g.z + (dz / d) * st, 0.3);
      // Stuck on a corner: give up on the spot.
      if (Math.hypot(r.x - g.x, r.z - g.z) < st * 0.2) {
        g.t += dt;
        if (g.t > 1.5) return true;
      }
      g.x = r.x;
      g.z = r.z;
      return false;
    };
    switch (g.state) {
      case 'patrol': {
        const pt = g.route[g.i];
        if (g.route.length === 1 || walk(pt.x, pt.z, g.speed)) {
          g.state = 'wait';
          g.t = pt.wait ?? 1.5;
        }
        break;
      }
      case 'wait': {
        const pt = g.route[g.i];
        g.t -= dt;
        if (pt.look !== undefined) {
          g.scan += dt;
          // Static posts look slowly around their arc.
          const sw = g.route.length === 1 ? Math.sin(g.scan * 0.5) * 1.1 : 0;
          g.heading = angleLerp(g.heading, pt.look + sw, Math.min(1, dt * 3));
        }
        if (g.t <= 0 && g.route.length > 1) {
          g.i = (g.i + 1) % g.route.length;
          g.state = 'patrol';
          g.t = 0;
        } else if (g.route.length === 1) g.t = 1;
        break;
      }
      case 'search':
        if (walk(g.goal.x, g.goal.z, 2.4)) {
          g.state = 'look';
          g.t = 3.5;
        }
        break;
      case 'look':
        g.t -= dt;
        g.heading += Math.sin(g.t * 2.2) * dt * 1.6;
        if (g.t <= 0) {
          g.state = 'back';
          g.t = 0;
        }
        break;
      case 'back': {
        const pt = g.route[g.i];
        if (walk(pt.x, pt.z, g.speed)) {
          g.state = 'wait';
          g.t = pt.wait ?? 1.5;
        }
        break;
      }
    }
  }

  /** Everyone back on their route, nobody suspicious. */
  reset(): void {
    for (const g of this.guards) {
      g.x = g.route[0].x;
      g.z = g.route[0].z;
      g.i = 0;
      g.state = 'patrol';
      g.meter = 0;
      g.t = 0;
      g.heading = g.route[0].look ?? 0;
    }
    for (const c of this.cams) c.meter = 0;
    this.meter = 0;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const g of this.guards) g.model.dispose();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
    for (const m of [this.coneCalm, this.coneAlert, this.camMat]) m.dispose();
    for (const s of [this.markQ, this.markX]) {
      s.map?.dispose();
      s.dispose();
    }
  }
}

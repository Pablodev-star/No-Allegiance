import * as THREE from 'three';
import type { App } from '@/App';
import type { Structure } from '@/world/map/types';
import type { Collider } from '@/world/CityData';
import type { OBB } from '@/world/map/geom';
import { buildHome, type HomeLayout } from '@/render/interior/HomeModel';
import { ROOM_CUT_Y } from '@/render/interior/IKit';
import { clearRoomCut, setRoomCut } from '@/render/Cutaway';
import { homeDoor, homeTier, isHome, type DoorSpot } from './homes';

export interface Home {
  si: number;
  s: Structure;
  tier: number;
  door: DoorSpot;
  /** Standing spot just outside the front door (world). */
  step: { x: number; z: number };
}

interface Runtime {
  box: Collider | null;
  parts: Collider[];
  door: Collider;
  decks: (OBB & { y: number; off?: boolean })[];
}

/** Colliders outlive a game session (the CityQuery is shared): keep one set per house. */
const RUNTIME = new WeakMap<Structure, Runtime>();

interface Live {
  home: Home;
  layout: HomeLayout;
  rt: Runtime;
  doorOpen: boolean;
}

export const toWorld = (s: Structure, lx: number, lz: number): { x: number; z: number } => {
  const c = Math.cos(s.rot);
  const n = Math.sin(s.rot);
  return { x: s.x + lx * c + lz * n, z: s.z - lx * n + lz * c };
};

export const toLocal = (s: Structure, x: number, z: number): { x: number; z: number } => {
  const c = Math.cos(s.rot);
  const n = Math.sin(s.rot);
  const dx = x - s.x;
  const dz = z - s.z;
  return { x: dx * c - dz * n, z: dx * n + dz * c };
};

/**
 * Houses, bungalows, cottages, farmhouses, mansions and trailers. Their
 * insides are only built when someone goes in (a break-in): the solid box is
 * swapped for walls with a doorway, rooms and furniture, and the shell is cut
 * away while the player is inside.
 */
export class HomeInteriors {
  readonly list: Home[] = [];
  private live = new Map<Home, Live>();
  /** The home the player is standing in. */
  current: Home | null = null;
  private fwd = new THREE.Vector3();
  private time = 0;

  constructor(
    private app: App,
    private host: { pos: THREE.Vector3; inCar(): boolean },
  ) {
    app.city.structures.forEach((s, si) => {
      if (!isHome(s)) return;
      const door = homeDoor(s);
      const step = door.face === 'right' ? toWorld(s, s.w / 2 + 1.5, door.u) : toWorld(s, door.u, s.d / 2 + 1.0);
      this.list.push({ si, s, tier: homeTier(s), door, step });
    });
  }

  /** The home whose front door is closest to (x, z), within `r`. */
  doorNear(x: number, z: number, r: number): Home | null {
    let best: Home | null = null;
    let bd = r;
    for (const h of this.list) {
      if (Math.abs(h.step.x - x) > r || Math.abs(h.step.z - z) > r) continue;
      const d = Math.hypot(h.step.x - x, h.step.z - z);
      if (d < bd) {
        bd = d;
        best = h;
      }
    }
    return best;
  }

  layoutOf(h: Home): HomeLayout | null {
    return this.live.get(h)?.layout ?? null;
  }

  isLive(h: Home): boolean {
    return this.live.has(h);
  }

  /** Builds the inside of a home (door shut). */
  open(h: Home): HomeLayout {
    const had = this.live.get(h);
    if (had) return had.layout;
    const layout = buildHome(h.s);
    layout.group.position.set(h.s.x, 0, h.s.z);
    layout.group.rotation.y = h.s.rot;
    this.app.scene.add(layout.group);
    const rt = this.colliders(h, layout);
    if (rt.box) rt.box.off = true;
    for (const c of rt.parts) c.off = false;
    for (const d of rt.decks) d.off = false;
    rt.door.off = false;
    this.live.set(h, { home: h, layout, rt, doorOpen: false });
    return layout;
  }

  setDoor(h: Home, open: boolean): void {
    const l = this.live.get(h);
    if (!l) return;
    l.doorOpen = open;
    l.rt.door.off = open;
    l.layout.setDoorOpen(open);
  }

  doorOpen(h: Home): boolean {
    return this.live.get(h)?.doorOpen ?? false;
  }

  /** Puts the house back to a closed box. */
  close(h: Home): void {
    const l = this.live.get(h);
    if (!l) return;
    if (l.rt.box) l.rt.box.off = false;
    for (const c of l.rt.parts) c.off = true;
    for (const d of l.rt.decks) d.off = true;
    l.rt.door.off = true;
    this.app.scene.remove(l.layout.group);
    l.layout.dispose();
    this.live.delete(h);
    if (this.current === h) {
      this.current = null;
      clearRoomCut();
    }
  }

  /** Inside the home's walls (local test with an optional margin). */
  inside(h: Home, x: number, z: number, pad = 0.1): boolean {
    const l = toLocal(h.s, x, z);
    return Math.abs(l.x) < h.s.w / 2 - pad && Math.abs(l.z) < h.s.d / 2 - pad;
  }

  update(dt: number, night: number, lit: (h: Home) => boolean): void {
    this.time += dt;
    const p = this.host.pos;
    let cur: Home | null = null;
    if (!this.host.inCar()) for (const l of this.live.values()) if (this.inside(l.home, p.x, p.z)) cur = l.home;
    if (cur !== this.current) {
      this.current = cur;
      if (cur) {
        const s = cur.s;
        // Wider than the walls: the roof's eaves overhang them.
        setRoomCut(s.x, s.z, s.rot, s.w / 2, s.d / 2, ROOM_CUT_Y + cur.door.floor, s.h - 0.45, 0.75, s.kind === 'mansion' ? 3.6 : s.kind === 'bungalow' || s.kind === 'farmhouse' || (s.kind === 'house' && s.variant === 1) ? 2.4 : 0.4);
      } else clearRoomCut();
    }
    for (const l of this.live.values()) {
      l.layout.setLights(lit(l.home), night);
      // The dark doorway reads from outside only.
      l.layout.setDoorOpen(l.doorOpen && l.home !== this.current);
      l.layout.update(this.time);
      if (l.home !== this.current) {
        l.layout.raise(0, 0);
        continue;
      }
      this.app.rig.camera.getWorldDirection(this.fwd);
      const c = Math.cos(l.home.s.rot);
      const n = Math.sin(l.home.s.rot);
      const hh = Math.hypot(this.fwd.x, this.fwd.z) || 1;
      l.layout.raise((this.fwd.x * c - this.fwd.z * n) / hh, (this.fwd.x * n + this.fwd.z * c) / hh);
    }
  }

  private colliders(h: Home, layout: HomeLayout): Runtime {
    const known = RUNTIME.get(h.s);
    if (known) return known;
    const q = this.app.cityQuery;
    const s = h.s;
    let box: Collider | null = null;
    const tmp = new Set<Collider>();
    for (const c of q.allNear(s.x - 1, s.z - 1, s.x + 1, s.z + 1, tmp)) if (c.structure === s && c.x === s.x && c.z === s.z && c.hw === s.w / 2) box = c;
    const parts: Collider[] = [];
    const hgt = s.h;
    const add = (lx: number, lz: number, w: number, d: number, hh: number, wall: boolean, rot = 0): Collider => {
      const p = toWorld(s, lx, lz);
      const c: Collider = { x: p.x, z: p.z, hw: w / 2, hd: d / 2, rot: s.rot + rot, h: hh, structure: wall ? s : undefined, off: true };
      q.addCollider(c);
      return c;
    };
    const hw = s.w / 2;
    const hd = s.d / 2;
    const t = 0.3;
    const gap = 1.05;
    const door = h.door;
    // Back and the two walls without the door are solid; the door wall has a gap.
    if (door.face === 'front') {
      parts.push(add(0, -hd + t / 2, s.w, t, hgt, true), add(-hw + t / 2, 0, t, s.d, hgt, true), add(hw - t / 2, 0, t, s.d, hgt, true));
      const lw = door.u - gap / 2 + hw;
      const rw = hw - (door.u + gap / 2);
      if (lw > 0.05) parts.push(add(-hw + lw / 2, hd - t / 2, lw, t, hgt, true));
      if (rw > 0.05) parts.push(add(door.u + gap / 2 + rw / 2, hd - t / 2, rw, t, hgt, true));
    } else {
      parts.push(add(0, -hd + t / 2, s.w, t, hgt, true), add(0, hd - t / 2, s.w, t, hgt, true), add(-hw + t / 2, 0, t, s.d, hgt, true));
      const lw = door.u - gap / 2 + hd;
      const rw = hd - (door.u + gap / 2);
      if (lw > 0.05) parts.push(add(hw - t / 2, -hd + lw / 2, t, lw, hgt, true));
      if (rw > 0.05) parts.push(add(hw - t / 2, door.u + gap / 2 + rw / 2, t, rw, hgt, true));
    }
    const dc = door.face === 'front' ? add(door.u, hd - t / 2, gap, t, hgt, true) : add(hw - t / 2, door.u, t, gap, hgt, true);
    for (const b of layout.solids) parts.push(add(b.x, b.z, b.hw * 2, b.hd * 2, b.h + door.floor, !!b.wall, b.rot ?? 0));
    // Raised floors (trailers): the inside and the steps up.
    const decks: (OBB & { y: number; off?: boolean })[] = [];
    if (door.floor > 0) {
      const mk = (lx: number, lz: number, w: number, d: number, y: number) => {
        const p = toWorld(s, lx, lz);
        const o = { x: p.x, z: p.z, hw: w / 2, hd: d / 2, rot: s.rot, y, off: true };
        q.addDeck(o);
        decks.push(o);
      };
      mk(0, 0, s.w - 0.1, s.d - 0.1, door.floor);
      if (door.face === 'right') mk(hw + 0.65, door.u, 1.3, 1.4, door.floor * 0.55);
    }
    const rt: Runtime = { box, parts, door: dc, decks };
    RUNTIME.set(s, rt);
    return rt;
  }

  reset(): void {
    for (const h of [...this.live.keys()]) this.close(h);
    this.current = null;
  }

  dispose(): void {
    this.reset();
  }
}

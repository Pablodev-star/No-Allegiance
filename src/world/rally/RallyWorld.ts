import * as THREE from 'three';
import type { CityQuery, Collider } from '@/world/CityData';
import { toon } from '@/render/Materials';
import { MeshBuilder, hex, type RGB } from '@/render/MeshBuilder';
import { CAUSEWAY, ISLAND, PADDOCK, TRACK_W, along, nearest, track, type Track } from './track';

/** Deterministic noise for scenery placement. */
const rnd = (n: number): number => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

export interface RallyPoints {
  /** Where the race desk stands (on foot). */
  desk: { x: number; z: number };
  /** Drive onto this pad and stop to open the race menu. */
  pad: { x: number; z: number; r: number };
  /** Where you come back to after a race (paddock, facing the causeway). */
  park: { x: number; z: number; yaw: number };
  /** The shore end of the causeway, for the map pin. */
  shore: { x: number; z: number };
}

/**
 * Builds the rally island: grass and cliffs, the gravel stage, kerbs, tyre
 * walls on the fast corners, the start gantry, grandstand, pit garages and
 * a causeway back to Palmcrest. Registers the land and the solid parts with
 * the city query so cars drive on it like anywhere else.
 */
export class RallyWorld {
  readonly group = new THREE.Group();
  readonly points: RallyPoints;
  private colliders: Collider[] = [];
  private geos: THREE.BufferGeometry[] = [];
  private mats: THREE.Material[] = [];
  private flags: THREE.Mesh[] = [];
  private t = 0;

  constructor(private q: CityQuery) {
    const tr = track();
    q.addLand({ x0: ISLAND.x0, x1: ISLAND.x1, z0: ISLAND.z0, z1: ISLAND.z1 });
    q.addLand({ x0: CAUSEWAY.x0 - 30, x1: CAUSEWAY.x1 + 1, z0: CAUSEWAY.z - CAUSEWAY.w / 2, z1: CAUSEWAY.z + CAUSEWAY.w / 2 });
    const solid = new MeshBuilder();
    const flat = new MeshBuilder();
    this.ground(flat);
    this.stage(flat, solid, tr);
    this.causeway(flat, solid);
    this.perimeter(solid);
    this.gantry(solid, tr);
    this.paddock(flat, solid, tr);
    this.scenery(solid, tr);
    const mat = toon({ vertexColors: true });
    this.mats.push(mat);
    const add = (mb: MeshBuilder, shadows: boolean): void => {
      const g = mb.build();
      this.geos.push(g);
      const m = new THREE.Mesh(g, mat);
      m.receiveShadow = true;
      m.castShadow = shadows;
      this.group.add(m);
    };
    add(flat, false);
    add(solid, true);
    this.makeFlags(tr);
    for (const c of this.colliders) q.addCollider(c);
    const deskP = { x: PADDOCK.x - 30, z: PADDOCK.z + 4 };
    this.points = {
      desk: deskP,
      pad: { x: PADDOCK.x + 22, z: PADDOCK.z - 4, r: 5 },
      park: { x: PADDOCK.x - 45, z: PADDOCK.z - 2, yaw: -Math.PI / 2 },
      shore: { x: CAUSEWAY.x0, z: CAUSEWAY.z },
    };
  }

  // ------------------------------------------------------------------ parts

  private wall(x: number, z: number, hw: number, hd: number, rot: number, h: number, vehicleOnly = false): void {
    this.colliders.push({ x, z, hw, hd, rot, h, vehicleOnly });
  }

  /** A wall along a segment (collider + mesh). */
  private segWall(mb: MeshBuilder, ax: number, az: number, bx: number, bz: number, h: number, t: number, color: RGB): void {
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.1) return;
    const rot = Math.atan2(-(bz - az), bx - ax);
    this.wall((ax + bx) / 2, (az + bz) / 2, len / 2, t / 2, rot, h);
    mb.rotatedBox((ax + bx) / 2, h / 2, (az + bz) / 2, len, h, t, rot, color);
  }

  private ground(mb: MeshBuilder): void {
    const { x0, x1, z0, z1 } = ISLAND;
    // Cliffs down to the sea, then a chequer of grass tones on top.
    mb.box(x0, -2.2, z0, x1, -0.02, z1, { color: hex(0xb79a6a), top: false });
    mb.box(x0 - 3, -2.4, z0 - 3, x1 + 3, -0.9, z1 + 3, { color: hex(0xe8d4a0), topColor: hex(0xe8d4a0) });
    const T = 20;
    const a = hex(0x7fbf4a);
    const b = hex(0x6fae40);
    for (let x = x0; x < x1; x += T)
      for (let z = z0; z < z1; z += T) {
        const k = rnd(x * 0.37 + z * 1.91);
        mb.floor(x, z, Math.min(x1, x + T), Math.min(z1, z + T), 0, [0, 0, 1, 1], mix(a, b, k));
      }
  }

  private stage(flat: MeshBuilder, solid: MeshBuilder, tr: Track): void {
    const pts = tr.pts;
    const m = pts.length;
    const half = TRACK_W / 2;
    const dirtA = hex(0xb98a56);
    const dirtB = hex(0xa47548);
    const verge = hex(0x8f6a40);
    const up = { x: 0, y: 1, z: 0 };
    for (let i = 0; i < m; i++) {
      const p = pts[i];
      const q = pts[(i + 1) % m];
      const rx = -p.tz;
      const rz = p.tx;
      const qx = -q.tz;
      const qz = q.tx;
      const band = (o0: number, o1: number, y: number, c: RGB): void => {
        flat.quad(
          { x: p.x + rx * o1, y, z: p.z + rz * o1 },
          { x: q.x + qx * o1, y, z: q.z + qz * o1 },
          { x: q.x + qx * o0, y, z: q.z + qz * o0 },
          { x: p.x + rx * o0, y, z: p.z + rz * o0 },
          up,
          [0, 0, 0, 0, 0, 0, 0, 0],
          c,
        );
      };
      // Wide loose verge, then the stage itself with darker wheel ruts.
      band(-half - 2.2, half + 2.2, 0.03, verge);
      const base = mix(dirtA, dirtB, rnd(i * 0.13) * 0.6 + (Math.floor(i / 6) % 2) * 0.25);
      band(-half, half, 0.05, base);
      const rut = mix(base, hex(0x6e4c30), 0.35);
      band(-2.6, -1.4, 0.06, rut);
      band(1.4, 2.6, 0.06, rut);
      // Kerbs on the inside of tight corners.
      const k = p.k;
      if (Math.abs(k) > 1 / 45) {
        const side = k > 0 ? -1 : 1;
        const c: RGB = Math.floor(i / 2) % 2 ? hex(0xd94848) : hex(0xf4f1ea);
        const o = side * (half + 0.5);
        band(Math.min(o - 0.6, o + 0.6), Math.max(o - 0.6, o + 0.6), 0.1, c);
      }
      // Tyre walls on the outside of the quick corners.
      if (Math.abs(k) > 1 / 70 && i % 2 === 0) {
        const side = k > 0 ? 1 : -1;
        const o = side * (half + 6);
        const x = p.x + rx * o;
        const z = p.z + rz * o;
        this.tyres(solid, x, z, Math.atan2(p.tx, p.tz), i);
      }
    }
    // Sector boards beside the stage.
    tr.sectors.forEach((si, n) => {
      if (n === 0) return;
      const b = along(tr, si, 0, -(half + 3));
      solid.rotatedBox(b.x, 1.2, b.z, 0.15, 2.4, 0.15, b.yaw, hex(0x2f3540));
      solid.rotatedBox(b.x, 2.6, b.z, 1.6, 0.9, 0.1, b.yaw, hex(0xffd24a));
    });
  }

  private tyres(mb: MeshBuilder, x: number, z: number, yaw: number, i: number): void {
    const white = Math.floor(i / 4) % 3 === 0;
    for (let k = 0; k < 2; k++) {
      mb.prism(x, z, k * 0.42, k * 0.42 + 0.4, 0.55, 0.55, 8, white ? hex(0xf4f1ea) : hex(0x23232a));
    }
    void yaw;
    this.wall(x, z, 0.6, 0.6, 0, 0.85, true);
  }

  private causeway(flat: MeshBuilder, solid: MeshBuilder): void {
    const { x0, x1, z, w } = CAUSEWAY;
    const half = w / 2;
    solid.box(x0, -2.2, z - half - 1.2, x1, -0.05, z + half + 1.2, { color: hex(0x9c9a92), topColor: hex(0x8a8a86) });
    flat.floor(x0, z - half, x1, z + half, 0.04, [0, 0, 1, 1], hex(0x55565c));
    for (let x = x0 + 2; x < x1 - 2; x += 8) flat.floor(x, z - 0.15, x + 4, z + 0.15, 0.06, [0, 0, 1, 1], hex(0xf4f1ea));
    // Railings.
    for (const s of [-1, 1]) {
      const zz = z + s * (half + 0.6);
      this.segWall(solid, x0 + 4, zz, x1 - 1, zz, 1.0, 0.35, hex(0xd6d0c4));
      for (let x = x0 + 4; x < x1; x += 12) solid.box(x - 0.2, 1, zz - 0.25, x + 0.2, 4.2, zz + 0.25, { color: hex(0x2f3540) });
      for (let x = x0 + 4; x < x1; x += 12) solid.box(x - 0.5, 4.0, zz - 0.3, x + 0.5, 4.3, zz + 0.3, { color: hex(0xfff2b0) });
    }
    // Access track from Harbor Road down to the causeway.
    const ax = 520;
    const az = -312;
    const n = 14;
    for (let k = 0; k < n; k++) {
      const t0 = k / n;
      const t1 = (k + 1) / n;
      const p0 = { x: ax + (x0 - ax) * t0, z: az + (z - az) * t0 };
      const p1 = { x: ax + (x0 - ax) * t1, z: az + (z - az) * t1 };
      const dx = p1.x - p0.x;
      const dz = p1.z - p0.z;
      const l = Math.hypot(dx, dz) || 1;
      const rx = (-dz / l) * 5;
      const rz = (dx / l) * 5;
      flat.quad({ x: p0.x - rx, y: 0.035, z: p0.z - rz }, { x: p0.x + rx, y: 0.035, z: p0.z + rz }, { x: p1.x + rx, y: 0.035, z: p1.z + rz }, { x: p1.x - rx, y: 0.035, z: p1.z - rz }, { x: 0, y: 1, z: 0 }, [0, 0, 0, 0, 0, 0, 0, 0], hex(0xb98a56));
    }
    // Welcome sign at the shore end.
    solid.box(x0 - 6, 0, z - half - 4, x0 - 5.6, 5, z - half - 3.6, { color: hex(0x2f3540) });
    solid.box(x0 - 6, 0, z + half + 3.6, x0 - 5.6, 5, z + half + 4, { color: hex(0x2f3540) });
    solid.box(x0 - 6.1, 4.2, z - half - 4, x0 - 5.5, 6.2, z + half + 4, { color: hex(0xff8a3c) });
    solid.box(x0 - 6.2, 4.6, z - 3, x0 - 6.1, 5.8, z + 3, { color: hex(0xf4f1ea) });
  }

  private perimeter(mb: MeshBuilder): void {
    const { x0, x1, z0, z1 } = ISLAND;
    const c = hex(0xe9e4d8);
    const i = 2;
    const gate0 = CAUSEWAY.z - CAUSEWAY.w / 2 - 1.5;
    const gate1 = CAUSEWAY.z + CAUSEWAY.w / 2 + 1.5;
    this.segWall(mb, x0 + i, z0 + i, x1 - i, z0 + i, 1.1, 0.6, c);
    this.segWall(mb, x0 + i, z1 - i, x1 - i, z1 - i, 1.1, 0.6, c);
    this.segWall(mb, x1 - i, z0 + i, x1 - i, z1 - i, 1.1, 0.6, c);
    this.segWall(mb, x0 + i, z0 + i, x0 + i, gate0, 1.1, 0.6, c);
    this.segWall(mb, x0 + i, gate1, x0 + i, z1 - i, 1.1, 0.6, c);
  }

  private gantry(mb: MeshBuilder, tr: Track): void {
    const p = tr.pts[0];
    const yaw = Math.atan2(p.tx, p.tz);
    const half = TRACK_W / 2 + 1.6;
    const rx = -p.tz;
    const rz = p.tx;
    for (const s of [-1, 1]) {
      const x = p.x + rx * half * s;
      const z = p.z + rz * half * s;
      mb.rotatedBox(x, 3.4, z, 0.9, 6.8, 0.9, yaw, hex(0x2f3540));
      this.wall(x, z, 0.5, 0.5, 0, 6.8);
    }
    mb.rotatedBox(p.x, 6.6, p.z, 0.7, 1.4, half * 2 + 1, yaw + Math.PI / 2, hex(0x1d1b24));
    // Chequered banner.
    const cells = 16;
    for (let k = 0; k < cells; k++) {
      const o = -half + (k + 0.5) * ((half * 2) / cells);
      for (let r = 0; r < 2; r++) {
        const on = (k + r) % 2 === 0;
        mb.rotatedBox(p.x + rx * o, 6.25 + r * 0.7, p.z + rz * o, (half * 2) / cells, 0.7, 0.75, yaw, on ? hex(0xf4f1ea) : hex(0x15141a));
      }
    }
    // Start line on the gravel.
    for (let k = 0; k < 10; k++) {
      const o = -TRACK_W / 2 + (k + 0.5) * (TRACK_W / 10);
      mb.rotatedBox(p.x + rx * o, 0.07, p.z + rz * o, TRACK_W / 10, 0.04, 1.2, yaw, k % 2 ? hex(0x15141a) : hex(0xf4f1ea));
    }
  }

  private paddock(flat: MeshBuilder, solid: MeshBuilder, tr: Track): void {
    const { x, z, w, d } = PADDOCK;
    flat.floor(x - w / 2, z - d / 2, x + w / 2, z + d / 2, 0.03, [0, 0, 1, 1], hex(0xc7b28a));
    // Link from the gate to the paddock and from the paddock onto the stage.
    flat.floor(ISLAND.x0, CAUSEWAY.z - 6, x - w / 2 + 1, CAUSEWAY.z + 6, 0.035, [0, 0, 1, 1], hex(0xc7b28a));
    // Pit garages along the back (north) edge.
    const pz = z + d / 2 - 6;
    const px0 = x - 20;
    const px1 = x + w / 2 - 4;
    solid.box(px0, 0, pz, px1, 4.6, pz + 8, { color: hex(0xf0ede4), topColor: hex(0x8a8f96) });
    this.wall((px0 + px1) / 2, pz + 4, (px1 - px0) / 2, 4, 0, 4.6);
    const doors = [hex(0xd94848), hex(0x3f5a73), hex(0xffd24a), hex(0x2ee6c9), hex(0xff8a3c), hex(0x8ff07a), hex(0xb18cff)];
    let k = 0;
    for (let dx = px0 + 2; dx + 6 < px1; dx += 8, k++) {
      solid.box(dx, 0, pz - 0.08, dx + 6, 3.2, pz, { color: doors[k % doors.length] });
      solid.box(dx, 3.5, pz - 0.1, dx + 6, 4.1, pz, { color: hex(0x2f3540) });
    }
    solid.box(px0 - 0.2, 4.6, pz - 1.6, px1 + 0.2, 4.9, pz + 8, { color: hex(0x5a5c62) });
    // Race control tower.
    const tx = x - 30;
    const tz = z + d / 2 - 8;
    solid.box(tx - 4, 0, tz - 4, tx + 4, 7.5, tz + 4, { color: hex(0x3f5a73), topColor: hex(0x2f3540) });
    solid.box(tx - 4.4, 5.2, tz - 4.4, tx + 4.4, 6.8, tz + 4.4, { color: hex(0x9ad8ff) });
    solid.box(tx - 4.6, 7.5, tz - 4.6, tx + 4.6, 7.9, tz + 4.6, { color: hex(0xff8a3c) });
    this.wall(tx, tz, 4, 4, 0, 7.5);
    // Race desk kiosk.
    const kx = x - 30;
    const kz = z + 1;
    solid.box(kx - 2.2, 0, kz - 1, kx + 2.2, 1.1, kz + 1, { color: hex(0xff8a3c), topColor: hex(0xf4f1ea) });
    solid.box(kx - 2.4, 2.6, kz - 1.4, kx + 2.4, 2.8, kz + 1.4, { color: hex(0xf4f1ea) });
    for (const sx of [-2.2, 2.2]) solid.box(kx + sx - 0.08, 1.1, kz - 0.08, kx + sx + 0.08, 2.6, kz + 0.08, { color: hex(0x2f3540) });
    this.wall(kx, kz, 2.2, 1, 0, 1.1);
    // The start pad: drive on, stop, pick a race.
    const sx = x + 22;
    const sz = z - 4;
    flat.floor(sx - 5, sz - 5, sx + 5, sz + 5, 0.045, [0, 0, 1, 1], hex(0x2f3540));
    for (let a = 0; a < 4; a++) {
      const o = 4.4;
      const cx = a % 2 ? (a === 1 ? o : -o) : 0;
      const cz = a % 2 ? 0 : a === 0 ? o : -o;
      flat.floor(sx + cx - (cx ? 0.3 : 4.4), sz + cz - (cz ? 0.3 : 4.4), sx + cx + (cx ? 0.3 : 4.4), sz + cz + (cz ? 0.3 : 4.4), 0.055, [0, 0, 1, 1], hex(0xffd24a));
    }
    // Grandstand across the start straight.
    const g0 = along(tr, 0, 30, -(TRACK_W / 2 + 9));
    const yaw = g0.yaw;
    const len = 46;
    for (let r = 0; r < 5; r++) {
      const off = -(TRACK_W / 2 + 9 + r * 1.6);
      const c = along(tr, 0, 30, off);
      solid.rotatedBox(c.x, 0.45 + r * 0.55, c.z, len, 0.9 + r * 1.1, 1.6, yaw + Math.PI / 2, r % 2 ? hex(0x5ab8ff) : hex(0xf4f1ea));
    }
    const back = along(tr, 0, 30, -(TRACK_W / 2 + 17.5));
    solid.rotatedBox(back.x, 4, back.z, len, 8, 0.4, yaw + Math.PI / 2, hex(0x3f5a73));
    const roof = along(tr, 0, 30, -(TRACK_W / 2 + 13));
    solid.rotatedBox(roof.x, 8.2, roof.z, len + 2, 0.3, 9.5, yaw + Math.PI / 2, hex(0xf4f1ea));
    const mid = along(tr, 0, 30, -(TRACK_W / 2 + 12.5));
    this.colliders.push({ x: mid.x, z: mid.z, hw: len / 2, hd: 4.8, rot: yaw + Math.PI / 2, h: 8 });
  }

  private scenery(mb: MeshBuilder, tr: Track): void {
    const { x0, x1, z0, z1 } = ISLAND;
    let n = 0;
    for (let k = 0; k < 900 && n < 240; k++) {
      const x = x0 + 8 + rnd(k * 3.1) * (x1 - x0 - 16);
      const z = z0 + 8 + rnd(k * 7.7 + 1) * (z1 - z0 - 16);
      const nr = nearest(tr, x, z);
      if (nr.d < TRACK_W / 2 + 12) continue;
      if (Math.abs(x - PADDOCK.x) < PADDOCK.w / 2 + 8 && Math.abs(z - PADDOCK.z) < PADDOCK.d / 2 + 8) continue;
      if (x < x0 + 40 && Math.abs(z - CAUSEWAY.z) < 20) continue;
      n++;
      const s = 0.8 + rnd(k * 1.3) * 0.6;
      const pine = rnd(k * 2.9) < 0.6;
      mb.prism(x, z, 0, 1.6 * s, 0.25 * s, 0.2 * s, 5, hex(0x6b4a2e));
      if (pine) {
        mb.prism(x, z, 1.2 * s, 4.2 * s, 1.9 * s, 0.2, 6, hex(0x2f7a3a));
        mb.prism(x, z, 3.0 * s, 6.0 * s, 1.4 * s, 0.1, 6, hex(0x3a8a44));
      } else {
        mb.prism(x, z, 1.4 * s, 3.8 * s, 1.8 * s, 1.5 * s, 7, hex(0x4f9a3e));
        mb.prism(x, z, 3.8 * s, 4.6 * s, 1.5 * s, 0.6 * s, 7, hex(0x5fae4a));
      }
      this.wall(x, z, 0.35 * s, 0.35 * s, 0, 4, true);
    }
    // Hay bales lining the hairpins.
    tr.pts.forEach((p, i) => {
      if (Math.abs(p.k) < 1 / 22 || i % 3) return;
      const side = p.k > 0 ? 1 : -1;
      const b = along(tr, i, 0, side * (TRACK_W / 2 + 3.2));
      mb.rotatedBox(b.x, 0.45, b.z, 1.2, 0.9, 1.8, b.yaw, hex(0xe8c860));
      this.wall(b.x, b.z, 0.7, 0.7, 0, 0.9, true);
    });
  }

  private makeFlags(tr: Track): void {
    const cloth = new THREE.PlaneGeometry(1.4, 0.9);
    cloth.translate(0.7, 0, 0);
    this.geos.push(cloth);
    const colors = [0xd94848, 0xffd24a, 0x2ee6c9, 0xff8a3c, 0x5ab8ff];
    const poleMat = toon({ color: 0x2f3540 });
    const poleGeo = new THREE.CylinderGeometry(0.06, 0.06, 6, 5);
    poleGeo.translate(0, 3, 0);
    this.geos.push(poleGeo);
    this.mats.push(poleMat);
    for (let k = 0; k < 8; k++) {
      const p = along(tr, 0, -30 + k * 12, -(TRACK_W / 2 + 4));
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.set(p.x, 0, p.z);
      this.group.add(pole);
      const mat = toon({ color: colors[k % colors.length], side: THREE.DoubleSide });
      this.mats.push(mat);
      const f = new THREE.Mesh(cloth, mat);
      f.position.set(p.x, 5.4, p.z);
      f.rotation.y = rnd(k) * Math.PI;
      this.group.add(f);
      this.flags.push(f);
    }
  }

  update(dt: number): void {
    this.t += dt;
    this.flags.forEach((f, i) => {
      f.rotation.y += Math.sin(this.t * 1.7 + i) * dt * 0.8;
      f.scale.x = 0.9 + Math.sin(this.t * 6 + i * 1.3) * 0.1;
    });
  }

  dispose(): void {
    for (const c of this.colliders) c.off = true;
    this.q.removeLand();
    this.group.removeFromParent();
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
  }
}

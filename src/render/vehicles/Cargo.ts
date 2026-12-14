import * as THREE from 'three';
import { toon } from '../Materials';
import { Boxes } from '../interior/IKit';
import { weaponMesh } from '../WeaponModels';
import { ITEMS, type ItemStack } from '@/data/items';
import type { VehicleSpec } from '@/world/vehicles/catalog';

/**
 * What you left in the trunk is really there: crates, cans and guns laid out
 * inside the boot (or in a pickup's bed), visible whenever the lid is up.
 */

let mat: THREE.MeshToonMaterial | null = null;
const material = (): THREE.MeshToonMaterial => (mat ??= toon({ vertexColors: true }));

const AMMO_COLOR: Record<string, number> = { ammoPistol: 0xd9a441, ammoSmg: 0xc8883a, ammoShells: 0xc8322f, ammoRifle: 0x6b8a4a, ammoSniper: 0x4a6a8a };

/** A small model of one stack of an item, lying on its base at the origin. */
export function cargoItem(id: string, qty: number): THREE.Object3D {
  const def = ITEMS[id];
  const g = new THREE.Group();
  const w = weaponMesh(id);
  if (w && def?.category === 'weapon') {
    // Guns lie flat on their side.
    w.geometry.computeBoundingBox();
    const bb = w.geometry.boundingBox!;
    const size = bb.getSize(new THREE.Vector3());
    const k = id === 'dynamite' || id === 'tnt' ? 1 : Math.min(1, 0.7 / Math.max(size.x, size.y, size.z, 0.01));
    w.scale.setScalar(k);
    w.rotation.set(0, 0, Math.PI / 2);
    w.position.set(0, (size.x * k) / 2 + 0.01, 0);
    w.castShadow = false;
    g.add(w);
    return g;
  }
  const B = new Boxes();
  if (id.startsWith('ammo')) {
    const c = AMMO_COLOR[id] ?? 0xd9a441;
    B.box(0, 0, 0, 0.2, 0.09, 0.12, 0xc9a97a);
    B.box(0, 0.09, 0, 0.18, 0.012, 0.1, c);
    if (qty > 60) B.box(0.04, 0.1, 0.02, 0.2, 0.09, 0.12, 0xb8996a);
  } else if (id === 'soda') {
    for (let i = 0; i < Math.min(4, Math.max(1, qty)); i++) B.cyl((i % 2) * 0.1 - 0.05, 0, Math.floor(i / 2) * 0.1 - 0.05, 0.04, 0.04, 0.12, i % 2 ? 0xd8283c : 0xf2c14a);
  } else if (id === 'snack') {
    for (let i = 0; i < Math.min(3, Math.max(1, qty)); i++) B.box(i * 0.04 - 0.04, i * 0.012, 0, 0.14, 0.02, 0.07, i % 2 ? 0xff9a4a : 0x6b4a32, i * 0.2);
  } else if (id === 'bandage') {
    B.box(0, 0, 0, 0.14, 0.07, 0.1, 0xf6f2ea);
    B.box(0, 0.07, 0, 0.05, 0.004, 0.015, 0xd94848);
    B.box(0, 0.07, 0, 0.015, 0.004, 0.05, 0xd94848);
  } else {
    // Anything else rides in a plain cardboard box.
    B.box(0, 0, 0, 0.22, 0.16, 0.18, 0xc9a97a);
    B.box(0, 0.16, 0, 0.22, 0.01, 0.04, 0xe0cfa0);
  }
  const m = new THREE.Mesh(B.build(), material());
  m.castShadow = false;
  g.add(m);
  return g;
}

export interface CargoBox {
  /** Lateral half-width and the z range (front, back) in body space. */
  hw: number;
  z0: number;
  z1: number;
  /** Floor height. */
  y: number;
  /** Open to the sky: pickup beds show their load all the time. */
  open: boolean;
}

/** Where the load sits inside a vehicle (body space). Null when it has no cargo space. */
export function cargoBox(spec: VehicleSpec): CargoBox | null {
  const b = spec.body;
  const t = spec.trunk;
  if (spec.cls === 'moto' || !t) return null;
  const hw = Math.max(0.25, spec.width / 2 - 0.3);
  if (b.style === 'pickup') return { hw, z0: t.z1 + 0.15, z1: (b.bedTo ?? -0.5) - 0.15, y: b.rideY + 0.32, open: true };
  if (b.style === 'van') return { hw, z0: t.z1 + 0.1, z1: Math.max(t.z1 + 1.0, (b.zR1 ?? -0.5) - 1.2), y: b.rideY + 0.2, open: false };
  if (b.style === 'wagon') return { hw, z0: t.z0 + 0.1, z1: Math.min(t.z1 + 0.9, 0), y: b.rideY + 0.16, open: false };
  // Ordinary boot.
  return { hw: hw * 0.9, z0: t.z0 + 0.12, z1: t.z1 - 0.06, y: b.rideY + 0.2, open: false };
}

/** A group with every stack placed in a tidy grid inside the cargo space. */
export function buildCargo(spec: VehicleSpec, stacks: ItemStack[]): { group: THREE.Group; open: boolean } | null {
  const box = cargoBox(spec);
  if (!box || !stacks.length) return null;
  const g = new THREE.Group();
  const lenZ = Math.abs(box.z1 - box.z0);
  const widX = box.hw * 2;
  const n = stacks.length;
  // Pick a grid that fits n stacks into the rectangle.
  const cols = Math.max(1, Math.min(n, Math.round(Math.sqrt((n * widX) / Math.max(0.2, lenZ)))));
  const rows = Math.ceil(n / cols);
  const cw = widX / cols;
  const cd = lenZ / rows;
  const zStart = Math.min(box.z0, box.z1);
  stacks.forEach((s, i) => {
    const o = cargoItem(s.id, s.qty);
    const c = i % cols;
    const r = Math.floor(i / cols);
    const k = Math.min(1, cw / 0.34, cd / 0.34);
    o.scale.multiplyScalar(Math.max(0.55, k));
    // A little jitter so it looks thrown in, not placed by a robot.
    const j = ((i * 2654435761) % 1000) / 1000;
    o.position.set(-box.hw + cw * (c + 0.5), box.y, zStart + cd * (r + 0.5));
    o.rotation.y = (j - 0.5) * 0.9;
    g.add(o);
  });
  return { group: g, open: box.open };
}

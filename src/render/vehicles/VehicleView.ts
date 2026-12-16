import * as THREE from 'three';
import { TOON_RAMP } from '../Materials';
import { FX_LAYER } from '../PixelRenderer';
import { makeGlowTexture } from '../Textures';
import { LIGHT_SLOTS, LK } from './VBuilder';
import { modelGeo, type WheelSlot } from './VehicleModel';
import type { VehicleSpec } from '@/world/vehicles/catalog';
import { CharacterModel } from '../CharacterModel';
import type { Appearance } from '@/data/appearance';
import { riderSeat } from './MotoModel';
import { buildCargo } from './Cargo';
import type { ItemStack } from '@/data/items';
import type { WindowId } from '@/world/vehicles/damage';

export type LightName = keyof typeof LK;

let beamMat: THREE.MeshBasicMaterial | null = null;
/** Headlight pool material, made on first use (needs a canvas). */
const BEAM_MAT = (): THREE.MeshBasicMaterial =>
  (beamMat ??= new THREE.MeshBasicMaterial({ map: makeGlowTexture(4), color: 0xfff0c8, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending }));
const BEAM_GEO = (() => {
  const g = new THREE.PlaneGeometry(3.4, 7);
  g.rotateX(-Math.PI / 2);
  g.translate(0, 0, 3.6);
  return g;
})();

const decalCache = new Map<string, THREE.Texture>();
function decalTexture(text: string, fg: number, bg: number): THREE.Texture {
  const key = `${text}|${fg}|${bg}`;
  let t = decalCache.get(key);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 24;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = `#${bg.toString(16).padStart(6, '0')}`;
  ctx.fillRect(0, 0, 128, 24);
  ctx.fillStyle = `#${fg.toString(16).padStart(6, '0')}`;
  ctx.font = 'bold 15px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 64, 13, 124);
  t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  decalCache.set(key, t);
  return t;
}

/** Toon material that understands the per-vertex light slots and burn. */
export function vehicleMaterial(): { mat: THREE.MeshToonMaterial; lights: Float32Array; burn: { value: number } } {
  const lights = new Float32Array(LIGHT_SLOTS);
  const burn = { value: 0 };
  const mat = new THREE.MeshToonMaterial({ gradientMap: TOON_RAMP, vertexColors: true, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uLights = { value: lights };
    sh.uniforms.uBurn = burn;
    sh.vertexShader = sh.vertexShader.replace('void main() {', 'attribute float lk;\nvarying float vLk;\nvoid main() {\nvLk = lk;');
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', `uniform float uLights[${LIGHT_SLOTS}];\nuniform float uBurn;\nvarying float vLk;\nvoid main() {`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        int li = int(vLk + 0.5);
        float lon = 0.0;
        if (li > 0) { lon = uLights[li]; diffuseColor.rgb *= 0.42 + 0.58 * lon; }
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.075, 0.068, 0.064), uBurn);`,
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (li > 0) totalEmissiveRadiance += vColor.rgb * lon * 1.9 * (1.0 - uBurn);');
  };
  mat.customProgramCacheKey = () => 'vehicle';
  return { mat, lights, burn };
}

interface Swing {
  obj: THREE.Group;
  mesh: THREE.Mesh;
  open: number;
  target: number;
  kind: 'hinge' | 'slide' | 'hood' | 'trunk';
  side: number;
  span: number;
}

/**
 * The visible vehicle: a root posed in the world, a sprung chassis carrying
 * the shell, doors and lids that swing, and instanced wheels that spin and steer.
 */
export class VehicleView {
  readonly root = new THREE.Group();
  readonly chassis = new THREE.Group();
  readonly body: THREE.Mesh;
  readonly doors: Swing[] = [];
  readonly lids: Swing[] = [];
  readonly wheels: WheelSlot[];
  readonly wheelMesh: THREE.InstancedMesh;
  readonly lights: Float32Array;
  private burn: { value: number };
  private mat: THREE.MeshToonMaterial;
  private spin: number[];
  private beams: THREE.Mesh[] = [];
  private decalMats: THREE.Material[] = [];
  /** Per-wheel suspension offset (m) from the rest position, and steer angle. */
  wheelY: number[];
  steer = 0;
  readonly bike: boolean;
  /** The person on a bike ridden by traffic. */
  rider: CharacterModel | null = null;
  /** What is in the trunk, laid out inside it (shown while the lid is up). */
  private cargo: { group: THREE.Group; open: boolean } | null = null;
  cargoRev = -1;
  /** Punctured tyres (the wheel sits low and squashed) and cracked glass overlays. */
  private flat: boolean[] = [];
  private cracks: Partial<Record<WindowId, THREE.Mesh>> = {};

  constructor(
    readonly spec: VehicleSpec,
    paint: { primary: number; secondary: number },
  ) {
    const g = modelGeo(spec);
    const m = vehicleMaterial();
    this.mat = m.mat;
    this.lights = m.lights;
    this.burn = m.burn;
    const tint = (geo: THREE.BufferGeometry) => paintGeometry(geo.clone(), paint.primary, paint.secondary);
    this.body = new THREE.Mesh(tint(g.body), this.mat);
    this.chassis.add(this.body);
    this.root.add(this.chassis);
    g.doors.forEach((d) => {
      const obj = new THREE.Group();
      obj.position.set(d.pivot.x, d.pivot.y, d.pivot.z);
      const mesh = new THREE.Mesh(tint(d.geo), this.mat);
      obj.add(mesh);
      this.chassis.add(obj);
      this.doors.push({ obj, mesh, open: 0, target: 0, kind: d.spec.kind, side: d.spec.side, span: d.spec.z0 - d.spec.z1 });
    });
    for (const l of g.lids) {
      const obj = new THREE.Group();
      obj.position.set(l.pivot.x, l.pivot.y, l.pivot.z);
      const mesh = new THREE.Mesh(tint(l.geo), this.mat);
      obj.add(mesh);
      this.chassis.add(obj);
      const sw: Swing = { obj, mesh, open: 0, target: 0, kind: l.kind, side: l.spec.hinge === 'rear' ? 1 : -1, span: l.spec.z1 - l.spec.z0 };
      this.lids.push(sw);
    }
    for (const d of g.decals) {
      const mat = new THREE.MeshToonMaterial({ gradientMap: TOON_RAMP, map: decalTexture(d.text, d.fg, d.bg) });
      this.decalMats.push(mat);
      const q = new THREE.Mesh(new THREE.PlaneGeometry(d.w, d.h), mat);
      q.rotation.y = d.side > 0 ? Math.PI / 2 : -Math.PI / 2;
      q.position.set(d.pos.x, d.pos.y, d.pos.z);
      const door = d.door >= 0 ? this.doors[d.door] : null;
      if (door) {
        q.position.sub(door.obj.position);
        door.obj.add(q);
      } else this.chassis.add(q);
    }
    this.wheels = g.wheels;
    this.spin = g.wheels.map(() => 0);
    this.wheelY = g.wheels.map(() => 0);
    this.wheelMesh = new THREE.InstancedMesh(g.wheel, this.mat, g.wheels.length);
    this.wheelMesh.frustumCulled = false;
    // A bike's wheels lean with it (the chassis rolls about the contact line).
    this.bike = spec.cls === 'moto';
    (this.bike ? this.chassis : this.root).add(this.wheelMesh);
    for (const b of g.beams) {
      const beam = new THREE.Mesh(BEAM_GEO, BEAM_MAT());
      beam.position.set(b.x * 0.6, 0.12, b.z);
      beam.layers.set(FX_LAYER);
      beam.visible = false;
      this.root.add(beam);
      this.beams.push(beam);
    }
    this.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && !o.layers.isEnabled(FX_LAYER)) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    this.updateWheels(0);
  }

  /** Puts someone on the saddle (or takes them off). */
  setRider(a: Appearance | null): void {
    if (this.rider) {
      this.chassis.remove(this.rider.root);
      this.rider.dispose();
      this.rider = null;
    }
    if (!a) return;
    const m = new CharacterModel(a);
    const seat = riderSeat(this.spec);
    m.pose = 'ride';
    m.rideLean = this.spec.extras.includes('fairing') ? 0.8 : this.spec.extras.includes('cruiser') ? -0.3 : 0.2;
    m.update(0, 0);
    m.root.position.set(0, seat.y - m.hipHeight + 0.04, seat.z);
    this.chassis.add(m.root);
    this.rider = m;
  }

  /** Lights by name, 0..1. */
  setLight(name: LightName, v: number): void {
    this.lights[LK[name]] = v;
    if (name === 'head') for (const b of this.beams) b.visible = v > 0.5;
  }

  setBurn(v: number): void {
    this.burn.value = v;
  }

  setFlat(i: number, on: boolean): void {
    this.flat[i] = on;
  }

  /** Shows a shattered pane on the window slot (idempotent). */
  breakWindow(id: WindowId): void {
    if (this.cracks[id] || this.bike) return;
    const b = this.spec.body;
    const hw = this.spec.width / 2;
    const gh = Math.max(0.2, (b.roofY - b.beltY) * 0.82);
    const gy = (b.beltY + b.roofY) / 2;
    const mid = (b.zA + b.zC) / 2;
    const side = (z0: number, z1: number, sx: number): THREE.Mesh => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(Math.abs(z0 - z1) * 0.92, gh), crackMaterial());
      m.position.set(sx * (hw * (1 + b.roofW) * 0.5 + 0.015), gy, (z0 + z1) / 2);
      m.rotation.y = sx * Math.PI / 2;
      return m;
    };
    let mesh: THREE.Mesh;
    if (id === 'wind') {
      const run = Math.hypot(b.zA - b.zR1, b.roofY - b.hoodY);
      mesh = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2 * Math.max(0.6, b.roofW) * 0.9, run * 0.8), crackMaterial());
      mesh.position.set(0, (b.hoodY + b.roofY) / 2 + 0.02, (b.zA + b.zR1) / 2 + 0.02);
      mesh.rotation.x = -(Math.PI / 2 - Math.atan2(b.roofY - b.hoodY, b.zA - b.zR1));
    } else if (id === 'rear') {
      const run = Math.hypot(b.zR2 - b.zC, b.roofY - b.deckY);
      mesh = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2 * Math.max(0.6, b.roofW) * 0.9, run * 0.8), crackMaterial());
      mesh.position.set(0, (b.deckY + b.roofY) / 2 + 0.02, (b.zR2 + b.zC) / 2 - 0.02);
      mesh.rotation.order = 'YXZ';
      mesh.rotation.y = Math.PI;
      mesh.rotation.x = -(Math.PI / 2 - Math.atan2(b.roofY - b.deckY, b.zR2 - b.zC));
    } else if (id === 'fl') mesh = side(mid, b.zA - 0.12, 1);
    else if (id === 'fr') mesh = side(mid, b.zA - 0.12, -1);
    else if (id === 'rl') mesh = side(b.zC + 0.12, mid, 1);
    else mesh = side(b.zC + 0.12, mid, -1);
    mesh.renderOrder = 3;
    this.chassis.add(mesh);
    this.cracks[id] = mesh;
  }

  /** Restores tyre and glass looks from a saved damage state. */
  applyDamage(flat: boolean[], windows: Partial<Record<WindowId, boolean>>): void {
    flat.forEach((f, i) => this.setFlat(i, f));
    for (const id of Object.keys(windows) as WindowId[]) if (windows[id]) this.breakWindow(id);
  }

  openDoor(i: number, open: boolean): void {
    const d = this.doors[i];
    if (d) d.target = open ? 1 : 0;
  }

  /** Lays out the stacks inside the boot or bed; `rev` tells the view which version it shows. */
  setCargo(stacks: ItemStack[], rev: number): void {
    this.cargoRev = rev;
    if (this.cargo) {
      this.cargo.group.removeFromParent();
      this.cargo.group.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose();
      });
      this.cargo = null;
    }
    this.cargo = buildCargo(this.spec, stacks);
    if (this.cargo) {
      this.chassis.add(this.cargo.group);
      this.cargo.group.visible = this.cargo.open;
    }
  }

  openLid(kind: 'hood' | 'trunk', open: boolean): void {
    const l = this.lids.find((x) => x.kind === kind);
    if (l) l.target = open ? 1 : 0;
  }

  lidOpen(kind: 'hood' | 'trunk'): boolean {
    return (this.lids.find((x) => x.kind === kind)?.target ?? 0) > 0.5;
  }

  get hasHood(): boolean {
    return this.lids.some((l) => l.kind === 'hood');
  }
  get hasTrunk(): boolean {
    return this.lids.some((l) => l.kind === 'trunk');
  }

  /** True while any door or lid is still moving. */
  get animating(): boolean {
    return [...this.doors, ...this.lids].some((d) => Math.abs(d.open - d.target) > 0.01);
  }

  setPose(x: number, y: number, z: number, yaw: number, heave: number, pitch: number, roll: number): void {
    this.root.position.set(x, y, z);
    this.root.rotation.set(0, yaw, 0);
    this.chassis.position.set(0, heave, 0);
    // Pitch: nose up is positive; roll: driver (left, +x) side up is positive.
    this.chassis.rotation.set(-pitch, 0, roll, 'YXZ');
  }

  /** Animates doors and lids; `spin` is a speed (m/s) or each wheel's angle. */
  update(dt: number, spin: number | number[]): void {
    for (const d of [...this.doors, ...this.lids]) {
      const speed = d.target > d.open ? 3.2 : 4.2;
      d.open = d.target > d.open ? Math.min(d.target, d.open + dt * speed) : Math.max(d.target, d.open - dt * speed);
      const t = d.open < 0.5 ? 2 * d.open * d.open : 1 - (-2 * d.open + 2) ** 2 / 2;
      if (d.kind === 'hinge') d.obj.rotation.y = -d.side * t * 1.15;
      else if (d.kind === 'slide') {
        d.obj.position.x = d.obj.position.x;
        d.mesh.position.set(d.side * Math.min(t * 3, 1) * 0.14, 0, -t * d.span * 0.95);
      } else if (d.kind === 'hood') d.obj.rotation.x = -t * (d.side > 0 ? 1.05 : -1.05);
      else d.obj.rotation.x = t * (d.side > 0 ? -1.15 : 1.15);
    }
    if (this.cargo && !this.cargo.open) {
      const lid = this.lids.find((x) => x.kind === 'trunk');
      this.cargo.group.visible = !!lid && lid.open > 0.35;
    }
    if (typeof spin === 'number') this.updateWheels(spin * dt);
    else {
      for (let i = 0; i < this.spin.length; i++) this.spin[i] = spin[i] ?? this.spin[i];
      this.updateWheels(0);
    }
  }

  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private p = new THREE.Vector3();
  private sc = new THREE.Vector3(1, 1, 1);

  private updateWheels(dSpin: number): void {
    this.wheels.forEach((w, i) => {
      this.spin[i] += dSpin / w.r;
      const outer = w.x > 0;
      // Outer rim face is +x in the template; right-hand wheels turn around.
      this.e.set(outer ? this.spin[i] : -this.spin[i], (outer ? 0 : Math.PI) + (w.steer ? this.steer : 0), 0, 'YXZ');
      this.q.setFromEuler(this.e);
      const fl = this.flat[i] ? 0.8 : 1;
      this.p.set(w.x, w.r * fl + this.wheelY[i], w.z);
      this.sc.set(1, fl, fl);
      this.m.compose(this.p, this.q, this.sc);
      this.wheelMesh.setMatrixAt(i, this.m);
    });
    this.wheelMesh.instanceMatrix.needsUpdate = true;
  }

  /**
   * Pushes the panels in around a local impact point. `dir` points into the
   * car (local frame). Doors and lids dent in their own frames.
   */
  dent(local: THREE.Vector3, dir: THREE.Vector3, depth: number, radius: number): void {
    const apply = (mesh: THREE.Mesh, offset: THREE.Vector3, rot?: THREE.Matrix4) => {
      const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      const p = new THREE.Vector3();
      const c = local.clone().sub(offset);
      const d = dir.clone();
      if (rot) {
        const inv = rot.clone().invert();
        c.applyMatrix4(inv);
        d.transformDirection(inv);
      }
      let moved = false;
      for (let i = 0; i < pos.count; i++) {
        p.fromBufferAttribute(pos, i);
        const dist = p.distanceTo(c);
        if (dist > radius) continue;
        const f = 1 - dist / radius;
        const k = depth * f * f * (0.75 + 0.5 * Math.abs(Math.sin(p.x * 13.1 + p.y * 7.7 + p.z * 5.3)));
        p.addScaledVector(d, k);
        pos.setXYZ(i, p.x, p.y, p.z);
        moved = true;
      }
      if (moved) {
        pos.needsUpdate = true;
        mesh.geometry.computeVertexNormals();
      }
    };
    apply(this.body, new THREE.Vector3());
    for (const d of [...this.doors, ...this.lids]) {
      const rot = new THREE.Matrix4().makeRotationFromEuler(d.obj.rotation);
      apply(d.mesh, d.obj.position, rot);
    }
  }

  dispose(): void {
    this.setRider(null);
    this.setCargo([], -1);
    this.body.geometry.dispose();
    for (const d of [...this.doors, ...this.lids]) d.mesh.geometry.dispose();
    this.mat.dispose();
    for (const m of this.decalMats) m.dispose();
    this.wheelMesh.dispose();
    for (const c of Object.values(this.cracks)) c?.geometry.dispose();
    this.root.removeFromParent();
  }
}

/** Replaces paint-keyed vertex colours with this vehicle's paint. */
export function paintGeometry(geo: THREE.BufferGeometry, primary: number, secondary: number): THREE.BufferGeometry {
  const col = geo.getAttribute('color') as THREE.BufferAttribute;
  const pk = geo.getAttribute('pk') as THREE.BufferAttribute;
  const a = new THREE.Color(primary);
  const b = new THREE.Color(secondary);
  const arr = col.array as Float32Array;
  const fresh = new Float32Array(arr.length);
  for (let i = 0; i < pk.count; i++) {
    const k = pk.getX(i);
    const c = k > 1.5 ? b : k > 0.5 ? a : null;
    fresh[i * 3] = c ? arr[i * 3] * c.r : arr[i * 3];
    fresh[i * 3 + 1] = c ? arr[i * 3 + 1] * c.g : arr[i * 3 + 1];
    fresh[i * 3 + 2] = c ? arr[i * 3 + 2] * c.b : arr[i * 3 + 2];
  }
  geo.setAttribute('color', new THREE.BufferAttribute(fresh, 3));
  return geo;
}

let crackMat: THREE.MeshBasicMaterial | null = null;

/** Shared translucent shattered-glass material (white cracks over a smoky tint). */
function crackMaterial(): THREE.MeshBasicMaterial {
  if (crackMat) return crackMat;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(20,26,32,0.38)';
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(235,245,255,0.95)';
  g.lineWidth = 1.6;
  const cx = 52 + Math.random() * 24;
  const cy = 52 + Math.random() * 24;
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + Math.random() * 0.3;
    g.beginPath();
    g.moveTo(cx, cy);
    let x = cx;
    let y = cy;
    for (let k = 0; k < 4; k++) {
      x += Math.cos(a + (Math.random() - 0.5) * 0.5) * (14 + Math.random() * 20);
      y += Math.sin(a + (Math.random() - 0.5) * 0.5) * (14 + Math.random() * 20);
      g.lineTo(x, y);
    }
    g.stroke();
  }
  for (let r = 10; r < 64; r += 14) {
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.globalAlpha = 0.35;
    g.stroke();
    g.globalAlpha = 1;
  }
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  crackMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide });
  return crackMat;
}

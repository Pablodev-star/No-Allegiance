import * as THREE from 'three';
import { FX_LAYER } from '../PixelRenderer';
import { makeGlowTexture } from '../Textures';
import { LK } from '../vehicles/VBuilder';
import { paintGeometry, vehicleMaterial } from '../vehicles/VehicleView';
import { airModel, type SurfaceKind } from './AircraftModel';
import type { AircraftSpec, AirDoor, GearLeg } from '@/world/air/aircraft';

interface DoorSlot {
  obj: THREE.Group;
  mesh: THREE.Mesh;
  door: AirDoor;
  open: number;
  target: number;
}
interface GearSlot {
  obj: THREE.Group;
  leg: GearLeg;
  wheels: THREE.Mesh[];
}
interface SpinSlot {
  obj: THREE.Group;
  axis: 'x' | 'y' | 'z';
  blur: THREE.Mesh;
  angle: number;
  /** Bent out of true (rad), or snapped off. */
  tilt: number;
  gone: boolean;
}

let glow: THREE.Texture | null = null;
const glowTex = (): THREE.Texture => (glow ??= makeGlowTexture(4));

/** What the view shows this frame (the flight state, flattened). */
export interface AirPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  /** Extra lift of the body (belly on the ground with the gear up is negative). */
  heave: number;
  /** 0..1 */
  rpm: number;
  throttle: number;
  gearK: number;
  /** Rolling speed for the wheels (m/s). */
  roll_speed: number;
  /** Stick: roll, pitch and yaw -1..1; flaps 0..1. */
  stick: { roll: number; pitch: number; yaw: number; flaps: number };
  engineOn: boolean;
  /** Police lights (helicopter). */
  siren: boolean;
  /** Searchlight on (helicopter). */
  spot: boolean;
  /** Where the searchlight points (world); null = down and ahead. */
  aim?: { x: number; y: number; z: number } | null;
}

/**
 * The visible aircraft: body plus every moving part, animated from the
 * flight state each frame.
 */
export class AircraftView {
  readonly root = new THREE.Group();
  readonly frame = new THREE.Group();
  readonly doors: DoorSlot[] = [];
  private gear: GearSlot[] = [];
  private surfaces = new Map<SurfaceKind, THREE.Group>();
  private spinners: SpinSlot[] = [];
  private flames: THREE.Sprite[] = [];
  /** A snapped-off rotor flying away on its own. */
  private debris: { obj: THREE.Object3D; v: THREE.Vector3; w: THREE.Vector3; t: number } | null = null;
  private beam: THREE.Mesh | null = null;
  private v0 = new THREE.Vector3();
  private v1 = new THREE.Vector3();
  private q0 = new THREE.Quaternion();
  private q1 = new THREE.Quaternion();
  private down = new THREE.Vector3(0, -1, 0);
  private mat: THREE.MeshToonMaterial;
  private lights: Float32Array;
  private burn: { value: number };
  private geos: THREE.BufferGeometry[] = [];
  private extraMats: THREE.Material[] = [];
  private t = Math.random() * 10;
  private wheelSpin = 0;

  constructor(
    readonly spec: AircraftSpec,
    livery: [number, number],
  ) {
    const m = airModel(spec);
    const vm = vehicleMaterial();
    this.mat = vm.mat;
    this.lights = vm.lights;
    this.burn = vm.burn;
    const tint = (g: THREE.BufferGeometry) => {
      const c = paintGeometry(g.clone(), livery[0], livery[1]);
      this.geos.push(c);
      return c;
    };
    const part = (g: THREE.BufferGeometry, p: { x: number; y: number; z: number }) => {
      const obj = new THREE.Group();
      obj.position.set(p.x, p.y, p.z);
      const mesh = new THREE.Mesh(tint(g), this.mat);
      obj.add(mesh);
      this.frame.add(obj);
      return { obj, mesh };
    };
    this.frame.add(new THREE.Mesh(tint(m.body), this.mat));
    this.root.add(this.frame);
    for (const d of m.doors) {
      const { obj, mesh } = part(d.geo, d.pivot);
      this.doors.push({ obj, mesh, door: d.door, open: 0, target: 0 });
    }
    for (const g of m.gear) {
      const { obj } = part(g.geo, g.pivot);
      const wheels = g.axles.map((a) => {
        const w = new THREE.Mesh(tint(g.wheel), this.mat);
        w.position.set(a.x, a.y, a.z);
        obj.add(w);
        return w;
      });
      this.gear.push({ obj, leg: g.leg, wheels });
    }
    for (const s of m.surfaces) this.surfaces.set(s.kind, part(s.geo, s.pivot).obj);
    const blurMat = new THREE.MeshBasicMaterial({ color: 0x202024, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide });
    this.extraMats.push(blurMat);
    for (const s of m.spinners) {
      const { obj } = part(s.geo, s.pivot);
      const disc = new THREE.CircleGeometry(s.r, 20);
      if (s.axis === 'y') disc.rotateX(-Math.PI / 2);
      else if (s.axis === 'x') disc.rotateY(Math.PI / 2);
      this.geos.push(disc);
      const blur = new THREE.Mesh(disc, blurMat);
      blur.position.copy(obj.position);
      blur.visible = false;
      this.frame.add(blur);
      this.spinners.push({ obj, axis: s.axis, blur, angle: Math.random() * 6, tilt: 0, gone: false });
    }
    const flameMat = new THREE.SpriteMaterial({ map: glowTex(), color: 0xffa040, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.extraMats.push(flameMat);
    for (const e of m.exhausts) {
      const s = new THREE.Sprite(flameMat);
      s.position.set(e.x, e.y, e.z);
      s.scale.setScalar(e.r * 2);
      s.layers.set(FX_LAYER);
      s.visible = false;
      this.frame.add(s);
      this.flames.push(s);
    }
    if (m.spot) {
      // A slim shaft of light; the pool on the ground is drawn by the air system.
      const cone = new THREE.CylinderGeometry(0.25, 3.2, 30, 12, 1, true);
      cone.translate(0, -15, 0);
      this.geos.push(cone);
      const bm = new THREE.MeshBasicMaterial({ map: glowTex(), color: 0xfff4d0, transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      this.extraMats.push(bm);
      this.beam = new THREE.Mesh(cone, bm);
      this.beam.position.set(m.spot.x, m.spot.y, m.spot.z);
      this.beam.layers.set(FX_LAYER);
      this.beam.visible = false;
      this.frame.add(this.beam);
    }
    this.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && !o.layers.isEnabled(FX_LAYER) && (o as THREE.Mesh).material === this.mat) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    this.lights[LK.cab] = 0.35;
  }

  /** Opens or shuts one door (or all of them). */
  openDoor(i: number | 'all', open: boolean): void {
    for (const [k, d] of this.doors.entries()) if (i === 'all' || i === k) d.target = open ? 1 : 0;
  }

  /** Index of the boarding door. */
  get boardingDoor(): number {
    return Math.max(0, this.doors.findIndex((d) => d.door.boarding));
  }

  doorOpen(i: number): number {
    return this.doors[i]?.open ?? 0;
  }

  get animating(): boolean {
    return this.doors.some((d) => Math.abs(d.open - d.target) > 0.01);
  }

  setBurn(v: number): void {
    this.burn.value = v;
  }

  update(dt: number, p: AirPose): void {
    this.t += dt;
    this.root.position.set(p.x, p.y, p.z);
    this.root.rotation.set(0, p.yaw, 0);
    this.frame.position.set(0, p.heave, 0);
    // Nose up is positive pitch; a positive roll is left wing down.
    this.frame.rotation.set(-p.pitch, 0, -p.roll, 'YXZ');
    // Doors.
    for (const d of this.doors) {
      const slow = d.door.kind === 'nose' || d.door.kind === 'stair' ? 0.45 : d.door.kind === 'plug' ? 0.8 : 1.6;
      d.open = d.target > d.open ? Math.min(d.target, d.open + dt * slow) : Math.max(d.target, d.open - dt * slow * 1.2);
      const t = d.open < 0.5 ? 2 * d.open * d.open : 1 - (-2 * d.open + 2) ** 2 / 2;
      const side = d.door.side;
      const span = d.door.z0 - d.door.z1;
      switch (d.door.kind) {
        case 'hinge':
          d.obj.rotation.y = -side * t * 1.25;
          break;
        case 'stair':
          d.obj.rotation.z = -side * t * 1.92;
          break;
        case 'plug':
          d.mesh.position.set(side * Math.min(1, t * 3) * 0.22, 0, Math.max(0, t * 1.5 - 0.5) * span * 1.08);
          break;
        case 'slide':
          d.mesh.position.set(side * Math.min(1, t * 3) * 0.12, 0, -t * span * 0.95);
          break;
        case 'canopy':
          d.obj.rotation.x = -t * 0.85;
          break;
        case 'nose':
          d.obj.rotation.x = -t * 1.2;
          break;
      }
    }
    // Gear: folds into the wing or the belly.
    this.wheelSpin += (p.roll_speed * dt) / 0.4;
    const up = 1 - p.gearK;
    const ease = up < 0.5 ? 2 * up * up : 1 - (-2 * up + 2) ** 2 / 2;
    for (const g of this.gear) {
      const a = ease * Math.PI * 0.5;
      g.obj.rotation.set(0, 0, 0);
      if (g.leg.fold === 'side') g.obj.rotation.z = -Math.sign(g.leg.x || 1) * a;
      else if (g.leg.fold === 'fwd') g.obj.rotation.x = -a;
      else g.obj.rotation.x = a;
      if (g.leg.steer) g.obj.rotation.y = p.gearK > 0.95 ? p.stick.yaw * 0.5 * Math.min(1, 6 / Math.max(1, p.roll_speed)) : 0;
      g.obj.visible = p.gearK > 0.04;
      for (const w of g.wheels) w.rotation.x = this.wheelSpin;
    }
    // Control surfaces.
    const set = (k: SurfaceKind, axis: 'x' | 'y', v: number) => {
      const o = this.surfaces.get(k);
      if (o) o.rotation[axis] = v;
    };
    set('aileronL', 'x', p.stick.roll * 0.42);
    set('aileronR', 'x', -p.stick.roll * 0.42);
    set('elevator', 'x', p.stick.pitch * 0.38);
    set('rudder', 'y', -p.stick.yaw * 0.4);
    set('flapL', 'x', -p.stick.flaps * 0.6);
    set('flapR', 'x', -p.stick.flaps * 0.6);
    // Propellers and rotors: real speed at idle, a stroboscopic blur when fast.
    for (const s of this.spinners) {
      if (s.gone) continue;
      const w = p.rpm * (s.axis === 'y' ? 26 : 60);
      s.angle += Math.min(w, 21) * dt + (w > 21 ? 0.9 : 0);
      s.obj.rotation[s.axis] = s.angle;
      s.blur.visible = p.rpm > 0.45;
      if (s.tilt) {
        // A bent rotor wobbles off its axis.
        const k = s.tilt * (1 + 0.35 * Math.sin(this.t * 11));
        const o = s.axis === 'y' ? 'x' : 'z';
        s.obj.rotation[o] = k;
        s.blur.rotation[o] = k;
      }
    }
    if (this.debris) {
      const d = this.debris;
      d.t += dt;
      d.v.y -= 22 * dt;
      d.obj.position.addScaledVector(d.v, dt);
      d.obj.rotation.x += d.w.x * dt;
      d.obj.rotation.y += d.w.y * dt;
      d.obj.rotation.z += d.w.z * dt;
      if (d.t > 3.5 || d.obj.position.y < 0) {
        d.obj.removeFromParent();
        this.debris = null;
      }
    }
    // Jet exhaust: afterburner flames on the fighter, faint heat on the rest.
    for (const f of this.flames) {
      const hot = p.engineOn ? (this.spec.burner ? Math.max(0, p.throttle - 0.75) * 4 : 0) : 0;
      f.visible = hot > 0.02;
      if (f.visible) {
        const k = 1 + hot * 1.8 + Math.sin(this.t * 41) * 0.12;
        f.scale.set(k * 1.3, k * 1.3, 1);
      }
    }
    // Lights: nav lights with the engine, strobes and beacon flashing, landing lights with the gear.
    const on = p.engineOn ? 1 : 0;
    this.lights[LK.tail] = on;
    this.lights[LK.indL] = on && this.t % 1.2 < 0.07 ? 1 : 0;
    this.lights[LK.beacon] = on && this.t % 1.0 < 0.18 ? 1 : 0;
    this.lights[LK.head] = on && p.gearK > 0.9 ? 1 : 0;
    this.lights[LK.sirenR] = p.siren && Math.floor(this.t * 6) % 2 === 0 ? 1 : 0;
    this.lights[LK.sirenB] = p.siren && Math.floor(this.t * 6) % 2 === 1 ? 1 : 0;
    if (this.beam) {
      this.beam.visible = p.spot;
      if (p.spot) this.aimBeam(p.aim ?? null);
    }
  }

  /** The rotor: 'bend' warps it so the machine shakes; 'snap' tears it off and it flies away. */
  breakRotor(kind: 'snap' | 'bend', tail = false): boolean {
    const s = this.spinners.find((x) => (tail ? x.axis !== 'y' : x.axis === 'y') && !x.gone);
    if (!s) return false;
    if (kind === 'bend') {
      s.tilt = 0.26;
      return true;
    }
    s.gone = true;
    s.blur.visible = false;
    const scene = this.root.parent;
    if (scene) {
      scene.attach(s.obj);
      this.debris = { obj: s.obj, v: new THREE.Vector3((Math.random() - 0.5) * 18, 9 + Math.random() * 5, (Math.random() - 0.5) * 18), w: new THREE.Vector3(Math.random() * 4, 18 + Math.random() * 10, Math.random() * 4), t: 0 };
    } else s.obj.visible = false;
    return true;
  }

  get hasRotor(): boolean {
    return this.spinners.some((s) => s.axis === 'y' && !s.gone);
  }

  private aimBeam(aim: { x: number; y: number; z: number } | null): void {
    const b = this.beam!;
    this.root.updateMatrixWorld(true);
    const from = b.getWorldPosition(this.v0);
    const to = this.v1.set(aim?.x ?? from.x, aim?.y ?? from.y - 30, aim?.z ?? from.z);
    const dir = to.sub(from);
    const len = Math.max(4, dir.length());
    dir.normalize();
    // Into the frame's own space, then tip the cone's axis onto it.
    const inv = this.q0.copy(this.frame.getWorldQuaternion(this.q1)).invert();
    dir.applyQuaternion(inv);
    b.quaternion.setFromUnitVectors(this.down, dir);
    b.scale.set(1, len / 30, 1);
  }

  dispose(): void {
    for (const g of this.geos) g.dispose();
    for (const m of this.extraMats) m.dispose();
    this.mat.dispose();
    this.debris?.obj.removeFromParent();
    this.root.removeFromParent();
  }
}

import * as THREE from 'three';
import type { RoadNet } from '@/world/roads/RoadNet';
import { MeshBuilder, hex } from './MeshBuilder';
import { toon } from './Materials';

const POLE = hex(0x2c3038);
const HOUSING = hex(0x1c1f24);
const PLATE = hex(0xe0c23a);

interface Head {
  ji: number;
  approach: number;
  /** First lens instance (red, yellow, green follow). */
  lens: number;
}

const ON = { red: new THREE.Color(3.2, 0.35, 0.25), yellow: new THREE.Color(3, 1.9, 0.25), green: new THREE.Color(0.3, 2.8, 1.1) };
const OFF = { red: new THREE.Color(0.22, 0.05, 0.05), yellow: new THREE.Color(0.22, 0.17, 0.04), green: new THREE.Color(0.04, 0.17, 0.09) };
const WALK_ON = new THREE.Color(2.6, 2.6, 2.4);
const WALK_OFF = new THREE.Color(1.6, 0.35, 0.1);

/**
 * Signal poles at every signalised junction: one mast with an arm over the
 * lanes of each approach (plus a low head on the pole), driven by the same
 * timing the AI obeys. Pedestrian heads show WALK during the scramble phase.
 */
export class TrafficSignals {
  readonly group = new THREE.Group();
  private heads: Head[] = [];
  private walks: { ji: number; i: number }[] = [];
  private lenses: THREE.InstancedMesh;
  private walkMesh: THREE.InstancedMesh;

  constructor(private net: RoadNet) {
    const poles = new MeshBuilder();
    const housing = new MeshBuilder();
    const lensPose: THREE.Matrix4[] = [];
    const walkPose: THREE.Matrix4[] = [];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);
    for (const c of net.ctl) {
      if (c.control !== 'signal') continue;
      c.approaches.forEach((a, ai) => {
        // Travel direction into the junction is −n; its right-hand kerb carries the pole.
        const rx = a.nz;
        const rz = -a.nx;
        const px = a.x + rx * (a.half + 0.9) + a.nx * 0.6;
        const pz = a.z + rz * (a.half + 0.9) + a.nz * 0.6;
        // Local frame: +z faces oncoming traffic (along n), +x points over the road (−right).
        const yaw = Math.atan2(a.nx, a.nz);
        q.setFromAxisAngle(up, yaw);
        const frame = new THREE.Matrix4().compose(new THREE.Vector3(px, 0, pz), q, one);
        const arm = Math.min(a.half + 0.6, 7.5);
        const b = new MeshBuilder();
        b.box(-0.13, 0, -0.13, 0.13, 5.4, 0.13, { color: POLE });
        b.box(-0.22, 0, -0.22, 0.22, 0.35, 0.22, { color: POLE });
        // The arm reaches over the lanes (towards local −x... the road is on the pole's left when facing traffic).
        b.box(-arm, 5.1, -0.07, 0.1, 5.26, 0.07, { color: POLE });
        poles.merge(b, frame);
        const h = new MeshBuilder();
        const addHead = (hx: number, hy: number) => {
          h.box(hx - 0.24, hy - 1.02, -0.14, hx + 0.24, hy, 0.14, { color: HOUSING });
          h.box(hx - 0.34, hy - 1.12, -0.17, hx + 0.34, hy + 0.1, -0.13, { color: PLATE });
          for (let k = 0; k < 3; k++) {
            h.box(hx - 0.17, hy - 0.2 - k * 0.32, 0.14, hx + 0.17, hy - 0.16 - k * 0.32, 0.27, { color: HOUSING });
            lensPose.push(new THREE.Matrix4().multiplyMatrices(frame, new THREE.Matrix4().makeTranslation(hx, hy - 0.17 - k * 0.32 - 0.02, 0.145)));
          }
        };
        this.heads.push({ ji: c.index, approach: ai, lens: lensPose.length });
        addHead(-arm + 0.6, 5.05);
        this.heads.push({ ji: c.index, approach: ai, lens: lensPose.length });
        addHead(0, 3.4);
        // Pedestrian head facing across the road.
        h.box(-0.18, 2.3, 0.13, 0.18, 2.7, 0.35, { color: HOUSING });
        walkPose.push(new THREE.Matrix4().multiplyMatrices(frame, new THREE.Matrix4().makeTranslation(0, 2.5, 0.36)));
        this.walks.push({ ji: c.index, i: walkPose.length - 1 });
        housing.merge(h, frame);
        void m;
      });
    }
    const mat = toon({ vertexColors: true });
    const pm = new THREE.Mesh(poles.build(), mat);
    const hm = new THREE.Mesh(housing.build(), mat);
    pm.castShadow = hm.castShadow = true;
    this.group.add(pm, hm);
    const lensGeo = new THREE.BoxGeometry(0.26, 0.26, 0.03);
    this.lenses = new THREE.InstancedMesh(lensGeo, new THREE.MeshBasicMaterial({ toneMapped: false }), Math.max(1, lensPose.length));
    lensPose.forEach((p, i) => {
      this.lenses.setMatrixAt(i, p);
      this.lenses.setColorAt(i, OFF.red);
    });
    this.lenses.count = lensPose.length;
    const walkGeo = new THREE.BoxGeometry(0.26, 0.3, 0.03);
    this.walkMesh = new THREE.InstancedMesh(walkGeo, new THREE.MeshBasicMaterial({ toneMapped: false }), Math.max(1, walkPose.length));
    walkPose.forEach((p, i) => {
      this.walkMesh.setMatrixAt(i, p);
      this.walkMesh.setColorAt(i, WALK_OFF);
    });
    this.walkMesh.count = walkPose.length;
    this.group.add(this.lenses, this.walkMesh);
  }

  update(t: number): void {
    const colors = ['red', 'yellow', 'green'] as const;
    for (const h of this.heads) {
      const l = this.net.light(h.ji, h.approach, t);
      colors.forEach((c, k) => this.lenses.setColorAt(h.lens + k, l === c ? ON[c] : OFF[c]));
    }
    // Walk signals blink out at the end of the phase.
    for (const w of this.walks) {
      const on = this.net.walkSignal(w.ji, t);
      this.walkMesh.setColorAt(w.i, on ? WALK_ON : WALK_OFF);
    }
    if (this.lenses.instanceColor) this.lenses.instanceColor.needsUpdate = true;
    if (this.walkMesh.instanceColor) this.walkMesh.instanceColor.needsUpdate = true;
  }
}

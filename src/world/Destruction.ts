import * as THREE from 'three';
import type { App } from '@/App';
import type { Collider } from './CityData';
import { BREAK_SPEED } from './CityData';
import type { Vehicle } from './vehicles/Vehicle';

interface Fallen {
  c: Collider;
  /** Loose copy toppling over (props only). */
  obj: THREE.Object3D | null;
  axis: THREE.Vector3;
  t: number;
  /** World minute it was knocked down. */
  at: number;
  base: THREE.Quaternion;
  /** Slides along the ground after the hit. */
  vx: number;
  vz: number;
}

/** How long a knocked-down thing stays down (game minutes) before the city fixes it. */
const REPAIR_MIN = 6 * 60;

/**
 * Street furniture that can be knocked over: lamps, signs, benches, bins,
 * hydrants, fences. Falling pieces topple and lie there; the city quietly
 * puts them back hours later, when nobody is looking.
 */
export class Destruction {
  readonly group = new THREE.Group();
  private fallen: Fallen[] = [];
  /** A thing was knocked down; `player` if the player did it. */
  onBreak: ((c: Collider, player: boolean, x: number, z: number) => void) | null = null;
  private tmpQ = new THREE.Quaternion();
  private tmpSet = new Set<Collider>();

  constructor(private app: App) {
    app.scene.add(this.group);
    app.world.vehicles.events.broke = (c, v, speed) => this.knock(c, v.body.vx, v.body.vz, speed, v.occupant === 'player', v);
  }

  /** Knocks a collider over in the direction (dx, dz). */
  knock(c: Collider, dx: number, dz: number, speed: number, player: boolean, v?: Vehicle): void {
    c.dead = true;
    const app = this.app;
    const scene = app.cityScene;
    const fx = app.world.vehicles.fx;
    const d = Math.hypot(dx, dz) || 1;
    const ux = dx / d;
    const uz = dz / d;
    let obj: THREE.Object3D | null = null;
    if (c.prop !== undefined) {
      obj = scene.propCopy(c.prop);
      scene.setPropHidden(c.prop, true);
      if (obj) this.group.add(obj);
    } else if (c.fence !== undefined && c.seg !== undefined) {
      scene.setFenceBroken(c.fence, c.seg, true);
      fx.burst('debris', c.x, 0.6, c.z, 10, 3 + speed * 0.3, 3);
    }
    fx.burst('debris', c.x, 0.5, c.z, 5, 2 + speed * 0.2, 3);
    fx.burst('dust', c.x, 0.2, c.z, 4, 1.5, 0.5);
    const near = Math.hypot(c.x - app.rig.target.x, c.z - app.rig.target.z);
    if (near < 90) app.audio.play(c.brk && c.brk >= 6 ? 'crash' : 'snap', { volume: Math.max(0.15, 1 - near / 90) * 0.8, pitch: 0.9 + Math.random() * 0.3 });
    // Axis to topple about: horizontal, perpendicular to the push.
    const axis = new THREE.Vector3(uz, 0, -ux);
    this.fallen.push({ c, obj, axis, t: 0, at: app.world.minutes, base: obj ? obj.quaternion.clone() : new THREE.Quaternion(), vx: ux * Math.min(6, speed * 0.4), vz: uz * Math.min(6, speed * 0.4) });
    // Hydrants gush.
    if (c.prop !== undefined && app.city.props[c.prop].k === 'hydrant') fx.burst('steam', c.x, 0.6, c.z, 20, 1.5, 6, 1.4);
    void v;
    this.onBreak?.(c, player, c.x, c.z);
  }

  /** Everything breakable within `r` of a blast goes over. */
  blast(x: number, z: number, r: number, player: boolean): void {
    this.tmpSet.clear();
    for (const c of this.app.cityQuery.allNear(x - r, z - r, x + r, z + r, this.tmpSet)) {
      if (c.dead || c.brk === undefined) continue;
      const d = Math.hypot(c.x - x, c.z - z);
      if (d > r) continue;
      if (c.brk > 9 && d > r * 0.5) continue;
      this.knock(c, c.x - x, c.z - z, 10 * (1 - d / r) + 3, player);
    }
  }

  update(dt: number): void {
    const app = this.app;
    const now = app.world.minutes;
    const focus = app.rig.target;
    for (let i = this.fallen.length - 1; i >= 0; i--) {
      const f = this.fallen[i];
      f.t += dt;
      if (f.obj) {
        // Topple: ease to lying flat with a small bounce, sliding a little.
        const u = Math.min(1, f.t / 0.7);
        const ang = (Math.PI / 2) * (u < 1 ? u * u : 1) - (u >= 1 ? Math.max(0, Math.sin((f.t - 0.7) * 14) * 0.12 * Math.exp(-(f.t - 0.7) * 6)) : 0);
        this.tmpQ.setFromAxisAngle(f.axis, ang);
        f.obj.quaternion.copy(this.tmpQ).multiply(f.base);
        if (f.t < 1.5) {
          f.obj.position.x += f.vx * dt;
          f.obj.position.z += f.vz * dt;
          f.vx *= Math.exp(-dt * 3);
          f.vz *= Math.exp(-dt * 3);
        }
      }
      // Repaired once enough time has passed and nobody is near.
      if (now - f.at > REPAIR_MIN && Math.hypot(f.c.x - focus.x, f.c.z - focus.z) > 160) this.restore(i);
    }
  }

  private restore(i: number): void {
    const f = this.fallen[i];
    f.c.dead = false;
    const scene = this.app.cityScene;
    if (f.c.prop !== undefined) scene.setPropHidden(f.c.prop, false);
    if (f.c.fence !== undefined && f.c.seg !== undefined) scene.setFenceBroken(f.c.fence, f.c.seg, false);
    if (f.obj) this.group.remove(f.obj);
    this.fallen.splice(i, 1);
  }

  /** Puts everything back (new game). */
  reset(): void {
    while (this.fallen.length) this.restore(this.fallen.length - 1);
  }

  dispose(): void {
    this.reset();
    this.app.scene.remove(this.group);
    this.app.world.vehicles.events.broke = undefined;
  }
}

export { BREAK_SPEED };

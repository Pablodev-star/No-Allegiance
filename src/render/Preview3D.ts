import * as THREE from 'three';
import { toon } from './Materials';

/**
 * A small turntable for menus: its own low-resolution WebGL canvas scaled up
 * with hard pixels, so the preview matches the game's look. Show any object;
 * it is framed to fit, spun slowly and dropped in with a little bounce.
 */
export class Preview3D {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1, 0.05, 200);
  private turn = new THREE.Group();
  private stand: THREE.Mesh;
  private current: THREE.Object3D | null = null;
  private disposer: (() => void) | null = null;
  private yaw = 0.6;
  private drop = 1;
  private dist = 4;
  private height = 0.5;
  /** Spin speed, rad/s. */
  spin = 0.6;

  constructor(
    w = 200,
    h = 130,
  ) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = w;
    this.canvas.height = h;
    this.canvas.className = 'preview3d';
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, alpha: true, powerPreference: 'low-power' });
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(w, h, false);
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    } catch {
      this.renderer = null;
    }
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.scene.add(new THREE.HemisphereLight(0xbfb4ff, 0x241a3a, 1.3));
    const key = new THREE.DirectionalLight(0xfff0dc, 2.2);
    key.position.set(3, 5, 4);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x2ee6c9, 1.1);
    rim.position.set(-4, 2, -3);
    this.scene.add(rim);
    this.stand = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.06, 0.08, 24), toon({ color: 0x2c2752 }));
    this.stand.position.y = -0.04;
    this.scene.add(this.stand, this.turn);
  }

  get ok(): boolean {
    return !!this.renderer;
  }

  /**
   * Shows an object; `dispose` runs when it is replaced (leave it out for
   * shared meshes such as weapon models).
   */
  show(obj: THREE.Object3D | null, dispose: (() => void) | null = null, fit: THREE.Object3D = obj!): void {
    if (this.current) this.turn.remove(this.current);
    this.disposer?.();
    this.current = obj;
    this.disposer = dispose;
    if (!obj) return;
    obj.position.set(0, 0, 0);
    this.turn.add(obj);
    // Frame it: centre on the stand and pull back to fit.
    // Measure in the turntable's rest pose.
    this.turn.position.set(0, 0, 0);
    this.turn.rotation.set(0, 0, 0);
    this.turn.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(fit);
    const size = box.getSize(new THREE.Vector3());
    const c = box.getCenter(new THREE.Vector3());
    obj.position.set(-c.x, -box.min.y, -c.z);
    const r = Math.max(size.x, size.z) / 2;
    this.stand.scale.set(r * 1.15 + 0.1, 1, r * 1.15 + 0.1);
    const span = Math.max(size.x, size.y * 1.4, size.z);
    this.dist = (span * 0.47) / Math.tan((this.camera.fov * Math.PI) / 360) + 0.2;
    this.height = size.y * 0.45;
    this.drop = 1;
  }

  update(dt: number): void {
    if (!this.renderer) return;
    this.yaw += dt * this.spin;
    this.drop = Math.max(0, this.drop - dt * 3.2);
    const k = this.drop;
    // A small hop as it lands.
    this.turn.position.y = Math.sin(k * Math.PI) * 0.12 * (this.dist / 4) + k * k * 0.3;
    this.turn.rotation.y = this.yaw;
    const pitch = 0.42;
    this.camera.position.set(0, this.height + Math.sin(pitch) * this.dist, Math.cos(pitch) * this.dist);
    this.camera.lookAt(0, this.height * 0.8, 0);
    this.renderer.render(this.scene, this.camera);
  }

  /** Drag to turn it by hand. */
  nudge(d: number): void {
    this.yaw += d;
  }

  dispose(): void {
    this.show(null);
    this.stand.geometry.dispose();
    (this.stand.material as THREE.Material).dispose();
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.forceContextLoss();
      this.renderer = null;
    }
  }
}

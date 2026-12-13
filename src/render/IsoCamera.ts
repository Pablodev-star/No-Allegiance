import * as THREE from 'three';

/**
 * Orthographic camera rig with texel snapping.
 *
 * The camera position is snapped to the low-resolution pixel grid in its own
 * view plane, so static geometry lands on exactly the same pixels every frame
 * (no shimmering/crawling edges). The fractional remainder is handed to the
 * final upscale pass, which shifts the image by sub-pixels on the high-res
 * screen so camera motion still feels perfectly smooth.
 */
export class IsoCamera {
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 1600);
  readonly target = new THREE.Vector3();
  yaw = Math.PI / 4;
  pitch = THREE.MathUtils.degToRad(35);
  /** Visible world height (in world units) of the display area. */
  viewHeight = 60;
  distance = 500;
  /** Sub-pixel remainder in low-res pixels; consumed by the composite pass. */
  readonly subpixel = new THREE.Vector2();
  /** Integer camera position on the pixel grid (keeps dithering world-locked). */
  readonly pixelOrigin = new THREE.Vector2();
  /** Integer pixel shake applied after snapping (keeps shake crisp). */
  readonly shake = new THREE.Vector2();
  pixelSize = 0.1;
  private lowW = 1;
  private lowH = 1;

  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();

  update(lowW: number, lowH: number, margin: number): void {
    this.lowW = lowW;
    this.lowH = lowH;
    const ps = this.viewHeight / lowH;
    this.pixelSize = ps;
    const cam = this.camera;
    const halfW = ((lowW + margin * 2) / 2) * ps;
    const halfH = ((lowH + margin * 2) / 2) * ps;
    cam.left = -halfW;
    cam.right = halfW;
    cam.top = halfH;
    cam.bottom = -halfH;
    cam.near = 1;
    cam.far = this.distance * 2 + 400;
    cam.updateProjectionMatrix();

    const cp = Math.cos(this.pitch);
    const dir = this.tmp.set(Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp);
    cam.position.copy(this.target).addScaledVector(dir, this.distance);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.target);
    cam.updateMatrixWorld();

    this.right.setFromMatrixColumn(cam.matrixWorld, 0);
    this.up.setFromMatrixColumn(cam.matrixWorld, 1);
    const r = cam.position.dot(this.right) / ps;
    const u = cam.position.dot(this.up) / ps;
    const rs = Math.round(r) + this.shake.x;
    const us = Math.round(u) + this.shake.y;
    cam.position.addScaledVector(this.right, (rs - r) * ps).addScaledVector(this.up, (us - u) * ps);
    cam.updateMatrixWorld();
    this.subpixel.set(rs - r - this.shake.x, us - u - this.shake.y);
    this.pixelOrigin.set(rs, us);
  }

  /** Projects a world point to CSS pixels (viewport space). Returns null when behind/outside. */
  worldToScreen(p: THREE.Vector3, cssW: number, cssH: number, out = { x: 0, y: 0, visible: false }): typeof out {
    const v = this.tmp.copy(p).project(this.camera);
    // NDC covers the render target (display + margin on each side).
    const marginW = (this.camera.right - this.camera.left) / this.pixelSize;
    const marginH = (this.camera.top - this.camera.bottom) / this.pixelSize;
    const tx = ((v.x + 1) / 2) * marginW - (marginW - this.lowW) / 2 + this.subpixel.x;
    const ty = ((v.y + 1) / 2) * marginH - (marginH - this.lowH) / 2 + this.subpixel.y;
    out.x = (tx / this.lowW) * cssW;
    out.y = cssH - (ty / this.lowH) * cssH;
    out.visible = v.z > -1 && v.z < 1 && out.x > -50 && out.x < cssW + 50 && out.y > -50 && out.y < cssH + 50;
    return out;
  }

  /** Where a CSS pixel lands on the horizontal plane at height `y` (inverse of worldToScreen). */
  screenToGround(cssX: number, cssY: number, cssW: number, cssH: number, y = 0, out = new THREE.Vector3()): THREE.Vector3 {
    const marginW = (this.camera.right - this.camera.left) / this.pixelSize;
    const marginH = (this.camera.top - this.camera.bottom) / this.pixelSize;
    const tx = (cssX / cssW) * this.lowW;
    const ty = ((cssH - cssY) / cssH) * this.lowH;
    const nx = ((tx - this.subpixel.x + (marginW - this.lowW) / 2) / marginW) * 2 - 1;
    const ny = ((ty - this.subpixel.y + (marginH - this.lowH) / 2) / marginH) * 2 - 1;
    const p = this.tmp.set(nx, ny, -1).unproject(this.camera);
    const d = this.camera.getWorldDirection(new THREE.Vector3());
    const t = Math.abs(d.y) > 1e-6 ? (y - p.y) / d.y : 0;
    return out.set(p.x + d.x * t, y, p.z + d.z * t);
  }

  /** Converts a screen-space direction (x right, y up) to a world XZ direction for this yaw. */
  screenToWorldDir(x: number, y: number, out = new THREE.Vector2()): THREE.Vector2 {
    // Forward on the ground is the direction the camera looks at, projected.
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw);
    const rz = -Math.sin(this.yaw);
    return out.set(rx * x + fx * y, rz * x + fz * y);
  }
}

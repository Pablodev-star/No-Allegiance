import * as THREE from 'three';

const MAX = 4096;

/**
 * Tyre marks on the ground: a ring buffer of quads. Each wheel that slides
 * lays a strip from its last position; old marks are overwritten and fade.
 */
export class Skidmarks {
  readonly mesh: THREE.Mesh;
  private pos: Float32Array;
  private alpha: Float32Array;
  private head = 0;
  private geo: THREE.BufferGeometry;
  private last = new Map<string, { x: number; z: number; y: number; nx: number; nz: number }>();
  private dirty = false;

  constructor() {
    this.geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(MAX * 4 * 3);
    this.alpha = new Float32Array(MAX * 4);
    const idx = new Uint32Array(MAX * 6);
    for (let i = 0; i < MAX; i++) {
      const v = i * 4;
      idx.set([v, v + 1, v + 2, v, v + 2, v + 3], i * 6);
    }
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setIndex(new THREE.BufferAttribute(idx, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      vertexShader: `attribute float alpha; varying float vA; void main(){ vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `varying float vA; void main(){ if (vA < 0.01) discard; gl_FragColor = vec4(0.05, 0.045, 0.05, vA * 0.8); }`,
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
  }

  /**
   * Adds the stretch from the wheel's previous point to (x, z). Call every frame
   * for every wheel; `strength` 0 breaks the strip.
   */
  wheel(key: string, x: number, z: number, y: number, width: number, strength: number): void {
    const prev = this.last.get(key);
    if (strength <= 0.05) {
      if (prev) this.last.delete(key);
      return;
    }
    if (!prev) {
      this.last.set(key, { x, z, y, nx: 0, nz: 0 });
      return;
    }
    const dx = x - prev.x;
    const dz = z - prev.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.25) return;
    if (len > 4) {
      // Teleported or very fast between frames: restart the strip.
      this.last.set(key, { x, z, y, nx: 0, nz: 0 });
      return;
    }
    const nx = (-dz / len) * width * 0.5;
    const nz = (dx / len) * width * 0.5;
    const pnx = prev.nx || nx;
    const pnz = prev.nz || nz;
    const i = this.head;
    this.head = (this.head + 1) % MAX;
    const o = i * 12;
    const y0 = prev.y + 0.115;
    const y1 = y + 0.115;
    this.pos.set([prev.x - pnx, y0, prev.z - pnz, prev.x + pnx, y0, prev.z + pnz, x + nx, y1, z + nz, x - nx, y1, z - nz], o);
    const a = Math.min(1, strength);
    this.alpha.set([a, a, a, a], i * 4);
    this.last.set(key, { x, z, y, nx, nz });
    this.dirty = true;
  }

  /** Slowly fades all marks (call with world dt). */
  update(dt: number): void {
    // Fade a slice of the buffer each frame: marks last a few in-game hours.
    const k = Math.exp(-dt / 600);
    const a = this.alpha;
    let any = false;
    for (let i = 0; i < a.length; i++) {
      if (a[i] > 0) {
        a[i] = a[i] * k < 0.02 ? 0 : a[i] * k;
        any = true;
      }
    }
    if (any || this.dirty) {
      (this.geo.getAttribute('alpha') as THREE.BufferAttribute).needsUpdate = true;
      (this.geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      this.dirty = false;
    }
  }

  clear(): void {
    this.alpha.fill(0);
    this.last.clear();
    this.dirty = true;
  }
}

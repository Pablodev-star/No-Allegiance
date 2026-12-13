import * as THREE from 'three';
import { FX_LAYER } from '../PixelRenderer';

export type ParticleKind = 'smoke' | 'darkSmoke' | 'dust' | 'fire' | 'spark' | 'debris' | 'flash' | 'steam';

interface Def {
  additive: boolean;
  life: [number, number];
  size: [number, number];
  grow: number;
  rise: number;
  gravity: number;
  drag: number;
  c0: number;
  c1: number;
}

const DEFS: Record<ParticleKind, Def> = {
  smoke: { additive: false, life: [0.9, 1.8], size: [0.5, 0.9], grow: 1.6, rise: 0.9, gravity: 0, drag: 1.6, c0: 0xe8e6e2, c1: 0xb8b6b4 },
  darkSmoke: { additive: false, life: [1.6, 3.2], size: [0.7, 1.2], grow: 1.3, rise: 1.8, gravity: 0, drag: 1.2, c0: 0x3a3634, c1: 0x6a6664 },
  dust: { additive: false, life: [0.6, 1.2], size: [0.4, 0.7], grow: 1.4, rise: 0.3, gravity: 0, drag: 2.5, c0: 0xc8b48c, c1: 0xb0a080 },
  steam: { additive: false, life: [0.8, 1.4], size: [0.35, 0.6], grow: 1.5, rise: 1.2, gravity: 0, drag: 2, c0: 0xf4f4f4, c1: 0xd8d8d8 },
  fire: { additive: true, life: [0.35, 0.8], size: [0.5, 0.95], grow: -0.6, rise: 2.6, gravity: 0, drag: 2, c0: 0xffe27a, c1: 0xd8401a },
  spark: { additive: true, life: [0.2, 0.5], size: [0.1, 0.16], grow: -0.1, rise: 0, gravity: 14, drag: 0.6, c0: 0xfff2a8, c1: 0xff8a2a },
  debris: { additive: false, life: [1.2, 2.2], size: [0.12, 0.22], grow: 0, rise: 0, gravity: 14, drag: 0.4, c0: 0x2a2a2e, c1: 0x2a2a2e },
  flash: { additive: true, life: [0.18, 0.28], size: [6, 9], grow: 2, rise: 0, gravity: 0, drag: 0, c0: 0xfff6d8, c1: 0xff9a3a },
};

const MAX = 2400;

class Pool {
  readonly points: THREE.Points;
  private pos = new Float32Array(MAX * 3);
  private col = new Float32Array(MAX * 3);
  private size = new Float32Array(MAX);
  private alpha = new Float32Array(MAX);
  private vel = new Float32Array(MAX * 3);
  private life = new Float32Array(MAX);
  private age = new Float32Array(MAX);
  private base = new Float32Array(MAX);
  private kind: ParticleKind[] = new Array(MAX).fill('smoke');
  private next = 0;
  private live = 0;
  private c0 = new THREE.Color();
  private c1 = new THREE.Color();
  private geo = new THREE.BufferGeometry();

  constructor(additive: boolean) {
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const uniforms = { uScale: { value: 1 } };
    const mat = new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: `
        attribute float size; attribute float alpha; attribute vec3 color;
        uniform float uScale; varying vec3 vC; varying float vA;
        void main(){
          vC = color; vA = alpha;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = max(1.0, floor(size * projectionMatrix[1][1] * uScale * 0.5));
        }`,
      fragmentShader: `
        varying vec3 vC; varying float vA;
        void main(){
          vec2 d = gl_PointCoord - 0.5;
          if (dot(d, d) > 0.25 || vA < 0.01) discard;
          gl_FragColor = vec4(vC, vA);
        }`,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    this.points.layers.set(FX_LAYER);
    this.points.onBeforeRender = (r) => {
      const rt = r.getRenderTarget();
      uniforms.uScale.value = rt ? rt.height : r.domElement.height;
    };
  }

  emit(k: ParticleKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, scale: number): void {
    const d = DEFS[k];
    const i = this.next;
    this.next = (this.next + 1) % MAX;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy + d.rise, vz], i * 3);
    this.life[i] = d.life[0] + Math.random() * (d.life[1] - d.life[0]);
    this.age[i] = 0;
    this.base[i] = (d.size[0] + Math.random() * (d.size[1] - d.size[0])) * scale;
    this.kind[i] = k;
    this.live = MAX;
  }

  update(dt: number): void {
    if (this.live === 0) return;
    let any = false;
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) {
        this.alpha[i] = 0;
        continue;
      }
      any = true;
      const d = DEFS[this.kind[i]];
      this.age[i] += dt;
      const t = this.age[i] / this.life[i];
      if (t >= 1) {
        this.life[i] = 0;
        this.alpha[i] = 0;
        continue;
      }
      const o = i * 3;
      const drag = Math.exp(-d.drag * dt);
      this.vel[o] *= drag;
      this.vel[o + 2] *= drag;
      this.vel[o + 1] = this.vel[o + 1] * drag - d.gravity * dt;
      this.pos[o] += this.vel[o] * dt;
      this.pos[o + 1] += this.vel[o + 1] * dt;
      this.pos[o + 2] += this.vel[o + 2] * dt;
      if (this.pos[o + 1] < 0.05 && d.gravity > 0) {
        this.pos[o + 1] = 0.05;
        this.vel[o + 1] *= -0.3;
        this.vel[o] *= 0.6;
        this.vel[o + 2] *= 0.6;
      }
      this.size[i] = Math.max(0.05, this.base[i] * (1 + d.grow * t));
      this.c0.setHex(d.c0);
      this.c1.setHex(d.c1);
      this.c0.lerp(this.c1, t);
      this.col[o] = this.c0.r;
      this.col[o + 1] = this.c0.g;
      this.col[o + 2] = this.c0.b;
      this.alpha[i] = (d.additive ? 1 - t : Math.min(1, t * 6) * (1 - t)) * (this.kind[i] === 'darkSmoke' ? 0.9 : 0.75);
    }
    if (!any) this.live = 0;
    for (const n of ['position', 'color', 'size', 'alpha']) (this.geo.getAttribute(n) as THREE.BufferAttribute).needsUpdate = true;
  }
}

/** Smoke, fire, sparks and explosions for vehicles. */
export class Particles {
  readonly group = new THREE.Group();
  private normal = new Pool(false);
  private glow = new Pool(true);

  constructor() {
    this.group.add(this.normal.points, this.glow.points);
  }

  emit(k: ParticleKind, x: number, y: number, z: number, vx = 0, vy = 0, vz = 0, scale = 1): void {
    (DEFS[k].additive ? this.glow : this.normal).emit(k, x, y, z, vx, vy, vz, scale);
  }

  /** A burst of `n` particles with random velocity up to `spread`. */
  burst(k: ParticleKind, x: number, y: number, z: number, n: number, spread: number, up = 0, scale = 1): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = Math.random() * spread;
      this.emit(k, x + (Math.random() - 0.5) * 0.4, y, z + (Math.random() - 0.5) * 0.4, Math.cos(a) * s, up * (0.5 + Math.random()), Math.sin(a) * s, scale);
    }
  }

  update(dt: number): void {
    this.normal.update(dt);
    this.glow.update(dt);
  }
}

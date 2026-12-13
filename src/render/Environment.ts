import * as THREE from 'three';
import { FX_LAYER } from './PixelRenderer';
import type { EnvState } from './CityScene';
import { clamp, lerp, wrap } from '@/core/math';

export type WeatherType = 'clear' | 'cloudy' | 'rain' | 'storm' | 'fog';

export const WEATHER_LABELS: Record<WeatherType, string> = {
  clear: 'Clear',
  cloudy: 'Overcast',
  rain: 'Rain',
  storm: 'Thunderstorm',
  fog: 'Sea Fog',
};

interface WeatherParams {
  cloud: number;
  rain: number;
  fog: number;
  storm: number;
  wind: number;
}

const WEATHER: Record<WeatherType, WeatherParams> = {
  clear: { cloud: 0.2, rain: 0, fog: 0, storm: 0, wind: 0.2 },
  cloudy: { cloud: 0.85, rain: 0, fog: 0.15, storm: 0, wind: 0.4 },
  rain: { cloud: 1, rain: 0.65, fog: 0.3, storm: 0, wind: 0.5 },
  storm: { cloud: 1, rain: 1, fog: 0.35, storm: 1, wind: 1 },
  fog: { cloud: 0.5, rain: 0, fog: 1, storm: 0, wind: 0.1 },
};

interface Key {
  h: number;
  sun: number;
  sunI: number;
  sky: number;
  ground: number;
  hemiI: number;
  fog: number;
  tint: [number, number, number];
  night: number;
}

const KEYS: Key[] = [
  { h: 0, sun: 0x7d8fe0, sunI: 0.42, sky: 0x2c3268, ground: 0x1c1530, hemiI: 0.75, fog: 0x141433, tint: [0.78, 0.84, 1.12], night: 1 },
  { h: 4.8, sun: 0x8088c8, sunI: 0.3, sky: 0x3b3470, ground: 0x221a38, hemiI: 0.7, fog: 0x2a2450, tint: [0.86, 0.84, 1.06], night: 0.9 },
  { h: 6.4, sun: 0xff9a6b, sunI: 0.95, sky: 0xf0a8b0, ground: 0x5a4a66, hemiI: 0.75, fog: 0xe6a89a, tint: [1.08, 0.95, 0.95], night: 0.25 },
  { h: 8.5, sun: 0xffe4bf, sunI: 1.35, sky: 0x9fd0ff, ground: 0x7a6a58, hemiI: 0.98, fog: 0xbcdaf2, tint: [1.02, 1, 0.98], night: 0 },
  { h: 12, sun: 0xfff6e8, sunI: 1.5, sky: 0xa8d8ff, ground: 0x8a7a60, hemiI: 1.05, fog: 0xcce6fa, tint: [1, 1, 1], night: 0 },
  { h: 16, sun: 0xffe6bd, sunI: 1.42, sky: 0x9ec8f2, ground: 0x857058, hemiI: 1.02, fog: 0xc4dcf0, tint: [1.02, 0.99, 0.96], night: 0 },
  { h: 18.4, sun: 0xffa050, sunI: 1.25, sky: 0xffbc8a, ground: 0x6a4a50, hemiI: 0.92, fog: 0xf2a878, tint: [1.12, 0.98, 0.86], night: 0.08 },
  { h: 19.6, sun: 0xff5e78, sunI: 0.7, sky: 0x8c5ca8, ground: 0x3a2a4c, hemiI: 0.75, fog: 0x6c4c88, tint: [1.02, 0.86, 1.06], night: 0.6 },
  { h: 21, sun: 0x7d8fe0, sunI: 0.42, sky: 0x2c3268, ground: 0x1c1530, hemiI: 0.75, fog: 0x161638, tint: [0.8, 0.85, 1.12], night: 1 },
  { h: 24, sun: 0x7d8fe0, sunI: 0.42, sky: 0x2c3268, ground: 0x1c1530, hemiI: 0.75, fog: 0x141433, tint: [0.78, 0.84, 1.12], night: 1 },
];

const tmpA = new THREE.Color();
const tmpB = new THREE.Color();

function sample(hour: number): { sun: THREE.Color; sky: THREE.Color; ground: THREE.Color; fog: THREE.Color; tint: THREE.Color; sunI: number; hemiI: number; night: number } {
  const h = wrap(hour, 24);
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1].h <= h) i++;
  const a = KEYS[i];
  const b = KEYS[i + 1];
  const t = clamp((h - a.h) / (b.h - a.h), 0, 1);
  const mix = (x: number, y: number) => new THREE.Color(tmpA.set(x)).lerp(tmpB.set(y), t);
  return {
    sun: mix(a.sun, b.sun),
    sky: mix(a.sky, b.sky),
    ground: mix(a.ground, b.ground),
    fog: mix(a.fog, b.fog),
    tint: new THREE.Color(lerp(a.tint[0], b.tint[0], t), lerp(a.tint[1], b.tint[1], t), lerp(a.tint[2], b.tint[2], t)),
    sunI: lerp(a.sunI, b.sunI, t),
    hemiI: lerp(a.hemiI, b.hemiI, t),
    night: lerp(a.night, b.night, t),
  };
}

export interface EnvironmentEvents {
  onLightning?: (distance: number) => void;
}

export class Environment {
  readonly hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
  readonly sun = new THREE.DirectionalLight(0xffffff, 1.5);
  /** Hours, 0..24. */
  hour = 18;
  timeScale = 0; // game hours per real second
  weather: WeatherType = 'clear';
  private w: WeatherParams = { ...WEATHER.clear };
  weatherBlendSpeed = 0.25;
  readonly state: EnvState = {
    night: 0,
    wet: 0,
    time: 0,
    sunColor: new THREE.Color(),
    skyColor: new THREE.Color(),
    fogColor: new THREE.Color(),
    fogNear: 400,
    fogFar: 900,
    cloud: 0,
    wind: new THREE.Vector2(3, 1),
  };
  readonly grade = { tint: new THREE.Color(1, 1, 1), saturation: 1.05, contrast: 1.05 };
  flash = 0;
  private lightningTimer = 6;
  private flashSeq: number[] = [];
  private rain: THREE.LineSegments;
  private rainPos: Float32Array;
  private rainSeed: Float32Array;
  private splashes: THREE.Points;
  private splashPos: Float32Array;
  readonly fog = new THREE.Fog(0x000000, 400, 900);
  particleDensity = 1;
  shadowMapSize = 2048;
  private readonly focus = new THREE.Vector3();
  private readonly RAIN_N = 3600;
  private readonly SPLASH_N = 420;
  private readonly LEAF_N = 160;
  private leaves: THREE.Points;
  private leafPos: Float32Array;
  private leafSeed: Float32Array;
  private bolt: THREE.LineSegments;
  private boltPos: Float32Array;
  private boltLife = 0;
  /** Gusts: current strength multiplier and the slowly turning wind heading. */
  private gust = 1;
  private gustTarget = 1;
  private gustTimer = 0;
  private windAngle = 0.35;
  /** 0..1 how strong the wind is right now (gusts included), for other systems. */
  windNow = 0;

  constructor(private scene: THREE.Scene, private events: EnvironmentEvents = {}) {
    scene.add(this.hemi);
    scene.add(this.sun);
    scene.add(this.sun.target);
    scene.fog = this.fog;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(this.shadowMapSize, this.shadowMapSize);
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.04;

    this.rainPos = new Float32Array(this.RAIN_N * 6);
    this.rainSeed = new Float32Array(this.RAIN_N * 3);
    for (let i = 0; i < this.RAIN_N; i++) {
      this.rainSeed[i * 3] = Math.random();
      this.rainSeed[i * 3 + 1] = Math.random();
      this.rainSeed[i * 3 + 2] = Math.random();
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0xb8c8e8, transparent: true, opacity: 0.55, fog: false, depthWrite: false }));
    this.rain.frustumCulled = false;
    this.rain.layers.set(FX_LAYER);
    scene.add(this.rain);
    this.splashPos = new Float32Array(this.SPLASH_N * 3);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(this.splashPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.splashes = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xdde8ff, size: 1, sizeAttenuation: false, transparent: true, opacity: 0.7, fog: false, depthWrite: false }));
    this.splashes.frustumCulled = false;
    this.splashes.layers.set(FX_LAYER);
    scene.add(this.splashes);

    // Leaves and litter blown along by strong wind.
    this.leafPos = new Float32Array(this.LEAF_N * 3);
    this.leafSeed = new Float32Array(this.LEAF_N * 3);
    for (let i = 0; i < this.leafSeed.length; i++) this.leafSeed[i] = Math.random();
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(this.leafPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.leaves = new THREE.Points(lg, new THREE.PointsMaterial({ color: 0x8a9a4a, size: 2, sizeAttenuation: false, transparent: true, opacity: 0.85, depthWrite: false }));
    this.leaves.frustumCulled = false;
    this.leaves.layers.set(FX_LAYER);
    scene.add(this.leaves);

    // Lightning bolt: a jagged line from the clouds to the ground.
    this.boltPos = new Float32Array(48 * 6);
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.BufferAttribute(this.boltPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.bolt = new THREE.LineSegments(bg, new THREE.LineBasicMaterial({ color: 0xf4f0ff, transparent: true, opacity: 1, fog: false, depthWrite: false, toneMapped: false }));
    this.bolt.frustumCulled = false;
    this.bolt.layers.set(FX_LAYER);
    this.bolt.visible = false;
    scene.add(this.bolt);
  }

  /** Builds a forked bolt striking near a point. */
  private strike(focus: THREE.Vector3, viewHeight: number): void {
    const p = this.boltPos;
    p.fill(0);
    let n = 0;
    const seg = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
      if (n >= 48) return;
      p.set([x0, y0, z0, x1, y1, z1], n * 6);
      n++;
    };
    const a = Math.random() * Math.PI * 2;
    const d = viewHeight * (0.4 + Math.random() * 0.8);
    let x = focus.x + Math.cos(a) * d;
    let z = focus.z + Math.sin(a) * d;
    let y = 90;
    const steps = 22;
    for (let i = 0; i < steps; i++) {
      const ny = y - 90 / steps;
      const nx = x + (Math.random() - 0.5) * 6;
      const nz = z + (Math.random() - 0.5) * 6;
      seg(x, y, z, nx, ny, nz);
      // Forks.
      if (i > 3 && i < steps - 4 && Math.random() < 0.18) {
        let fx = nx;
        let fy = ny;
        let fz = nz;
        for (let k = 0; k < 4; k++) {
          const gx = fx + (Math.random() - 0.5) * 7;
          const gy = fy - 3 - Math.random() * 3;
          const gz = fz + (Math.random() - 0.5) * 7;
          seg(fx, fy, fz, gx, gy, gz);
          fx = gx;
          fy = gy;
          fz = gz;
        }
      }
      x = nx;
      y = ny;
      z = nz;
    }
    (this.bolt.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    this.boltLife = 0.22;
  }

  setWeather(w: WeatherType, instant = false): void {
    this.weather = w;
    if (instant) this.w = { ...WEATHER[w] };
  }

  setShadowQuality(q: 'off' | 'low' | 'high'): void {
    this.sun.castShadow = q !== 'off';
    const size = q === 'low' ? 1024 : 2048;
    if (size !== this.shadowMapSize) {
      this.shadowMapSize = size;
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
  }

  get params(): Readonly<WeatherParams> {
    return this.w;
  }

  get isNight(): boolean {
    return this.state.night > 0.5;
  }

  /** Normalised levels for the ambience mixer. */
  ambience(): { rain: number; waves: number; city: number; wind: number } {
    return { rain: this.w.rain, waves: 0.55, city: 0.35 + (1 - this.state.night) * 0.3, wind: this.w.wind * 0.6 + this.w.storm * 0.4 };
  }

  update(dt: number, focus: THREE.Vector3, camDistance: number, viewHeight: number, reduceFlashing: boolean): void {
    const st = this.state;
    st.time += dt;
    this.hour = wrap(this.hour + dt * this.timeScale, 24);
    this.focus.copy(focus);

    // Blend weather.
    const target = WEATHER[this.weather];
    const k = 1 - Math.exp(-this.weatherBlendSpeed * dt);
    for (const key of Object.keys(target) as (keyof WeatherParams)[]) this.w[key] = lerp(this.w[key], target[key], k);
    const w = this.w;
    st.wet = clamp(st.wet + (w.rain > 0.1 ? dt * 0.08 : -dt * 0.02), 0, 1);
    st.cloud = w.cloud;
    this.gustTimer -= dt;
    if (this.gustTimer <= 0) {
      this.gustTimer = 1.5 + Math.random() * 4;
      this.gustTarget = 0.6 + Math.random() * (0.6 + w.wind * 0.9);
    }
    this.gust += (this.gustTarget - this.gust) * Math.min(1, dt * 0.8);
    this.windAngle += (Math.random() - 0.5) * dt * 0.05;
    const ws = (3 + w.wind * 13) * this.gust;
    st.wind.set(Math.cos(this.windAngle) * ws, Math.sin(this.windAngle) * ws);
    this.windNow = clamp((ws - 3) / 18, 0, 1);

    // Time of day.
    const s = sample(this.hour);
    const overcast = w.cloud * 0.55 + w.rain * 0.15 + w.storm * 0.25;
    st.night = s.night;
    const grey = new THREE.Color(0x8a8f9c).multiplyScalar(1 - s.night * 0.7);
    this.sun.color.copy(s.sun).lerp(grey, overcast * 0.6);
    this.sun.intensity = s.sunI * (1 - overcast * 0.6) * (1 - w.fog * 0.3);
    this.hemi.color.copy(s.sky).lerp(grey, overcast * 0.5);
    this.hemi.groundColor.copy(s.ground);
    this.hemi.intensity = s.hemiI * (1 + overcast * 0.25);
    st.sunColor.copy(this.sun.color);
    st.skyColor.copy(this.hemi.color);

    const fogGrey = new THREE.Color(0xa8b0bc).multiplyScalar(1 - s.night * 0.75);
    st.fogColor.copy(s.fog).lerp(fogGrey, Math.min(1, overcast * 0.7 + w.fog * 0.6));
    st.fogNear = camDistance - 30 + (1 - w.fog) * 60;
    st.fogFar = camDistance + 110 + (1 - w.fog) * 650;
    this.fog.color.copy(st.fogColor);
    this.fog.near = st.fogNear;
    this.fog.far = st.fogFar;
    this.scene.background = st.fogColor;

    this.grade.tint.copy(s.tint).lerp(new THREE.Color(0.92, 0.95, 1), overcast * 0.6);
    this.grade.saturation = 1.08 - overcast * 0.3 - w.fog * 0.2;
    this.grade.contrast = 1.06 - w.fog * 0.12;

    // Sun / moon direction. Day: east → south → west. Night: a fixed moon.
    const dayT = (this.hour - 6) / 13.5;
    let dir: THREE.Vector3;
    if (dayT > 0 && dayT < 1) {
      const elev = Math.max(0.2, Math.sin(dayT * Math.PI)) * 1.05;
      const az = lerp(-0.35, Math.PI + 0.35, dayT);
      dir = new THREE.Vector3(Math.cos(az), elev, Math.sin(az) * 0.6 + 0.45).normalize();
    } else {
      dir = new THREE.Vector3(-0.35, 0.85, 0.55).normalize();
    }

    // Stable shadows: snap the light's position to the shadow texel grid.
    const S = clamp(viewHeight * 1.25, 40, 280);
    const cam = this.sun.shadow.camera;
    cam.left = -S;
    cam.right = S;
    cam.top = S;
    cam.bottom = -S;
    cam.near = 1;
    cam.far = 900;
    cam.updateProjectionMatrix();
    const texel = (2 * S) / this.shadowMapSize;
    const lightRight = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize();
    if (lightRight.lengthSq() < 1e-4) lightRight.set(1, 0, 0);
    const lightUp = new THREE.Vector3().crossVectors(dir, lightRight).normalize();
    const r = focus.dot(lightRight);
    const u = focus.dot(lightUp);
    const fwd = focus.dot(dir);
    const snapped = new THREE.Vector3()
      .addScaledVector(lightRight, Math.round(r / texel) * texel)
      .addScaledVector(lightUp, Math.round(u / texel) * texel)
      .addScaledVector(dir, fwd);
    this.sun.target.position.copy(snapped);
    this.sun.position.copy(snapped).addScaledVector(dir, 400);
    this.sun.target.updateMatrixWorld();

    // Lightning.
    this.flash = Math.max(0, this.flash - dt * 4);
    if (this.flashSeq.length) {
      this.flashSeq[0] -= dt;
      if (this.flashSeq[0] <= 0) {
        this.flashSeq.shift();
        this.flash = reduceFlashing ? 0.08 : 0.55;
      }
    }
    if (w.storm > 0.5) {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.lightningTimer = 4 + Math.random() * 9;
        this.flashSeq = [0, 0.12, 0.3 + Math.random() * 0.2];
        this.events.onLightning?.(Math.random());
        if (!reduceFlashing && Math.random() < 0.7) this.strike(focus, viewHeight);
      }
    }
    this.hemi.intensity += this.flash * 2;

    this.boltLife -= dt;
    this.bolt.visible = this.boltLife > 0 && !reduceFlashing;
    (this.bolt.material as THREE.LineBasicMaterial).opacity = clamp(this.boltLife / 0.1, 0, 1);

    this.updateRain(dt, focus, viewHeight);
    this.updateLeaves(dt, focus, viewHeight);
  }

  private updateLeaves(dt: number, focus: THREE.Vector3, viewHeight: number): void {
    const level = clamp((this.windNow - 0.35) * 2, 0, 1) * (1 - this.state.night * 0.5) * this.particleDensity;
    const active = Math.floor(this.LEAF_N * level);
    const area = clamp(viewHeight * 1.5, 40, 220);
    const t = this.state.time;
    const wx = this.state.wind.x;
    const wz = this.state.wind.y;
    for (let i = 0; i < this.LEAF_N; i++) {
      const o = i * 3;
      if (i >= active) {
        this.leafPos[o + 1] = -100;
        continue;
      }
      const a = this.leafSeed[o];
      const b = this.leafSeed[o + 1];
      const c = this.leafSeed[o + 2];
      const sp = 0.5 + c * 0.6;
      this.leafPos[o] = focus.x + (wrap(a * area + t * wx * sp - focus.x, area) - area / 2);
      this.leafPos[o + 2] = focus.z + (wrap(b * area + t * wz * sp - focus.z, area) - area / 2);
      this.leafPos[o + 1] = 0.4 + Math.abs(Math.sin(t * (2 + c * 3) + a * 20)) * (1 + c * 3);
    }
    (this.leaves.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    this.leaves.visible = active > 0;
    void dt;
  }

  private updateRain(dt: number, focus: THREE.Vector3, viewHeight: number): void {
    const level = this.w.rain * this.particleDensity;
    const active = Math.floor(this.RAIN_N * level);
    const area = clamp(viewHeight * 1.6, 40, 260);
    const height = 50;
    const t = this.state.time;
    const windX = this.state.wind.x * 0.06;
    const windZ = this.state.wind.y * 0.06;
    for (let i = 0; i < this.RAIN_N; i++) {
      const o = i * 6;
      if (i >= active) {
        this.rainPos.fill(0, o, o + 6);
        continue;
      }
      const sx = this.rainSeed[i * 3];
      const sz = this.rainSeed[i * 3 + 1];
      const sy = this.rainSeed[i * 3 + 2];
      const fall = (sy + t * (0.9 + sx * 0.4) * (0.8 + this.w.rain * 0.5)) % 1;
      const y = height * (1 - fall);
      const x = focus.x + (wrap(sx * area + y * windX - focus.x, area) - area / 2);
      const z = focus.z + (wrap(sz * area + y * windZ - focus.z, area) - area / 2);
      this.rainPos[o] = x;
      this.rainPos[o + 1] = y;
      this.rainPos[o + 2] = z;
      const len = 1.6 + this.w.rain * 1.6;
      this.rainPos[o + 3] = x - windX * len;
      this.rainPos[o + 4] = y - len;
      this.rainPos[o + 5] = z - windZ * len;
    }
    (this.rain.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    this.rain.visible = active > 0;

    const splashActive = Math.floor(this.SPLASH_N * level);
    for (let i = 0; i < this.SPLASH_N; i++) {
      const o = i * 3;
      if (i >= splashActive) {
        this.splashPos[o + 1] = -100;
        continue;
      }
      if (Math.random() < dt * (8 + this.w.rain * 10)) {
        this.splashPos[o] = focus.x + (Math.random() - 0.5) * area;
        this.splashPos[o + 1] = 0.15;
        this.splashPos[o + 2] = focus.z + (Math.random() - 0.5) * area;
      }
    }
    (this.splashes.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    this.splashes.visible = splashActive > 0;
    void dt;
  }
}

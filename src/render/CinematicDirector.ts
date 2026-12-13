import * as THREE from 'three';
import type { IsoCamera } from './IsoCamera';
import type { Environment, WeatherType } from './Environment';
import { DISTRICTS, type CityData, type DistrictId } from '@/world/CityData';
import { easeInOutCubic } from '@/core/math';

export interface Mood {
  hour: number;
  weather: WeatherType;
  /** In-game hours per real second (time-lapse). */
  timelapse?: number;
}

export interface Shot {
  district: DistrictId;
  caption: string;
  from: THREE.Vector3;
  to: THREE.Vector3;
  yaw: number;
  pitch: number;
  viewHeight: number;
  duration: number;
  mood?: Mood;
  /** Track one of the city's cars instead of panning. */
  followCar?: number;
}

const DEG = Math.PI / 180;
const ISO = [45 * DEG, 135 * DEG, 225 * DEG, 315 * DEG];

export const MOODS: Mood[] = [
  { hour: 18.3, weather: 'clear', timelapse: 0.12 },
  { hour: 21.8, weather: 'clear' },
  { hour: 12.5, weather: 'clear' },
  { hour: 16, weather: 'rain' },
  { hour: 23, weather: 'storm' },
  { hour: 7, weather: 'fog' },
  { hour: 6.2, weather: 'clear', timelapse: 0.18 },
  { hour: 19.2, weather: 'cloudy', timelapse: 0.1 },
  { hour: 1.5, weather: 'rain' },
  { hour: 10, weather: 'cloudy' },
];

/**
 * Plays an endless sequence of slow, texel-snapped camera moves over the city
 * for the main menu (and scripted sequences for the intro). Every cut is
 * hidden behind a dithered pixel transition and may change weather and time.
 */
export class CinematicDirector {
  shots: Shot[] = [];
  private index = -1;
  private t = 0;
  private moodIndex = 0;
  /** 0..1 fade amount for the renderer. */
  fade = 1;
  fadeType = 0;
  private fadingOut = false;
  current: Shot | null = null;
  onShot?: (shot: Shot, mood: Mood | null) => void;
  /** When set, plays these shots once in order instead of looping the reel. */
  private script: Shot[] | null = null;
  private scriptDone?: () => void;
  autoMood = true;
  /** Finds (and keeps) a moving vehicle near a point for car-following shots. */
  follow?: (near: THREE.Vector3, fresh: boolean) => THREE.Vector3 | null;

  constructor(
    private rig: IsoCamera,
    private env: Environment,
    city: CityData,
  ) {
    this.shots = buildReel(city);
    // Shuffle deterministically-ish so each visit feels fresh.
    for (let i = this.shots.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.shots[i], this.shots[j]] = [this.shots[j], this.shots[i]];
    }
    this.moodIndex = Math.floor(Math.random() * MOODS.length);
  }

  start(): void {
    this.script = null;
    this.index = -1;
    this.next(true);
  }

  playScript(shots: Shot[], done?: () => void): void {
    this.script = shots;
    this.scriptDone = done;
    this.index = -1;
    this.next(true);
  }

  /** Builds a shot that frames a district (used by the intro). */
  districtShot(id: DistrictId, duration: number, yawIndex = 0, mood?: Mood): Shot {
    const d = DISTRICTS[id];
    const c = new THREE.Vector3(d.label.x, 0, d.label.z);
    const dir = new THREE.Vector3(Math.cos(ISO[yawIndex] + Math.PI / 2), 0, -Math.sin(ISO[yawIndex] + Math.PI / 2));
    return {
      district: id,
      caption: d.name,
      from: c.clone().addScaledVector(dir, -18),
      to: c.clone().addScaledVector(dir, 18),
      yaw: ISO[yawIndex],
      pitch: 34 * DEG,
      viewHeight: 120,
      duration,
      mood,
    };
  }

  private next(immediate = false): void {
    const list = this.script ?? this.shots;
    this.index++;
    if (this.script && this.index >= list.length) {
      const done = this.scriptDone;
      this.script = null;
      this.scriptDone = undefined;
      this.index = 0;
      done?.();
      return;
    }
    this.index %= list.length;
    const shot = list[this.index];
    this.current = shot;
    this.t = 0;
    let mood: Mood | null = shot.mood ?? null;
    if (!mood && this.autoMood && (immediate || Math.random() < 0.7)) {
      this.moodIndex = (this.moodIndex + 1 + Math.floor(Math.random() * 2)) % MOODS.length;
      mood = MOODS[this.moodIndex];
    }
    if (mood) {
      this.env.hour = mood.hour;
      this.env.setWeather(mood.weather, true);
      this.env.timeScale = mood.timelapse ?? 0.01;
    }
    this.fadeType = (this.fadeType + 1) % 2;
    this.onShot?.(shot, mood);
    this.apply(0);
  }

  private apply(p: number): void {
    const s = this.current;
    if (!s) return;
    const r = this.rig;
    const car = s.followCar !== undefined ? this.follow?.(r.target, p === 0) : null;
    if (car) {
      r.target.lerp(car, 0.06);
    } else {
      r.target.lerpVectors(s.from, s.to, easeInOutCubic(p) * 0.15 + p * 0.85);
    }
    r.yaw = s.yaw;
    r.pitch = s.pitch;
    r.viewHeight = s.viewHeight;
  }

  update(dt: number): void {
    const s = this.current;
    if (!s) return;
    this.t += dt;
    const p = Math.min(1, this.t / s.duration);
    this.apply(p);
    const fadeTime = 0.6;
    const remaining = s.duration - this.t;
    if (this.t < fadeTime) this.fade = Math.max(0, 1 - this.t / fadeTime);
    else if (remaining < fadeTime) this.fade = Math.min(1, 1 - remaining / fadeTime);
    else this.fade = 0;
    if (p >= 1 && !this.fadingOut) {
      this.fadingOut = true;
      this.next();
      this.fadingOut = false;
    }
  }

  skip(): void {
    if (!this.current) return;
    this.t = Math.max(this.t, this.current.duration - 0.6);
  }
}

function buildReel(city: CityData): Shot[] {
  const L = city.landmarks;
  const v = (x: number, z: number, y = 0) => new THREE.Vector3(x, y, z);
  const shots: Shot[] = [
    { district: 'beach', caption: 'Solmera Pier', from: v(L.wheel.x - 60, L.wheel.z - 50), to: v(L.wheel.x - 15, L.wheel.z - 10), yaw: ISO[0], pitch: 32 * DEG, viewHeight: 75, duration: 11 },
    { district: 'oldtown', caption: 'Old Town Square', from: v(L.townHall.x - 70, L.townHall.z + 10), to: v(L.townHall.x + 10, L.townHall.z + 60), yaw: ISO[1], pitch: 38 * DEG, viewHeight: 80, duration: 12 },
    { district: 'point', caption: 'Cape Marrow Light', from: v(L.lighthouse.x - 80, L.lighthouse.z - 30), to: v(L.lighthouse.x - 20, L.lighthouse.z), yaw: ISO[3], pitch: 30 * DEG, viewHeight: 80, duration: 11 },
    { district: 'harbor', caption: 'Old Harbor', from: v(L.harbor.x - 40, L.harbor.z - 80), to: v(L.harbor.x + 10, L.harbor.z + 20), yaw: ISO[2], pitch: 34 * DEG, viewHeight: 95, duration: 12 },
    { district: 'airfield', caption: 'Cutter Field', from: v(L.runway.x0 + 40, L.runway.z + 50), to: v(L.runway.x1 - 120, L.runway.z + 30), yaw: ISO[0], pitch: 36 * DEG, viewHeight: 110, duration: 12 },
    { district: 'keys', caption: 'Marrow Keys Marina', from: v(L.marina.x - 60, L.marina.z - 30), to: v(L.marina.x + 10, L.marina.z + 20), yaw: ISO[1], pitch: 36 * DEG, viewHeight: 85, duration: 11 },
    { district: 'palmcrest', caption: 'Palmcrest', from: v(60, -300), to: v(160, -240), yaw: ISO[0], pitch: 38 * DEG, viewHeight: 80, duration: 11 },
    { district: 'beach', caption: 'Sunset Strip', from: v(-60, 420), to: v(200, 440), yaw: ISO[3], pitch: 30 * DEG, viewHeight: 100, duration: 13 },
    { district: 'flats', caption: 'The Flats', from: v(-560, 150), to: v(-480, 230), yaw: ISO[2], pitch: 38 * DEG, viewHeight: 90, duration: 11 },
    { district: 'valley', caption: 'Verde Valley', from: v(L.farm.x - 90, L.farm.z - 40), to: v(L.farm.x + 20, L.farm.z + 30), yaw: ISO[0], pitch: 28 * DEG, viewHeight: 140, duration: 14 },
    { district: 'route9', caption: 'Route 9', from: v(L.mall.x - 70, L.mall.z - 30), to: v(L.mall.x - 10, L.mall.z + 10), yaw: ISO[3], pitch: 40 * DEG, viewHeight: 60, duration: 12, followCar: 1 },
    { district: 'beach', caption: 'Night Shift', from: v(L.motel.x - 30, L.motel.z - 30), to: v(L.motel.x + 20, L.motel.z + 10), yaw: ISO[1], pitch: 45 * DEG, viewHeight: 60, duration: 10, mood: { hour: 22.5, weather: 'clear' } },
    { district: 'route9', caption: 'Mariner Mall', from: v(L.mall.x - 40, L.mall.z - 70), to: v(L.mall.x + 30, L.mall.z + 10), yaw: ISO[2], pitch: 34 * DEG, viewHeight: 100, duration: 11 },
  ];
  return shots;
}

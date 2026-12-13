import { EventBus } from './EventBus';
import { Storage } from './Storage';
import { DEFAULT_BINDINGS, type Binding, type GameAction } from './actions';

export type PixelDensity = 'chunky' | 'classic' | 'fine' | 'ultra';
export type Quality3 = 'off' | 'low' | 'high';
export type ColorblindMode = 'off' | 'protanopia' | 'deuteranopia' | 'tritanopia';
export type TextSpeed = 'slow' | 'normal' | 'fast' | 'instant';

export interface GraphicsSettings {
  pixelDensity: PixelDensity;
  outlines: 'off' | 'silhouette' | 'full';
  shadows: Quality3;
  bloom: boolean;
  colorGrading: boolean;
  dithering: boolean;
  weatherParticles: 'low' | 'medium' | 'high';
  fpsLimit: 0 | 30 | 60 | 120;
  showFps: boolean;
  brightness: number;
}

export interface AudioSettings {
  master: number;
  music: number;
  sfx: number;
  ambience: number;
  ui: number;
  voice: number;
  muteUnfocused: boolean;
}

export interface ControlSettings {
  bindings: Record<GameAction, Binding>;
  mouseSensitivity: number;
  invertZoom: boolean;
  cameraSmoothing: number;
  toggleSprint: boolean;
}

export interface AccessibilitySettings {
  uiScale: number;
  textSize: 'small' | 'normal' | 'large' | 'xl';
  font: 'pixel' | 'readable';
  highContrast: boolean;
  colorblind: ColorblindMode;
  reduceMotion: boolean;
  reduceFlashing: boolean;
  screenShake: number;
  subtitles: boolean;
  subtitleSize: 'small' | 'normal' | 'large';
  subtitleBackground: number;
  speakerNames: boolean;
  textSpeed: TextSpeed;
  holdToSkip: boolean;
}

export interface GameplaySettings {
  tutorials: boolean;
  hud: 'full' | 'dynamic' | 'minimal';
  minimapRotation: boolean;
  clock24h: boolean;
  autosave: boolean;
  units: 'metric' | 'imperial';
}

export interface SettingsData {
  version: number;
  graphics: GraphicsSettings;
  audio: AudioSettings;
  controls: ControlSettings;
  accessibility: AccessibilitySettings;
  gameplay: GameplaySettings;
}

export type SettingsCategory = Exclude<keyof SettingsData, 'version'>;

export const SETTINGS_VERSION = 1;

export function defaultSettings(): SettingsData {
  return {
    version: SETTINGS_VERSION,
    graphics: {
      pixelDensity: 'classic',
      outlines: 'full',
      shadows: 'high',
      bloom: true,
      colorGrading: true,
      dithering: true,
      weatherParticles: 'high',
      fpsLimit: 60,
      showFps: false,
      brightness: 1,
    },
    audio: { master: 0.8, music: 0.6, sfx: 0.8, ambience: 0.7, ui: 0.7, voice: 0.8, muteUnfocused: true },
    controls: {
      bindings: structuredClone(DEFAULT_BINDINGS),
      mouseSensitivity: 1,
      invertZoom: false,
      cameraSmoothing: 0.6,
      toggleSprint: false,
    },
    accessibility: {
      uiScale: 1,
      textSize: 'normal',
      font: 'pixel',
      highContrast: false,
      colorblind: 'off',
      reduceMotion: false,
      reduceFlashing: false,
      screenShake: 1,
      subtitles: true,
      subtitleSize: 'normal',
      subtitleBackground: 0.6,
      speakerNames: true,
      textSpeed: 'normal',
      holdToSkip: true,
    },
    gameplay: {
      tutorials: true,
      hud: 'full',
      minimapRotation: true,
      clock24h: true,
      autosave: true,
      units: 'metric',
    },
  };
}

/** Recursively copies known keys from `src` onto `base`, ignoring unknown/mistyped values. */
function mergeKnown<T>(base: T, src: unknown): T {
  if (src === null || typeof src !== 'object' || Array.isArray(src)) return base;
  const out = (Array.isArray(base) ? [...(base as unknown[])] : { ...(base as object) }) as Record<string, unknown>;
  for (const key of Object.keys(out)) {
    const b = out[key];
    const s = (src as Record<string, unknown>)[key];
    if (s === undefined) continue;
    if (Array.isArray(b)) {
      if (Array.isArray(s) && s.length === b.length) out[key] = s.map((v, i) => (typeof v === typeof b[i] || v === null || b[i] === null ? v : b[i]));
    } else if (b !== null && typeof b === 'object') {
      out[key] = mergeKnown(b, s);
    } else if (typeof s === typeof b) {
      out[key] = s;
    }
  }
  return out as T;
}

export interface SettingsEvents {
  changed: { category: SettingsCategory; key: string; value: unknown };
  reset: { category: SettingsCategory | 'all' };
}

const STORAGE_KEY = 'settings';

export class SettingsStore {
  readonly events = new EventBus<SettingsEvents>();
  private data: SettingsData;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.data = mergeKnown(defaultSettings(), Storage.get<unknown>(STORAGE_KEY, null));
  }

  get all(): Readonly<SettingsData> {
    return this.data;
  }
  get graphics(): Readonly<GraphicsSettings> {
    return this.data.graphics;
  }
  get audio(): Readonly<AudioSettings> {
    return this.data.audio;
  }
  get controls(): Readonly<ControlSettings> {
    return this.data.controls;
  }
  get accessibility(): Readonly<AccessibilitySettings> {
    return this.data.accessibility;
  }
  get gameplay(): Readonly<GameplaySettings> {
    return this.data.gameplay;
  }

  get<C extends SettingsCategory, K extends keyof SettingsData[C]>(category: C, key: K): SettingsData[C][K] {
    return this.data[category][key];
  }

  set<C extends SettingsCategory, K extends keyof SettingsData[C]>(category: C, key: K, value: SettingsData[C][K]): void {
    if (this.data[category][key] === value) return;
    this.data[category][key] = value;
    this.scheduleSave();
    this.events.emit('changed', { category, key: String(key), value });
  }

  setBinding(action: GameAction, slot: 0 | 1, code: string | null): void {
    const b = this.data.controls.bindings[action];
    b[slot] = code;
    this.scheduleSave();
    this.events.emit('changed', { category: 'controls', key: 'bindings', value: this.data.controls.bindings });
  }

  reset(category: SettingsCategory | 'all'): void {
    const d = defaultSettings();
    if (category === 'all') this.data = d;
    else (this.data as unknown as Record<string, unknown>)[category] = d[category];
    this.scheduleSave();
    this.events.emit('reset', { category });
  }

  flush(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    Storage.set(STORAGE_KEY, this.data);
  }

  private scheduleSave(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), 250);
  }
}

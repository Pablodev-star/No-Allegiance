import type { AudioSettings } from './Settings';

/**
 * Fully procedural audio: every UI sound, ambience bed and the menu music are
 * synthesised with WebAudio at runtime, so the game ships with zero audio files
 * and every sound respects the bus volumes in Settings.
 */
export type SfxName =
  | 'hover'
  | 'select'
  | 'back'
  | 'toggle'
  | 'slider'
  | 'error'
  | 'notify'
  | 'success'
  | 'money'
  | 'mission'
  | 'missionPassed'
  | 'whoosh'
  | 'thunder'
  | 'shutter'
  | 'phoneOpen'
  | 'phoneClose'
  | 'pickup'
  | 'tutorial'
  | 'save'
  | 'tab'
  | 'type'
  | 'step'
  | 'start'
  | 'crash'
  | 'bump'
  | 'scrape'
  | 'doorOpen'
  | 'doorClose'
  | 'hatch'
  | 'engineStart'
  | 'engineStop'
  | 'sputter'
  | 'tick'
  | 'tock'
  | 'explosion'
  | 'fuel'
  | 'land'
  | 'splash'
  | 'alarm'
  | 'swing'
  | 'punch'
  | 'slap'
  | 'gunshot'
  | 'shotgun'
  | 'rifle'
  | 'sniper'
  | 'empty'
  | 'reload'
  | 'ricochet'
  | 'glass'
  | 'tirePop'
  | 'metalTear'
  | 'bigExplosion'
  | 'fuse'
  | 'scream'
  | 'grunt'
  | 'thud'
  | 'snap'
  | 'cuffs'
  | 'minigame'
  | 'fail'
  | 'busted'
  | 'radio'
  | 'pop'
  | 'buy';

/** A running engine voice for one vehicle. */
export interface EngineVoice {
  set(rpm: number, load: number, gain: number): void;
  stop(): void;
}

/** A simple looping sound (tyres, siren, horn, fire). */
export interface LoopVoice {
  set(gain: number, param?: number): void;
  stop(): void;
}

export type MusicTrack = 'menu' | 'creator' | 'game' | 'intro' | null;
type Bus = 'music' | 'sfx' | 'ambience' | 'ui' | 'voice';

const NOTE = (n: string): number => {
  // e.g. "A3", "C#4"
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(n);
  if (!m) return 440;
  const base: Record<string, number> = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 };
  let semis = base[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + (parseInt(m[3], 10) - 4) * 12;
  return 440 * Math.pow(2, semis / 12);
};

interface TrackDef {
  bpm: number;
  chords: string[][];
  bass: number[]; // 16-step gate pattern (1 = root, 2 = fifth, 0 = rest)
  kick: number[];
  snare: number[];
  hat: number[];
  arp: boolean;
  padLevel: number;
  drumLevel: number;
  cutoff: number;
}

const PROG_A = [
  ['A3', 'C4', 'E4', 'G4'],
  ['F3', 'A3', 'C4', 'E4'],
  ['C3', 'E3', 'G3', 'B3'],
  ['G3', 'B3', 'D4', 'F#4'],
];
const PROG_B = [
  ['D3', 'F3', 'A3', 'C4'],
  ['A3', 'C4', 'E4', 'G4'],
  ['F3', 'A3', 'C4', 'E4'],
  ['E3', 'G#3', 'B3', 'D4'],
];

const TRACKS: Record<Exclude<MusicTrack, null>, TrackDef> = {
  menu: {
    bpm: 92,
    chords: [...PROG_A, ...PROG_A, ...PROG_B, ...PROG_A],
    bass: [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 2, 0, 0, 1, 0],
    kick: [1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0],
    snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1],
    hat: [1, 0, 1, 0, 1, 0, 1, 1, 1, 0, 1, 0, 1, 0, 1, 1],
    arp: true,
    padLevel: 0.11,
    drumLevel: 0.5,
    cutoff: 1600,
  },
  creator: {
    bpm: 80,
    chords: [...PROG_A, ...PROG_B],
    bass: [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0, 0, 0],
    kick: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0],
    snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
    hat: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0],
    arp: true,
    padLevel: 0.09,
    drumLevel: 0.28,
    cutoff: 1100,
  },
  intro: {
    bpm: 70,
    chords: [...PROG_B, ...PROG_A],
    bass: [1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0],
    kick: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    snare: new Array(16).fill(0),
    hat: new Array(16).fill(0),
    arp: false,
    padLevel: 0.13,
    drumLevel: 0.35,
    cutoff: 900,
  },
  game: {
    bpm: 76,
    chords: [...PROG_A, ...PROG_B],
    bass: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    kick: new Array(16).fill(0),
    snare: new Array(16).fill(0),
    hat: [0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0],
    arp: false,
    padLevel: 0.05,
    drumLevel: 0.15,
    cutoff: 800,
  },
};

export class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private buses = {} as Record<Bus, GainNode>;
  private musicFilter!: BiquadFilterNode;
  private musicDuck!: GainNode;
  private reverb!: ConvolverNode;
  private reverbSend!: GainNode;
  private delay!: DelayNode;
  private delaySend!: GainNode;
  private noiseBuf!: AudioBuffer;
  private settings: AudioSettings;
  private focusMuted = false;

  private track: MusicTrack = null;
  private trackGain: GainNode | null = null;
  private step = 0;
  private nextStepTime = 0;
  private scheduler: ReturnType<typeof setInterval> | null = null;

  private ambience: { rain?: GainNode; waves?: GainNode; city?: GainNode; wind?: GainNode } = {};
  private lastHover = 0;

  constructor(settings: AudioSettings) {
    this.settings = { ...settings };
    document.addEventListener('visibilitychange', () => this.applyFocus());
    window.addEventListener('blur', () => this.applyFocus(true));
    window.addEventListener('focus', () => this.applyFocus(false));
  }

  get unlocked(): boolean {
    return !!this.ctx && this.ctx.state === 'running';
  }

  /** Must be called from a user gesture (browsers block audio before one). */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    this.master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 3;
    this.master.connect(comp).connect(ctx.destination);
    for (const b of ['music', 'sfx', 'ambience', 'ui', 'voice'] as Bus[]) {
      const g = ctx.createGain();
      g.connect(this.master);
      this.buses[b] = g;
    }
    this.musicFilter = ctx.createBiquadFilter();
    this.musicFilter.type = 'lowpass';
    this.musicFilter.frequency.value = 20000;
    this.musicDuck = ctx.createGain();
    this.musicFilter.connect(this.musicDuck).connect(this.buses.music);

    // Shared FX sends.
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.makeImpulse(2.8, 2.2);
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.9;
    this.reverbSend.connect(this.reverb).connect(this.musicFilter);
    this.delay = ctx.createDelay(1.5);
    const fb = ctx.createGain();
    fb.gain.value = 0.38;
    const dl = ctx.createBiquadFilter();
    dl.type = 'lowpass';
    dl.frequency.value = 2400;
    this.delay.connect(dl).connect(fb).connect(this.delay);
    this.delaySend = ctx.createGain();
    this.delaySend.connect(this.delay);
    this.delay.connect(this.musicFilter);

    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    this.applyVolumes();
    if (this.track) {
      const t = this.track;
      this.track = null;
      this.playMusic(t);
    }
  }

  setSettings(s: AudioSettings): void {
    this.settings = { ...s };
    this.applyVolumes();
  }

  private applyFocus(blurred?: boolean): void {
    const hidden = document.hidden || blurred === true;
    this.focusMuted = this.settings.muteUnfocused && hidden;
    if (blurred === false) this.focusMuted = false;
    this.applyVolumes();
  }

  private applyVolumes(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const s = this.settings;
    const curve = (v: number) => v * v; // perceptual
    this.master.gain.setTargetAtTime(this.focusMuted ? 0 : curve(s.master), t, 0.05);
    this.buses.music.gain.setTargetAtTime(curve(s.music), t, 0.05);
    this.buses.sfx.gain.setTargetAtTime(curve(s.sfx), t, 0.05);
    this.buses.ambience.gain.setTargetAtTime(curve(s.ambience), t, 0.05);
    this.buses.ui.gain.setTargetAtTime(curve(s.ui), t, 0.05);
    this.buses.voice.gain.setTargetAtTime(curve(s.voice), t, 0.05);
  }

  /** Muffles the music (e.g. while paused) like hearing it through a wall. */
  setMuffled(muffled: boolean): void {
    if (!this.ctx) return;
    this.musicFilter.frequency.setTargetAtTime(muffled ? 650 : 20000, this.ctx.currentTime, 0.15);
  }

  duck(amount: number): void {
    if (!this.ctx) return;
    this.musicDuck.gain.setTargetAtTime(1 - amount, this.ctx.currentTime, 0.2);
  }

  private makeImpulse(seconds: number, decay: number): AudioBuffer {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const ch = buf.getChannelData(c);
      for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  // ---------------------------------------------------------------- one-shots

  private tone(bus: Bus, type: OscillatorType, freq: number, t0: number, dur: number, gain: number, freqEnd?: number, attack = 0.004): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (freqEnd) o.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(this.buses[bus]);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }

  private noise(bus: Bus, t0: number, dur: number, gain: number, filter: BiquadFilterType, freq: number, q = 1, freqEnd?: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.setValueAtTime(freq, t0);
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t0 + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f).connect(g).connect(this.buses[bus]);
    src.start(t0, Math.random());
    src.stop(t0 + dur + 0.05);
  }

  play(name: SfxName, opts: { pitch?: number; volume?: number } = {}): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime + 0.005;
    const p = opts.pitch ?? 1;
    const v = opts.volume ?? 1;
    switch (name) {
      case 'hover': {
        if (t - this.lastHover < 0.035) return;
        this.lastHover = t;
        this.tone('ui', 'square', 1320 * p, t, 0.035, 0.05 * v);
        break;
      }
      case 'select':
        this.tone('ui', 'square', 880 * p, t, 0.06, 0.07 * v);
        this.tone('ui', 'square', 1320 * p, t + 0.055, 0.09, 0.07 * v);
        break;
      case 'back':
        this.tone('ui', 'square', 990 * p, t, 0.05, 0.06 * v);
        this.tone('ui', 'square', 660 * p, t + 0.05, 0.08, 0.06 * v);
        break;
      case 'tab':
        this.tone('ui', 'triangle', 700 * p, t, 0.05, 0.12 * v, 1100 * p);
        break;
      case 'toggle':
        this.tone('ui', 'square', 600 * p, t, 0.03, 0.06 * v);
        this.tone('ui', 'square', 1200 * p, t + 0.03, 0.04, 0.05 * v);
        break;
      case 'slider':
        this.tone('ui', 'triangle', 1500 * p, t, 0.025, 0.06 * v);
        break;
      case 'error':
        this.tone('ui', 'sawtooth', 140, t, 0.12, 0.08 * v);
        this.tone('ui', 'sawtooth', 110, t + 0.1, 0.16, 0.08 * v);
        break;
      case 'notify':
        this.tone('sfx', 'sine', 1046 * p, t, 0.18, 0.12 * v);
        this.tone('sfx', 'sine', 1568 * p, t + 0.08, 0.3, 0.1 * v);
        break;
      case 'tutorial':
        this.tone('ui', 'triangle', 784, t, 0.12, 0.12 * v);
        this.tone('ui', 'triangle', 988, t + 0.09, 0.12, 0.12 * v);
        this.tone('ui', 'triangle', 1175, t + 0.18, 0.25, 0.1 * v);
        break;
      case 'success':
        [523, 659, 784, 1046].forEach((f, i) => this.tone('sfx', 'square', f * p, t + i * 0.06, 0.16, 0.06 * v));
        break;
      case 'money':
        this.tone('sfx', 'square', 1975, t, 0.05, 0.06 * v);
        this.tone('sfx', 'square', 2637, t + 0.05, 0.25, 0.06 * v);
        this.noise('sfx', t, 0.12, 0.05 * v, 'highpass', 6000);
        break;
      case 'pickup':
        this.tone('sfx', 'triangle', 660 * p, t, 0.08, 0.14 * v, 1320 * p);
        break;
      case 'mission': {
        const chord = [220, 261.6, 329.6, 440];
        chord.forEach((f) => this.tone('sfx', 'sawtooth', f, t, 1.6, 0.045 * v, undefined, 0.02));
        this.noise('sfx', t, 1.2, 0.12 * v, 'lowpass', 1800, 1, 200);
        this.tone('sfx', 'sine', 55, t, 1.2, 0.35 * v, 40);
        break;
      }
      case 'missionPassed':
        [392, 523, 659, 784, 1046].forEach((f, i) => this.tone('sfx', 'square', f, t + i * 0.09, 0.4, 0.05 * v));
        [523, 659, 784].forEach((f) => this.tone('sfx', 'sawtooth', f, t + 0.5, 1.4, 0.035 * v, undefined, 0.02));
        break;
      case 'whoosh':
        this.noise('sfx', t, 0.45, 0.1 * v, 'bandpass', 400, 2, 3000);
        break;
      case 'thunder':
        this.noise('ambience', t, 2.8, 0.55 * v, 'lowpass', 900, 0.7, 60);
        this.noise('ambience', t + 0.05, 0.3, 0.3 * v, 'lowpass', 3000, 0.7, 300);
        break;
      case 'shutter':
        this.noise('sfx', t, 0.05, 0.3 * v, 'highpass', 2500);
        this.noise('sfx', t + 0.09, 0.07, 0.25 * v, 'highpass', 1800);
        break;
      case 'phoneOpen':
        this.tone('ui', 'sine', 880, t, 0.08, 0.12 * v);
        this.tone('ui', 'sine', 1320, t + 0.07, 0.12, 0.1 * v);
        break;
      case 'phoneClose':
        this.tone('ui', 'sine', 1320, t, 0.06, 0.1 * v);
        this.tone('ui', 'sine', 880, t + 0.06, 0.1, 0.1 * v);
        break;
      case 'save':
        this.tone('ui', 'triangle', 523, t, 0.1, 0.12 * v);
        this.tone('ui', 'triangle', 784, t + 0.1, 0.2, 0.12 * v);
        break;
      case 'type':
        this.tone('voice', 'square', 220 * p * (0.95 + Math.random() * 0.1), t, 0.04, 0.035 * v);
        break;
      case 'step':
        this.noise('sfx', t, 0.06, 0.05 * v, 'bandpass', 500 * p, 1.5);
        break;
      case 'crash':
        this.noise('sfx', t, 0.5 * p, 0.5 * v, 'lowpass', 2600, 0.8, 300);
        this.noise('sfx', t + 0.02, 0.22, 0.32 * v, 'bandpass', 3200, 2, 1200);
        this.tone('sfx', 'sine', 90 * p, t, 0.35, 0.5 * v, 40);
        for (let i = 0; i < 3; i++) this.tone('sfx', 'square', 1800 + Math.random() * 2400, t + 0.05 + Math.random() * 0.25, 0.05, 0.03 * v);
        break;
      case 'pop':
        this.noise('sfx', t, 0.07, 0.34 * v, 'bandpass', 1500 * p, 1.2, 400);
        this.noise('sfx', t, 0.05, 0.28 * v, 'lowpass', 600 * p, 1);
        this.tone('sfx', 'square', 140 * p, t, 0.05, 0.1 * v, 70);
        break;
      case 'bump':
        this.noise('sfx', t, 0.14, 0.22 * v, 'lowpass', 900 * p, 0.8, 200);
        this.tone('sfx', 'sine', 70 * p, t, 0.14, 0.25 * v, 45);
        break;
      case 'scrape':
        this.noise('sfx', t, 0.25, 0.12 * v, 'bandpass', 2400 * p, 4, 1600 * p);
        break;
      case 'doorOpen':
        this.noise('sfx', t, 0.08, 0.12 * v, 'bandpass', 1400, 2);
        this.tone('sfx', 'square', 320, t, 0.03, 0.03 * v);
        break;
      case 'doorClose':
        this.noise('sfx', t, 0.12, 0.3 * v, 'lowpass', 700, 1, 200);
        this.tone('sfx', 'sine', 95, t, 0.12, 0.3 * v, 60);
        break;
      case 'hatch':
        this.noise('sfx', t, 0.18, 0.16 * v, 'bandpass', 900 * p, 1.5, 500);
        break;
      case 'engineStart':
        for (let i = 0; i < 3; i++) this.noise('sfx', t + i * 0.11, 0.09, 0.14 * v, 'bandpass', 380, 3);
        this.tone('sfx', 'sawtooth', 40 * p, t + 0.3, 0.55, 0.12 * v, 70 * p, 0.05);
        break;
      case 'engineStop':
        this.tone('sfx', 'sawtooth', 55 * p, t, 0.4, 0.08 * v, 28);
        break;
      case 'sputter':
        for (let i = 0; i < 5; i++) this.noise('sfx', t + i * 0.13 + Math.random() * 0.05, 0.07, 0.16 * v, 'lowpass', 500, 2);
        break;
      case 'tick':
        this.tone('sfx', 'square', 2200, t, 0.012, 0.04 * v);
        break;
      case 'tock':
        this.tone('sfx', 'square', 1700, t, 0.012, 0.035 * v);
        break;
      case 'swing':
        this.noise('sfx', t, 0.16, 0.09 * v, 'bandpass', 900 * p, 2, 2200);
        break;
      case 'punch':
        this.noise('sfx', t, 0.09, 0.32 * v, 'lowpass', 900 * p, 1, 180);
        this.tone('sfx', 'sine', 110 * p, t, 0.09, 0.3 * v, 55);
        break;
      case 'slap':
        this.noise('sfx', t, 0.07, 0.35 * v, 'highpass', 1800 * p);
        this.noise('sfx', t, 0.05, 0.2 * v, 'bandpass', 3000 * p, 1.5);
        break;
      case 'gunshot':
        this.noise('sfx', t, 0.22, 0.55 * v, 'lowpass', 3800 * p, 0.7, 400);
        this.noise('sfx', t, 0.04, 0.45 * v, 'highpass', 2200);
        this.tone('sfx', 'sine', 140 * p, t, 0.12, 0.35 * v, 50);
        break;
      case 'shotgun':
        this.noise('sfx', t, 0.45, 0.75 * v, 'lowpass', 2600 * p, 0.7, 200);
        this.tone('sfx', 'sine', 80 * p, t, 0.25, 0.5 * v, 35);
        this.noise('sfx', t + 0.35, 0.08, 0.12 * v, 'bandpass', 1300, 3);
        this.noise('sfx', t + 0.46, 0.08, 0.12 * v, 'bandpass', 900, 3);
        break;
      case 'rifle':
        this.noise('sfx', t, 0.16, 0.5 * v, 'lowpass', 4200 * p, 0.8, 600);
        this.noise('sfx', t, 0.03, 0.4 * v, 'highpass', 3000);
        this.tone('sfx', 'sine', 160 * p, t, 0.08, 0.3 * v, 60);
        break;
      case 'sniper':
        this.noise('sfx', t, 0.9, 0.8 * v, 'lowpass', 3000 * p, 0.7, 120);
        this.noise('sfx', t, 0.05, 0.6 * v, 'highpass', 2500);
        this.noise('sfx', t + 0.6, 0.12, 0.12 * v, 'bandpass', 1500, 3);
        break;
      case 'empty':
        this.tone('sfx', 'square', 1900, t, 0.015, 0.06 * v);
        this.noise('sfx', t, 0.03, 0.08 * v, 'highpass', 3000);
        break;
      case 'reload':
        this.noise('sfx', t, 0.06, 0.14 * v, 'bandpass', 1500, 3);
        this.noise('sfx', t + 0.35, 0.05, 0.16 * v, 'bandpass', 2200, 3);
        this.noise('sfx', t + 0.5, 0.07, 0.18 * v, 'bandpass', 1100, 3);
        break;
      case 'ricochet':
        this.tone('sfx', 'sine', 2600 * p, t, 0.25, 0.05 * v, 900);
        this.noise('sfx', t, 0.04, 0.1 * v, 'highpass', 3500);
        break;
      case 'glass':
        this.noise('sfx', t, 0.12, 0.3 * v, 'highpass', 4500);
        for (let i = 0; i < 7; i++) this.tone('sfx', 'sine', (3200 + Math.random() * 3200) * p, t + 0.03 + i * 0.045 + Math.random() * 0.03, 0.09, 0.035 * v, 2200);
        break;
      case 'tirePop':
        this.noise('sfx', t, 0.05, 0.45 * v, 'lowpass', 900, 1, 120);
        this.noise('sfx', t + 0.04, 0.9, 0.2 * v, 'highpass', 3200);
        this.tone('sfx', 'sine', 90, t, 0.12, 0.4 * v, 45);
        break;
      case 'metalTear':
        this.noise('sfx', t, 0.7, 0.35 * v, 'bandpass', 600 * p, 2, 2400);
        this.tone('sfx', 'sawtooth', 220 * p, t, 0.6, 0.12 * v, 70);
        this.noise('sfx', t + 0.25, 0.3, 0.3 * v, 'highpass', 2500);
        break;
      case 'bigExplosion':
        this.noise('sfx', t, 3.6, 1.0 * v, 'lowpass', 1400, 0.7, 50);
        this.noise('sfx', t, 0.3, 0.7 * v, 'highpass', 700);
        this.tone('sfx', 'sine', 48, t, 2.4, 1.0 * v, 20);
        this.noise('sfx', t + 0.5, 1.8, 0.35 * v, 'bandpass', 300, 1, 90);
        break;
      case 'fuse':
        this.noise('sfx', t, 0.7, 0.08 * v, 'highpass', 4000);
        break;
      case 'scream':
        this.tone('voice', 'sawtooth', 620 * p, t, 0.55, 0.05 * v, 880 * p, 0.04);
        this.tone('voice', 'square', 640 * p, t, 0.5, 0.025 * v, 720 * p, 0.04);
        break;
      case 'grunt':
        this.tone('voice', 'sawtooth', 140 * p, t, 0.16, 0.08 * v, 95 * p);
        break;
      case 'thud':
        this.noise('sfx', t, 0.22, 0.4 * v, 'lowpass', 400, 1, 90);
        this.tone('sfx', 'sine', 55, t, 0.2, 0.45 * v, 32);
        break;
      case 'snap':
        this.noise('sfx', t, 0.3, 0.35 * v, 'bandpass', 1200 * p, 1.2, 400);
        this.noise('sfx', t + 0.05, 0.4, 0.25 * v, 'lowpass', 700, 1, 120);
        break;
      case 'cuffs':
        this.tone('sfx', 'square', 2400, t, 0.02, 0.05 * v);
        this.tone('sfx', 'square', 2000, t + 0.08, 0.02, 0.05 * v);
        this.noise('sfx', t + 0.12, 0.08, 0.12 * v, 'highpass', 3000);
        break;
      case 'minigame':
        this.tone('ui', 'square', 660 * p, t, 0.05, 0.05 * v);
        break;
      case 'fail':
        this.tone('ui', 'square', 220, t, 0.16, 0.08 * v, 140);
        this.tone('ui', 'square', 160, t + 0.12, 0.2, 0.08 * v, 100);
        break;
      case 'busted':
        [392, 330, 262, 196].forEach((f, i) => this.tone('sfx', 'square', f, t + i * 0.16, 0.3, 0.06 * v));
        break;
      case 'radio':
        this.noise('voice', t, 0.35, 0.08 * v, 'bandpass', 1800, 3);
        this.tone('voice', 'square', 900, t + 0.05, 0.25, 0.015 * v, 700);
        break;
      case 'buy':
        this.tone('ui', 'triangle', 988, t, 0.06, 0.1 * v);
        this.tone('ui', 'triangle', 1319, t + 0.06, 0.14, 0.1 * v);
        break;
      case 'explosion':
        this.noise('sfx', t, 2.2, 0.9 * v, 'lowpass', 1800, 0.7, 80);
        this.noise('sfx', t, 0.25, 0.6 * v, 'highpass', 900);
        this.tone('sfx', 'sine', 60, t, 1.4, 0.9 * v, 28);
        break;
      case 'fuel':
        this.noise('sfx', t, 0.5, 0.08 * v, 'bandpass', 700, 3);
        this.tone('sfx', 'sine', 240, t, 0.5, 0.03 * v, 260);
        break;
      case 'land':
        this.noise('sfx', t, 0.2, 0.3 * v, 'lowpass', 500, 1, 120);
        this.tone('sfx', 'sine', 60, t, 0.2, 0.35 * v, 35);
        break;
      case 'splash':
        this.noise('sfx', t, 1.1, 0.45 * v, 'lowpass', 2400, 0.7, 300);
        break;
      case 'alarm':
        for (let i = 0; i < 6; i++) this.tone('sfx', 'square', i % 2 ? 900 : 1150, t + i * 0.22, 0.2, 0.05 * v);
        break;
      case 'start':
        this.noise('sfx', t, 1.2, 0.15 * v, 'bandpass', 200, 1.2, 5000);
        [110, 165, 220].forEach((f) => this.tone('sfx', 'sawtooth', f, t + 0.2, 1.5, 0.05 * v, f * 1.01, 0.1));
        break;
    }
  }

  // ----------------------------------------------------------------- vehicles

  /** Two detuned oscillators and a noise rumble through a load-driven filter. */
  engine(kind: 'small' | 'car' | 'muscle' | 'super' | 'truck'): EngineVoice {
    const silent: EngineVoice = { set: () => {}, stop: () => {} };
    if (!this.ctx) return silent;
    const ctx = this.ctx;
    const base = { small: 38, car: 32, muscle: 24, super: 34, truck: 18 }[kind];
    const span = { small: 120, car: 100, muscle: 90, super: 190, truck: 50 }[kind];
    const o1 = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    o1.type = 'sawtooth';
    o2.type = kind === 'super' ? 'sawtooth' : 'square';
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = kind === 'muscle' ? 4 : 2;
    const g = ctx.createGain();
    g.gain.value = 0;
    const g2 = ctx.createGain();
    g2.gain.value = 0.45;
    o1.connect(f);
    o2.connect(g2).connect(f);
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuf;
    n.loop = true;
    const nf = ctx.createBiquadFilter();
    nf.type = 'bandpass';
    nf.Q.value = 1.4;
    const ng = ctx.createGain();
    ng.gain.value = 0.35;
    n.connect(nf).connect(ng).connect(f);
    f.connect(g).connect(this.buses.sfx);
    o1.start();
    o2.start();
    n.start(0, Math.random());
    let alive = true;
    return {
      set: (rpm, load, gain) => {
        if (!alive) return;
        const t = ctx.currentTime;
        const hz = base + rpm * span;
        o1.frequency.setTargetAtTime(hz, t, 0.04);
        o2.frequency.setTargetAtTime(hz * 0.502, t, 0.04);
        nf.frequency.setTargetAtTime(hz * 3, t, 0.05);
        f.frequency.setTargetAtTime(260 + load * 1400 + rpm * 900, t, 0.06);
        g.gain.setTargetAtTime(gain * (0.05 + 0.05 * load), t, 0.08);
      },
      stop: () => {
        if (!alive) return;
        alive = false;
        const t = ctx.currentTime;
        g.gain.setTargetAtTime(0, t, 0.08);
        for (const s of [o1, o2, n]) s.stop(t + 0.5);
      },
    };
  }

  /**
   * Aircraft engines: a buzzing propeller, a whining jet, or the thump of a
   * rotor (noise chopped by the blade passing rate). Same voice shape as cars.
   */
  aircraft(kind: 'prop' | 'jet' | 'rotor'): EngineVoice {
    const silent: EngineVoice = { set: () => {}, stop: () => {} };
    if (!this.ctx) return silent;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(this.buses.sfx);
    const n = ctx.createBufferSource();
    n.buffer = this.noiseBuf;
    n.loop = true;
    const nf = ctx.createBiquadFilter();
    const ng = ctx.createGain();
    n.connect(nf).connect(ng);
    const o = ctx.createOscillator();
    const of = ctx.createBiquadFilter();
    of.type = 'lowpass';
    const og = ctx.createGain();
    o.connect(of).connect(og).connect(out);
    // Amplitude chop: propeller blades or rotor thump.
    const chop = ctx.createGain();
    chop.gain.value = 0.6;
    const lfo = ctx.createOscillator();
    lfo.type = kind === 'rotor' ? 'sawtooth' : 'square';
    const lg = ctx.createGain();
    lg.gain.value = kind === 'jet' ? 0 : 0.5;
    lfo.connect(lg).connect(chop.gain);
    ng.connect(chop).connect(out);
    if (kind === 'prop') {
      o.type = 'sawtooth';
      nf.type = 'lowpass';
      nf.Q.value = 1;
      ng.gain.value = 0.5;
      og.gain.value = 0.55;
    } else if (kind === 'jet') {
      o.type = 'triangle';
      nf.type = 'bandpass';
      nf.Q.value = 0.6;
      ng.gain.value = 1;
      og.gain.value = 0.18;
    } else {
      o.type = 'sine';
      nf.type = 'lowpass';
      nf.Q.value = 0.8;
      ng.gain.value = 1.1;
      og.gain.value = 0.35;
    }
    o.start();
    lfo.start();
    n.start(0, Math.random());
    let alive = true;
    return {
      set: (rpm, load, gain) => {
        if (!alive) return;
        const t = ctx.currentTime;
        if (kind === 'prop') {
          o.frequency.setTargetAtTime(34 + rpm * 70 + load * 18, t, 0.08);
          of.frequency.setTargetAtTime(300 + rpm * 900 + load * 600, t, 0.08);
          nf.frequency.setTargetAtTime(500 + rpm * 1400, t, 0.08);
          lfo.frequency.setTargetAtTime(8 + rpm * 46, t, 0.08);
        } else if (kind === 'jet') {
          o.frequency.setTargetAtTime(500 + rpm * 2600 + load * 400, t, 0.3);
          of.frequency.setTargetAtTime(3000 + rpm * 4000, t, 0.2);
          nf.frequency.setTargetAtTime(300 + rpm * 900 + load * 1600, t, 0.25);
        } else {
          o.frequency.setTargetAtTime(30 + rpm * 24, t, 0.2);
          of.frequency.setTargetAtTime(200 + rpm * 300, t, 0.2);
          nf.frequency.setTargetAtTime(180 + rpm * 420 + load * 300, t, 0.15);
          lfo.frequency.setTargetAtTime(rpm * 7.5, t, 0.15);
        }
        out.gain.setTargetAtTime(gain * (0.07 + 0.06 * load) * Math.min(1, rpm * 1.6), t, 0.1);
      },
      stop: () => {
        if (!alive) return;
        alive = false;
        const t = ctx.currentTime;
        out.gain.setTargetAtTime(0, t, 0.1);
        for (const s of [o, n, lfo]) s.stop(t + 0.6);
      },
    };
  }

  /** Looping vehicle sounds; `param` drives pitch/rate where it applies. */
  loop(kind: 'skid' | 'police' | 'ambulance' | 'horn' | 'fire' | 'jingle'): LoopVoice {
    const silent: LoopVoice = { set: () => {}, stop: () => {} };
    if (!this.ctx) return silent;
    const ctx = this.ctx;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(this.buses.sfx);
    const sources: AudioScheduledSourceNode[] = [];
    let setParam: (p: number, t: number) => void = () => {};
    if (kind === 'skid' || kind === 'fire') {
      const n = ctx.createBufferSource();
      n.buffer = this.noiseBuf;
      n.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = kind === 'skid' ? 'bandpass' : 'lowpass';
      f.frequency.value = kind === 'skid' ? 1700 : 700;
      f.Q.value = kind === 'skid' ? 5 : 0.7;
      n.connect(f).connect(out);
      n.start(0, Math.random());
      sources.push(n);
      if (kind === 'skid') setParam = (p, t) => f.frequency.setTargetAtTime(1300 + p * 900, t, 0.05);
      if (kind === 'fire') {
        const lfo = ctx.createOscillator();
        const lg = ctx.createGain();
        lfo.type = 'square';
        lfo.frequency.value = 7;
        lg.gain.value = 0.4;
        lfo.connect(lg).connect(out.gain);
        lfo.start();
        sources.push(lfo);
      }
    } else if (kind === 'police' || kind === 'ambulance') {
      const o = ctx.createOscillator();
      o.type = kind === 'police' ? 'sawtooth' : 'square';
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 2400;
      const lfo = ctx.createOscillator();
      const lg = ctx.createGain();
      if (kind === 'police') {
        o.frequency.value = 950;
        lfo.type = 'triangle';
        lfo.frequency.value = 0.28;
        lg.gain.value = 380;
      } else {
        o.frequency.value = 860;
        lfo.type = 'square';
        lfo.frequency.value = 1.25;
        lg.gain.value = 100;
      }
      lfo.connect(lg).connect(o.frequency);
      o.connect(f).connect(out);
      o.start();
      lfo.start();
      sources.push(o, lfo);
      setParam = (p, t) => lfo.frequency.setTargetAtTime(kind === 'police' ? (p > 0.5 ? 2.6 : 0.28) : 1.25, t, 0.1);
    } else if (kind === 'horn') {
      for (const hz of [392, 494]) {
        const o = ctx.createOscillator();
        o.type = 'square';
        o.frequency.value = hz;
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = 1400;
        o.connect(f).connect(out);
        o.start();
        sources.push(o);
      }
      setParam = (p, t) => {
        // Bigger vehicles honk lower.
        for (let i = 0; i < 2; i++) (sources[i] as OscillatorNode).frequency.setTargetAtTime([392, 494][i] * p, t, 0.01);
      };
    } else {
      // Ice cream van chime: a little arpeggio on a loop.
      const o = ctx.createOscillator();
      o.type = 'triangle';
      const notes = [784, 988, 1175, 988, 784, 659, 784, 880];
      const t0 = ctx.currentTime;
      for (let k = 0; k < 400; k++) o.frequency.setValueAtTime(notes[k % notes.length], t0 + k * 0.22);
      o.connect(out);
      o.start();
      sources.push(o);
    }
    let alive = true;
    return {
      set: (gain, param) => {
        if (!alive) return;
        const t = ctx.currentTime;
        out.gain.setTargetAtTime(gain * (kind === 'skid' ? 0.16 : kind === 'horn' ? 0.06 : kind === 'fire' ? 0.18 : kind === 'jingle' ? 0.05 : 0.045), t, 0.04);
        if (param !== undefined) setParam(param, t);
      },
      stop: () => {
        if (!alive) return;
        alive = false;
        out.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
        for (const s of sources) s.stop(ctx.currentTime + 0.4);
      },
    };
  }

  // ----------------------------------------------------------------- ambience

  private loopNoise(filterType: BiquadFilterType, freq: number, q: number): { gain: GainNode; filter: BiquadFilterNode } {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = filterType;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = 0;
    src.connect(f).connect(g).connect(this.buses.ambience);
    src.start();
    return { gain: g, filter: f };
  }

  /** Continuous ambience driven by the environment (0..1 levels). */
  setAmbience(levels: { rain: number; waves: number; city: number; wind: number }): void {
    if (!this.ctx) return;
    if (!this.ambience.rain) {
      this.ambience.rain = this.loopNoise('highpass', 1800, 0.5).gain;
      const w = this.loopNoise('lowpass', 420, 0.8);
      this.ambience.waves = w.gain;
      // Slow swell for the surf.
      const lfo = this.ctx.createOscillator();
      const lfoGain = this.ctx.createGain();
      lfo.frequency.value = 0.12;
      lfoGain.gain.value = 260;
      lfo.connect(lfoGain).connect(w.filter.frequency);
      lfo.start();
      this.ambience.city = this.loopNoise('lowpass', 160, 0.5).gain;
      this.ambience.wind = this.loopNoise('bandpass', 700, 0.4).gain;
    }
    const t = this.ctx.currentTime;
    this.ambience.rain.gain.setTargetAtTime(levels.rain * 0.22, t, 0.6);
    this.ambience.waves!.gain.setTargetAtTime(levels.waves * 0.3, t, 0.6);
    this.ambience.city!.gain.setTargetAtTime(levels.city * 0.35, t, 0.6);
    this.ambience.wind!.gain.setTargetAtTime(levels.wind * 0.08, t, 0.6);
  }

  // -------------------------------------------------------------------- music

  playMusic(track: MusicTrack, fade = 1.5): void {
    if (track === this.track) return;
    this.track = track;
    if (!this.ctx) return;
    const ctx = this.ctx;
    if (this.trackGain) {
      const old = this.trackGain;
      old.gain.setTargetAtTime(0, ctx.currentTime, fade / 4);
      setTimeout(() => old.disconnect(), fade * 1000 + 500);
      this.trackGain = null;
    }
    if (this.scheduler) clearInterval(this.scheduler);
    this.scheduler = null;
    if (!track) return;
    const g = ctx.createGain();
    g.gain.value = 0;
    g.gain.setTargetAtTime(1, ctx.currentTime, fade / 4);
    g.connect(this.musicFilter);
    this.trackGain = g;
    this.step = 0;
    this.nextStepTime = ctx.currentTime + 0.1;
    this.scheduler = setInterval(() => this.schedule(), 25);
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || !this.track || !this.trackGain) return;
    const def = TRACKS[this.track];
    const stepDur = 60 / def.bpm / 4;
    // Never try to catch up after the tab was throttled for a long time.
    if (this.nextStepTime < ctx.currentTime - 0.2) this.nextStepTime = ctx.currentTime + 0.05;
    while (this.nextStepTime < ctx.currentTime + 0.12) {
      this.playStep(def, this.step, this.nextStepTime, stepDur, this.trackGain);
      this.nextStepTime += stepDur;
      this.step++;
    }
  }

  private playStep(def: TrackDef, step: number, t: number, sd: number, out: GainNode): void {
    const ctx = this.ctx!;
    const s16 = step % 16;
    const bar = Math.floor(step / 16);
    const chord = def.chords[bar % def.chords.length].map(NOTE);
    const section = Math.floor(bar / def.chords.length) % 4; // arrangement variation

    // Pad: one sustained chord per bar.
    if (s16 === 0) {
      for (const f of chord) {
        for (const det of [-7, 6]) {
          const o = ctx.createOscillator();
          o.type = 'sawtooth';
          o.frequency.value = f;
          o.detune.value = det;
          const lp = ctx.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.setValueAtTime(def.cutoff * 0.5, t);
          lp.frequency.linearRampToValueAtTime(def.cutoff, t + sd * 8);
          lp.frequency.linearRampToValueAtTime(def.cutoff * 0.6, t + sd * 16);
          const g = ctx.createGain();
          const lvl = def.padLevel / chord.length;
          g.gain.setValueAtTime(0.0001, t);
          g.gain.linearRampToValueAtTime(lvl, t + 0.5);
          g.gain.setValueAtTime(lvl, t + sd * 14);
          g.gain.linearRampToValueAtTime(0.0001, t + sd * 16 + 0.6);
          o.connect(lp).connect(g);
          g.connect(out);
          g.connect(this.reverbSend);
          o.start(t);
          o.stop(t + sd * 16 + 0.7);
        }
      }
    }

    // Bass.
    const bassStep = def.bass[s16];
    if (bassStep) {
      const root = chord[0] / 2;
      const f = bassStep === 2 ? root * 1.5 : root;
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = f / 2;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(900, t);
      lp.frequency.exponentialRampToValueAtTime(180, t + sd * 2);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.16, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + sd * 2.6);
      o.connect(lp).connect(g).connect(out);
      o.start(t);
      o.stop(t + sd * 3);
    }

    // Arpeggio (enters after the first pass for a sense of build).
    if (def.arp && section > 0 && s16 % 2 === 0) {
      const idx = [0, 1, 2, 3, 2, 1, 3, 2][(s16 / 2) % 8];
      const f = chord[idx] * 2;
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.025, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + sd * 1.6);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2600;
      o.connect(lp).connect(g);
      g.connect(out);
      g.connect(this.delaySend);
      this.delay.delayTime.setValueAtTime(sd * 3, t);
      o.start(t);
      o.stop(t + sd * 2);
    }

    // Drums (sit out the first bars of each loop for dynamics).
    const drumsOn = !(section === 0 && bar % def.chords.length < 2);
    const dl = def.drumLevel;
    if (drumsOn && def.kick[s16]) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.setValueAtTime(140, t);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
      g.gain.setValueAtTime(0.5 * dl, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + 0.32);
    }
    if (drumsOn && def.snare[s16]) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 1800;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.22 * dl, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
      src.connect(f).connect(g);
      g.connect(out);
      g.connect(this.reverbSend);
      src.start(t, Math.random());
      src.stop(t + 0.2);
    }
    if (drumsOn && def.hat[s16]) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const f = ctx.createBiquadFilter();
      f.type = 'highpass';
      f.frequency.value = 7500;
      const g = ctx.createGain();
      const open = s16 % 4 === 2 && section % 2 === 1;
      g.gain.setValueAtTime(0.07 * dl, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + (open ? 0.16 : 0.04));
      src.connect(f).connect(g).connect(out);
      src.start(t, Math.random());
      src.stop(t + 0.2);
    }
  }
}

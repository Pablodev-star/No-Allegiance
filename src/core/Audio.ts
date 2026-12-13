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
  | 'start';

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
      case 'start':
        this.noise('sfx', t, 1.2, 0.15 * v, 'bandpass', 200, 1.2, 5000);
        [110, 165, 220].forEach((f) => this.tone('sfx', 'sawtooth', f, t + 0.2, 1.5, 0.05 * v, f * 1.01, 0.1));
        break;
    }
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

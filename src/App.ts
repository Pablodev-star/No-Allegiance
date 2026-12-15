import { TouchControls } from '@/ui/hud/TouchControls';
import * as THREE from 'three';
import { SettingsStore } from './core/Settings';
import { Input, type InputPress } from './core/Input';
import { AudioEngine } from './core/Audio';
import { EventBus } from './core/EventBus';
import { PixelRenderer } from './render/PixelRenderer';
import { IsoCamera } from './render/IsoCamera';
import { CityScene } from './render/CityScene';
import { Environment } from './render/Environment';
import { CinematicDirector } from './render/CinematicDirector';
import { applyCutawayTree } from './render/Cutaway';
import { StudioScene } from './render/StudioScene';
import { generateCity, CityQuery, type CityData } from './world/CityData';
import { GameSession } from './world/GameSession';
import { SaveSystem, type SlotId, type SaveMeta } from './world/SaveSystem';
import { Sandbox } from './world/Sandbox';
import { World } from './world/World';
import { ScreenManager } from './ui/core/ScreenManager';
import { h } from './ui/core/dom';
import { bindComponents, refreshAllKeys } from './ui/components';
import { Notifications } from './ui/systems/Notifications';
import { MapRenderer } from './ui/systems/MapRenderer';
import { TutorialManager } from './ui/systems/Tutorial';
import { HUD } from './ui/hud/HUD';
import { BootScreen } from './ui/screens/BootScreen';
import { MainMenuScreen } from './ui/screens/MainMenuScreen';
import { CharacterCreatorScreen } from './ui/screens/CharacterCreatorScreen';
import { IntroScreen } from './ui/screens/IntroScreen';
import { LoadingScreen } from './ui/screens/LoadingScreen';
import { GameScreen } from './ui/screens/GameScreen';
import { formatDuration } from './core/math';
import type { Appearance } from './data/appearance';

export type AppMode = 'boot' | 'menu' | 'creator' | 'intro' | 'game';

/** Global gameplay event bus (string-keyed so later phases can add events freely). */
export type GameEvents = Record<string, unknown>;

const TEXT_SCALE = { small: 0.85, normal: 1, large: 1.18, xl: 1.38 } as const;
export { VERSION, BUILD } from './version';

/**
 * Composition root and main loop. Owns every system and switches between
 * the boot sequence, the cinematic main menu, the character studio, the intro
 * and gameplay.
 */
export class App {
  readonly settings = new SettingsStore();
  readonly input: Input;
  readonly audio: AudioEngine;
  readonly renderer: PixelRenderer;
  readonly bus = new EventBus<GameEvents>();
  readonly saves = new SaveSystem();
  readonly scene = new THREE.Scene();
  readonly rig = new IsoCamera();
  readonly layers: Record<'worldUi' | 'hud' | 'dialogue' | 'screens' | 'notify' | 'fade' | 'debug', HTMLElement>;
  screens!: ScreenManager;
  notify!: Notifications;
  hud!: HUD;
  tutorial!: TutorialManager;
  city!: CityData;
  /** Set when you are arrested: what survives the reload (trunk contents). */
  arrestCarry: { trunks: Record<string, { id: string; qty: number }[]> } | null = null;
  cityQuery!: CityQuery;
  cityScene!: CityScene;
  world!: World;
  env!: Environment;
  director!: CinematicDirector;
  map!: MapRenderer;
  studio: StudioScene | null = null;
  session: GameSession | null = null;
  sandbox: Sandbox | null = null;
  readonly touchControls: TouchControls;
  mode: AppMode = 'boot';
  view: 'world' | 'studio' = 'world';
  private last = performance.now();
  private accum = 0;
  private fpsEl: HTMLElement;
  private fpsFrames = 0;
  private fpsTime = 0;
  private autosaveTimer = 0;
  ready = false;
  /** Slow motion during gameplay (the weapon wheel). */
  timeScale = 1;

  constructor(readonly root: HTMLElement) {
    const canvas = root.querySelector<HTMLCanvasElement>('#world')!;
    this.renderer = new PixelRenderer(canvas, this.settings.graphics);
    this.input = new Input(root, this.settings.controls.bindings);
    this.audio = new AudioEngine(this.settings.audio);
    const mk = (id: string) => {
      const el = h('div.layer', { attrs: { id } });
      root.append(el);
      return el;
    };
    this.layers = {
      worldUi: mk('layer-world-ui'),
      hud: mk('layer-hud'),
      dialogue: mk('layer-dialogue'),
      screens: mk('layer-screens'),
      notify: mk('layer-notify'),
      fade: mk('layer-fade'),
      debug: mk('layer-debug'),
    };
    this.fpsEl = h('div.fps');
    this.layers.debug.append(this.fpsEl);
    bindComponents(this);
    this.screens = new ScreenManager(this.layers.screens, this);
    this.notify = new Notifications(this.layers.notify, this.audio);
    this.touchControls = new TouchControls(this);

    this.input.events.on('press', (p) => this.onPress(p));
    this.input.events.on('device', () => refreshAllKeys());
    this.settings.events.on('changed', () => this.applySettings());
    this.settings.events.on('reset', () => this.applySettings());
    window.addEventListener('resize', () => {
      this.renderer.resize();
      this.applyUiScale();
    });
    window.addEventListener('beforeunload', () => {
      this.settings.flush();
      if (this.session && this.settings.gameplay.autosave) this.saveGame('auto', false);
    });
    this.applySettings();
  }

  get reduceMotion(): boolean {
    return this.settings.accessibility.reduceMotion;
  }

  // ------------------------------------------------------------------ boot

  start(): void {
    this.screens.push(new BootScreen(), 'none');
    requestAnimationFrame(this.frame);
  }

  /** Heavy world construction, split across frames so the boot UI animates. */
  async buildWorld(progress: (p: number, label: string) => void): Promise<void> {
    const step = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    progress(0.05, 'Surveying the coastline');
    await step();
    this.city = generateCity();
    this.cityQuery = new CityQuery(this.city);
    progress(0.25, 'Pouring concrete');
    await step();
    this.cityScene = new CityScene(this.city);
    this.scene.add(this.cityScene.group);
    applyCutawayTree(this.cityScene.group);
    progress(0.6, 'Wiring the neon');
    await step();
    this.env = new Environment(this.scene, {
      onLightning: () => setTimeout(() => this.audio.play('thunder'), 400 + Math.random() * 1400),
    });
    this.env.setShadowQuality(this.settings.graphics.shadows);
    this.world = new World(this.city, this.cityQuery, this.audio);
    this.scene.add(this.world.group);
    this.director = new CinematicDirector(this.rig, this.env, this.city);
    let followed: import('./world/vehicles/Vehicle').Vehicle | null = null;
    this.director.follow = (near, fresh) => {
      if (fresh) followed = null;
      if (followed && (!followed.view || followed.speed < 0.5 || !followed.alive)) followed = null;
      followed ??= this.world.vehicles.closest(near.x, near.z, 45, (v) => v.occupant === 'ai' && v.speed > 4 && !v.isTrailer);
      return followed ? new THREE.Vector3(followed.body.x, 0, followed.body.z) : null;
    };
    progress(0.75, 'Drawing the map');
    await step();
    this.map = new MapRenderer(this.city);
    this.hud = new HUD(this);
    this.tutorial = new TutorialManager(this);
    progress(0.9, 'Warming up the shaders');
    await step();
    this.director.start();
    this.renderer.render(this.scene, this.rig);
    progress(1, 'Ready');
    this.ready = true;
    this.applySettings();
  }

  // --------------------------------------------------------------- flow

  goToMainMenu(): void {
    this.endSession();
    this.mode = 'menu';
    this.view = 'world';
    this.disposeStudio();
    this.director.autoMood = true;
    this.director.start();
    this.audio.playMusic('menu');
    this.audio.setMuffled(false);
    this.screens.clear();
    this.hud.setVisible(false);
    this.screens.push(new MainMenuScreen(), 'fade');
  }

  openCreator(): void {
    this.mode = 'creator';
    this.studio ??= new StudioScene(this.settingsDefaultAppearance());
    this.view = 'studio';
    this.audio.playMusic('creator');
    this.screens.push(new CharacterCreatorScreen(this.studio), 'fade');
  }

  closeCreator(): void {
    this.mode = 'menu';
    this.view = 'world';
    this.audio.playMusic('menu');
  }

  private settingsDefaultAppearance(): Appearance {
    return CharacterCreatorScreen.initialAppearance();
  }

  private disposeStudio(): void {
    this.studio?.model.dispose();
    this.studio = null;
  }

  /** From the creator: begin a new playthrough with the intro cinematic. */
  startNewGame(a: Appearance): void {
    this.session = GameSession.create(a, this.city.spawn);
    this.mode = 'intro';
    this.view = 'world';
    this.disposeStudio();
    this.screens.clear();
    this.screens.push(new IntroScreen(a), 'fade');
  }

  /** Loading screen → gameplay for the current session. */
  enterGame(opts: { fresh: boolean }): void {
    const session = this.session;
    if (!session) return;
    this.screens.clear();
    this.screens.push(
      new LoadingScreen(async (progress) => {
        progress(0.2);
        this.sandbox?.dispose();
        this.sandbox = new Sandbox(this, session);
        progress(0.7);
        await new Promise((r) => setTimeout(r, 400));
        progress(1);
      }, () => {
        this.mode = 'game';
        this.view = 'world';
        this.screens.clear();
        this.screens.push(new GameScreen(), 'none');
        this.hud.bindSession(session);
        this.hud.setVisible(true);
        this.audio.playMusic('game');
        this.tutorial.start(session);
        this.sandbox!.onEnterPlay(opts.fresh);
        this.autosaveTimer = 0;
      }),
      'fade',
    );
  }

  continueGame(): void {
    const latest = this.saves.latest();
    if (latest) this.loadGame(latest.slot);
  }

  loadGame(slot: SlotId): boolean {
    const f = this.saves.load(slot);
    if (!f) {
      this.notify.toast({ kind: 'error', title: 'Could not load save', body: 'The save file is missing or damaged.' });
      return false;
    }
    this.endSession();
    this.session = GameSession.fromJSON(f.data, this.city.spawn);
    this.audio.play('start');
    this.enterGame({ fresh: false });
    return true;
  }

  /** Saving is locked while the police are after the player. */
  get canSave(): boolean {
    return !this.sandbox?.wanted.active && !this.sandbox?.burglary.active && !this.sandbox?.air.flying && !this.sandbox?.missions.active;
  }

  saveGame(slot: SlotId, notify = true): SaveMeta | null {
    const s = this.session;
    if (!s || !this.sandbox) return null;
    if (!this.canSave) {
      if (notify) this.notify.toast({ kind: 'warning', title: 'Can\'t save now', body: this.sandbox.missions.active ? 'Finish or give up the mission first.' : this.sandbox.burglary.active ? 'Finish the job first.' : this.sandbox.air.flying ? 'Land and get out first.' : 'Lose the police first.', icon: 'star' });
      return null;
    }
    this.sandbox.writeToSession();
    const thumb = this.renderer.capture(this.scene, this.rig, 192);
    const d = this.cityQuery.district(s.data.position.x, s.data.position.z);
    const meta = this.saves.save(slot, s.toJSON(), {
      characterName: `${s.data.appearance.firstName} ${s.data.appearance.lastName}`,
      location: d.name,
      mission: s.missionTitle,
      playTime: s.data.playTime,
      money: s.data.money,
      clock: s.data.clock,
      thumbnail: thumb,
    });
    if (notify) {
      this.notify.saving(true);
      setTimeout(() => this.notify.saving(false), 1300);
      if (meta) {
        this.audio.play('save');
        this.notify.toast({ kind: 'success', title: 'Game saved', body: `${d.name} · ${formatDuration(s.data.playTime)}`, icon: 'save', silent: true });
      } else this.notify.toast({ kind: 'error', title: 'Save failed', body: 'Browser storage is full or unavailable.' });
    }
    return meta;
  }

  private endSession(): void {
    this.sandbox?.dispose();
    this.sandbox = null;
    this.session = null;
    // Nothing the last run did to the world may leak into the next one:
    // wrecks, police cars, stolen cars and the people left behind all go.
    this.world.vehicles.reset();
    this.world.population.reset();
    this.tutorial?.stop();
    this.hud?.unbind();
    this.notify?.clear();
    this.layers.worldUi.replaceChildren();
    this.layers.dialogue.replaceChildren();
  }

  quitToMenu(): void {
    this.audio.play('whoosh');
    this.layers.fade.classList.add('is-on');
    setTimeout(() => {
      this.goToMainMenu();
      this.layers.fade.classList.remove('is-on');
    }, 450);
  }

  /** Small JPEG of the current game view (phone camera, save thumbnails). */
  capture(width = 256): string {
    return this.renderer.capture(this.scene, this.rig, width);
  }

  // ------------------------------------------------------------- settings

  applyUiScale(): void {
    const a = this.settings.accessibility;
    const base = Math.min(window.innerWidth / 400, window.innerHeight / 225);
    // Phones and tablets: a bigger UI so text stays readable at arm's length.
    const coarse = window.matchMedia?.('(pointer: coarse)').matches ? 1.3 : 1;
    const floor = coarse > 1 ? 2.1 : 1.5;
    const u = Math.max(floor, Math.round(base * a.uiScale * coarse * 4) / 4);
    document.documentElement.style.setProperty('--u', `${u}px`);
    document.documentElement.style.setProperty('--ts', String(TEXT_SCALE[a.textSize]));
  }

  applySettings(): void {
    const s = this.settings.all;
    const root = document.documentElement;
    const a = s.accessibility;
    root.classList.toggle('high-contrast', a.highContrast);
    root.classList.toggle('font-readable', a.font === 'readable');
    root.classList.toggle('reduce-motion', a.reduceMotion);
    for (const m of ['protanopia', 'deuteranopia', 'tritanopia']) root.classList.toggle(`cb-${m}`, a.colorblind === m);
    root.dataset.subtitleSize = a.subtitleSize;
    root.style.setProperty('--sub-bg', String(a.subtitleBackground));
    root.dataset.hud = s.gameplay.hud;
    this.applyUiScale();
    this.renderer.applySettings(s.graphics);
    this.renderer.setColorblind(a.colorblind);
    this.renderer.flashScale = a.reduceFlashing ? 0.15 : 1;
    this.audio.setSettings(s.audio);
    this.input.setBindings(s.controls.bindings);
    if (this.env) {
      this.env.setShadowQuality(s.graphics.shadows);
      this.env.particleDensity = s.graphics.weatherParticles === 'low' ? 0.3 : s.graphics.weatherParticles === 'medium' ? 0.6 : 1;
    }
    this.fpsEl.classList.toggle('is-hidden', !s.graphics.showFps);
    refreshAllKeys();
  }

  // ---------------------------------------------------------------- input

  private onPress(p: InputPress): void {
    if (!this.audio.unlocked && this.ready) this.audio.unlock();
    if (this.screens.handle(p)) return;
  }

  // ----------------------------------------------------------------- loop

  private frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    const raw = Math.min(0.1, (now - this.last) / 1000);
    const limit = this.settings.graphics.fpsLimit;
    this.accum += raw;
    this.last = now;
    if (limit > 0 && this.accum < 1 / limit - 0.002) return;
    const dt = Math.min(0.1, this.accum);
    this.accum = 0;

    this.fpsFrames++;
    this.fpsTime += dt;
    if (this.fpsTime >= 0.5) {
      this.fpsEl.textContent = `${Math.round(this.fpsFrames / this.fpsTime)} FPS · ${this.renderer.lowW}×${this.renderer.lowH}`;
      this.fpsFrames = 0;
      this.fpsTime = 0;
    }

    this.input.update(dt);
    this.screens.update(dt);
    if (!this.ready) {
      this.input.endFrame();
      return;
    }

    const paused = this.screens.pausesGame;
    const gdt = this.mode === 'game' ? dt * this.timeScale : dt;
    if (this.mode === 'game' && this.sandbox) {
      this.sandbox.update(paused ? 0 : gdt, paused);
      if (!paused && this.settings.gameplay.autosave) {
        this.autosaveTimer += dt;
        if (this.autosaveTimer > 180 && this.canSave) {
          this.autosaveTimer = 0;
          this.saveGame('auto', true);
        }
      }
    } else if (this.mode === 'menu' || this.mode === 'intro' || this.mode === 'boot') {
      this.director.update(dt);
    }

    const worldDt = this.mode === 'game' && paused ? 0 : gdt;
    if (this.view === 'studio' && this.studio) {
      this.studio.update(dt);
      this.renderer.fade = 0;
      this.renderer.grade.tint.setRGB(1, 1, 1);
      this.renderer.grade.saturation = 1.08;
      this.renderer.grade.contrast = 1.05;
      this.renderer.grade.vignette = 0.35;
      this.renderer.flash = 0;
      this.renderer.render(this.studio.scene, this.studio.rig);
    } else {
      this.env.update(worldDt, this.rig.target, this.rig.distance, this.rig.viewHeight, this.settings.accessibility.reduceFlashing);
      this.cityScene.focus.copy(this.rig.target);
      this.cityScene.update(worldDt, this.env.state);
      if (this.mode !== 'game') this.world.minutes = 2 * 1440 + this.env.hour * 60;
      this.world.update(worldDt, this.rig.target, this.rig.target, this.env.state, this.env.params.cloud * 0.6 + this.env.params.rain * 0.5 + this.env.params.fog * 0.4, this.mode !== 'game' || paused);
      this.renderer.grade.tint.copy(this.env.grade.tint);
      this.renderer.grade.saturation = this.env.grade.saturation * (this.mode === 'game' && paused ? 0.55 : 1);
      this.renderer.grade.contrast = this.env.grade.contrast;
      this.renderer.grade.vignette = this.mode === 'game' && paused ? 0.5 : 0.28;
      this.renderer.flash = this.env.flash;
      if (this.mode !== 'game') {
        this.renderer.fade = this.director.fade;
        this.renderer.fadeType = this.director.fadeType;
      } else this.renderer.fade = 0;
      this.renderer.render(this.scene, this.rig);
      if (this.audio.unlocked) this.audio.setAmbience(this.mode === 'game' && paused ? { rain: 0, waves: 0, city: 0, wind: 0 } : this.env.ambience());
    }
    this.hud?.update(dt);
    this.input.endFrame();
  };
}

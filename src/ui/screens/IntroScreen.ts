import * as THREE from 'three';
import { h } from '../core/dom';
import { Screen } from '../core/Screen';
import { hintBar } from '../components';
import { logo } from '../components/logo';
import { ORIGINS, type Appearance } from '@/data/appearance';
import { DISTRICTS, type DistrictId } from '@/world/CityData';
import type { Shot, Mood } from '@/render/CinematicDirector';
import type { InputPress } from '@/core/Input';

interface Beat {
  district: DistrictId;
  yaw: number;
  mood: Mood;
  lines: string[];
  duration: number;
  view: number;
}

/**
 * Opening cinematic: letterboxed story beats over scripted camera moves
 * through the districts, ending at the bus stop where the game begins.
 * Tap to advance a beat, hold to skip the whole intro.
 */
export class IntroScreen extends Screen {
  private beats: Beat[];
  private beat = -1;
  private place = h('div.intro__place');
  private placeSub = h('div.intro__place-sub');
  private sub = h('div.subtitle.intro__sub');
  private text = '';
  private typed = 0;
  private hold = 0;
  private lastT = performance.now();
  private holdRing = h('span.hold__ring');
  private holdEl!: HTMLElement;
  private ending = false;
  private finale!: HTMLElement;

  constructor(private a: Appearance) {
    super('screen--intro');
    this.pausesGame = true;
    const origin = ORIGINS.find((o) => o.id === a.origin)!;
    this.beats = [
      { district: 'point', yaw: 0, mood: { hour: 5.9, weather: 'fog', timelapse: 0.25 }, view: 84, duration: 7, lines: ['Solmera Bay. Summer, 1987.', 'A town built on sun, salt and other people\'s money.'] },
      { district: 'keys', yaw: 1, mood: { hour: 19.6, weather: 'clear', timelapse: 0.05 }, view: 110, duration: 6.5, lines: ['The Hallorans own the land.', 'Every lot, every permit, every judge with a mortgage on the Keys.'] },
      { district: 'beach', yaw: 2, mood: { hour: 23.2, weather: 'rain' }, view: 90, duration: 6.5, lines: ['The Ortegas own the night.', 'If it glows, pours or deals cards on the Sunset Strip, they get a cut.'] },
      { district: 'harbor', yaw: 3, mood: { hour: 2.5, weather: 'storm' }, view: 95, duration: 6.5, lines: ['The Vosses own the docks —', 'and everything that comes through them without a manifest.'] },
      { district: 'flats', yaw: 0, mood: { hour: 17.6, weather: 'cloudy', timelapse: 0.1 }, view: 105, duration: 6.5, lines: ['Three families. One truce. Nobody remembers who signed it.', 'Everyone remembers who broke the last one.'] },
      { district: 'beach', yaw: 1, mood: { hour: 18.1, weather: 'clear', timelapse: 0.08 }, view: 42, duration: 7.5, lines: [`And then there's you, ${a.firstName}.`, `${origin.introLine}.`, 'Off the bus. No allegiance. Not yet.'] },
    ];
  }

  protected build(): void {
    this.holdEl = h('div.hold', null, this.holdRing, h('span.hold__label', { text: 'Hold to skip' }));
    this.finale = h('div.intro__finale.is-hidden', null, logo('xl'), h('div.intro__starring', null, h('span', { text: 'Starring' }), h('strong', { text: `${this.a.firstName} ${this.a.nickname ? `“${this.a.nickname}” ` : ''}${this.a.lastName}` })));
    this.root.append(
      h('div.letterbox.letterbox--top'),
      h('div.letterbox.letterbox--bottom'),
      h('div.intro__location', null, this.place, this.placeSub),
      this.sub,
      this.finale,
      h('div.intro__skip', null, this.holdEl, hintBar([['uiConfirm', 'Next'], ['skip', 'Hold: Skip']])),
    );
    this.root.addEventListener('click', () => this.nextLine());
  }

  override onEnter(): void {
    super.onEnter();
    const app = this.app;
    app.audio.playMusic('intro');
    const dir = app.director;
    const shots: Shot[] = this.beats.map((b) => {
      const s = dir.districtShot(b.district, b.duration, b.yaw, b.mood);
      s.viewHeight = b.view;
      return s;
    });
    // Final shot: slow push-in on the bus stop where the player arrives.
    const sp = app.city.spawn;
    const last = shots[shots.length - 1];
    last.from = new THREE.Vector3(sp.x - 14, 0, sp.z + 10);
    last.to = new THREE.Vector3(sp.x, 0, sp.z);
    last.viewHeight = 42;
    dir.autoMood = false;
    dir.onShot = () => this.onBeat();
    dir.playScript(shots, () => this.finish());
  }

  private onBeat(): void {
    this.beat++;
    const b = this.beats[this.beat];
    if (!b) return;
    const d = DISTRICTS[b.district];
    this.place.textContent = d.name;
    this.place.style.setProperty('--district', d.color);
    this.placeSub.textContent = d.tagline;
    const loc = this.place.parentElement!;
    loc.classList.remove('is-in');
    void loc.offsetWidth;
    loc.classList.add('is-in');
    this.lineIndex = 0;
    this.lineTimer = 0;
    this.setLine(b.lines[0]);
  }

  private lineIndex = 0;
  private lineTimer = 0;

  private setLine(t: string): void {
    this.text = t;
    this.typed = 0;
    this.sub.textContent = '';
    this.sub.classList.toggle('is-empty', !t);
  }

  private nextLine(): void {
    if (this.ending) return;
    if (this.typed < this.text.length) {
      this.typed = this.text.length;
      this.sub.textContent = this.text;
      return;
    }
    this.app.director.skip();
  }

  private finish(): void {
    if (this.ending) return;
    this.ending = true;
    const app = this.app;
    app.director.onShot = undefined;
    app.director.autoMood = true;
    this.sub.classList.add('is-empty');
    this.root.classList.add('is-finale');
    this.finale.classList.remove('is-hidden');
    app.audio.play('mission');
    setTimeout(() => app.enterGame({ fresh: true }), app.reduceMotion ? 1200 : 3000);
  }

  override update(dt: number): void {
    if (this.ending) return;
    // Typewriter.
    if (this.typed < this.text.length) {
      const before = Math.floor(this.typed);
      this.typed = Math.min(this.text.length, this.typed + dt * 38);
      if (Math.floor(this.typed) !== before) this.sub.textContent = this.text.slice(0, Math.floor(this.typed));
    } else {
      const b = this.beats[this.beat];
      if (b) {
        this.lineTimer += dt;
        const per = b.duration / b.lines.length;
        if (this.lineTimer > per - 0.2 && this.lineIndex < b.lines.length - 1) {
          this.lineTimer = 0;
          this.lineIndex++;
          this.setLine(b.lines[this.lineIndex]);
        }
      }
    }
    // Hold-to-skip.
    const input = this.app.input;
    const holding = input.isDown('skip') || input.isDown('pause');
    const needHold = this.app.settings.accessibility.holdToSkip;
    // Real time, so slow frames never make the hold feel longer.
    const now = performance.now();
    const realDt = Math.min(0.25, (now - this.lastT) / 1000);
    this.lastT = now;
    this.hold = holding ? this.hold + realDt : Math.max(0, this.hold - realDt * 3);
    this.holdEl.classList.toggle('is-on', this.hold > 0.05);
    this.holdRing.style.setProperty('--p', String(Math.min(1, this.hold / 1.1)));
    if (this.hold >= (needHold ? 1.1 : 0.05)) this.skipAll();
  }

  private skipAll(): void {
    if (this.ending) return;
    this.app.audio.play('select');
    this.app.director.playScript([], () => {});
    this.finish();
  }

  override handle(p: InputPress): boolean {
    if (p.repeat) return true;
    if (p.ui === 'uiConfirm' || p.game.includes('interact')) this.nextLine();
    return true;
  }

  override onBack(): void {}
}

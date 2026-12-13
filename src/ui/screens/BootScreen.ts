import { h, wait } from '../core/dom';
import { Screen } from '../core/Screen';
import { logo } from '../components/logo';
import { icon } from '../components/icons';
import { keycap } from '../components';
import { VERSION } from '@/version';
import type { InputPress } from '@/core/Input';

type Stage = 'splash' | 'warning' | 'title' | 'leaving';

/**
 * Boot sequence: studio splash → content notice with a live loading bar while
 * the city is generated → animated title card ("press any key"), which also
 * unlocks Web Audio (browsers require a user gesture).
 */
export class BootScreen extends Screen {
  private stage: Stage = 'splash';
  private splash!: HTMLElement;
  private warning!: HTMLElement;
  private title!: HTMLElement;
  private bar = h('span.boot__fill');
  private barLabel = h('span.boot__label', { text: 'Initialising' });
  private loaded = false;
  private skipSplash = false;

  constructor() {
    super('screen--boot');
    this.opaque = false;
  }

  protected build(): void {
    const mark = h('div.studio-mark');
    // 7x7 pixel emblem: a star-burst built of cells.
    const P = ['0001000', '0011100', '1111111', '0111110', '0011100', '0110110', '0100010'];
    P.forEach((row, y) =>
      [...row].forEach((c, x) => {
        if (c !== '1') return;
        const cell = h('i');
        cell.style.gridArea = `${y + 1} / ${x + 1}`;
        cell.style.animationDelay = `${(x + y) * 0.035}s`;
        mark.append(cell);
      }),
    );
    this.splash = h('div.boot__splash', null, mark, h('div.studio-name', { text: 'pablodev-star' }), h('div.studio-sub', { text: 'presents' }));
    this.warning = h(
      'div.boot__warning.is-hidden',
      null,
      h('div.boot__warning-icon', null, icon('warn')),
      h('h2.boot__warning-title', { text: 'Before you play' }),
      h(
        'p',
        null,
        'No Allegiance is a work of fiction. Any resemblance to real people, places or events is coincidental. It contains stylised crime, mature themes and ',
        h('strong', { text: 'flashing lights' }),
        ' (lightning, neon, muzzle flashes).',
      ),
      h('p', { text: 'Photosensitive players can turn on "Reduce Flashing" in Settings › Accessibility at any time.' }),
      h('div.boot__progress', null, h('div.boot__bar', null, this.bar), this.barLabel),
    );
    const press = h('div.boot__press', null, h('span', { text: 'Press any key' }), h('span.boot__press-keys', null, keycap('Enter'), keycap('A', 'key--pad')));
    this.title = h('div.boot__title.is-hidden', null, logo('xl'), press, h('div.boot__legal', { text: `v${VERSION} · Phase 1 preview · Made with three.js` }));
    this.root.append(h('div.boot__black'), this.splash, this.warning, this.title);
    this.root.addEventListener('pointerdown', () => {
      if (this.stage === 'splash') this.skipSplash = true;
      else if (this.stage === 'title') this.leave();
    });
  }

  override onEnter(): void {
    super.onEnter();
    void this.run();
  }

  private async run(): Promise<void> {
    const app = this.app;
    const building = app.buildWorld((p, label) => {
      this.bar.style.width = `${Math.round(p * 20) * 5}%`;
      this.barLabel.textContent = label;
    });
    void building.then(() => (this.loaded = true));
    // Splash (skippable once the user taps).
    for (let t = 0; t < 2600 && !this.skipSplash; t += 100) await wait(100);
    this.splash.classList.add('is-out');
    await wait(400);
    this.splash.remove();
    this.stage = 'warning';
    this.warning.classList.remove('is-hidden');
    const shownAt = performance.now();
    await building;
    const left = 2200 - (performance.now() - shownAt);
    if (left > 0) await wait(left);
    this.warning.classList.add('is-out');
    await wait(350);
    this.warning.remove();
    this.stage = 'title';
    this.root.classList.add('is-title');
    this.title.classList.remove('is-hidden');
  }

  private leave(): void {
    if (this.stage !== 'title' || !this.loaded) return;
    this.stage = 'leaving';
    const app = this.app;
    app.audio.unlock();
    app.audio.play('start');
    this.root.classList.add('is-leaving-title');
    setTimeout(() => app.goToMainMenu(), 520);
  }

  override handle(p: InputPress): boolean {
    if (p.repeat) return true;
    if (this.stage === 'splash') this.skipSplash = true;
    else if (this.stage === 'title') this.leave();
    return true;
  }

  override onBack(): void {}
}

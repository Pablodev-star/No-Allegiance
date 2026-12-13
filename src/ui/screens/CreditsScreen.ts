import { h } from '../core/dom';
import { Screen } from '../core/Screen';
import { hintBar } from '../components';
import { logo } from '../components/logo';
import { VERSION } from '@/version';
import type { InputPress } from '@/core/Input';

const SECTIONS: [string, [string, string][]][] = [
  ['Created by', [['Game design & direction', 'pablodev-star']]],
  [
    'Development',
    [
      ['Engine, rendering & tools', 'pablodev-star with Claude Code'],
      ['Pixel pipeline & shaders', 'Original work'],
      ['Procedural city of Solmera Bay', 'Original work'],
      ['UI design system', 'Original work'],
    ],
  ],
  [
    'Audio',
    [
      ['Music & sound effects', 'Synthesised live with the Web Audio API'],
      ['Ambience', 'Procedural rain, surf, wind and city noise'],
    ],
  ],
  [
    'Typefaces (SIL Open Font License)',
    [
      ['Silkscreen', 'Jason Kottke'],
      ['Pixelify Sans', 'Stefie Justprince'],
      ['VT323', 'Peter Hull'],
      ['Atkinson Hyperlegible', 'Braille Institute of America'],
    ],
  ],
  [
    'Open source',
    [
      ['three.js', 'MIT License · three.js authors'],
      ['Vite', 'MIT License · VoidZero & contributors'],
      ['TypeScript', 'Apache 2.0 · Microsoft'],
      ['Vitest', 'MIT License · Vitest team'],
    ],
  ],
  [
    'Cast of Solmera Bay',
    [
      ['Marisol Duarte', 'Taco truck owner, unofficial welcome committee'],
      ['The Newsie', 'Sells the Sentinel, knows everything'],
      ['The Hallorans · The Ortegas · The Vosses', 'Coming soon'],
    ],
  ],
  ['Special thanks', [['Everyone who plays early builds', 'and tells us what is broken']]],
];

/** Auto-scrolling end credits. Hold ↓ to speed up, ↑ to rewind. */
export class CreditsScreen extends Screen {
  private roll!: HTMLElement;
  private y = 0;
  private speed = 28;

  constructor() {
    super('screen--credits');
  }

  protected build(): void {
    this.roll = h(
      'div.credits__roll',
      null,
      logo('m', false),
      ...SECTIONS.map(([title, rows]) =>
        h('section.credits__section', null, h('h3.credits__title', { text: title }), ...rows.map(([k, v]) => h('div.credits__row', null, h('span.credits__k', { text: k }), h('span.credits__v', { text: v })))),
      ),
      h('div.credits__end', null, h('p', { text: 'No Allegiance is a work of fiction.' }), h('p', { text: `Version ${VERSION} · Phase 1 of 6` }), h('p.credits__thanks', { text: 'Thanks for playing.' })),
    );
    this.root.append(h('div.scrim-full.credits__scrim'), h('div.credits__window', null, this.roll), h('div.footer-bar', null, h('span'), hintBar([
      ['uiDown', 'Fast forward'],
      ['uiBack', 'Back', () => this.onBack()],
    ])));
  }

  override onEnter(): void {
    super.onEnter();
    this.y = window.innerHeight * 0.85;
  }

  override update(dt: number): void {
    const input = this.app.input;
    const fast = input.isDown('moveDown');
    const rew = input.isDown('moveUp');
    const target = fast ? 160 : rew ? -120 : 28;
    this.speed += (target - this.speed) * Math.min(1, dt * 6);
    this.y -= this.speed * dt * (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--u')) / 3 || 1);
    const h = this.roll.offsetHeight;
    if (this.y < -h) this.y = window.innerHeight;
    if (this.y > window.innerHeight) this.y = window.innerHeight;
    this.roll.style.transform = `translate3d(-50%, ${Math.round(this.y)}px, 0)`;
  }

  override handle(p: InputPress): boolean {
    if (p.ui === 'uiBack' || p.ui === 'uiConfirm') {
      if (!p.repeat) this.onBack();
      return true;
    }
    return true;
  }
}

import { h } from '../core/dom';
import { Screen } from '../core/Screen';
import { icon } from '../components/icons';
import { renderTutorialText } from '../systems/Tutorial';
import { DISTRICTS } from '@/world/CityData';

const TIPS = [
  'Hold {sprint} to sprint. Stamina refills when you walk or stand still.',
  'Rotate the camera in 90° steps with {cameraLeft} and {cameraRight}. The world snaps to the pixel grid, so nothing ever shimmers.',
  'Press {map} and click anywhere to drop a waypoint. It shows up on your minimap.',
  'Your phone ({phone}) holds messages, contacts, the bank and a camera. Photos are kept in your save.',
  'The game autosaves every few minutes. You can also save manually to five slots from the pause menu.',
  'Every control can be rebound in Settings › Controls. Gamepads work too.',
  'Accessibility options include colour-blind filters, larger text, subtitles and reduced motion.',
  'Each district of Solmera Bay has its own look, sound and, later on, its own crews.',
  'Origins matter: Drifters sprint longer, Field Medics heal over time.',
  'Pixel density in Settings › Graphics changes how chunky the world looks. "Classic" is the intended look.',
];

/**
 * Animated loading screen. Runs an async task, shows its progress, then calls
 * `done` once the bar has visibly finished (so it never feels like a jump cut).
 */
export class LoadingScreen extends Screen {
  private bar = h('span.loading__fill');
  private pct = h('span.loading__pct');
  private target = 0;
  private shown = 0;
  private finished = false;
  private tipIndex = Math.floor(Math.random() * TIPS.length);
  private tipEl = h('div.loading__tip-text');
  private tipTimer = 0;

  constructor(
    private task: (progress: (p: number) => void) => Promise<void>,
    private done: () => void,
  ) {
    super('screen--loading');
    this.opaque = true;
  }

  protected build(): void {
    const d = Object.values(DISTRICTS)[Math.floor(Math.random() * Object.keys(DISTRICTS).length)];
    const skyline = h('div.loading__skyline');
    for (let i = 0; i < 36; i++) {
      const b = h('i');
      b.style.height = `${18 + ((i * 37) % 11) * 6 + (i % 5 === 0 ? 24 : 0)}%`;
      b.style.animationDelay = `${(i % 9) * 0.07}s`;
      skyline.append(b);
    }
    this.root.append(
      h('div.loading__sun'),
      skyline,
      h(
        'div.loading__center',
        null,
        h('div.loading__district', { style: { color: d.color } }, d.name),
        h('div.loading__tagline', { text: d.tagline }),
      ),
      h(
        'div.loading__bottom',
        null,
        h('div.loading__tip', null, h('span.loading__tip-label', null, icon('info'), 'Tip'), this.tipEl),
        h('div.loading__bar', null, this.bar, h('span.loading__segs')),
        h('div.loading__status', null, h('span.loading__spinner'), h('span', { text: 'Loading' }), this.pct),
      ),
    );
    this.showTip();
  }

  private showTip(): void {
    this.tipEl.replaceChildren(renderTutorialText(TIPS[this.tipIndex % TIPS.length]));
    this.tipEl.classList.remove('is-in');
    void this.tipEl.offsetWidth;
    this.tipEl.classList.add('is-in');
  }

  override onEnter(): void {
    super.onEnter();
    const started = performance.now();
    void this.task((p) => (this.target = p)).then(async () => {
      // Keep the screen up long enough to read a tip.
      const min = 1600 - (performance.now() - started);
      if (min > 0) await new Promise((r) => setTimeout(r, min));
      this.target = 1;
      this.finished = true;
    });
  }

  override update(dt: number): void {
    this.shown += (this.target - this.shown) * Math.min(1, dt * 5);
    if (this.target - this.shown < 0.004) this.shown = this.target;
    const stepped = Math.floor(this.shown * 40) / 40;
    this.bar.style.width = `${stepped * 100}%`;
    this.pct.textContent = `${Math.round(this.shown * 100)}%`;
    this.tipTimer += dt;
    if (this.tipTimer > 6) {
      this.tipTimer = 0;
      this.tipIndex++;
      this.showTip();
    }
    if (this.finished && this.shown >= 1) {
      this.finished = false;
      this.done();
    }
  }

  override handle(): boolean {
    return true;
  }
}

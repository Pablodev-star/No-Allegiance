import { h } from '../core/dom';
import type { AudioEngine } from '@/core/Audio';

/** Difficulty for a vehicle tier (0 = beater … 4 = supercar). */
export function lockDifficulty(tier: number): { green: number; red: number; speed: number; passes: number } {
  const t = Math.max(0, Math.min(4, tier));
  return {
    green: [0.24, 0.18, 0.13, 0.09, 0.065][t],
    red: [0.16, 0.22, 0.3, 0.36, 0.42][t],
    speed: [0.55, 0.72, 0.92, 1.12, 1.35][t],
    passes: t >= 3 ? 2 : 1,
  };
}

export type LockResult = 'hit' | 'miss' | 'red';

/** Where the marker lands decides the outcome. Pure for tests. */
export function judgeLock(pos: number, greenAt: number, green: number, red: number): LockResult {
  const d = Math.abs(pos - greenAt);
  if (d <= green / 2) return 'hit';
  if (d <= green / 2 + red / 2) return 'red';
  return 'miss';
}

/**
 * The lock minigame: a marker sweeps left and right over a bar; tap while
 * it's in the green to beat the lock. Red resets it. Pricier cars have a
 * smaller green, more red, a faster marker and sometimes two locks in a row.
 */
export class LockMinigame {
  readonly el: HTMLElement;
  private bar: HTMLElement;
  private greenEl: HTMLElement;
  private redEl: HTMLElement;
  private marker: HTMLElement;
  private pips: HTMLElement;
  private label: HTMLElement;
  private pos = 0;
  private dir = 1;
  private greenAt = 0.5;
  private passed = 0;
  private flash = 0;
  private cfg = lockDifficulty(0);
  active = false;
  private done: (() => void) | null = null;
  private failed: (() => void) | null = null;

  constructor(
    parent: HTMLElement,
    private audio: AudioEngine,
  ) {
    this.greenEl = h('div.lock__green');
    this.redEl = h('div.lock__red');
    this.marker = h('div.lock__marker');
    this.bar = h('div.lock__bar', null, this.redEl, this.greenEl, this.marker);
    this.pips = h('div.lock__pips');
    this.label = h('div.lock__label', { text: 'Pick the lock' });
    this.el = h('div.lock', null, this.label, this.bar, this.pips, h('div.lock__hint', { text: 'Tap Interact / Attack in the green · move to give up' }));
    parent.append(this.el);
  }

  /** `title` replaces "Breaking into the …"; `passes` overrides the number of locks. */
  start(tier: number, name: string, done: () => void, failed: () => void, opts: { passes?: number; title?: string } = {}): void {
    this.cfg = { ...lockDifficulty(tier), ...(opts.passes ? { passes: opts.passes } : {}) };
    this.done = done;
    this.failed = failed;
    this.passed = 0;
    this.active = true;
    this.label.textContent = opts.title ?? `Breaking into the ${name}`;
    this.reset(true);
    this.el.classList.add('is-on');
  }

  private reset(full: boolean): void {
    if (full) this.passed = 0;
    this.pos = Math.random() < 0.5 ? 0 : 1;
    this.dir = this.pos === 0 ? 1 : -1;
    const c = this.cfg;
    const margin = c.green / 2 + c.red / 2 + 0.02;
    this.greenAt = margin + Math.random() * (1 - margin * 2);
    this.greenEl.style.left = `${(this.greenAt - c.green / 2) * 100}%`;
    this.greenEl.style.width = `${c.green * 100}%`;
    this.redEl.style.left = `${(this.greenAt - c.green / 2 - c.red / 2) * 100}%`;
    this.redEl.style.width = `${(c.green + c.red) * 100}%`;
    this.pips.replaceChildren(...Array.from({ length: c.passes }, (_, i) => h('span.lock__pip', { class: { 'is-done': i < this.passed } })));
  }

  update(dt: number): void {
    if (!this.active) return;
    const speed = this.cfg.speed * (1 + this.passed * 0.2);
    this.pos += this.dir * speed * dt;
    if (this.pos > 1) {
      this.pos = 2 - this.pos;
      this.dir = -1;
    } else if (this.pos < 0) {
      this.pos = -this.pos;
      this.dir = 1;
    }
    this.marker.style.left = `${this.pos * 100}%`;
    this.flash = Math.max(0, this.flash - dt);
    if (this.flash <= 0) this.el.classList.remove('is-bad', 'is-good');
  }

  tap(): void {
    if (!this.active) return;
    const r = judgeLock(this.pos, this.greenAt, this.cfg.green, this.cfg.red);
    if (r === 'hit') {
      this.passed++;
      this.audio.play('select', { pitch: 1.2 + this.passed * 0.2 });
      this.el.classList.add('is-good');
      this.flash = 0.25;
      if (this.passed >= this.cfg.passes) {
        this.audio.play('success');
        this.close();
        this.done?.();
        return;
      }
      this.reset(false);
    } else if (r === 'red') {
      this.audio.play('fail');
      this.el.classList.add('is-bad');
      this.flash = 0.35;
      this.reset(true);
    } else {
      this.audio.play('minigame', { pitch: 0.7 });
    }
  }

  cancel(): void {
    if (!this.active) return;
    this.close();
    this.failed?.();
  }

  private close(): void {
    this.active = false;
    this.el.classList.remove('is-on', 'is-bad', 'is-good');
  }

  destroy(): void {
    this.el.remove();
  }
}

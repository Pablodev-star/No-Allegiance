import { h } from '../core/dom';
import { formatMoney } from '@/core/math';

/**
 * Top-of-screen strip for a job in progress (a burglary or a hold-up): the
 * haul so far, counting up as things go in the bag, a hint and an optional
 * progress bar.
 */
export class HeistPanel {
  readonly el: HTMLElement;
  private title: HTMLElement;
  private value: HTMLElement;
  private count: HTMLElement;
  private hint: HTMLElement;
  private bar: HTMLElement;
  private fill: HTMLElement;
  private feed: HTMLElement;
  private shown = 0;
  private target = 0;

  constructor(parent: HTMLElement) {
    this.title = h('div.heist__title');
    this.value = h('div.heist__value', { text: '$0' });
    this.count = h('div.heist__count');
    this.hint = h('div.heist__hint');
    this.fill = h('div.heist__fill');
    this.bar = h('div.heist__bar', null, this.fill);
    this.feed = h('div.heist__feed');
    this.el = h('div.heist', null, h('div.heist__head', null, this.title, this.count), this.value, this.bar, this.hint, this.feed);
    parent.append(this.el);
  }

  show(title: string, hint: string): void {
    this.title.textContent = title;
    this.hint.textContent = hint;
    this.shown = this.target = 0;
    this.value.textContent = formatMoney(0);
    this.count.textContent = '';
    this.feed.replaceChildren();
    this.progress(-1);
    this.el.classList.add('is-on');
  }

  setHint(hint: string): void {
    if (this.hint.textContent !== hint) this.hint.textContent = hint;
  }

  setHaul(total: number, items: number): void {
    this.target = total;
    this.count.textContent = items ? `${items} item${items === 1 ? '' : 's'}` : '';
  }

  /** −1 hides the bar. */
  progress(p: number): void {
    this.bar.style.display = p < 0 ? 'none' : '';
    if (p >= 0) this.fill.style.width = `${Math.min(100, p * 100)}%`;
  }

  /** "+ Necklace $320" floating up under the strip. */
  pop(text: string): void {
    const e = h('div.heist__pop', { text });
    this.feed.append(e);
    setTimeout(() => e.remove(), 1800);
    this.el.classList.remove('is-bump');
    void this.el.offsetWidth;
    this.el.classList.add('is-bump');
  }

  update(dt: number): void {
    if (this.shown === this.target) return;
    const step = Math.max(5, Math.abs(this.target - this.shown) * Math.min(1, dt * 6));
    this.shown = this.shown < this.target ? Math.min(this.target, this.shown + step) : Math.max(this.target, this.shown - step);
    this.value.textContent = formatMoney(Math.round(this.shown));
  }

  hide(): void {
    this.el.classList.remove('is-on');
  }

  get visible(): boolean {
    return this.el.classList.contains('is-on');
  }

  destroy(): void {
    this.el.remove();
  }
}

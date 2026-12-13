/**
 * Spatial focus navigation for keyboard and gamepad. Any element marked with
 * `data-focus` inside the scope can be reached with arrows/WASD/D-pad; the
 * nearest element in the pressed direction wins, so grids, lists and free
 * layouts all "just work". Elements can opt into left/right adjustment
 * (sliders, selectors) by registering an adjuster.
 */
export type Dir = 'up' | 'down' | 'left' | 'right';

interface FocusExtras {
  adjust?: (delta: number) => void;
  activate?: () => void;
  onFocus?: () => void;
}

const extras = new WeakMap<HTMLElement, FocusExtras>();

export function focusable(el: HTMLElement, opts: FocusExtras = {}): HTMLElement {
  el.dataset.focus = '';
  extras.set(el, { ...extras.get(el), ...opts });
  return el;
}

export function getExtras(el: HTMLElement): FocusExtras | undefined {
  return extras.get(el);
}

export class FocusNavigator {
  current: HTMLElement | null = null;
  onMove?: (el: HTMLElement) => void;
  /** Wraps from one end of a column to the other. */
  wrap = true;

  constructor(public scope: HTMLElement) {
    scope.addEventListener('mouseover', (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-focus]');
      if (el && scope.contains(el) && el !== this.current && this.isAvailable(el)) this.focus(el, false);
    });
  }

  items(): HTMLElement[] {
    return [...this.scope.querySelectorAll<HTMLElement>('[data-focus]')].filter((el) => this.isAvailable(el));
  }

  private isAvailable(el: HTMLElement): boolean {
    if (el.closest('[data-focus-disabled]') || el.hasAttribute('disabled') || el.classList.contains('is-disabled')) return false;
    if (el.closest('.is-hidden')) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  focus(el: HTMLElement | null, scroll = true): void {
    if (this.current === el) return;
    this.current?.classList.remove('is-focused');
    this.current = el;
    if (!el) return;
    el.classList.add('is-focused');
    if (scroll) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    extras.get(el)?.onFocus?.();
    this.onMove?.(el);
  }

  focusFirst(): void {
    const items = this.items();
    const preferred = items.find((e) => e.hasAttribute('data-autofocus')) ?? items[0] ?? null;
    this.focus(preferred);
  }

  /** Re-validates focus after the DOM changed. */
  refresh(): void {
    if (!this.current || !this.scope.contains(this.current) || !this.isAvailable(this.current)) this.focusFirst();
  }

  move(dir: Dir): boolean {
    const items = this.items();
    if (!items.length) return false;
    if (!this.current || !items.includes(this.current)) {
      this.focusFirst();
      return true;
    }
    const from = this.current.getBoundingClientRect();
    const fx = from.left + from.width / 2;
    const fy = from.top + from.height / 2;
    let best: HTMLElement | null = null;
    let bestScore = Infinity;
    for (const el of items) {
      if (el === this.current) continue;
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      const dx = x - fx;
      const dy = y - fy;
      let primary: number;
      let secondary: number;
      switch (dir) {
        case 'up':
          if (r.bottom > from.top + 2 && dy >= -2) continue;
          primary = -dy;
          secondary = Math.abs(dx);
          break;
        case 'down':
          if (r.top < from.bottom - 2 && dy <= 2) continue;
          primary = dy;
          secondary = Math.abs(dx);
          break;
        case 'left':
          if (r.right > from.left + 2 && dx >= -2) continue;
          primary = -dx;
          secondary = Math.abs(dy);
          break;
        case 'right':
          if (r.left < from.right - 2 && dx <= 2) continue;
          primary = dx;
          secondary = Math.abs(dy);
          break;
      }
      if (primary <= 0) continue;
      const score = primary + secondary * 2.2;
      if (score < bestScore) {
        bestScore = score;
        best = el;
      }
    }
    if (!best && this.wrap && (dir === 'up' || dir === 'down')) {
      // Wrap within the same column.
      const col = items.filter((el) => {
        const r = el.getBoundingClientRect();
        return Math.abs(r.left + r.width / 2 - fx) < Math.max(from.width, r.width) / 2;
      });
      if (col.length > 1) {
        col.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
        best = dir === 'down' ? col[0] : col[col.length - 1];
        if (best === this.current) best = null;
      }
    }
    if (best) {
      this.focus(best);
      return true;
    }
    return false;
  }

  adjust(delta: number): boolean {
    const fn = this.current && extras.get(this.current)?.adjust;
    if (!fn) return false;
    fn(delta);
    return true;
  }

  activate(): boolean {
    const el = this.current;
    if (!el) return false;
    const ex = extras.get(el);
    if (ex?.activate) ex.activate();
    else el.click();
    return true;
  }
}

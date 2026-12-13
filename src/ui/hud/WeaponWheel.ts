import { h } from '../core/dom';
import { icon } from '../components/icons';
import { ITEMS } from '@/data/items';
import type { WeaponDef } from '@/data/weapons';

/**
 * Hold the weapon-wheel key: owned weapons fan out in a ring, the pointer (or
 * the move stick) picks one, letting go equips it. Time slows while it's open.
 */
export class WeaponWheel {
  readonly el: HTMLElement;
  private ring: HTMLElement;
  private center: HTMLElement;
  private slots: { w: WeaponDef; el: HTMLElement; a: number }[] = [];
  private sel = -1;
  open = false;

  constructor(parent: HTMLElement) {
    this.ring = h('div.wheel__ring');
    this.center = h('div.wheel__center');
    this.el = h('div.wheel', null, this.ring, this.center);
    parent.append(this.el);
  }

  show(list: WeaponDef[], current: string, ammo: (w: WeaponDef) => string): void {
    this.open = true;
    this.ring.replaceChildren();
    this.slots = list.map((w, i) => {
      const a = (i / list.length) * Math.PI * 2 - Math.PI / 2;
      const def = ITEMS[w.item];
      const el = h(
        'div.wheel__slot',
        { class: { 'is-current': w.id === current } },
        icon(def?.icon ?? 'fist', 'wheel__icon'),
        h('div.wheel__name', { text: w.name }),
        h('div.wheel__ammo', { text: ammo(w) }),
      );
      const R = 34;
      el.style.left = `calc(50% + ${Math.cos(a) * R}vmin)`;
      el.style.top = `calc(50% + ${Math.sin(a) * R}vmin)`;
      this.ring.append(el);
      return { w, el, a };
    });
    this.sel = list.findIndex((w) => w.id === current);
    this.mark();
    this.el.classList.add('is-on');
  }

  /** Points at a slot from a screen-space direction (x right, y down). */
  point(dx: number, dy: number): void {
    if (!this.open || Math.hypot(dx, dy) < 0.25 || !this.slots.length) return;
    const a = Math.atan2(dy, dx);
    let best = 0;
    let bd = Infinity;
    this.slots.forEach((s, i) => {
      let d = Math.abs(a - s.a) % (Math.PI * 2);
      if (d > Math.PI) d = Math.PI * 2 - d;
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    if (best !== this.sel) {
      this.sel = best;
      this.mark();
    }
  }

  private mark(): void {
    this.slots.forEach((s, i) => s.el.classList.toggle('is-sel', i === this.sel));
    const s = this.slots[this.sel];
    this.center.textContent = s ? s.w.name : '';
  }

  /** Closes and returns the chosen weapon. */
  close(): WeaponDef | null {
    this.open = false;
    this.el.classList.remove('is-on');
    return this.slots[this.sel]?.w ?? null;
  }

  destroy(): void {
    this.el.remove();
  }
}

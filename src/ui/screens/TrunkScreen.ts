import { h } from '../core/dom';
import { Screen } from '../core/Screen';
import { focusable } from '../core/Focus';
import { hintBar } from '../components';
import { icon } from '../components/icons';
import { ITEMS, type ItemStack } from '@/data/items';
import { canStore } from '@/data/trunk';

export interface TrunkOpts {
  /** "Hopper GT", for the header. */
  car: string;
  slots: number;
  bagSlots: number;
  bag: () => ItemStack[];
  trunk: () => ItemStack[];
  /** Moves items between bag and trunk; returns how many moved. */
  move: (dir: 'in' | 'out', id: string, qty: number) => number;
  onClose?: () => void;
}

/**
 * Two lists side by side: what you carry and what the trunk holds. Confirm
 * moves the whole stack across, the small "1" button moves just one. The
 * trunk lid is open behind it, with the load laid out inside.
 */
export class TrunkScreen extends Screen {
  private bagEl!: HTMLElement;
  private trunkEl!: HTMLElement;
  private bagCount!: HTMLElement;
  private trunkCount!: HTMLElement;
  private pips!: HTMLElement;
  private note!: HTMLElement;
  private key = '';

  constructor(private o: TrunkOpts) {
    super('screen--trunk');
    this.transition = 'zoom';
  }

  protected build(): void {
    this.bagEl = h('div.trunk__list', { attrs: { role: 'listbox', 'aria-label': 'Your bag' } });
    this.trunkEl = h('div.trunk__list', { attrs: { role: 'listbox', 'aria-label': 'Trunk' } });
    this.bagCount = h('span.trunk__count');
    this.trunkCount = h('span.trunk__count');
    this.pips = h('div.trunk__pips');
    this.note = h('p.trunk__note', { text: 'Stuff in the trunk stays safe if you get arrested, but it is lost if the car blows up.' });
    this.root.append(
      h('div.trunk__scrim'),
      h(
        'div.panel.trunk',
        null,
        h('header.trunk__head', null, h('div.shop__badge', null, icon('car')), h('div.shop__titles', null, h('h2.shop__title', { text: 'Trunk' }), h('div.shop__kind', { text: this.o.car }))),
        h(
          'div.trunk__body',
          null,
          h('section.trunk__col', null, h('div.trunk__title', null, h('span', { text: 'Your bag' }), this.bagCount), this.bagEl),
          h('section.trunk__col', null, h('div.trunk__title', null, h('span', { text: 'Trunk' }), this.trunkCount), this.pips, this.trunkEl),
        ),
        this.note,
        hintBar([
          ['uiConfirm', 'Move all'],
          ['uiBack', 'Close', () => this.onBack()],
        ]),
      ),
    );
    this.refresh(true);
  }

  private row(s: ItemStack, dir: 'in' | 'out', fits: boolean): HTMLElement {
    const def = ITEMS[s.id];
    const el = h(
      'div.trunk__item',
      { class: { 'is-blocked': !fits }, attrs: { role: 'option', tabindex: -1 } },
      h('span.btn__cursor', { attrs: { 'aria-hidden': 'true' } }),
      h('span.shop__icon', null, icon(def.icon)),
      h('span.shop__itext', null, h('span.shop__iname', { text: def.name }), h('span.shop__isub', { text: def.category })),
      h('span.trunk__qty', { text: `×${s.qty}` }),
    );
    focusable(el, { activate: () => this.move(dir, s.id, s.qty) });
    el.addEventListener('click', () => this.move(dir, s.id, s.qty));
    if (s.qty > 1) {
      const one = h('button.trunk__one', { attrs: { type: 'button', title: 'Move one', 'aria-label': `Move one ${def.name}` }, text: '1' });
      one.addEventListener('click', (e) => {
        e.stopPropagation();
        this.move(dir, s.id, 1);
      });
      el.append(one);
    }
    return el;
  }

  private move(dir: 'in' | 'out', id: string, qty: number): void {
    const n = this.o.move(dir, id, qty);
    if (n <= 0) {
      this.app.audio.play('error');
      const why = dir === 'in' ? (canStore(id) ? 'The trunk is full.' : "That stays with you.") : 'Your bag is full.';
      this.note.textContent = why;
      this.note.classList.remove('is-flash');
      void this.note.offsetWidth;
      this.note.classList.add('is-flash');
      return;
    }
    this.app.audio.play('select');
    this.refresh();
  }

  /** Rebuilds both lists, keeping the cursor close to where it was. */
  private refresh(first = false): void {
    const bag = this.o.bag();
    const trunk = this.o.trunk();
    const key = JSON.stringify([bag, trunk]);
    if (key === this.key) return;
    this.key = key;
    const focused = !first ? document.activeElement : null;
    const wasBag = focused ? this.bagEl.contains(focused) : true;
    const idx = focused ? [...(wasBag ? this.bagEl : this.trunkEl).children].indexOf(focused as HTMLElement) : 0;
    this.bagEl.replaceChildren(...(bag.length ? bag.map((s) => this.row(s, 'in', canStore(s.id))) : [h('div.trunk__empty', { text: 'Nothing on you.' })]));
    this.trunkEl.replaceChildren(...(trunk.length ? trunk.map((s) => this.row(s, 'out', true)) : [h('div.trunk__empty', { text: 'Empty. Put something in.' })]));
    this.bagCount.textContent = `${bag.length}/${this.o.bagSlots}`;
    this.trunkCount.textContent = `${trunk.length}/${this.o.slots}`;
    this.pips.replaceChildren(...Array.from({ length: this.o.slots }, (_, i) => h('i', { class: { 'is-on': i < trunk.length } })));
    const list = wasBag && this.bagEl.querySelector('.trunk__item') ? this.bagEl : this.trunkEl.querySelector('.trunk__item') ? this.trunkEl : this.bagEl;
    const items = list.querySelectorAll<HTMLElement>('.trunk__item');
    const target = items[Math.min(Math.max(0, idx), items.length - 1)];
    if (target) this.focus.focus(target, false);
  }

  override onBack(): void {
    this.app.audio.play('back');
    this.manager.pop();
  }

  override onExit(): void {
    this.o.onClose?.();
  }
}

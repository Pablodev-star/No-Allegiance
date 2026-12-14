import type * as THREE from 'three';
import { h } from '../core/dom';
import { Screen } from '../core/Screen';
import { focusable } from '../core/Focus';
import { button, hintBar, tabs, type TabsApi } from '../components';
import { icon } from '../components/icons';
import { Preview3D } from '@/render/Preview3D';
import type { InputPress } from '@/core/Input';
import type { ShopStat } from '@/data/shopStats';
import { formatMoney } from '@/core/math';

export interface ShopEntry {
  key: string;
  name: string;
  /** Short line under the name (calibre, class…). */
  sub: string;
  group: string;
  price: number;
  icon: string;
  blurb: string;
  stats: ShopStat[];
  /** Little badge (e.g. "×24", "Tier 3"). */
  tag?: string;
  /** Why it can't be bought ("Owned"). */
  blocked?: string;
  /** Builds the 3D model for the turntable. */
  preview?: () => { obj: THREE.Object3D; dispose?: () => void; fit?: THREE.Object3D } | null;
}

export interface ShopOpts {
  title: string;
  /** "Gun store", "Used cars"… */
  kind: string;
  icon: string;
  /** What the clerk says when you walk up. */
  greeting: string;
  /** What they say when you leave (after buying something). */
  farewell?: string;
  speaker: string;
  entries: ShopEntry[];
  money: () => number;
  /** Returns null when bought, or the reason it wasn't. */
  buy: (e: ShopEntry) => string | null;
  onClose?: (bought: number) => void;
  /** The caller answers in its own words after a purchase. */
  quiet?: boolean;
}

/**
 * Buying from a clerk: a counter-top catalogue with a turning 3D model of
 * the selected weapon or car, its numbers as animated bars and the price.
 * Enter (or a click) buys the highlighted thing; Tab switches category.
 */
export class ShopScreen extends Screen {
  private preview = new Preview3D(240, 128);
  private groups: string[];
  private tabsApi: TabsApi | null = null;
  private list!: HTMLElement;
  private stage!: HTMLElement;
  private fallback!: HTMLElement;
  private dName!: HTMLElement;
  private dSub!: HTMLElement;
  private dTag!: HTMLElement;
  private dBlurb!: HTMLElement;
  private dStats!: HTMLElement;
  private dPrice!: HTMLElement;
  private buyBtn!: HTMLButtonElement;
  private wallet!: HTMLElement;
  private walletText!: HTMLElement;
  private bubble!: HTMLElement;
  private sel: ShopEntry | null = null;
  private items = new Map<ShopEntry, HTMLElement>();
  private shownMoney = 0;
  private bought = 0;
  private typeT = 0;
  private typeText = '';
  private drag: number | null = null;

  constructor(private o: ShopOpts) {
    super('screen--shop');
    this.transition = 'zoom';
    this.groups = [...new Set(o.entries.map((e) => e.group))];
  }

  protected build(): void {
    this.shownMoney = this.o.money();
    this.walletText = h('span', { text: formatMoney(this.shownMoney) });
    this.wallet = h('div.shop__wallet', null, icon('money'), this.walletText);
    this.bubble = h('p.shop__bubble');
    this.list = h('div.shop__list', { attrs: { role: 'listbox' } });
    this.fallback = h('div.shop__fallback');
    this.stage = h('div.shop__stage', null, this.preview.canvas, this.fallback, h('div.shop__spot'));
    this.stage.addEventListener('pointerdown', (e) => (this.drag = e.clientX));
    window.addEventListener('pointerup', this.endDrag);
    this.stage.addEventListener('pointermove', (e) => {
      if (this.drag === null) return;
      this.preview.nudge((e.clientX - this.drag) * 0.02);
      this.drag = e.clientX;
    });
    this.dName = h('h3.shop__name');
    this.dSub = h('div.shop__sub');
    this.dTag = h('span.shop__tag');
    this.dBlurb = h('p.shop__blurb');
    this.dStats = h('div.shop__stats');
    this.dPrice = h('div.shop__price');
    this.buyBtn = button({ label: 'Buy', icon: 'money', variant: 'primary', silent: true, onClick: () => this.sel && this.purchase(this.sel) });
    this.buyBtn.classList.add('shop__buy');
    this.buyBtn.removeAttribute('data-focus');

    if (this.groups.length > 1) this.tabsApi = tabs(this.groups.map((g) => ({ label: g })), (i) => this.fill(this.groups[i]));
    this.root.append(
      h('div.scrim-full'),
      h(
        'div.panel.shop',
        null,
        h(
          'header.shop__head',
          null,
          h('div.shop__badge', null, icon(this.o.icon)),
          h('div.shop__titles', null, h('h2.shop__title', { text: this.o.title }), h('div.shop__kind', { text: this.o.kind })),
          this.wallet,
        ),
        h('div.shop__talk', null, h('span.shop__who', { text: this.o.speaker }), this.bubble),
        this.tabsApi?.el ?? null,
        h(
          'div.shop__body',
          null,
          this.list,
          h(
            'div.shop__detail',
            null,
            this.stage,
            h('div.shop__heading', null, this.dName, this.dTag),
            this.dSub,
            this.dBlurb,
            this.dStats,
            h('div.shop__foot', null, this.dPrice, this.buyBtn),
          ),
        ),
        hintBar([
          ['uiConfirm', 'Buy'],
          ...(this.groups.length > 1 ? ([['uiTabPrev', 'Category']] as [string, string][]) : []),
          ['uiBack', 'Leave', () => this.onBack()],
        ]),
      ),
    );
    this.say(this.o.greeting);
    this.focus.onMove = (el) => {
      this.app.audio.play('hover');
      const e = [...this.items].find(([, v]) => v === el)?.[0];
      if (e) this.select(e);
    };
    this.fill(this.groups[0]);
  }

  private endDrag = () => (this.drag = null);

  /** Typewriter line from the clerk. */
  private say(text: string): void {
    this.typeText = text;
    this.typeT = 0;
    this.bubble.textContent = '';
    this.bubble.classList.remove('is-in');
    void this.bubble.offsetWidth;
    this.bubble.classList.add('is-in');
  }

  private fill(group: string): void {
    this.items.clear();
    this.list.replaceChildren();
    const entries = this.o.entries.filter((e) => e.group === group);
    entries.forEach((e, i) => {
      const el = h(
        'div.shop__item',
        { class: { 'is-blocked': !!e.blocked }, style: { animationDelay: `${i * 40}ms` }, attrs: { role: 'option', tabindex: -1 } },
        h('span.btn__cursor', { attrs: { 'aria-hidden': 'true' } }),
        h('span.shop__icon', null, icon(e.icon)),
        h('span.shop__itext', null, h('span.shop__iname', { text: e.name }), h('span.shop__isub', { text: e.sub })),
        e.blocked ? h('span.shop__owned', { text: e.blocked }) : h('span.shop__iprice', { text: formatMoney(e.price) }),
      );
      focusable(el, { activate: () => this.purchase(e) });
      el.addEventListener('click', () => this.purchase(e));
      this.items.set(e, el);
      this.list.append(el);
    });
    this.refreshAfford();
    const first = entries[0];
    if (first) {
      this.focus.focus(this.items.get(first)!, false);
      this.select(first);
    }
  }

  private select(e: ShopEntry): void {
    if (this.sel === e) return;
    this.sel = e;
    this.dName.textContent = e.name;
    this.dSub.textContent = e.sub;
    this.dTag.textContent = e.tag ?? '';
    this.dTag.hidden = !e.tag;
    this.dBlurb.textContent = e.blurb;
    this.dPrice.textContent = e.blocked ? e.blocked : formatMoney(e.price);
    this.dStats.replaceChildren(
      ...e.stats.map((s, i) => {
        const fill = h('span.shop__fill');
        const row = h('div.shop__stat', null, h('span.shop__slabel', { text: s.label }), h('span.shop__bar', null, fill), h('span.shop__sval', { text: s.text }));
        // Bars grow in one after another.
        requestAnimationFrame(() => setTimeout(() => (fill.style.width = `${Math.round(s.value * 100)}%`), 30 + i * 45));
        return row;
      }),
    );
    this.buyBtn.disabled = !!e.blocked || e.price > this.o.money();
    const model = e.preview?.() ?? null;
    this.preview.show(model?.obj ?? null, model?.dispose ?? null, model?.fit ?? model?.obj);
    const has3d = !!model && this.preview.ok;
    this.preview.canvas.hidden = !has3d;
    this.fallback.replaceChildren(icon(e.icon));
    this.fallback.hidden = has3d;
    this.stage.classList.remove('is-swap');
    void this.stage.offsetWidth;
    this.stage.classList.add('is-swap');
  }

  private refreshAfford(): void {
    const m = this.o.money();
    for (const [e, el] of this.items) el.classList.toggle('is-poor', !e.blocked && e.price > m);
    if (this.sel) this.buyBtn.disabled = !!this.sel.blocked || this.sel.price > m;
  }

  private purchase(e: ShopEntry): void {
    const el = this.items.get(e);
    if (this.sel !== e) {
      this.select(e);
      if (el) this.focus.focus(el, false);
    }
    const err = e.blocked ?? (e.price > this.o.money() ? 'Not enough cash' : this.o.buy(e));
    if (err) {
      this.app.audio.play('error');
      this.flash(el, 'is-denied');
      this.say(err === 'Not enough cash' ? `That's ${formatMoney(e.price)}. Come back when you've got it.` : err);
      return;
    }
    this.bought++;
    this.app.audio.play('buy');
    this.flash(el, 'is-bought');
    this.stage.classList.remove('is-sold');
    void this.stage.offsetWidth;
    this.stage.classList.add('is-sold');
    // The price flies off towards the wallet.
    const fly = h('span.shop__fly', { text: `-${formatMoney(e.price)}` });
    this.wallet.append(fly);
    setTimeout(() => fly.remove(), 900);
    this.refreshAfford();
    if (!this.o.quiet) this.say(this.thanks());
  }

  /** Marks an entry as owned after buying it (one-of-a-kind items). */
  markOwned(e: ShopEntry): void {
    e.blocked = 'Owned';
    const el = this.items.get(e);
    if (!el) return;
    el.classList.add('is-blocked');
    el.querySelector('.shop__iprice')?.replaceWith(h('span.shop__owned', { text: 'Owned' }));
    if (this.sel === e) {
      this.dPrice.textContent = 'Owned';
      this.buyBtn.disabled = true;
    }
  }

  /** Changes what an entry says it costs, or why it can't be bought (workshop jobs repeat). */
  setState(e: ShopEntry, blocked: string | undefined, price = e.price): void {
    e.blocked = blocked;
    e.price = price;
    const el = this.items.get(e);
    if (el) {
      el.classList.toggle('is-blocked', !!blocked);
      el.querySelector('.shop__iprice, .shop__owned')?.replaceWith(blocked ? h('span.shop__owned', { text: blocked }) : h('span.shop__iprice', { text: formatMoney(price) }));
    }
    if (this.sel === e) {
      this.dPrice.textContent = blocked ?? formatMoney(price);
      this.buyBtn.disabled = !!blocked || price > this.o.money();
    }
    this.refreshAfford();
  }

  /** The currently highlighted entry's 3D preview, rebuilt (after a swap). */
  reselect(): void {
    const e = this.sel;
    this.sel = null;
    if (e) this.select(e);
  }

  /** The clerk says something. */
  talk(text: string): void {
    this.say(text);
  }

  private thanks(): string {
    const lines = ['Pleasure doing business.', 'Good choice.', 'Anything else?', 'Treat it well.', 'That one never lets you down.'];
    return lines[this.bought % lines.length];
  }

  private flash(el: HTMLElement | undefined, cls: string): void {
    if (!el) return;
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  }

  override update(dt: number): void {
    this.preview.update(dt);
    // Wallet counts towards the real balance.
    const m = this.o.money();
    if (this.shownMoney !== m) {
      const step = Math.max(1, Math.abs(m - this.shownMoney) * Math.min(1, dt * 8));
      this.shownMoney = this.shownMoney < m ? Math.min(m, this.shownMoney + step) : Math.max(m, this.shownMoney - step);
      this.walletText.textContent = formatMoney(Math.round(this.shownMoney));
    }
    if (this.bubble.textContent!.length < this.typeText.length) {
      this.typeT += dt * 60;
      this.bubble.textContent = this.typeText.slice(0, Math.floor(this.typeT));
    }
  }

  override handle(p: InputPress): boolean {
    if (this.tabsApi && (p.ui === 'uiTabPrev' || p.ui === 'uiTabNext')) {
      if (!p.repeat) this.tabsApi.next(p.ui === 'uiTabPrev' ? -1 : 1);
      return true;
    }
    return super.handle(p);
  }

  override onBack(): void {
    this.app.audio.play('back');
    this.manager.pop();
  }

  override onExit(): void {
    window.removeEventListener('pointerup', this.endDrag);
    this.preview.dispose();
    this.o.onClose?.(this.bought);
  }
}

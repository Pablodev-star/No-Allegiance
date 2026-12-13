import { h } from '../core/dom';
import { Screen } from '../core/Screen';
import { button, hintBar, selectorRow, sliderRow, swatchRow, tabs, textField, toggleRow, actionRow, type TabsApi } from '../components';
import { icon } from '../components/icons';
import { ConfirmScreen } from './ConfirmScreen';
import { drawPortrait } from '@/render/CharacterModel';
import type { StudioScene } from '@/render/StudioScene';
import type { InputPress } from '@/core/Input';
import {
  BODY_TYPES,
  BOTTOMS,
  BROWS,
  CLOTH_COLORS,
  CLOTH_COLOR_NAMES,
  EYES,
  EYE_COLORS,
  EYE_COLOR_NAMES,
  FACIAL_HAIR,
  GLASSES,
  HAIR_COLORS,
  HAIR_COLOR_NAMES,
  HAIR_STYLES,
  HATS,
  MARKS,
  MOUTHS,
  ORIGINS,
  SHOES,
  SKIN_NAMES,
  SKIN_TONES,
  TOPS,
  defaultAppearance,
  randomAppearance,
  randomName,
  validateName,
  type Appearance,
} from '@/data/appearance';

const TABS = [
  { label: 'Identity', icon: 'person', zoom: 0 },
  { label: 'Body', icon: 'heart', zoom: 0 },
  { label: 'Face', icon: 'eye', zoom: 1 },
  { label: 'Hair', icon: 'palette', zoom: 0.8 },
  { label: 'Outfit', icon: 'bag', zoom: 0 },
  { label: 'Extras', icon: 'star', zoom: 0.5 },
];

const opts = (list: readonly string[]) => list.map((label, value) => ({ label, value }));

/**
 * Character studio. Every change is mirrored live on the 3D model on the
 * turntable and on the "visitor ID" card. Fully playable with mouse,
 * keyboard or gamepad.
 */
export class CharacterCreatorScreen extends Screen {
  static last: Appearance | null = null;

  static initialAppearance(): Appearance {
    return CharacterCreatorScreen.last ? { ...CharacterCreatorScreen.last } : defaultAppearance();
  }

  private a: Appearance;
  private tabs!: TabsApi;
  private content = h('div.creator__content.scroll');
  private desc = h('div.description-box.creator__desc');
  private idCard!: HTMLElement;
  private idPortrait = h('div.idcard__portrait');
  private idName = h('div.idcard__name');
  private idNick = h('div.idcard__nick');
  private idOrigin = h('div.idcard__origin');
  private idPerk = h('div.idcard__perk');
  private zoomed: number | null = null;
  private dragging: { x: number } | null = null;
  private portraitTimer = 0;
  private portraitDirty = true;

  constructor(private studio: StudioScene) {
    super('screen--creator');
    this.a = CharacterCreatorScreen.initialAppearance();
    this.opaque = true;
  }

  protected build(): void {
    this.tabs = tabs(TABS, (i) => this.renderTab(i));
    const randomBtn = button({ label: 'Randomize', icon: 'dice', variant: 'small', onClick: () => this.randomize() });
    const confirmBtn = button({ label: 'Begin Story', icon: 'play', variant: 'primary', onClick: () => this.confirm() });
    confirmBtn.classList.add('creator__confirm');

    this.idCard = h(
      'div.idcard',
      null,
      h('div.idcard__head', null, h('span', { text: 'Solmera Bay' }), h('span.idcard__stamp', { text: 'Visitor' })),
      h('div.idcard__body', null, this.idPortrait, h('div.idcard__info', null, h('div.idcard__label', { text: 'Name' }), this.idName, this.idNick, h('div.idcard__label', { text: 'Background' }), this.idOrigin, this.idPerk)),
      h('div.idcard__barcode'),
    );

    const stage = h('div.creator__stage');
    stage.addEventListener('pointerdown', (e) => {
      this.dragging = { x: e.clientX };
      stage.setPointerCapture(e.pointerId);
    });
    stage.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      this.studio.rotate((e.clientX - this.dragging.x) * 0.012);
      this.dragging.x = e.clientX;
    });
    stage.addEventListener('pointerup', () => (this.dragging = null));
    stage.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoomed = Math.max(0, Math.min(1, (this.zoomed ?? this.studio.zoom) - Math.sign(e.deltaY) * 0.25));
      this.studio.setZoom(this.zoomed);
    });

    this.root.append(
      stage,
      h(
        'div.creator__panel.panel.panel--glass',
        null,
        h('div.creator__header', null, h('div.eyebrow', { text: 'New Game · Step 1 of 1' }), h('h1.creator__title', { text: 'Who are you?' })),
        this.tabs.el,
        this.content,
        this.desc,
        h('div.creator__actions', null, randomBtn, confirmBtn),
      ),
      this.idCard,
      h(
        'div.creator__rotate',
        null,
        h('button.round-btn', { attrs: { type: 'button', 'aria-label': 'Rotate left' }, on: { click: () => this.studio.rotate(-Math.PI / 4) } }, '⟲'),
        h('span.creator__rotate-label', { text: 'Drag to rotate · Wheel to zoom' }),
        h('button.round-btn', { attrs: { type: 'button', 'aria-label': 'Rotate right' }, on: { click: () => this.studio.rotate(Math.PI / 4) } }, '⟳'),
      ),
      h(
        'div.footer-bar',
        null,
        h('span'),
        hintBar([
          ['uiTabPrev', 'Tabs'],
          ['uiLeft', 'Change'],
          ['uiRandom', 'Randomize', () => this.randomize()],
          ['uiAlt', 'Zoom', () => this.toggleZoom()],
          ['raw:Z/C', 'Rotate'],
          ['uiBack', 'Back', () => this.onBack()],
        ]),
      ),
    );
    this.root.addEventListener('focusin', () => this.updateDesc());
    this.focus.onMove = (el) => {
      this.app.audio.play('hover');
      this.updateDesc(el);
    };
    this.refreshCard();
    this.renderTab(0);
  }

  private set<K extends keyof Appearance>(k: K, v: Appearance[K]): void {
    this.a[k] = v;
    CharacterCreatorScreen.last = { ...this.a };
    this.studio.setAppearance(this.a);
    this.portraitDirty = true;
    this.refreshCard();
  }

  private refreshCard(): void {
    const a = this.a;
    this.idName.textContent = `${a.firstName || '—'} ${a.lastName || ''}`.trim();
    this.idNick.textContent = a.nickname ? `“${a.nickname}”` : '';
    const o = ORIGINS.find((x) => x.id === a.origin)!;
    this.idOrigin.textContent = o.title;
    this.idPerk.replaceChildren(icon('star'), h('span', { text: o.perk }));
  }

  private renderPortrait(): void {
    const c = drawPortrait(this.a, 48, '#2c2752');
    c.className = 'idcard__img';
    this.idPortrait.replaceChildren(c);
  }

  private renderTab(i: number): void {
    const a = this.a;
    const rows: HTMLElement[] = [];
    const sec = (t: string) => rows.push(h('div.creator__section', { text: t }));
    switch (i) {
      case 0: {
        sec('Name');
        const first = textField({ label: 'First name', value: a.firstName, validate: validateName, onInput: (v) => this.set('firstName', v.trim()) });
        const last = textField({ label: 'Last name', value: a.lastName, validate: validateName, onInput: (v) => this.set('lastName', v.trim()) });
        const nick = textField({
          label: 'Nickname',
          value: a.nickname,
          placeholder: 'optional',
          validate: (v) => (v.trim() === '' ? null : validateName(v)),
          onInput: (v) => this.set('nickname', v.trim()),
        });
        first.dataset.description = 'Your legal name — or the one on your fake ID. Shown in dialogue and on save files.';
        last.dataset.description = first.dataset.description;
        nick.dataset.description = 'What the street calls you. Some characters will use it once they trust you.';
        rows.push(first, last, nick);
        const rnd = actionRow({
          label: 'Random name',
          icon: 'dice',
          value: 'Roll',
          description: 'Roll a new name and nickname.',
          onClick: () => {
            const n = randomName();
            this.set('firstName', n.firstName);
            this.set('lastName', n.lastName);
            this.set('nickname', n.nickname);
            this.renderTab(0);
          },
        });
        rows.push(rnd);
        sec('Background');
        const origin = selectorRow({
          label: 'Origin',
          icon: 'journal',
          options: ORIGINS.map((o) => ({ value: o.id, label: o.title })),
          value: a.origin,
          onChange: (v) => {
            this.set('origin', v);
            origin.dataset.description = this.originDesc();
            this.updateDesc(origin);
          },
        });
        origin.dataset.description = this.originDesc();
        rows.push(origin);
        break;
      }
      case 1:
        sec('Build');
        rows.push(
          selectorRow({ label: 'Body type', options: BODY_TYPES.map((b) => ({ value: b.id, label: b.label })), value: a.body, onChange: (v) => this.set('body', v), description: 'Silhouette only — it never affects stats.' }),
          sliderRow({ label: 'Height', value: a.height, min: 0.92, max: 1.08, step: 0.02, format: (v) => `${Math.round(150 + (v - 0.92) * 250)} cm`, onChange: (v) => this.set('height', v) }),
        );
        sec('Skin');
        rows.push(swatchRow({ label: 'Skin tone', colors: SKIN_TONES, names: SKIN_NAMES, value: a.skin, onChange: (v) => this.set('skin', v) }));
        break;
      case 2:
        sec('Eyes');
        rows.push(
          selectorRow({ label: 'Eye shape', options: opts(EYES), value: a.eyes, onChange: (v) => this.set('eyes', v) }),
          swatchRow({ label: 'Eye colour', colors: EYE_COLORS, names: EYE_COLOR_NAMES, value: a.eyeColor, onChange: (v) => this.set('eyeColor', v) }),
          selectorRow({ label: 'Brows', options: opts(BROWS), value: a.brows, onChange: (v) => this.set('brows', v) }),
        );
        sec('Features');
        rows.push(
          selectorRow({ label: 'Mouth', options: opts(MOUTHS), value: a.mouth, onChange: (v) => this.set('mouth', v) }),
          selectorRow({ label: 'Facial hair', options: opts(FACIAL_HAIR), value: a.facialHair, onChange: (v) => this.set('facialHair', v) }),
          selectorRow({ label: 'Marks', options: opts(MARKS), value: a.marks, onChange: (v) => this.set('marks', v), description: 'Scars, freckles and ink. Everybody here has a story.' }),
        );
        break;
      case 3:
        sec('Hair');
        rows.push(
          selectorRow({ label: 'Style', options: opts(HAIR_STYLES), value: a.hair, onChange: (v) => this.set('hair', v) }),
          swatchRow({ label: 'Colour', colors: HAIR_COLORS, names: HAIR_COLOR_NAMES, value: a.hairColor, onChange: (v) => this.set('hairColor', v) }),
        );
        break;
      case 4:
        sec('Top');
        rows.push(
          selectorRow({ label: 'Top', options: opts(TOPS), value: a.top, onChange: (v) => this.set('top', v) }),
          swatchRow({ label: 'Colour', colors: CLOTH_COLORS, names: CLOTH_COLOR_NAMES, value: a.topColor, onChange: (v) => this.set('topColor', v) }),
        );
        sec('Bottom');
        rows.push(
          selectorRow({ label: 'Bottom', options: opts(BOTTOMS), value: a.bottom, onChange: (v) => this.set('bottom', v) }),
          swatchRow({ label: 'Colour', colors: CLOTH_COLORS, names: CLOTH_COLOR_NAMES, value: a.bottomColor, onChange: (v) => this.set('bottomColor', v) }),
        );
        sec('Shoes');
        rows.push(
          selectorRow({ label: 'Shoes', options: opts(SHOES), value: a.shoes, onChange: (v) => this.set('shoes', v) }),
          swatchRow({ label: 'Colour', colors: CLOTH_COLORS, names: CLOTH_COLOR_NAMES, value: a.shoesColor, onChange: (v) => this.set('shoesColor', v) }),
        );
        break;
      case 5:
        sec('Accessories');
        rows.push(
          selectorRow({ label: 'Glasses', options: opts(GLASSES), value: a.glasses, onChange: (v) => this.set('glasses', v) }),
          selectorRow({ label: 'Headwear', options: opts(HATS), value: a.hat, onChange: (v) => this.set('hat', v) }),
          toggleRow({ label: 'Gold chain', value: a.chain, onChange: (v) => this.set('chain', v), description: 'Fake. Probably.' }),
          toggleRow({ label: 'Wristwatch', value: a.watch, onChange: (v) => this.set('watch', v), description: 'Always five minutes fast.' }),
        );
        break;
    }
    this.content.replaceChildren(...rows);
    this.content.classList.remove('stagger');
    void this.content.offsetWidth;
    this.content.classList.add('stagger');
    this.content.scrollTop = 0;
    if (this.zoomed === null) this.studio.setZoom(TABS[i].zoom);
    this.focus.focusFirst();
    this.updateDesc();
  }

  private originDesc(): string {
    const o = ORIGINS.find((x) => x.id === this.a.origin)!;
    return `${o.blurb}  ★ ${o.perk}`;
  }

  private updateDesc(el: HTMLElement | null = this.focus.current): void {
    const d = el?.dataset.description ?? '';
    this.desc.textContent = d || 'Use ← → to change the highlighted option. Everything can be changed again before you begin.';
  }

  private randomize(): void {
    const keep = { ...this.a };
    this.a = randomAppearance(Math.random, keep);
    CharacterCreatorScreen.last = { ...this.a };
    this.studio.setAppearance(this.a);
    this.studio.rotate(Math.PI * 2);
    this.app.audio.play('whoosh');
    this.portraitDirty = true;
    this.refreshCard();
    this.renderTab(this.tabs.index);
  }

  private toggleZoom(): void {
    const z = this.studio.zoom > 0.5 ? 0 : 1;
    this.zoomed = z;
    this.studio.setZoom(z);
    this.app.audio.play('tab');
  }

  private confirm(): void {
    const a = this.a;
    const err = validateName(a.firstName) ?? validateName(a.lastName) ?? (a.nickname ? validateName(a.nickname) : null);
    if (err) {
      this.app.audio.play('error');
      this.tabs.select(0);
      this.app.notify.toast({ kind: 'error', title: 'Check your name', body: err, silent: true });
      return;
    }
    const o = ORIGINS.find((x) => x.id === a.origin)!;
    this.manager.push(
      new ConfirmScreen({
        title: `Begin as ${a.firstName}?`,
        body: `${o.title}. ${o.perk}. Your look can be changed later at clothing stores and barbers (Phase 5).`,
        confirm: 'Begin Story',
        icon: 'play',
        onConfirm: () => this.app.startNewGame({ ...a }),
      }),
    );
  }

  override update(dt: number): void {
    if (this.manager.top !== this && !this.root.isConnected) return;
    // Keep the model framed in the free area right of the panel.
    const s = this.studio;
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    const wide = aspect > 1.2;
    s.rig.target.x = wide ? -0.14 * s.rig.viewHeight * aspect : 0;
    this.portraitTimer -= dt;
    if (this.portraitDirty && this.portraitTimer <= 0) {
      this.portraitDirty = false;
      this.portraitTimer = 0.12;
      this.renderPortrait();
    }
  }

  override handle(p: InputPress): boolean {
    if (p.code === 'KeyZ') {
      this.studio.rotate(-Math.PI / 6);
      return true;
    }
    if (p.code === 'KeyC') {
      this.studio.rotate(Math.PI / 6);
      return true;
    }
    if (p.repeat && (p.ui === 'uiTabPrev' || p.ui === 'uiTabNext' || p.ui === 'uiRandom' || p.ui === 'uiAlt')) return true;
    switch (p.ui) {
      case 'uiTabPrev':
        this.tabs.next(-1);
        return true;
      case 'uiTabNext':
        this.tabs.next(1);
        return true;
      case 'uiRandom':
        this.randomize();
        return true;
      case 'uiAlt':
        this.toggleZoom();
        return true;
    }
    return super.handle(p);
  }

  override onBack(): void {
    this.app.audio.play('back');
    this.manager.pop();
    this.app.closeCreator();
  }
}

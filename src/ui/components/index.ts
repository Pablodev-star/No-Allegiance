import { h, type Child } from '../core/dom';
import { focusable } from '../core/Focus';
import { icon } from './icons';
import { keyLabel, type GameAction, type UIAction } from '@/core/actions';
import type { App } from '@/App';

/**
 * Reusable pixel-art UI components. Every interactive component is focusable
 * (keyboard/gamepad), hoverable and clickable, and plays the right UI sound.
 */

let appRef: App | null = null;
export function bindComponents(app: App): void {
  appRef = app;
}
const sfx = (n: Parameters<App['audio']['play']>[0]) => appRef?.audio.play(n);

// ------------------------------------------------------------------ buttons

export interface ButtonOpts {
  label: string;
  sub?: string;
  icon?: string;
  onClick?: () => void;
  disabled?: boolean;
  variant?: 'menu' | 'primary' | 'ghost' | 'danger' | 'small' | 'tile';
  autofocus?: boolean;
  badge?: string;
  silent?: boolean;
}

export function button(o: ButtonOpts): HTMLButtonElement {
  const b = h(
    'button.btn',
    { class: `btn--${o.variant ?? 'primary'}`, attrs: { type: 'button', disabled: !!o.disabled, 'data-autofocus': !!o.autofocus } },
    h('span.btn__cursor', { attrs: { 'aria-hidden': 'true' } }),
    o.icon ? icon(o.icon, 'btn__icon') : null,
    h('span.btn__text', null, h('span.btn__label', { text: o.label }), o.sub ? h('span.btn__sub', { text: o.sub }) : null),
    o.badge ? h('span.btn__badge', { text: o.badge }) : null,
  ) as HTMLButtonElement;
  focusable(b);
  b.addEventListener('click', (e) => {
    e.preventDefault();
    if (b.disabled) {
      sfx('error');
      return;
    }
    if (!o.silent) sfx('select');
    b.classList.remove('is-pressed');
    void b.offsetWidth;
    b.classList.add('is-pressed');
    o.onClick?.();
  });
  return b;
}

// ------------------------------------------------------------- option rows

export interface RowOpts {
  label: string;
  description?: string;
  icon?: string;
}

function row(o: RowOpts, control: HTMLElement, onAdjust?: (d: number) => void, onActivate?: () => void): HTMLElement {
  const r = h('div.opt', { attrs: { tabindex: -1 } }, h('span.btn__cursor', { attrs: { 'aria-hidden': 'true' } }), o.icon ? icon(o.icon, 'opt__icon') : null, h('span.opt__label', { text: o.label }), h('div.opt__control', null, control));
  if (o.description) r.dataset.description = o.description;
  focusable(r, { adjust: onAdjust, activate: onActivate });
  r.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('.opt__control')) return;
    onActivate?.();
  });
  return r;
}

export function toggleRow(o: RowOpts & { value: boolean; onChange: (v: boolean) => void; on?: string; off?: string }): HTMLElement {
  let value = o.value;
  const track = h('span.toggle', { class: { 'is-on': value } }, h('span.toggle__knob'));
  const text = h('span.toggle__text', { text: value ? (o.on ?? 'On') : (o.off ?? 'Off') });
  const ctrl = h('span.toggle-wrap', null, track, text);
  const set = (v: boolean) => {
    if (v === value) return;
    value = v;
    track.classList.toggle('is-on', v);
    text.textContent = v ? (o.on ?? 'On') : (o.off ?? 'Off');
    sfx('toggle');
    o.onChange(v);
  };
  ctrl.addEventListener('click', () => set(!value));
  return row(o, ctrl, (d) => set(d > 0), () => set(!value));
}

export function sliderRow(
  o: RowOpts & { value: number; min: number; max: number; step: number; onChange: (v: number) => void; format?: (v: number) => string },
): HTMLElement {
  let value = o.value;
  const fmt = o.format ?? ((v: number) => `${Math.round(((v - o.min) / (o.max - o.min)) * 100)}%`);
  const fill = h('span.slider__fill');
  const knob = h('span.slider__knob');
  const track = h('span.slider__track', null, fill, knob);
  const segs = h('span.slider__segs');
  for (let i = 0; i < 10; i++) segs.append(h('i'));
  track.append(segs);
  const val = h('span.slider__value');
  const render = () => {
    const t = (value - o.min) / (o.max - o.min);
    fill.style.width = `${t * 100}%`;
    knob.style.left = `${t * 100}%`;
    val.textContent = fmt(value);
  };
  const set = (v: number, sound = true) => {
    const nv = Math.min(o.max, Math.max(o.min, Math.round(v / o.step) * o.step));
    const fixed = parseFloat(nv.toFixed(4));
    if (fixed === value) return;
    value = fixed;
    render();
    if (sound) sfx('slider');
    o.onChange(value);
  };
  render();
  let dragging = false;
  const fromPointer = (e: PointerEvent) => {
    const r = track.getBoundingClientRect();
    set(o.min + ((e.clientX - r.left) / r.width) * (o.max - o.min));
  };
  track.addEventListener('pointerdown', (e) => {
    dragging = true;
    track.setPointerCapture(e.pointerId);
    fromPointer(e);
  });
  track.addEventListener('pointermove', (e) => dragging && fromPointer(e));
  track.addEventListener('pointerup', () => (dragging = false));
  return row(o, h('span.slider', null, track, val), (d) => set(value + d * o.step));
}

export function selectorRow<T>(
  o: RowOpts & { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; wrap?: boolean },
): HTMLElement & { setValue?: (v: T) => void } {
  let i = Math.max(0, o.options.findIndex((x) => x.value === o.value));
  const label = h('span.selector__value');
  const pips = h('span.selector__pips');
  o.options.forEach(() => pips.append(h('i')));
  const render = () => {
    label.textContent = o.options[i].label;
    [...pips.children].forEach((p, k) => p.classList.toggle('is-on', k === i));
    label.classList.remove('is-changed');
    void label.offsetWidth;
    label.classList.add('is-changed');
  };
  const step = (d: number) => {
    let n = i + d;
    if (o.wrap !== false) n = (n + o.options.length) % o.options.length;
    else n = Math.max(0, Math.min(o.options.length - 1, n));
    if (n === i) return;
    i = n;
    render();
    sfx('tab');
    o.onChange(o.options[i].value);
  };
  const left = h('button.selector__arrow', { attrs: { type: 'button', 'aria-label': 'Previous' }, on: { click: () => step(-1) } }, '◀');
  const right = h('button.selector__arrow', { attrs: { type: 'button', 'aria-label': 'Next' }, on: { click: () => step(1) } }, '▶');
  render();
  const r = row(o, h('span.selector', null, left, h('span.selector__mid', null, label, o.options.length <= 14 ? pips : null), right), step, () => step(1)) as HTMLElement & { setValue?: (v: T) => void };
  r.setValue = (v: T) => {
    const k = o.options.findIndex((x) => x.value === v);
    if (k >= 0) {
      i = k;
      render();
    }
  };
  return r;
}

export function swatchRow(o: RowOpts & { colors: string[]; names?: string[]; value: number; onChange: (i: number) => void }): HTMLElement {
  let i = o.value;
  const wrap = h('span.swatches');
  const name = h('span.swatches__name');
  const sw = o.colors.map((c, k) =>
    h('button.swatch', { attrs: { type: 'button', 'aria-label': o.names?.[k] ?? c }, style: { background: c }, on: { click: () => set(k) } }),
  );
  wrap.append(...sw);
  const render = () => {
    sw.forEach((s, k) => s.classList.toggle('is-on', k === i));
    name.textContent = o.names?.[i] ?? '';
  };
  const set = (k: number) => {
    const n = (k + o.colors.length) % o.colors.length;
    if (n === i) return;
    i = n;
    render();
    sfx('tab');
    o.onChange(i);
  };
  render();
  return row(o, h('span.swatch-ctrl', null, wrap, name), (d) => set(i + d));
}

export function actionRow(o: RowOpts & { value: string; onClick: () => void }): HTMLElement {
  const v = h('span.opt__action', { text: o.value });
  const r = row(o, v, undefined, () => {
    sfx('select');
    o.onClick();
  });
  v.addEventListener('click', () => {
    sfx('select');
    o.onClick();
  });
  return r;
}

// ---------------------------------------------------------------- key hints

const UI_KEY: Record<UIAction, { kb: string; pad: string }> = {
  uiUp: { kb: '↑', pad: '↑' },
  uiDown: { kb: '↓', pad: '↓' },
  uiLeft: { kb: '←', pad: '←' },
  uiRight: { kb: '→', pad: '→' },
  uiConfirm: { kb: 'Enter', pad: 'A' },
  uiBack: { kb: 'Esc', pad: 'B' },
  uiTabPrev: { kb: 'Q', pad: 'LB' },
  uiTabNext: { kb: 'E', pad: 'RB' },
  uiAlt: { kb: 'X', pad: 'X' },
  uiRandom: { kb: 'R', pad: 'Y' },
};

export function keycap(text: string, cls = ''): HTMLElement {
  return h('kbd.key', { class: cls, text });
}

/** Keycap for a rebindable game action (shows the primary binding). */
export function actionKey(action: GameAction): HTMLElement {
  const el = keycap('');
  el.dataset.action = action;
  refreshActionKey(el);
  return el;
}

function refreshActionKey(el: HTMLElement): void {
  const a = el.dataset.action as GameAction;
  if (!appRef) return;
  const b = appRef.settings.controls.bindings[a];
  el.textContent = keyLabel(b[0] ?? b[1]);
}

export function uiKey(action: UIAction): HTMLElement {
  const el = keycap('');
  el.dataset.uiAction = action;
  refreshUiKey(el);
  return el;
}

function refreshUiKey(el: HTMLElement): void {
  const a = el.dataset.uiAction as UIAction;
  const pad = appRef?.input.device === 'gamepad';
  el.textContent = pad ? UI_KEY[a].pad : UI_KEY[a].kb;
  el.classList.toggle('key--pad', !!pad);
}

/** Re-labels every keycap on the page (after rebinding or a device switch). */
export function refreshAllKeys(): void {
  document.querySelectorAll<HTMLElement>('kbd[data-action]').forEach(refreshActionKey);
  document.querySelectorAll<HTMLElement>('kbd[data-ui-action]').forEach(refreshUiKey);
}

export type HintItem = [UIAction | GameAction | string, string, (() => void)?];

/** Bottom bar of clickable key hints, e.g. [Enter] Select  [Esc] Back. */
export function hintBar(items: HintItem[], cls = ''): HTMLElement {
  const bar = h('div.hints', { class: cls });
  setHints(bar, items);
  return bar;
}

export function setHints(bar: HTMLElement, items: HintItem[]): void {
  bar.replaceChildren(
    ...items.map(([key, label, fn]) => {
      const k = key in UI_KEY ? uiKey(key as UIAction) : key.startsWith('raw:') ? keycap(key.slice(4)) : actionKey(key as GameAction);
      const el = h('span.hint', { class: { 'is-clickable': !!fn } }, k, h('span', { text: label }));
      if (fn)
        el.addEventListener('click', () => {
          fn();
        });
      return el;
    }),
  );
}

// --------------------------------------------------------------------- tabs

export interface TabsApi {
  el: HTMLElement;
  index: number;
  select(i: number, silent?: boolean): void;
  next(d: number): void;
}

export function tabs(labels: { label: string; icon?: string }[], onChange: (i: number) => void, start = 0): TabsApi {
  const el = h('nav.tabs', { attrs: { role: 'tablist' } });
  const prev = h('span.tabs__key', null, uiKey('uiTabPrev'));
  const next = h('span.tabs__key', null, uiKey('uiTabNext'));
  const items = labels.map((t, i) =>
    h('button.tab', { attrs: { type: 'button', role: 'tab' }, on: { click: () => api.select(i) } }, t.icon ? icon(t.icon, 'tab__icon') : null, h('span', { text: t.label })),
  );
  const ink = h('span.tabs__ink');
  el.append(prev, h('div.tabs__list', null, ...items, ink), next);
  prev.addEventListener('click', () => api.next(-1));
  next.addEventListener('click', () => api.next(1));
  const api: TabsApi = {
    el,
    index: -1,
    select(i: number, silent = false) {
      if (i === api.index) return;
      api.index = i;
      items.forEach((t, k) => {
        t.classList.toggle('is-active', k === i);
        t.setAttribute('aria-selected', String(k === i));
      });
      requestAnimationFrame(() => {
        const t = items[i];
        ink.style.left = `${t.offsetLeft}px`;
        ink.style.width = `${t.offsetWidth}px`;
      });
      if (!silent) sfx('tab');
      onChange(i);
    },
    next(d: number) {
      api.select((api.index + d + labels.length) % labels.length);
    },
  };
  api.select(start, true);
  return api;
}

// ------------------------------------------------------------------- misc

export function panel(cls: string, ...children: Child[]): HTMLElement {
  return h('div.panel', { class: cls }, ...children);
}

export function meter(cls: string, value: number, segments = 0): HTMLElement & { set: (v: number) => void } {
  const fill = h('span.meter__fill');
  const ghost = h('span.meter__ghost');
  const el = h('div.meter', { class: cls }, ghost, fill) as HTMLElement & { set: (v: number) => void };
  if (segments) {
    const segs = h('span.meter__segs');
    for (let i = 0; i < segments; i++) segs.append(h('i'));
    el.append(segs);
  }
  let current = -1;
  el.set = (v: number) => {
    const c = Math.max(0, Math.min(1, v));
    if (c === current) return;
    const dropped = c < current;
    current = c;
    fill.style.width = `${c * 100}%`;
    // The ghost bar lags behind on damage, like fighting games.
    if (dropped) setTimeout(() => (ghost.style.width = `${c * 100}%`), 450);
    else ghost.style.width = `${c * 100}%`;
  };
  el.set(value);
  return el;
}

export function textField(o: { value: string; placeholder?: string; max?: number; label: string; onInput: (v: string) => void; validate?: (v: string) => string | null }): HTMLElement & { input: HTMLInputElement } {
  const input = h('input.field__input', { attrs: { type: 'text', value: o.value, maxlength: o.max ?? 15, placeholder: o.placeholder ?? '', spellcheck: 'false', autocomplete: 'off' } }) as HTMLInputElement;
  const err = h('span.field__error');
  const wrap = h('label.field', null, h('span.field__label', { text: o.label }), input, err) as HTMLElement & { input: HTMLInputElement };
  wrap.input = input;
  const check = () => {
    const e = o.validate?.(input.value) ?? null;
    err.textContent = e ?? '';
    wrap.classList.toggle('is-invalid', !!e);
  };
  input.addEventListener('input', () => {
    sfx('type');
    check();
    o.onInput(input.value);
  });
  focusable(wrap, {
    activate: () => {
      input.focus();
      input.select();
    },
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === 'Escape') {
      e.preventDefault();
      input.blur();
    }
  });
  check();
  return wrap;
}

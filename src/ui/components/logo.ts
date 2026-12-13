import { h } from '../core/dom';

/**
 * The NO ALLEGIANCE wordmark, built from DOM so it stays razor sharp at any
 * UI scale: a striped retro sun, a split chromatic title with per-letter
 * drop-in, and the "Solmera Bay" byline.
 */
export function logo(size: 'xl' | 'm' = 'xl', animate = true): HTMLElement {
  const word = h('span.logo__word');
  'ALLEGIANCE'.split('').forEach((ch, i) => {
    const l = h('span.logo__letter', { text: ch, data: { ch } });
    l.style.setProperty('--i', String(i));
    word.append(l);
  });
  return h(
    'div.logo',
    { class: { [`logo--${size}`]: true, 'logo--animate': animate }, attrs: { role: 'img', 'aria-label': 'No Allegiance' } },
    h('span.logo__sun', null, h('i'), h('i'), h('i'), h('i'), h('i')),
    h('span.logo__no', null, h('span', { text: 'NO' })),
    word,
    h('span.logo__byline', null, h('i'), h('span', { text: 'Solmera Bay · 1987' }), h('i')),
  );
}

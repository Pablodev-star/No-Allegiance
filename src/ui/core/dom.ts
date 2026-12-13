/**
 * Minimal hyperscript helper: h('div.panel.dark#id', { on: { click } }, children).
 * Keeps the UI framework-free, tiny and fast while staying declarative.
 */
export type Child = Node | string | number | null | undefined | false | Child[];

export interface Props {
  class?: string | Record<string, boolean>;
  style?: Partial<CSSStyleDeclaration> | Record<string, string>;
  attrs?: Record<string, string | number | boolean | undefined>;
  data?: Record<string, string | number>;
  on?: { [K in keyof HTMLElementEventMap]?: (e: HTMLElementEventMap[K]) => void };
  text?: string;
  html?: string;
  ref?: (el: HTMLElement) => void;
}

export function h<K extends keyof HTMLElementTagNameMap>(sel: K, props?: Props | null, ...children: Child[]): HTMLElementTagNameMap[K];
export function h(sel: string, props?: Props | null, ...children: Child[]): HTMLElement;
export function h(sel: string, props?: Props | null, ...children: Child[]): HTMLElement {
  const m = /^([a-z0-9-]*)((?:[.#][\w-]+)*)$/i.exec(sel);
  const tag = (m && m[1]) || 'div';
  const el = document.createElement(tag);
  if (m && m[2]) {
    for (const part of m[2].match(/[.#][\w-]+/g) ?? []) {
      if (part[0] === '.') el.classList.add(part.slice(1));
      else el.id = part.slice(1);
    }
  }
  if (props) {
    if (typeof props.class === 'string') props.class.split(/\s+/).filter(Boolean).forEach((c) => el.classList.add(c));
    else if (props.class) for (const [k, v] of Object.entries(props.class)) if (v) el.classList.add(k);
    if (props.style) Object.assign(el.style, props.style);
    if (props.attrs)
      for (const [k, v] of Object.entries(props.attrs)) {
        if (v === false || v === undefined) continue;
        el.setAttribute(k, v === true ? '' : String(v));
      }
    if (props.data) for (const [k, v] of Object.entries(props.data)) el.dataset[k] = String(v);
    if (props.on) for (const [k, fn] of Object.entries(props.on)) el.addEventListener(k, fn as EventListener);
    if (props.text !== undefined) el.textContent = props.text;
    if (props.html !== undefined) el.innerHTML = props.html;
    props.ref?.(el);
  }
  append(el, children);
  return el;
}

export function append(el: HTMLElement, children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function clear(el: HTMLElement): void {
  while (el.firstChild) el.removeChild(el.firstChild);
}

export const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Resolves when the element's current CSS animation ends (or after `fallback` ms). */
export function animationEnd(el: HTMLElement, fallback = 700): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      el.removeEventListener('animationend', finish);
      resolve();
    };
    el.addEventListener('animationend', finish);
    setTimeout(finish, fallback);
  });
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** Replaces an element's children (accepts the same children as `h`). */
export function fill(el: HTMLElement, ...children: Child[]): void {
  clear(el);
  append(el, children);
}

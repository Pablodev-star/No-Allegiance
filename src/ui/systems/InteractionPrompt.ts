import { h } from '../core/dom';
import { actionKey } from '../components';

/** World-anchored "[E] Talk — Marisol" prompt with an optional hold ring. */
export class InteractionPrompt {
  private el: HTMLElement;
  private verb: HTMLElement;
  private label: HTMLElement;
  private ring: HTMLElement;
  private visible = false;

  constructor(parent: HTMLElement) {
    this.verb = h('span.prompt__verb');
    this.label = h('span.prompt__label');
    this.ring = h('span.prompt__ring');
    const key = h('span.prompt__key', null, this.ring, actionKey('interact'));
    this.el = h('div.prompt', null, key, h('span.prompt__text', null, this.verb, this.label), h('span.prompt__tail'));
    parent.append(this.el);
  }

  show(verb: string, label: string, x: number, y: number, hold: number): void {
    if (this.verb.textContent !== verb) this.verb.textContent = verb;
    if (this.label.textContent !== label) this.label.textContent = label;
    this.el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    this.el.classList.toggle('is-hold', hold >= 0);
    this.ring.style.setProperty('--p', String(Math.max(0, hold)));
    if (!this.visible) {
      this.visible = true;
      this.el.classList.add('is-on');
    }
  }

  hide(): void {
    if (!this.visible) return;
    this.visible = false;
    this.el.classList.remove('is-on');
  }

  destroy(): void {
    this.el.remove();
  }
}

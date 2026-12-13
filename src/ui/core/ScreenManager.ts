import type { Screen, Transition } from './Screen';
import type { InputPress } from '@/core/Input';
import type { App } from '@/App';
import { EventBus } from '@/core/EventBus';

export interface ScreenEvents {
  changed: { top: Screen | null };
}

/** Stack-based screen router with animated transitions. */
export class ScreenManager {
  readonly stack: Screen[] = [];
  readonly events = new EventBus<ScreenEvents>();

  constructor(
    private container: HTMLElement,
    private app: App,
  ) {}

  get top(): Screen | null {
    return this.stack[this.stack.length - 1] ?? null;
  }

  has(predicate: (s: Screen) => boolean): boolean {
    return this.stack.some(predicate);
  }

  get pausesGame(): boolean {
    return this.stack.some((s) => s.pausesGame);
  }

  get showsHud(): boolean {
    return this.stack.every((s) => s.showsHud);
  }

  private animateIn(s: Screen, t: Transition): void {
    if (t === 'none' || this.app.reduceMotion) return;
    s.root.classList.add(`enter-${t}`);
    const done = () => s.root.classList.remove(`enter-${t}`);
    s.root.addEventListener('animationend', done, { once: true });
    setTimeout(done, 900);
  }

  private animateOut(s: Screen, t: Transition): void {
    s.root.classList.add('is-leaving');
    if (t === 'none' || this.app.reduceMotion) {
      s.root.remove();
      return;
    }
    s.root.classList.add(`exit-${t}`);
    let removed = false;
    const done = () => {
      if (removed) return;
      removed = true;
      s.root.remove();
      s.root.classList.remove(`exit-${t}`, 'is-leaving');
    };
    s.root.addEventListener('animationend', done, { once: true });
    setTimeout(done, 700);
  }

  private updateVisibility(): void {
    let hidden = false;
    for (let i = this.stack.length - 1; i >= 0; i--) {
      const s = this.stack[i];
      s.root.classList.toggle('is-covered', hidden);
      s.root.classList.toggle('is-top', i === this.stack.length - 1);
      if (s.opaque) hidden = true;
    }
    this.events.emit('changed', { top: this.top });
  }

  push(s: Screen, transition?: Transition): Screen {
    s.app = this.app;
    s.manager = this;
    s.ensureBuilt();
    const prev = this.top;
    prev?.onCover();
    this.stack.push(s);
    s.root.classList.remove('is-leaving');
    this.container.append(s.root);
    this.animateIn(s, transition ?? s.transition);
    this.updateVisibility();
    s.onEnter();
    return s;
  }

  pop(transition?: Transition): Screen | null {
    const s = this.stack.pop();
    if (!s) return null;
    s.onExit();
    this.animateOut(s, transition ?? s.transition);
    s.root.querySelector('.is-focused')?.classList.remove('is-focused');
    this.updateVisibility();
    this.top?.onUncover();
    return s;
  }

  /** Pops screens until `s` is on top (no-op if `s` isn't on the stack). */
  popTo(s: Screen): void {
    if (!this.stack.includes(s)) return;
    while (this.top && this.top !== s) this.pop('none');
  }

  remove(s: Screen): void {
    const i = this.stack.indexOf(s);
    if (i < 0) return;
    if (i === this.stack.length - 1) {
      this.pop();
      return;
    }
    this.stack.splice(i, 1);
    s.onExit();
    s.root.remove();
    this.updateVisibility();
  }

  replace(s: Screen, transition?: Transition): void {
    const old = this.stack.pop();
    if (old) {
      old.onExit();
      this.animateOut(old, transition ?? old.transition);
    }
    this.push(s, transition);
  }

  /** Removes every screen. Screens below are not "uncovered" on the way down. */
  clear(transition: Transition = 'none'): void {
    while (this.stack.length) {
      const s = this.stack.pop()!;
      s.onExit();
      this.animateOut(s, transition);
    }
    this.updateVisibility();
  }

  handle(p: InputPress): boolean {
    const top = this.top;
    if (!top) return false;
    return top.handle(p);
  }

  update(dt: number): void {
    for (const s of this.stack) s.update(dt);
  }
}

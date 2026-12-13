import { h } from './dom';
import { FocusNavigator } from './Focus';
import type { InputPress } from '@/core/Input';
import type { App } from '@/App';
import type { ScreenManager } from './ScreenManager';

export type Transition = 'fade' | 'slide' | 'zoom' | 'none';

/**
 * Base class for every menu, overlay and panel. A screen owns a DOM root and a
 * focus scope; the ScreenManager handles stacking, transitions and input
 * routing so concrete screens only describe their content and behaviour.
 */
export abstract class Screen {
  readonly root: HTMLElement;
  readonly focus: FocusNavigator;
  app!: App;
  manager!: ScreenManager;
  /** Screens under an opaque screen are hidden (saves rendering work). */
  opaque = false;
  /** Whether gameplay simulation pauses while this screen is on the stack. */
  pausesGame = true;
  /** Whether the HUD stays visible underneath. */
  showsHud = false;
  transition: Transition = 'fade';
  private built = false;

  constructor(className: string) {
    this.root = h('section.screen', { class: className, attrs: { role: 'dialog', 'aria-modal': 'true' } });
    this.focus = new FocusNavigator(this.root);
    this.focus.onMove = () => this.app?.audio.play('hover');
  }

  /** Called once, before the first enter, after `app` is injected. */
  protected abstract build(): void;

  ensureBuilt(): void {
    if (this.built) return;
    this.built = true;
    this.build();
  }

  onEnter(): void {
    this.focus.refresh();
  }
  onExit(): void {}
  /** Another screen was pushed on top. */
  onCover(): void {}
  /** The screen above was popped. */
  onUncover(): void {
    this.focus.refresh();
  }
  update(_dt: number): void {}

  /** Back/Escape. Default pops this screen. */
  onBack(): void {
    this.app.audio.play('back');
    this.manager.pop();
  }

  /** Returns true when the press was consumed. */
  handle(p: InputPress): boolean {
    switch (p.ui) {
      case 'uiUp':
        return this.focus.move('up');
      case 'uiDown':
        return this.focus.move('down');
      case 'uiLeft':
        return this.focus.adjust(-1) || this.focus.move('left');
      case 'uiRight':
        return this.focus.adjust(1) || this.focus.move('right');
      case 'uiConfirm':
        if (p.repeat) return true;
        return this.focus.activate();
      case 'uiBack':
        if (p.repeat) return true;
        this.onBack();
        return true;
    }
    return false;
  }
}

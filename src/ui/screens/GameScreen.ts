import { Screen } from '../core/Screen';
import type { InputPress } from '@/core/Input';
import { PauseScreen } from './PauseScreen';
import { HubScreen } from './HubScreen';
import { PhoneScreen } from './PhoneScreen';

/**
 * Transparent screen at the bottom of the stack during gameplay. It owns no
 * UI: it routes the menu hotkeys (pause, map, inventory, phone, journal) and
 * lets the HUD show. Movement is read by the Sandbox directly from Input.
 */
export class GameScreen extends Screen {
  readonly isGameScreen = true;

  constructor() {
    super('screen--game');
    this.pausesGame = false;
    this.showsHud = true;
    this.root.setAttribute('aria-modal', 'false');
    this.root.setAttribute('role', 'presentation');
  }

  protected build(): void {}

  override handle(p: InputPress): boolean {
    if (p.repeat) return false;
    const g = p.game;
    const app = this.app;
    if (g.includes('pause')) {
      app.bus.emit('pause:open', null);
      this.manager.push(new PauseScreen());
      return true;
    }
    if (g.includes('map')) {
      this.manager.push(new HubScreen(0));
      return true;
    }
    if (g.includes('inventory')) {
      app.bus.emit('hub:inventory', null);
      this.manager.push(new HubScreen(1));
      return true;
    }
    if (g.includes('journal')) {
      this.manager.push(new HubScreen(2));
      return true;
    }
    if (g.includes('phone')) {
      app.bus.emit('phone:open', null);
      this.manager.push(new PhoneScreen(), 'none');
      return true;
    }
    app.sandbox?.onPress(g);
    return false;
  }

  private muffled = false;

  override update(): void {
    const top = this.manager.top;
    const m = !!top && top !== this && top.pausesGame && (top as { muffles?: boolean }).muffles !== false;
    if (m !== this.muffled) {
      this.muffled = m;
      this.app.audio.setMuffled(m);
    }
  }

  override onBack(): void {}
}

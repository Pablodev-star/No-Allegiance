import { EventBus } from './EventBus';
import { GAME_ACTIONS, type GameAction, type UIAction, type Binding } from './actions';

export type AnyAction = GameAction | UIAction;
export type InputDevice = 'keyboard' | 'gamepad' | 'touch';

/**
 * One physical press, already resolved into the UI action and the game actions
 * it maps to. Screens consume the whole press at once, which prevents a single
 * Escape from closing a menu *and* re-opening the pause menu underneath.
 */
export interface InputPress {
  code: string;
  ui?: UIAction;
  game: GameAction[];
  repeat: boolean;
}

export function pressIs(p: InputPress, action: AnyAction): boolean {
  return p.ui === action || (p.game as AnyAction[]).includes(action);
}

export interface InputEvents {
  press: InputPress;
  release: { code: string; ui?: UIAction; game: GameAction[] };
  device: { device: InputDevice };
  wheel: { delta: number };
}

const UI_KEYS: Record<string, UIAction> = {
  ArrowUp: 'uiUp',
  KeyW: 'uiUp',
  ArrowDown: 'uiDown',
  KeyS: 'uiDown',
  ArrowLeft: 'uiLeft',
  KeyA: 'uiLeft',
  ArrowRight: 'uiRight',
  KeyD: 'uiRight',
  Enter: 'uiConfirm',
  NumpadEnter: 'uiConfirm',
  Space: 'uiConfirm',
  Escape: 'uiBack',
  Backspace: 'uiBack',
  KeyQ: 'uiTabPrev',
  PageUp: 'uiTabPrev',
  KeyE: 'uiTabNext',
  PageDown: 'uiTabNext',
  KeyX: 'uiAlt',
  KeyR: 'uiRandom',
};

/** Keys that keep their meaning while typing in a text field. */
const TEXT_SAFE: Set<string> = new Set(['Enter', 'NumpadEnter', 'Escape', 'ArrowUp', 'ArrowDown', 'Tab']);

// Standard gamepad mapping indices.
const PAD_UI: Record<number, UIAction> = {
  0: 'uiConfirm',
  1: 'uiBack',
  2: 'uiAlt',
  3: 'uiRandom',
  4: 'uiTabPrev',
  5: 'uiTabNext',
  12: 'uiUp',
  13: 'uiDown',
  14: 'uiLeft',
  15: 'uiRight',
};
const PAD_GAME: Record<number, GameAction> = {
  0: 'interact',
  9: 'pause',
  8: 'map',
  3: 'inventory',
  12: 'phone',
  10: 'sprint',
  4: 'cameraLeft',
  5: 'cameraRight',
  13: 'journal',
  1: 'handbrake',
  2: 'horn',
  11: 'headlights',
  14: 'engine',
  15: 'siren',
  7: 'attack',
  6: 'weaponWheel',
};

export class Input {
  readonly events = new EventBus<InputEvents>();
  private down = new Set<string>();
  private pressedFrame = new Set<string>();
  private codeToActions = new Map<string, GameAction[]>();
  private capture: ((code: string | null) => void) | null = null;
  private padPrev: boolean[] = [];
  private lastTouch = 0;
  private padRepeat = new Map<number, number>();
  private stickRepeat = { dir: '', t: 0 };
  device: InputDevice = 'keyboard';
  mouse = { x: 0, y: 0, dx: 0, dy: 0, buttons: 0 };
  padAxes = { lx: 0, ly: 0, rx: 0, ry: 0 };
  /** Analogue triggers (left = brake, right = throttle), 0..1. */
  padTriggers = { l: 0, r: 0 };
  /** On-screen controls: stick (−1..1, y down is positive like a pad) and pedals. */
  touch = { lx: 0, ly: 0, l: 0, r: 0, active: false };
  enabled = true;

  constructor(target: HTMLElement | Window, bindings: Record<GameAction, Binding>) {
    this.setBindings(bindings);
    window.addEventListener('keydown', this.onKeyDown, { capture: true });
    window.addEventListener('keyup', this.onKeyUp, { capture: true });
    window.addEventListener('blur', this.onBlur);
    target.addEventListener('mousedown', this.onMouseDown as EventListener);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    target.addEventListener('wheel', this.onWheel as EventListener, { passive: false });
    target.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener(
      'pointerdown',
      (e) => {
        if (e.pointerType === 'touch') {
          this.lastTouch = performance.now();
          this.setDevice('touch');
        }
      },
      { capture: true },
    );
  }

  setBindings(bindings: Record<GameAction, Binding>): void {
    this.codeToActions.clear();
    for (const action of GAME_ACTIONS) {
      for (const code of bindings[action]) {
        if (!code) continue;
        const list = this.codeToActions.get(code) ?? [];
        list.push(action);
        this.codeToActions.set(code, list);
      }
    }
  }

  /** Next key/mouse/wheel press is delivered to `cb` instead of the game (used for rebinding). */
  captureNext(cb: (code: string | null) => void): void {
    this.capture = cb;
  }
  cancelCapture(): void {
    this.capture = null;
  }
  get capturing(): boolean {
    return this.capture !== null;
  }

  isDown(action: GameAction): boolean {
    for (const [code, actions] of this.codeToActions) {
      if (actions.includes(action) && this.down.has(code)) return true;
    }
    // Held gamepad buttons bound to a game action (PAD_GAME).
    for (const [i, a] of Object.entries(PAD_GAME)) {
      if (a === action && this.down.has(`Pad${i}`)) return true;
    }
    return false;
  }

  pressed(action: GameAction): boolean {
    for (const [code, actions] of this.codeToActions) {
      if (actions.includes(action) && this.pressedFrame.has(code)) return true;
    }
    // Gamepad buttons bound to a game action (PAD_GAME), as in isDown.
    for (const [i, a] of Object.entries(PAD_GAME)) {
      if (a === action && this.pressedFrame.has(`Pad${i}`)) return true;
    }
    return false;
  }

  /** Movement vector from keys or the left stick, in screen space (x right, y up). */
  moveVector(): { x: number; y: number } {
    let x = 0;
    let y = 0;
    if (this.isDown('moveRight')) x += 1;
    if (this.isDown('moveLeft')) x -= 1;
    if (this.isDown('moveUp')) y += 1;
    if (this.isDown('moveDown')) y -= 1;
    const len = Math.hypot(x, y);
    if (len > 0) return { x: x / len, y: y / len };
    const { lx, ly } = this.padAxes;
    const m = Math.hypot(lx, ly);
    if (m > 0.2) {
      const k = Math.min(1, (m - 0.2) / 0.75) / m;
      return { x: lx * k, y: -ly * k };
    }
    return { x: 0, y: 0 };
  }

  endFrame(): void {
    this.pressedFrame.clear();
    this.mouse.dx = 0;
    this.mouse.dy = 0;
  }

  /** An on-screen button, using the same codes as a pad's buttons. */
  virtualButton(index: number, down: boolean): void {
    const code = `Pad${index}`;
    if (down === this.down.has(code)) return;
    this.setDevice('touch');
    if (down) {
      this.down.add(code);
      this.pressedFrame.add(code);
      this.fire(code, false, PAD_UI[index], PAD_GAME[index]);
    } else {
      this.down.delete(code);
      this.releaseCode(code, PAD_UI[index], PAD_GAME[index]);
    }
  }

  /** The on-screen controls were touched: switch the hints and aiming over. */
  markTouch(): void {
    this.setDevice('touch');
  }

  /** Polls gamepads; called once per frame. */
  update(dt: number): void {
    const pads = navigator.getGamepads?.() ?? [];
    const pad = [...pads].find((p) => p && p.connected);
    if (!pad) {
      if (this.touch.active || this.touch.lx || this.touch.ly || this.touch.l || this.touch.r) {
        this.padAxes = { lx: this.touch.lx, ly: this.touch.ly, rx: 0, ry: 0 };
        this.padTriggers = { l: this.touch.l, r: this.touch.r };
      } else if (this.device === 'touch') {
        this.padAxes = { lx: 0, ly: 0, rx: 0, ry: 0 };
        this.padTriggers = { l: 0, r: 0 };
      }
      return;
    }
    const dead = (v: number) => (Math.abs(v) < 0.15 ? 0 : v);
    this.padAxes = { lx: dead(pad.axes[0] ?? 0), ly: dead(pad.axes[1] ?? 0), rx: dead(pad.axes[2] ?? 0), ry: dead(pad.axes[3] ?? 0) };
    this.padTriggers = { l: pad.buttons[6]?.value ?? 0, r: pad.buttons[7]?.value ?? 0 };
    if (Math.hypot(this.padAxes.lx, this.padAxes.ly) > 0.5) this.setDevice('gamepad');
    pad.buttons.forEach((b, i) => {
      const was = this.padPrev[i] ?? false;
      const code = `Pad${i}`;
      if (b.pressed && !was) {
        this.setDevice('gamepad');
        this.down.add(code);
        this.pressedFrame.add(code);
        this.padRepeat.set(i, 0.4);
        this.fire(code, false, PAD_UI[i], PAD_GAME[i]);
      } else if (!b.pressed && was) {
        this.down.delete(code);
        this.releaseCode(code, PAD_UI[i], PAD_GAME[i]);
      } else if (b.pressed && i >= 12 && i <= 15) {
        const t = (this.padRepeat.get(i) ?? 0) - dt;
        this.padRepeat.set(i, t <= 0 ? 0.09 : t);
        if (t <= 0) this.events.emit('press', { ui: PAD_UI[i], game: [], repeat: true, code });
      }
      this.padPrev[i] = b.pressed;
    });
    // Left stick doubles as UI navigation.
    const { lx, ly } = this.padAxes;
    let dir = '';
    if (Math.abs(lx) > 0.6 || Math.abs(ly) > 0.6) dir = Math.abs(lx) > Math.abs(ly) ? (lx > 0 ? 'uiRight' : 'uiLeft') : ly > 0 ? 'uiDown' : 'uiUp';
    if (dir !== this.stickRepeat.dir) {
      this.stickRepeat = { dir, t: 0.4 };
      if (dir) this.events.emit('press', { ui: dir as UIAction, game: [], repeat: false, code: 'PadStick' });
    } else if (dir) {
      this.stickRepeat.t -= dt;
      if (this.stickRepeat.t <= 0) {
        this.stickRepeat.t = 0.1;
        this.events.emit('press', { ui: dir as UIAction, game: [], repeat: true, code: 'PadStick' });
      }
    }
  }

  private setDevice(d: InputDevice): void {
    if (this.device === d) return;
    this.device = d;
    this.events.emit('device', { device: d });
  }

  private fire(code: string, repeat: boolean, ui?: UIAction, gameOverride?: GameAction): void {
    if (!this.enabled) return;
    const game = repeat ? [] : gameOverride ? [gameOverride] : (this.codeToActions.get(code) ?? []);
    if (!ui && game.length === 0) return;
    this.events.emit('press', { code, ui, game, repeat });
  }

  private releaseCode(code: string, ui?: UIAction, gameOverride?: GameAction): void {
    const game = gameOverride ? [gameOverride] : (this.codeToActions.get(code) ?? []);
    this.events.emit('release', { code, ui, game });
  }

  private isTyping(): boolean {
    const el = document.activeElement as HTMLElement | null;
    return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    this.setDevice('keyboard');
    if (this.capture) {
      e.preventDefault();
      e.stopPropagation();
      const cb = this.capture;
      this.capture = null;
      cb(e.code === 'Escape' ? null : e.code);
      return;
    }
    const typing = this.isTyping();
    if (typing && (e.code === 'Escape' || e.code === 'Enter' || e.code === 'NumpadEnter')) {
      // Leave the text field instead of triggering menu actions.
      e.preventDefault();
      (document.activeElement as HTMLElement).blur();
      return;
    }
    if (typing && !TEXT_SAFE.has(e.code)) return;
    if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow') || e.code === 'Backspace') e.preventDefault();
    if (e.code === 'F5' || e.code === 'F12' || (e.ctrlKey && e.code !== 'ControlLeft' && e.code !== 'ControlRight')) return;
    if (!e.repeat) {
      this.down.add(e.code);
      this.pressedFrame.add(e.code);
    }
    const ui = typing && e.code === 'Space' ? undefined : UI_KEYS[e.code];
    this.fire(e.code, e.repeat, ui);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.down.delete(e.code);
    this.releaseCode(e.code, UI_KEYS[e.code]);
  };

  private onBlur = (): void => {
    for (const code of this.down) this.releaseCode(code, UI_KEYS[code]);
    this.down.clear();
  };

  private onMouseDown = (e: MouseEvent): void => {
    // Touch screens also send a mouse event after a tap: keep the touch layout.
    if (this.device !== 'touch' || performance.now() - this.lastTouch > 800) this.setDevice('keyboard');
    const code = `Mouse${e.button}`;
    this.mouse.buttons = e.buttons;
    if (this.capture) {
      e.preventDefault();
      const cb = this.capture;
      this.capture = null;
      cb(code);
      return;
    }
    this.down.add(code);
    this.pressedFrame.add(code);
    this.fire(code, false);
  };

  private onMouseUp = (e: MouseEvent): void => {
    const code = `Mouse${e.button}`;
    this.mouse.buttons = e.buttons;
    this.down.delete(code);
    this.releaseCode(code);
  };

  private onMouseMove = (e: MouseEvent): void => {
    this.mouse.dx += e.clientX - this.mouse.x;
    this.mouse.dy += e.clientY - this.mouse.y;
    this.mouse.x = e.clientX;
    this.mouse.y = e.clientY;
  };

  private onWheel = (e: WheelEvent): void => {
    const code = e.deltaY < 0 ? 'WheelUp' : 'WheelDown';
    if (this.capture) {
      e.preventDefault();
      const cb = this.capture;
      this.capture = null;
      cb(code);
      return;
    }
    this.events.emit('wheel', { delta: Math.sign(e.deltaY) });
    if (!this.isTyping()) {
      this.pressedFrame.add(code);
      this.fire(code, false);
    }
  };
}

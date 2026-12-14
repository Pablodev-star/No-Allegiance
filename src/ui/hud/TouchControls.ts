import type { App } from '@/App';
import { h } from '../core/dom';

interface Btn {
  /** Gamepad button index the press maps to (see Input). */
  pad: number;
  label: string;
  cls?: string;
  /** Where it shows. */
  on: 'foot' | 'drive' | 'both';
  title: string;
}

const BTNS: Btn[] = [
  { pad: 0, label: 'E', cls: 'tc--main', on: 'both', title: 'Interact' },
  { pad: 7, label: '✊', cls: 'tc--attack', on: 'foot', title: 'Attack' },
  { pad: 10, label: '»', cls: 'tc--sprint', on: 'foot', title: 'Sprint' },
  { pad: 6, label: '☰', cls: 'tc--wheel', on: 'foot', title: 'Weapons' },
  { pad: 1, label: 'HB', cls: 'tc--hb', on: 'drive', title: 'Handbrake' },
  { pad: 2, label: '♪', cls: 'tc--horn', on: 'drive', title: 'Horn' },
  { pad: 11, label: '☼', cls: 'tc--lights', on: 'drive', title: 'Lights' },
  { pad: 14, label: '⏻', cls: 'tc--engine', on: 'drive', title: 'Engine' },
];
const SYSTEM: Btn[] = [
  { pad: 8, label: 'Map', on: 'both', title: 'Map' },
  { pad: 3, label: 'Bag', on: 'both', title: 'Inventory' },
  { pad: 12, label: 'Phone', on: 'both', title: 'Phone' },
  { pad: 9, label: 'II', on: 'both', title: 'Pause' },
];

const STICK_R = 56;

/**
 * On-screen controls for touch devices: a floating stick on the left half,
 * action buttons on the right (they change when you are driving), gas and
 * brake pedals for vehicles, and Back / OK buttons over menus. Everything
 * goes through Input as gamepad buttons and axes, so each system treats it
 * like a pad.
 */
export class TouchControls {
  readonly root = h('div.touch');
  private zone = h('div.touch__zone');
  private base = h('div.touch__base', null, h('div.touch__knob'));
  private knob = this.base.firstElementChild as HTMLElement;
  private buttons = new Map<Btn, HTMLElement>();
  private pedals = h('div.touch__pedals');
  private menu = h('div.touch__menu');
  private stickId = -1;
  private origin = { x: 0, y: 0 };
  private mode: 'none' | 'foot' | 'drive' | 'menu' = 'none';
  private ok!: HTMLElement;
  private gas = 0;
  private brake = 0;

  constructor(private app: App) {
    app.root.append(this.root);
    this.base.hidden = true;
    this.zone.addEventListener('pointerdown', this.onStickDown);
    this.zone.addEventListener('pointermove', this.onStickMove);
    this.zone.addEventListener('pointerup', this.onStickUp);
    this.zone.addEventListener('pointercancel', this.onStickUp);
    this.root.append(this.zone, this.base);

    const cluster = h('div.touch__cluster');
    for (const b of BTNS) cluster.append(this.makeButton(b));
    this.root.append(cluster);

    const sys = h('div.touch__system');
    for (const b of SYSTEM) sys.append(this.makeButton(b, 'tc--sys'));
    this.root.append(sys);

    const camera = h('div.touch__camera');
    camera.append(this.makeButton({ pad: 4, label: '↺', on: 'both', title: 'Rotate camera left' }, 'tc--cam'), this.makeButton({ pad: 5, label: '↻', on: 'both', title: 'Rotate camera right' }, 'tc--cam'));
    this.root.append(camera);

    this.pedals.append(this.pedal('Brake', 'tc--brake', (d) => (this.brake = d ? 1 : 0)), this.pedal('Gas', 'tc--gas', (d) => (this.gas = d ? 1 : 0)));
    this.root.append(this.pedals);

    this.ok = this.makeButton({ pad: 0, label: 'OK', on: 'both', title: 'Confirm' }, 'tc--ok');
    this.menu.append(this.makeButton({ pad: 1, label: '‹ Back', on: 'both', title: 'Back' }, 'tc--back'), this.ok);
    this.root.append(this.menu);

    this.setMode('none');
    const loop = () => {
      requestAnimationFrame(loop);
      this.update();
    };
    requestAnimationFrame(loop);
  }

  private makeButton(b: Btn, extra = ''): HTMLElement {
    const el = h('button.tc', { class: `${b.cls ?? ''} ${extra}`.trim(), attrs: { type: 'button', 'aria-label': b.title, tabindex: -1 }, text: b.label });
    this.buttons.set(b, el);
    const up = (e: PointerEvent) => {
      el.classList.remove('is-down');
      this.app.input.virtualButton(b.pad, false);
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    };
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
      el.classList.add('is-down');
      this.app.input.markTouch();
      this.app.input.virtualButton(b.pad, true);
    });
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    return el;
  }

  private pedal(label: string, cls: string, set: (down: boolean) => void): HTMLElement {
    const el = h('button.tc.tc--pedal', { class: cls, attrs: { type: 'button', 'aria-label': label, tabindex: -1 }, text: label });
    const up = (e: PointerEvent) => {
      el.classList.remove('is-down');
      set(false);
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      this.refreshTouch();
    };
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
      el.classList.add('is-down');
      this.app.input.markTouch();
      set(true);
      this.refreshTouch();
    });
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    return el;
  }

  private refreshTouch(): void {
    const t = this.app.input.touch;
    t.r = this.mode === 'drive' ? this.gas : 0;
    t.l = this.mode === 'drive' ? this.brake : 0;
    t.active = this.stickId >= 0 || t.r > 0 || t.l > 0;
  }

  // ------------------------------------------------------------- stick

  private onStickDown = (e: PointerEvent): void => {
    if (this.stickId >= 0) return;
    e.preventDefault();
    this.stickId = e.pointerId;
    try { this.zone.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
    this.app.input.markTouch();
    const r = this.root.getBoundingClientRect();
    this.origin = { x: e.clientX, y: e.clientY };
    this.base.style.left = `${e.clientX - r.left}px`;
    this.base.style.top = `${e.clientY - r.top}px`;
    this.base.hidden = false;
    this.knob.style.transform = 'translate(0,0)';
    this.refreshTouch();
  };

  private onStickMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.stickId) return;
    let dx = e.clientX - this.origin.x;
    let dy = e.clientY - this.origin.y;
    const m = Math.hypot(dx, dy);
    if (m > STICK_R) {
      dx = (dx / m) * STICK_R;
      dy = (dy / m) * STICK_R;
    }
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    const t = this.app.input.touch;
    t.lx = dx / STICK_R;
    t.ly = dy / STICK_R;
  };

  private onStickUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.stickId) return;
    this.stickId = -1;
    this.base.hidden = true;
    const t = this.app.input.touch;
    t.lx = t.ly = 0;
    this.refreshTouch();
  };

  // ------------------------------------------------------------ modes

  private setMode(m: TouchControls['mode']): void {
    this.mode = m;
    this.root.dataset.mode = m;
    this.root.hidden = m === 'none';
    for (const [b, el] of this.buttons) el.hidden = (m === 'foot' && b.on === 'drive') || (m === 'drive' && b.on === 'foot');
    this.pedals.hidden = m !== 'drive';
    this.menu.hidden = m !== 'menu';
    if (m !== 'foot' && m !== 'drive') {
      const t = this.app.input.touch;
      t.lx = t.ly = t.l = t.r = 0;
      t.active = false;
      this.base.hidden = true;
      this.stickId = -1;
    }
    this.refreshTouch();
  }

  private update(): void {
    const app = this.app;
    const touch = app.input.device === 'touch';
    let m: TouchControls['mode'] = 'none';
    if (touch && app.ready) {
      const top = app.screens.top as (typeof app.screens.top & { isGameScreen?: boolean }) | null;
      if (app.mode !== 'game' || !app.sandbox) m = top && !top.isGameScreen ? 'menu' : 'none';
      else if (top && !top.isGameScreen) m = 'menu';
      else if (app.sandbox.drive.phase === 'drive') m = 'drive';
      else m = 'foot';
    } else if (touch && app.screens.top) m = 'menu';
    if (m !== this.mode) this.setMode(m);
    if (m === 'menu') {
      const cls = app.screens.top?.root.className ?? '';
      // OK is for screens that wait for a press (dialogue, intro, tutorials); lists use taps.
      this.ok.hidden = !/dialogue|intro|boot|credits/.test(cls);
    }
    document.body.classList.toggle('is-touch', touch);
  }
}

import type { InputPress } from '@/core/Input';
import { pinchZoom } from '../core/pinch';
import { h } from '../core/dom';
import { Screen } from '../core/Screen';
import { button, hintBar, setHints } from '../components';
import { MapRenderer, drawBlip } from '../systems/MapRenderer';
import { WORLD_SIZE } from '@/world/CityData';
import { clamp, formatMoney } from '@/core/math';

/** What a point on the map would mean for the ride. */
export interface DestProbe {
  /** Where the car would stop (on the road). */
  x: number;
  z: number;
  name: string;
  /** Road distance in metres. */
  distance: number;
  price: number;
  /** Seconds of driving. */
  eta: number;
}

export interface DestOpts {
  title: string;
  from: { x: number; z: number };
  /** Returns null when the car cannot stop there. */
  probe(x: number, z: number): DestProbe | null;
  money(): number;
  /** Seconds to choose before the screen closes on its own. */
  limit?: number;
  onConfirm(d: DestProbe): void;
  /** `timedOut`: the time limit ran out. */
  onCancel(timedOut?: boolean): void;
}

/** Full-screen map for choosing where a taxi should take you. */
export class DestinationScreen extends Screen {
  private canvas!: HTMLCanvasElement;
  private info = h('div.dest__info');
  private goBtn!: HTMLButtonElement;
  private cx = 0;
  private cz = 0;
  private scale = 0.45;
  private target: DestProbe | null = null;
  private msg = 'Tap the map on a road to choose where to go.';
  private drag: { x: number; y: number; moved: boolean } | null = null;
  private px = 2;
  private time = 0;
  private hints!: HTMLElement;
  private clock = h('div.dest__clock');
  private left = Infinity;

  constructor(private o: DestOpts) {
    super('screen--dest');
    this.transition = 'zoom';
    this.opaque = false;
  }

  protected build(): void {
    this.cx = this.o.from.x;
    this.cz = this.o.from.z;
    this.canvas = h('canvas.map__canvas') as HTMLCanvasElement;
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      this.drag = { x: e.clientX, y: e.clientY, moved: false };
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener('pointermove', (e) => {
      if (!this.drag) return;
      const dx = e.clientX - this.drag.x;
      const dy = e.clientY - this.drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) this.drag.moved = true;
      this.cx -= dx / this.px / this.scale;
      this.cz -= dy / this.px / this.scale;
      this.drag.x = e.clientX;
      this.drag.y = e.clientY;
    });
    c.addEventListener('pointerup', (e) => {
      const d = this.drag;
      this.drag = null;
      if (d && !d.moved) {
        const r = c.getBoundingClientRect();
        const [wx, wz] = MapRenderer.unproject((e.clientX - r.left) / this.px, (e.clientY - r.top) / this.px, c.width, c.height, this.cx, this.cz, this.scale);
        this.choose(wx, wz);
      }
    });
    pinchZoom(c, (dir) => {
      this.zoom(dir);
      if (this.drag) this.drag.moved = true;
    });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoom(e.deltaY < 0 ? 1 : -1);
    });
    this.goBtn = button({ label: 'Go', variant: 'primary', disabled: true, onClick: () => this.confirm() });
    const cancel = button({ label: 'Get out', variant: 'ghost', onClick: () => this.onBack() });
    this.hints = hintBar([]);
    setHints(this.hints, [
      ['uiUp', 'Pan'],
      ['uiConfirm', 'Choose / Go', () => this.choose(this.cx, this.cz)],
      ['uiTabNext', 'Zoom', () => this.zoom(1)],
      ['uiBack', 'Get out', () => this.onBack()],
    ]);
    this.root.append(
      h('div.scrim-full'),
      h(
        'div.dest.panel',
        null,
        h('div.dest__head', null, h('div.panel__title', { text: this.o.title }), this.clock),
        h('div.map__view.dest__view', null, c, h('div.map__crosshair')),
        this.info,
        h('div.dest__actions', null, cancel, this.goBtn),
        h('footer.hub__footer', null, this.hints),
      ),
    );
    this.left = this.o.limit ?? Infinity;
    this.clock.hidden = !Number.isFinite(this.left);
    this.refresh();
    requestAnimationFrame(() => this.resize());
  }

  private zoom(d: number): void {
    this.scale = clamp(this.scale * (d > 0 ? 1.35 : 1 / 1.35), 0.2, 4);
    this.app.audio.play('slider');
  }

  private chosenAt: { x: number; z: number } | null = null;

  /**
   * Keyboard and gamepad: arrows pan, Q / E (bumpers) zoom, Confirm picks the
   * spot at the crosshair, and Confirm again on the same spot takes the ride.
   */
  override handle(p: InputPress): boolean {
    const step = 14 / this.scale;
    switch (p.ui) {
      case 'uiUp':
        this.cz -= step;
        return true;
      case 'uiDown':
        this.cz += step;
        return true;
      case 'uiLeft':
        this.cx -= step;
        return true;
      case 'uiRight':
        this.cx += step;
        return true;
      case 'uiTabPrev':
        if (!p.repeat) this.zoom(-1);
        return true;
      case 'uiTabNext':
        if (!p.repeat) this.zoom(1);
        return true;
      case 'uiConfirm': {
        if (p.repeat) return true;
        const at = this.chosenAt;
        if (this.target && at && Math.hypot(at.x - this.cx, at.z - this.cz) < 3 / this.scale + 6) this.confirm();
        else this.choose(this.cx, this.cz);
        return true;
      }
    }
    return super.handle(p);
  }

  private choose(x: number, z: number): void {
    this.chosenAt = { x, z };
    const half = WORLD_SIZE / 2;
    const p = this.o.probe(clamp(x, -half, half), clamp(z, -half, half));
    if (!p) {
      this.target = null;
      this.msg = 'The taxi can only stop on a road. Pick a spot next to one.';
      this.app.audio.play('error');
    } else {
      this.target = p;
      this.msg = '';
      this.app.audio.play('select');
    }
    this.refresh();
  }

  private refresh(): void {
    const t = this.target;
    if (!t) {
      this.info.replaceChildren(h('div.map__route-row', { text: this.msg }));
      this.goBtn.disabled = true;
      return;
    }
    const km = t.distance > 950 ? `${(t.distance / 1000).toFixed(1)} km` : `${Math.round(t.distance)} m`;
    const can = this.o.money() >= t.price;
    this.info.replaceChildren(
      h('div.map__route-row', null, h('b', { text: t.name })),
      h('div.map__route-row', { text: `${km} · about ${Math.max(1, Math.round(t.eta / 60))} min` }),
      h('div.map__route-row.dest__price', { class: { 'is-short': !can }, text: can ? `Estimated fare ${formatMoney(t.price)}` : `Fare ${formatMoney(t.price)} — you only have ${formatMoney(this.o.money())}` }),
    );
    this.goBtn.disabled = !can;
  }

  private confirm(): void {
    const t = this.target;
    if (!t) return;
    if (this.o.money() < t.price) {
      this.app.audio.play('error');
      return;
    }
    this.manager.pop();
    this.o.onConfirm(t);
  }

  override onBack(): void {
    this.manager.pop();
    this.o.onCancel();
  }

  private resize(): void {
    const c = this.canvas;
    const r = c.getBoundingClientRect();
    if (!r.width) return;
    this.px = Math.max(1, Math.round(this.app.renderer.cssWidth / 400));
    const w = Math.max(1, Math.floor(r.width / this.px));
    const hh = Math.max(1, Math.floor(r.height / this.px));
    if (c.width !== w || c.height !== hh) {
      c.width = w;
      c.height = hh;
    }
  }

  override update(dt: number): void {
    this.time += dt;
    if (Number.isFinite(this.left) && this.manager.top === this) {
      const before = Math.ceil(this.left);
      this.left -= dt;
      const now = Math.max(0, Math.ceil(this.left));
      if (now !== before) {
        this.clock.textContent = `${now} s`;
        this.clock.classList.toggle('is-low', now <= 10);
        if (now <= 5 && now > 0) this.app.audio.play('tick', { volume: 0.6 });
      }
      if (this.left <= 0) {
        this.left = Infinity;
        this.manager.pop();
        this.o.onCancel(true);
        return;
      }
    }
    const c = this.canvas;
    if (!c || this.manager.top !== this) return;
    this.resize();
    const ctx = c.getContext('2d')!;
    const mv = this.app.input.moveVector();
    this.cx += (mv.x * 260 * dt) / this.scale;
    this.cz -= (mv.y * 260 * dt) / this.scale;
    const w = c.width;
    const hh = c.height;
    this.app.map.drawView(ctx, w, hh, this.cx, this.cz, this.scale);
    const P = (x: number, z: number) => MapRenderer.project(x, z, w, hh, this.cx, this.cz, this.scale);
    if (this.target) {
      const [x0, y0] = P(this.o.from.x, this.o.from.z);
      const [x1, y1] = P(this.target.x, this.target.z);
      ctx.strokeStyle = '#ffd24a';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.setLineDash([]);
      drawBlip(ctx, 'waypoint', x1, y1);
    }
    const [fx, fy] = P(this.o.from.x, this.o.from.z);
    drawBlip(ctx, 'player', fx, fy, 0);
  }
}

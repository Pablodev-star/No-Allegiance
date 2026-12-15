import { pinchZoom } from '../core/pinch';
import { h, fill } from '../core/dom';
import { Screen } from '../core/Screen';
import { focusable } from '../core/Focus';
import { button, hintBar, setHints, tabs, type HintItem, type TabsApi } from '../components';
import { icon } from '../components/icons';
import { renderTutorialText } from '../systems/Tutorial';
import { MapRenderer, drawBlip } from '../systems/MapRenderer';
import { DISTRICTS, WORLD_SIZE, type DistrictId } from '@/world/CityData';
import { ITEMS, type ItemCategory } from '@/data/items';
import { CHAPTERS, MISSIONS, chapterName, type MissionDef } from '@/data/missions';
import { SPEAKERS } from '@/data/dialogues';

const speakerName = (id: string): string => SPEAKERS[id]?.name ?? id;
import { TUTORIALS } from '@/data/tutorials';
import { formatMoney, formatTime, clamp } from '@/core/math';
import type { InputPress } from '@/core/Input';
import { estimate } from '@/world/Gps';
import { activeWindow, clockLabel, planBus, type TripLeg } from '@/data/transit';
import type { BusStop } from '@/world/transit/TransitNet';
import { PLACE_CATS, PLACE_CAT, buildPlaces, buildingLabel, findPlaces, type Place, type PlaceCat } from '@/data/places';

const TABS = [
  { label: 'Map', icon: 'map' },
  { label: 'Inventory', icon: 'bag' },
  { label: 'Journal', icon: 'journal' },
];

const CATS: { id: ItemCategory | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'weapon', label: 'Weapons' },
  { id: 'consumable', label: 'Consumables' },
  { id: 'item', label: 'Items' },
  { id: 'key', label: 'Key Items' },
];

const INV_SLOTS = 20;

interface BusPlan {
  legs: TripLeg[];
  a: BusStop;
  b: BusStop;
  walkA: number;
  walkB: number;
}

/**
 * The in-game hub: full city map with waypoints, inventory grid with item
 * details and use actions, and the journal (missions, help library, codex).
 */
export class HubScreen extends Screen {
  private tabs!: TabsApi;
  private body = h('div.hub__body');
  private hints!: HTMLElement;
  // map state
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private cx = 0;
  private cz = 0;
  /** Map zoom is remembered between visits. */
  private static lastScale = 0.8;
  private scale = HubScreen.lastScale;
  private targetScale = HubScreen.lastScale;
  private px = 2;
  private hover = h('div.map__hover');
  private routeInfo = h('div.map__route');
  private routeKey = '';
  private drag: { x: number; y: number; moved: boolean } | null = null;
  private mapPointer: { x: number; y: number } | null = null;
  private time = 0;
  // place search
  private places: Place[] = [];
  private placeCat: PlaceCat | null = null;
  private placeText = '';
  private picked: Place | null = null;
  private results = h('div.map__results');
  private search = h('input.map__search', { attrs: { type: 'search', placeholder: 'Search the map…', 'aria-label': 'Search the map', maxlength: 24 } }) as HTMLInputElement;
  private chips: HTMLButtonElement[] = [];
  private lastResultKey = '';
  private showBus = false;
  private busPanel = h('div.map__bus');
  private plan: BusPlan | null = null;
  // inventory state
  private cat: ItemCategory | 'all' = 'all';

  constructor(private start: number) {
    super('screen--hub');
    this.transition = 'zoom';
    this.opaque = false;
  }

  protected build(): void {
    const app = this.app;
    const s = app.session!;
    const pos = app.sandbox?.position ?? { x: s.data.position.x, z: s.data.position.z };
    this.cx = pos.x;
    this.cz = pos.z;
    this.hints = hintBar([]);
    let ready = false;
    this.tabs = tabs(TABS, (i) => ready && this.render(i), this.start);
    this.root.append(
      h('div.scrim-full'),
      h(
        'div.hub',
        null,
        h(
          'header.hub__header',
          null,
          this.tabs.el,
          h('div.hub__status', null, h('span.money', { text: formatMoney(s.data.money) }), h('span.hub__clock', null, icon('sun'), formatTime(s.data.clock, !app.settings.gameplay.clock24h))),
        ),
        this.body,
        h('footer.hub__footer', null, this.hints),
      ),
    );
    ready = true;
    this.render(this.start);
  }

  private render(i: number): void {
    this.canvas = null;
    this.ctx = null;
    this.body.replaceChildren();
    this.body.dataset.tab = String(i);
    if (i === 0) this.renderMap();
    else if (i === 1) this.renderInventory();
    else this.renderJournal();
    this.focus.focusFirst();
  }

  private setHints(items: HintItem[]): void {
    setHints(this.hints, [...items, ['uiTabPrev', 'Tabs'], ['uiBack', 'Close', () => this.onBack()]]);
  }

  // ------------------------------------------------------------------ map

  private renderMap(): void {
    const canvas = h('canvas.map__canvas') as HTMLCanvasElement;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.places = buildPlaces(this.app.city, this.app.world.extraPlaces?.() ?? []);
    this.search.addEventListener('input', () => {
      this.placeText = this.search.value;
      this.lastResultKey = '';
    });
    this.search.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        const first = this.findResults()[0];
        if (first) this.pick(first);
        this.search.blur();
      }
    });
    this.chips = PLACE_CATS.map((c) => {
      const b = h('button.map__chip', { attrs: { type: 'button' }, style: { '--c': c.color } as Record<string, string> }, h('i'), h('span', { text: c.label })) as HTMLButtonElement;
      focusable(b);
      b.addEventListener('click', () => {
        this.app.audio.play('select');
        this.placeCat = this.placeCat === c.id ? null : c.id;
        this.lastResultKey = '';
        this.chips.forEach((o, i) => o.classList.toggle('is-on', PLACE_CATS[i].id === this.placeCat));
        if (this.placeCat) {
          const first = this.findResults()[0];
          if (first) this.pick(first, false);
        } else this.picked = null;
      });
      return b;
    });
    const legend = h(
      'div.map__legend.panel',
      null,
      h('div.panel__title', { text: 'Find a place' }),
      this.search,
      h('div.map__chips', null, ...this.chips),
      this.makeBusToggle(),
      this.busPanel,
      this.results,
      h('div.panel__title.map__legend-title', { text: 'GPS' }),
      this.routeInfo,
      h('div.panel__title.map__legend-title', { text: 'Districts' }),
      ...(Object.keys(DISTRICTS) as DistrictId[]).map((id) => {
        const d = DISTRICTS[id];
        const b = h('button.map__district', { attrs: { type: 'button' }, style: { '--c': d.color } as Record<string, string> }, h('i'), h('span', { text: d.name }));
        focusable(b);
        b.addEventListener('click', () => {
          this.app.audio.play('select');
          this.cx = d.label.x;
          this.cz = d.label.z;
          this.targetScale = Math.max(this.targetScale, 1.6);
        });
        return b;
      }),
      h('div.panel__title.map__legend-title', { text: 'Legend' }),
      h('div.map__key', null, this.legendIcon('player'), 'You'),
      h('div.map__key', null, this.legendIcon('mission'), 'Objective'),
      h('div.map__key', null, this.legendIcon('waypoint'), 'Waypoint'),
      h('div.map__key', null, this.legendIcon('npc'), 'Contact'),
    );
    const view = h('div.map__view', null, canvas, h('div.map__crosshair'), this.hover, h('div.map__compass', { text: 'N' }));
    canvas.addEventListener('pointerdown', (e) => {
      this.drag = { x: e.clientX, y: e.clientY, moved: false };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      const r = canvas.getBoundingClientRect();
      this.mapPointer = { x: (e.clientX - r.left) / this.px, y: (e.clientY - r.top) / this.px };
      if (!this.drag) return;
      const dx = e.clientX - this.drag.x;
      const dy = e.clientY - this.drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) this.drag.moved = true;
      this.cx -= dx / this.px / this.scale;
      this.cz -= dy / this.px / this.scale;
      this.drag.x = e.clientX;
      this.drag.y = e.clientY;
    });
    canvas.addEventListener('pointerleave', () => (this.mapPointer = null));
    canvas.addEventListener('pointerup', (e) => {
      const d = this.drag;
      this.drag = null;
      if (d && !d.moved) {
        const r = canvas.getBoundingClientRect();
        const [wx, wz] = MapRenderer.unproject((e.clientX - r.left) / this.px, (e.clientY - r.top) / this.px, canvas.width, canvas.height, this.cx, this.cz, this.scale);
        this.toggleWaypoint(wx, wz);
      }
    });
    pinchZoom(canvas, (dir) => {
      this.zoom(dir);
      if (this.drag) this.drag.moved = true;
    });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoom(e.deltaY < 0 ? 1 : -1);
    });
    // Narrow screens: the side panel (search, GPS, bus lines) opens as a sheet over the map.
    const find = h('button.map__find', { attrs: { type: 'button', 'aria-label': 'Find places, GPS and bus lines' }, text: 'Find' });
    find.addEventListener('click', () => {
      const on = legend.classList.toggle('is-open');
      find.textContent = on ? 'Close' : 'Find';
    });
    this.body.append(view, legend, find);
    this.setHints([
      ['moveUp', 'Pan'],
      ['uiConfirm', 'Waypoint', () => this.toggleWaypoint(this.cx, this.cz)],
      ['zoomIn', 'Zoom', () => this.zoom(1)],
      ['raw:C', 'Center', () => this.centerOnPlayer()],
    ]);
    requestAnimationFrame(() => this.resizeCanvas());
  }

  private legendIcon(kind: 'player' | 'mission' | 'waypoint' | 'npc'): HTMLCanvasElement {
    const c = h('canvas.map__key-icon', { attrs: { width: 16, height: 16 } }) as HTMLCanvasElement;
    drawBlip(c.getContext('2d')!, kind, 8, kind === 'waypoint' ? 12 : 8, 0);
    return c;
  }

  private findResults(): ReturnType<typeof findPlaces> {
    const sb = this.app.sandbox;
    return findPlaces(this.places, { cat: this.placeCat, text: this.placeText }, sb?.position.x ?? this.cx, sb?.position.z ?? this.cz);
  }

  /** Centre the map on a place and mark it. */
  private pick(p: Place, sound = true): void {
    this.picked = p;
    this.cx = p.x;
    this.cz = p.z;
    this.targetScale = Math.max(this.targetScale, 2.2);
    if (sound) this.app.audio.play('select');
  }

  private refreshResults(): void {
    const list = this.findResults();
    const dist = (m: number) => (this.app.settings.gameplay.units === 'imperial' ? `${(m / 1609).toFixed(1)} mi` : m > 950 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);
    const shown = list.slice(0, this.placeCat || this.placeText ? 7 : 0);
    const key = `${this.placeCat}|${this.placeText}|${shown.map((r) => r.id + Math.round(r.dist / 20)).join()}|${this.picked?.id}`;
    if (key === this.lastResultKey) return;
    this.lastResultKey = key;
    if (!this.placeCat && !this.placeText) {
      this.results.replaceChildren(h('div.map__route-row', { text: 'Pick a type of place, or type a name.' }));
      return;
    }
    if (!shown.length) {
      this.results.replaceChildren(h('div.map__route-row', { text: 'Nothing found.' }));
      return;
    }
    this.results.replaceChildren(
      ...shown.map((r) => {
        const b = h(
          'button.map__place',
          { attrs: { type: 'button' }, class: { 'is-on': this.picked?.id === r.id }, style: { '--c': PLACE_CAT[r.cat].color } as Record<string, string> },
          h('i'),
          h('span.map__place-name', { text: r.name }),
          h('span.map__place-dist', { text: dist(r.dist) }),
        );
        focusable(b);
        b.addEventListener('click', () => this.pick(r));
        b.addEventListener('dblclick', () => this.toggleWaypoint(r.x, r.z));
        return b;
      }),
      h('div.map__route-row.map__tip', { text: 'Double-click or press Confirm on the pin to set a waypoint.' }),
    );
  }

  private makeBusToggle(): HTMLElement {
    const b = h('button.map__chip.map__chip--bus', { attrs: { type: 'button' }, style: { '--c': '#4fc3ff' } as Record<string, string> }, h('i'), h('span', { text: 'Bus lines' })) as HTMLButtonElement;
    focusable(b);
    b.addEventListener('click', () => {
      this.app.audio.play('select');
      this.showBus = !this.showBus;
      b.classList.toggle('is-on', this.showBus);
      this.fillBusPanel();
    });
    return b;
  }

  private fillBusPanel(): void {
    if (!this.showBus) {
      this.busPanel.replaceChildren();
      return;
    }
    const tn = this.app.world.transit;
    const mod = this.app.session ? this.app.session.data.clock % 1440 : 0;
    this.busPanel.replaceChildren(
      ...tn.lines.map((l) => {
        const w = activeWindow(l, mod);
        const hrs = l.service.map((x) => `${clockLabel(x.from)}–${clockLabel(x.to)}`).join(', ');
        return h(
          'div.map__route-row.map__leg',
          null,
          h('span.map__linechip', { text: l.code, style: { background: `#${l.color.toString(16).padStart(6, '0')}` } }),
          h('span', { text: `${l.name} · ${w ? `every ${w.headway} min` : 'not running'} · ${hrs}` }),
        );
      }),
    );
  }

  /** The bus journey between where the player stands and where they are going. */
  private planBus(from: { x: number; z: number }, to: { x: number; z: number }): BusPlan | null {
    const tn = this.app.world.transit;
    const near = (p: { x: number; z: number }) => {
      let best: BusStop | null = null;
      let bd = Infinity;
      for (const st of tn.stops) {
        const d = Math.hypot(st.x - p.x, st.z - p.z);
        if (d < bd) {
          bd = d;
          best = st;
        }
      }
      return best ? { st: best, d: bd * 1.2 } : null;
    };
    const a = near(from);
    const b = near(to);
    if (!a || !b) return null;
    const legs = planBus(tn.lines, a.st.id, b.st.id);
    if (!legs || !legs.length) return null;
    return { legs, a: a.st, b: b.st, walkA: a.d, walkB: b.d };
  }

  private zoom(d: number): void {
    this.targetScale = clamp(this.targetScale * (d > 0 ? 1.35 : 1 / 1.35), 0.14, 4.5);
    HubScreen.lastScale = this.targetScale;
    this.app.audio.play('slider');
  }

  private centerOnPlayer(): void {
    const p = this.app.sandbox?.position;
    if (!p) return;
    this.cx = p.x;
    this.cz = p.z;
    this.app.audio.play('tab');
  }

  private toggleWaypoint(x: number, z: number): void {
    const s = this.app.session!;
    const wp = s.data.waypoint;
    const pxDist = wp ? Math.hypot(wp.x - x, wp.z - z) * this.scale : Infinity;
    if (wp && pxDist < 8) {
      s.setWaypoint(null);
      this.app.audio.play('back');
      return;
    }
    const half = WORLD_SIZE / 2;
    s.setWaypoint({ x: clamp(x, -half, half), z: clamp(z, -half, half) });
    this.app.audio.play('select');
    this.app.bus.emit('map:waypoint', null);
  }

  /** Walking and driving estimates to the waypoint, worked out once per waypoint. */
  private updateRouteInfo(): void {
    const s = this.app.session!;
    const sb = this.app.sandbox;
    const wp = s.data.waypoint;
    const key = wp && sb ? `${Math.round(wp.x)},${Math.round(wp.z)}` : '';
    if (key === this.routeKey) return;
    this.routeKey = key;
    if (!wp || !sb) {
      this.routeInfo.replaceChildren(h('div.map__route-row', { text: 'Drop a waypoint for directions.' }));
      return;
    }
    const e = estimate(this.app.world.roads, sb.position, wp);
    const imperial = this.app.settings.gameplay.units === 'imperial';
    const dist = (m: number) => (imperial ? `${(m / 1609).toFixed(1)} mi` : m > 950 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);
    const dur = (min: number) => (min >= 60 ? `${Math.floor(min / 60)} h ${Math.round(min % 60)} min` : `${Math.max(1, Math.round(min))} min`);
    const row = (label: string, r: { m: number; min: number; lights: number } | null) =>
      h('div.map__route-row', null, h('span.map__route-mode', { text: label }), r ? `${dist(r.m)} · ${dur(r.min)}${r.lights ? ` · ${r.lights} lights` : ''}` : 'No route');
    this.plan = this.planBus(sb.position, wp);
    const bus = this.plan;
    const rows = [row('On foot', e.walk), row('By car', e.drive)];
    if (bus) {
      rows.push(h('div.map__route-row', null, h('span.map__route-mode', { text: 'By bus' }), `${dist(bus.walkA + bus.walkB)} walking`));
      for (const l of bus.legs) {
        const line = this.app.world.transit.line(l.line);
        const chip = h('span.map__linechip', { text: line.code, style: { background: `#${line.color.toString(16).padStart(6, '0')}` } });
        rows.push(h('div.map__route-row.map__leg', null, chip, `${this.app.world.transit.stop(l.from).name} → ${this.app.world.transit.stop(l.to).name} (${l.stops} stops)`));
      }
    } else rows.push(h('div.map__route-row', null, h('span.map__route-mode', { text: 'By bus' }), 'No line goes there'));
    this.routeInfo.replaceChildren(...rows);
  }

  private resizeCanvas(): void {
    const c = this.canvas;
    if (!c) return;
    const u = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--u')) || 3;
    this.px = Math.max(1, Math.round(u / 1.5));
    const r = c.parentElement!.getBoundingClientRect();
    const w = Math.max(32, Math.floor(r.width / this.px));
    const hh = Math.max(32, Math.floor(r.height / this.px));
    if (c.width !== w || c.height !== hh) {
      c.width = w;
      c.height = hh;
    }
    c.style.width = `${w * this.px}px`;
    c.style.height = `${hh * this.px}px`;
  }

  private drawMap(dt: number): void {
    const c = this.canvas;
    const ctx = this.ctx;
    if (!c || !ctx) return;
    this.resizeCanvas();
    const app = this.app;
    const s = app.session!;
    // Continuous pan with movement keys / stick.
    const mv = app.input.moveVector();
    const speed = 260 / this.scale;
    this.cx += mv.x * speed * dt;
    this.cz -= mv.y * speed * dt;
    const half = WORLD_SIZE / 2;
    this.cx = clamp(this.cx, -half, half);
    this.cz = clamp(this.cz, -half, half);
    this.scale += (this.targetScale - this.scale) * Math.min(1, dt * 10);
    const w = c.width;
    const hh = c.height;
    app.map.drawView(ctx, w, hh, this.cx, this.cz, this.scale);
    const P = (x: number, z: number) => MapRenderer.project(x, z, w, hh, this.cx, this.cz, this.scale);
    // District labels.
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const fs = this.scale > 1.2 ? 8 : 8;
    ctx.font = `${fs}px Silkscreen, monospace`;
    for (const d of Object.values(DISTRICTS)) {
      const [x, y] = P(d.label.x, d.label.z);
      ctx.fillStyle = 'rgba(7,6,13,0.8)';
      const tw = ctx.measureText(d.name.toUpperCase()).width;
      ctx.fillRect(Math.round(x - tw / 2 - 3), Math.round(y - 6), Math.round(tw + 6), 11);
      ctx.fillStyle = d.color;
      ctx.fillText(d.name.toUpperCase(), Math.round(x), Math.round(y));
    }
    ctx.restore();
    this.drawPlaces(ctx, w, hh, P);
    // Blips.
    const o = s.objective;
    const pulse = Math.floor(this.time * 3) % 2 === 0;
    if (o?.target) {
      const [x, y] = P(o.target.x, o.target.z);
      drawBlip(ctx, 'mission', x, y, 0, pulse ? 1 : 1);
    }
    const wp = s.data.waypoint;
    const sb = app.sandbox;
    if (sb && wp) {
      const line = sb.gps.ahead();
      if (line.length) {
        ctx.save();
        ctx.strokeStyle = '#ff3e6c';
        ctx.lineWidth = 2;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        const [x0, y0] = P(sb.position.x, sb.position.z);
        ctx.moveTo(x0, y0);
        for (const p of line) {
          const [x, y] = P(p.x, p.z);
          ctx.lineTo(Math.round(x) + 0.5, Math.round(y) + 0.5);
        }
        ctx.stroke();
        ctx.restore();
      }
    }
    if (wp) {
      const [x, y] = P(wp.x, wp.z);
      drawBlip(ctx, 'waypoint', x, y);
    }
    this.updateRouteInfo();
    if (sb) {
      const [x, y] = P(sb.position.x, sb.position.z);
      if (pulse) {
        ctx.strokeStyle = 'rgba(255,255,255,0.5)';
        ctx.strokeRect(Math.round(x) - 7.5, Math.round(y) - 7.5, 15, 15);
      }
      drawBlip(ctx, 'player', x, y, Math.PI - sb.facing);
    }
    // Hover readout.
    const mp = this.mapPointer ?? { x: w / 2, y: hh / 2 };
    const [wx, wz] = MapRenderer.unproject(mp.x, mp.y, w, hh, this.cx, this.cz, this.scale);
    const land = app.cityQuery.isLand(wx, wz);
    const dist = app.cityQuery.district(wx, wz);
    const from = sb ? Math.hypot(wx - sb.position.x, wz - sb.position.z) : 0;
    const text = land ? `${dist.name} · ${Math.round(from)} m` : `Solmera Bay (water) · ${Math.round(from)} m`;
    if (this.hover.textContent !== text) this.hover.textContent = text;
    this.hover.style.color = land ? dist.color : 'var(--info)';
  }

  private drawBus(ctx: CanvasRenderingContext2D, w: number, hh: number, P: (x: number, z: number) => [number, number], label: (t: string, x: number, y: number, c: string) => void): void {
    const tn = this.app.world.transit;
    const sb = this.app.sandbox;
    const show = this.showBus || this.placeCat === 'busStop';
    const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
    if (show) {
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineWidth = this.scale > 1.2 ? 4 : 3;
      ctx.globalAlpha = 0.85;
      for (const l of tn.lines) {
        ctx.strokeStyle = hex(l.color);
        ctx.beginPath();
        l.path.forEach(([x, z], i) => {
          const [px, py] = P(x, z);
          if (i) ctx.lineTo(px, py);
          else ctx.moveTo(px, py);
        });
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      for (const st of tn.stops) {
        const [x, y] = P(st.x, st.z);
        if (x < -10 || y < -10 || x > w + 10 || y > hh + 10) continue;
        ctx.fillStyle = '#07060d';
        ctx.fillRect(Math.round(x) - 3, Math.round(y) - 3, 7, 7);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(Math.round(x) - 2, Math.round(y) - 2, 5, 5);
        if (this.scale > 1.8) label(`${st.lines.map((i) => tn.line(i).code).join(' ')} ${st.name.split(' · ')[0]}`.toUpperCase(), x, y - 9, '#bfe9ff');
      }
      for (const b of sb?.bus.positions() ?? []) {
        const [x, y] = P(b.x, b.z);
        ctx.fillStyle = '#07060d';
        ctx.fillRect(Math.round(x) - 4, Math.round(y) - 4, 9, 9);
        ctx.fillStyle = hex(b.line.color);
        ctx.fillRect(Math.round(x) - 3, Math.round(y) - 3, 7, 7);
      }
      ctx.restore();
    }
    // The GPS bus route: thick coloured legs and dashed walks.
    const plan = this.plan;
    if (plan && this.app.session?.data.waypoint && sb) {
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineWidth = 5;
      for (const leg of plan.legs) {
        const l = tn.line(leg.line);
        const i0 = l.stops.indexOf(leg.from);
        const i1 = l.stops.indexOf(leg.to);
        const a = l.stopIdx[i0];
        let b = l.stopIdx[i1];
        if (b <= a) b += l.path.length;
        ctx.strokeStyle = hex(l.color);
        ctx.beginPath();
        for (let k = a; k <= b; k++) {
          const [x, z] = l.path[k % l.path.length];
          const [px, py] = P(x, z);
          if (k === a) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffffff';
      const wp = this.app.session.data.waypoint!;
      const walk = (x0: number, z0: number, x1: number, z1: number) => {
        const [ax, ay] = P(x0, z0);
        const [bx, by] = P(x1, z1);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
      };
      walk(sb.position.x, sb.position.z, plan.a.x, plan.a.z);
      walk(plan.b.x, plan.b.z, wp.x, wp.z);
      ctx.restore();
    }
  }

  /** Pins for the chosen category, and building names when you are zoomed right in. */
  private drawPlaces(ctx: CanvasRenderingContext2D, w: number, hh: number, P: (x: number, z: number) => [number, number]): void {
    this.refreshResults();
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '8px Silkscreen, monospace';
    const taken: { x0: number; y0: number; x1: number; y1: number }[] = [];
    const label = (text: string, x: number, y: number, color: string, bg = 'rgba(7,6,13,0.8)'): void => {
      const tw = ctx.measureText(text).width;
      const r = { x0: x - tw / 2 - 3, y0: y - 6, x1: x + tw / 2 + 3, y1: y + 6 };
      if (taken.some((t) => r.x0 < t.x1 && r.x1 > t.x0 && r.y0 < t.y1 && r.y1 > t.y0)) return;
      taken.push(r);
      ctx.fillStyle = bg;
      ctx.fillRect(Math.round(r.x0), Math.round(r.y0), Math.round(tw + 6), 11);
      ctx.fillStyle = color;
      ctx.fillText(text, Math.round(x), Math.round(y));
    };
    this.drawBus(ctx, w, hh, P, label);
    // The picked place first so its name always wins.
    const pick = this.picked;
    if (pick) {
      const [x, y] = P(pick.x, pick.z);
      const t = (this.time * 2) % 1;
      ctx.strokeStyle = PLACE_CAT[pick.cat].color;
      ctx.lineWidth = 2;
      ctx.strokeRect(Math.round(x - 6 - t * 8) + 0.5, Math.round(y - 6 - t * 8) + 0.5, 12 + t * 16, 12 + t * 16);
      label(pick.name.toUpperCase(), x, y - 14, '#ffffff', 'rgba(7,6,13,0.92)');
    }
    // Pins for the whole category.
    if (this.placeCat) {
      const col = PLACE_CAT[this.placeCat].color;
      for (const p of this.places) {
        if (p.cat !== this.placeCat) continue;
        const [x, y] = P(p.x, p.z);
        if (x < -10 || y < -10 || x > w + 10 || y > hh + 10) continue;
        ctx.fillStyle = '#07060d';
        ctx.fillRect(Math.round(x) - 4, Math.round(y) - 4, 9, 9);
        ctx.fillStyle = col;
        ctx.fillRect(Math.round(x) - 3, Math.round(y) - 3, 7, 7);
        if (this.scale > 1.3 && p !== pick) label(p.name.toUpperCase(), x, y - 10, col);
      }
    }
    // Names on the buildings themselves.
    if (this.scale >= 2.1) {
      const r = (Math.max(w, hh) / 2 / this.scale) * 1.15;
      let n = 0;
      for (const st of this.app.city.structures) {
        if (Math.abs(st.x - this.cx) > r || Math.abs(st.z - this.cz) > r) continue;
        if (pick && Math.hypot(st.x - pick.x, st.z - pick.z) < 3) continue;
        const l = buildingLabel(st);
        if (!l || (l.minor && this.scale < 3.4)) continue;
        const [x, y] = P(st.x, st.z);
        label(l.text.toUpperCase(), x, y, l.minor ? '#b8b4c8' : '#ffe6a8');
        if (++n > 140) break;
      }
    }
    ctx.restore();
  }

  // ------------------------------------------------------------ inventory

  private renderInventory(): void {
    const s = this.app.session!;
    const chips = h(
      'div.inv__cats',
      null,
      ...CATS.map((c) => {
        const b = h('button.chip', { attrs: { type: 'button' }, class: { 'is-on': c.id === this.cat }, text: c.label });
        b.addEventListener('click', () => {
          this.cat = c.id;
          this.app.audio.play('tab');
          this.render(1);
        });
        return b;
      }),
    );
    const stacks = s.data.inventory.filter((st) => ITEMS[st.id] && (this.cat === 'all' || ITEMS[st.id].category === this.cat));
    const detail = h('div.inv__detail.panel');
    const grid = h('div.inv__grid.stagger');
    for (let i = 0; i < INV_SLOTS; i++) {
      const st = stacks[i];
      const def = st ? ITEMS[st.id] : null;
      const cell = h(
        'button.inv__slot',
        { attrs: { type: 'button', 'data-autofocus': i === 0 }, class: { 'is-empty': !def, [`rarity--${def?.rarity}`]: !!def } },
        def ? icon(def.icon, 'inv__icon') : null,
        st && st.qty > 1 ? h('span.inv__qty', { text: `×${st.qty}` }) : null,
      );
      focusable(cell, { onFocus: () => this.showItem(detail, st?.id ?? null) });
      if (def) cell.addEventListener('click', () => this.useItem(st.id));
      grid.append(cell);
    }
    const capacity = h('div.inv__capacity', null, h('span.eyebrow', { text: 'Pockets' }), h('span', { text: `${s.data.inventory.length} / ${INV_SLOTS}` }));
    this.body.append(h('div.inv__left', null, chips, grid, capacity), detail);
    this.showItem(detail, stacks[0]?.id ?? null);
    this.setHints([
      ['uiConfirm', 'Use'],
      ['uiAlt', 'Filter', () => this.cycleCat()],
    ]);
  }

  private cycleCat(): void {
    const i = CATS.findIndex((c) => c.id === this.cat);
    this.cat = CATS[(i + 1) % CATS.length].id;
    this.app.audio.play('tab');
    this.render(1);
  }

  private showItem(el: HTMLElement, id: string | null): void {
    const def = id ? ITEMS[id] : null;
    if (!def) {
      el.replaceChildren(h('div.inv__empty', null, icon('bag', 'inv__big'), h('p', { text: 'Empty slot.' }), h('p.muted', { text: 'Shops, stashes and rewards fill your pockets in later phases.' })));
      return;
    }
    const qty = this.app.session!.data.inventory.find((s) => s.id === id)?.qty ?? 0;
    const usable = def.category === 'consumable';
    fill(
      el,
      h('div.inv__art', { class: `rarity--${def.rarity}` }, icon(def.icon, 'inv__big')),
      h('div.inv__name', { text: def.name }),
      h('div.inv__tags', null, h('span.tag', { text: def.rarity }), h('span.tag', { text: CATS.find((c) => c.id === def.category)!.label }), qty > 1 ? h('span.tag', { text: `×${qty}` }) : null),
      h('p.inv__desc', { text: def.description }),
      def.stat ? h('div.inv__stat', { text: def.stat }) : null,
      usable ? button({ label: 'Use', icon: 'check', variant: 'small', onClick: () => this.useItem(def.id) }) : h('div.inv__note', { text: def.category === 'key' ? 'Key item — cannot be dropped.' : 'Cannot be used right now.' }),
    );
  }

  private useItem(id: string): void {
    const app = this.app;
    const s = app.session!;
    const def = ITEMS[id];
    if (!def || def.category !== 'consumable') {
      app.audio.play('error');
      return;
    }
    if (id === 'bandage') {
      if (s.data.health >= 100) {
        app.notify.toast({ kind: 'info', title: 'Already at full health' });
        return;
      }
      s.setHealth(s.data.health + 25);
    } else if (id === 'soda') s.data.stamina = Math.min(125, s.data.stamina + 40);
    s.removeItem(id);
    app.audio.play('pickup');
    app.notify.toast({ kind: 'item', title: `Used ${def.name}`, body: def.stat, silent: true });
    const focusedIndex = [...this.body.querySelectorAll('.inv__slot')].indexOf(this.focus.current as Element);
    this.render(1);
    const again = this.body.querySelectorAll<HTMLElement>('.inv__slot')[Math.max(0, focusedIndex)];
    if (again) this.focus.focus(again);
  }

  // -------------------------------------------------------------- journal

  private renderJournal(): void {
    const app = this.app;
    const s = app.session!;
    const list = h('div.journal__list.scroll');
    const detail = h('div.journal__detail.panel.scroll');
    const entry = (label: string, sub: string, state: string, show: () => void, iconName: string) => {
      const b = h('button.journal__entry', { attrs: { type: 'button' }, data: { state } }, icon(iconName), h('span.journal__entry-text', null, h('span', { text: label }), h('small', { text: sub })));
      focusable(b, { onFocus: () => show() });
      return b;
    };
    const section = (t: string) => h('div.journal__section', { text: t });
    const done = s.data.missions.completed;
    const active = s.data.missions.active;

    const steps = (m: MissionDef) => m.steps.map((st, i) => ({ i, text: st.text })).filter((x): x is { i: number; text: string } => !!x.text);
    const unlocked = (m: MissionDef) => (m.after ?? []).every((x) => done.includes(x));
    const showMission = (id: string) => {
      const m = MISSIONS.find((x) => x.id === id)!;
      const isDone = done.includes(id);
      const isActive = active === id;
      const open = unlocked(m);
      const at = s.data.missions.objective;
      const o = isActive ? s.objective : null;
      const need = (m.after ?? []).filter((x) => !done.includes(x)).map((x) => MISSIONS.find((y) => y.id === x)?.title ?? x);
      const when = m.hours ? ` Only between ${String(m.hours[0]).padStart(2, '0')}:00 and ${String(m.hours[1]).padStart(2, '0')}:00.` : '';
      fill(
        detail,
        h('div.eyebrow', { text: `${m.type === 'main' ? chapterName(m.chapter) : 'Side job'} · ${m.type === 'main' ? 'Story' : speakerName(m.giver)}` }),
        h('h3.journal__title', { text: open || isDone ? m.title : '???' }),
        h('div.journal__giver', null, icon('person'), `Contact: ${open || isDone ? speakerName(m.giver) : 'Unknown'}`),
        h('p.journal__desc', { text: open || isDone ? m.description : 'Keep playing the story to find out.' }),
        !open && !isDone
          ? h('div.journal__locked', null, icon('lock'), `Unlocks after: ${need.join(', ')}`)
          : h(
              'ol.journal__objectives',
              null,
              ...steps(m)
                .filter((x) => isDone || (isActive && x.i <= at))
                .map((x) => {
                  const st = isDone || (isActive && x.i < at) ? 'done' : 'current';
                  return h('li', { data: { state: st } }, icon(st === 'done' ? 'check' : 'target'), h('span', { text: st === 'current' && o ? o.text : x.text }));
                }),
              !isDone && !isActive ? h('li', { data: { state: 'todo' } }, icon('pin'), h('span', { text: (m.start === 'phone' ? 'Wait for a call.' : `Go to the yellow marker to start.`) + when })) : null,
            ),
        m.reward ? h('div.journal__reward', null, h('span.eyebrow', { text: 'Reward' }), h('span.money', { text: `${formatMoney(m.reward)} · ${m.respect} respect` })) : null,
        o?.target
          ? button({
              label: 'Track on map',
              icon: 'map',
              variant: 'small',
              onClick: () => {
                const t = o.target!;
                this.cx = t.x;
                this.cz = t.z;
                this.tabs.select(0);
              },
            })
          : null,
      );
    };

    const state = (m: MissionDef) => (done.includes(m.id) ? 'done' : active === m.id ? 'active' : unlocked(m) ? 'todo' : 'locked');
    const ico = (m: MissionDef) => ({ done: 'check', active: 'mission', todo: m.type === 'main' ? 'mission' : 'target', locked: 'lock' })[state(m)];
    for (const ch of CHAPTERS) {
      const ms = MISSIONS.filter((x) => x.type === 'main' && x.chapter === ch.n);
      if (!ms.some((m) => state(m) !== 'locked') && ch.n > 0) {
        list.append(section(`${chapterName(ch.n)}`));
        list.append(h('div.journal__none', { text: 'Locked' }));
        continue;
      }
      list.append(section(`${chapterName(ch.n)}: ${ch.title}`));
      for (const m of ms) list.append(entry(state(m) === 'locked' ? '???' : m.title, state(m) === 'done' ? 'Done' : state(m) === 'active' ? 'In progress' : state(m) === 'locked' ? 'Locked' : 'Available', state(m), () => showMission(m.id), ico(m)));
    }
    list.append(section('Side Jobs'));
    const sides = MISSIONS.filter((x) => x.type === 'side' && (unlocked(x) || done.includes(x.id)));
    if (!sides.length) list.append(h('div.journal__none', { text: 'People will offer you work as the story goes on.' }));
    for (const m of sides) list.append(entry(m.title, `${speakerName(m.giver)}${done.includes(m.id) ? ' · done' : ''}`, state(m), () => showMission(m.id), ico(m)));

    list.append(section('Help'));
    const learned = TUTORIALS.filter((t) => s.data.tutorialsDone.includes(t.id));
    if (!learned.length) list.append(h('div.journal__none', { text: 'Tips you learn appear here.' }));
    for (const t of learned) {
      const show = () => detail.replaceChildren(h('div.eyebrow', { text: 'Help library' }), h('h3.journal__title', { text: t.title }), h('p.journal__desc', null, renderTutorialText(t.body)));
      list.append(entry(t.title, 'Tutorial', 'done', show, 'info'));
    }

    list.append(section('Codex · Districts'));
    for (const d of Object.values(DISTRICTS)) {
      const show = () =>
        detail.replaceChildren(
          h('div.eyebrow', { text: 'Codex' }),
          h('h3.journal__title', { style: { color: d.color }, text: d.name }),
          h('p.journal__tagline', { text: `“${d.tagline}”` }),
          h('p.journal__desc', { text: CODEX[d.id] }),
        );
      list.append(entry(d.name, d.tagline, 'todo', show, 'pin'));
    }
    this.body.append(list, detail);
    const first = list.querySelector<HTMLElement>('[data-state="active"]') ?? list.querySelector<HTMLElement>('.journal__entry');
    if (first) first.dataset.autofocus = '';
    this.setHints([['uiUp', 'Browse']]);
  }

  // ---------------------------------------------------------------- loop

  override update(dt: number): void {
    this.time += dt;
    if (this.tabs?.index === 0 && this.manager.top === this) this.drawMap(dt);
  }

  override handle(p: InputPress): boolean {
    if (p.repeat && (p.ui === 'uiTabPrev' || p.ui === 'uiTabNext')) return true;
    if (p.ui === 'uiTabPrev') {
      this.tabs.next(-1);
      return true;
    }
    if (p.ui === 'uiTabNext') {
      this.tabs.next(1);
      return true;
    }
    const g = p.game;
    if (!p.repeat && (g.includes('map') || g.includes('inventory') || g.includes('journal'))) {
      const want = g.includes('map') ? 0 : g.includes('inventory') ? 1 : 2;
      if (want === this.tabs.index) this.onBack();
      else this.tabs.select(want);
      return true;
    }
    if (!p.repeat && g.includes('pause') && p.ui !== 'uiBack') {
      this.onBack();
      return true;
    }
    if (this.tabs.index === 0) {
      if (p.ui === 'uiConfirm' && !p.repeat) {
        this.toggleWaypoint(this.cx, this.cz);
        return true;
      }
      if (g.includes('zoomIn') || p.code === 'Equal' || p.code === 'NumpadAdd') {
        this.zoom(1);
        return true;
      }
      if (g.includes('zoomOut') || p.code === 'Minus' || p.code === 'NumpadSubtract') {
        this.zoom(-1);
        return true;
      }
      if (p.code === 'KeyC') {
        this.centerOnPlayer();
        return true;
      }
      if (p.ui === 'uiBack') return super.handle(p);
      // Movement keys pan the map (handled in update); swallow UI nav.
      if (p.ui === 'uiUp' || p.ui === 'uiDown' || p.ui === 'uiLeft' || p.ui === 'uiRight') return true;
    }
    if (this.tabs.index === 1 && p.ui === 'uiAlt' && !p.repeat) {
      this.cycleCat();
      return true;
    }
    return super.handle(p);
  }
}

const CODEX: Record<DistrictId, string> = {
  oldtown: 'Brick storefronts, a white church and a town hall older than the highway. Old Town is where Solmera Bay began — and where every deal still gets a handshake on the square.',
  beach: 'Motels, bars, the pier and the Ferris wheel. The Sunset Strip is where the bay spends its money after dark, and the Ortegas make sure the house always wins.',
  harbor: 'Fish market, cold storage and four rotten finger docks. Half the boats here have never caught a fish. The other half are for sale, cheap, no questions.',
  point: 'Cliffs, wind and the Cape Marrow lighthouse. Somebody built a glass mansion out here last year. Nobody saw the trucks that poured its foundations.',
  palmcrest: 'Cul-de-sacs, pools and sprinklers at six a.m. Palmcrest votes, donates and complains. It never sees what pays for its lawns.',
  route9: 'Gas, grease and getaway cars. Truck stops, a mall and the only road out of town. If something leaves Solmera Bay in a hurry, it leaves on Route 9.',
  flats: 'Trailers, shrimp shacks and pawn shops on the cove. The Flats remember every promise the mayor ever broke — and who was paid to forget the rest.',
  valley: 'Corn, cattle and three old farm families. The barns are older than the town, and some of them hold a lot more than hay.',
  airfield: 'Two hangars, a tower and a runway long enough for anything with propellers. Small planes, big favours, no customs officer after five.',
  northgate: 'Chain-link, survey stakes and a billboard promising a business park. The Hallorans bought every acre for an airport, then the airport went to Westreach. The fences stayed.',
  keys: 'Islands linked by a single causeway. Yacht clubs, private villas and one very exclusive marina. Getting in is easy. Getting invited is not.',
  westreach: 'Reclaimed land past Verde Valley, joined to the city by one causeway. Solmera International: check-in, security, six gates and flights out over the water.',
  aurelia: 'The big island east of the bay. A harbour town, a regional airport and people who say "the mainland" when they mean Solmera. Fly in from Solmera International.',
  cinder: 'Black sand, scrub and Gravel Point, the rally park nobody else wanted. A grass strip on the west shore is the only way in.',
  mosswood: 'Old-growth forest, a ranger station and a grass field. Hikers come for the trees. Others come for what crashed in them.',
  fortbell: 'A star fort built to guard a bay that never got invaded. Cannons, tunnels and a helipad someone added later. Helicopter or seaplane only.',
  coquina: 'A beach bar, a seaplane dock and the best reef in the bay. Nobody asks where the bar gets its rum.',
  gilded: 'One villa, one helipad, one owner. The guards are polite until they are not.',
  pelican: 'A lighthouse on a rock, kept lit by nobody anyone has met.',
};

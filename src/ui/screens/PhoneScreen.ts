import { h } from '../core/dom';
import { Screen } from '../core/Screen';
import { focusable } from '../core/Focus';
import { hintBar } from '../components';
import { icon } from '../components/icons';
import { HubScreen } from './HubScreen';
import { drawPortrait } from '@/render/CharacterModel';
import { SPEAKERS } from '@/data/dialogues';
import { defaultAppearance } from '@/data/appearance';
import { WEATHER_LABELS, type WeatherType } from '@/render/Environment';
import { formatMoney, formatTime } from '@/core/math';
import { Storage } from '@/core/Storage';
import type { InputPress } from '@/core/Input';
import { BUSINESSES, dailyIncome, payDay } from '@/data/businesses';
import { MISSIONS, chapterName, type MissionDef } from '@/data/missions';
import { RANKS, rankOf } from '@/world/missions/MissionRunner';
import { placeSpot } from '@/world/missions/places';
import type { Vehicle } from '@/world/vehicles/Vehicle';
import { vehicleName } from '@/world/vehicles/catalog';
import { resaleValue } from '@/world/homes/resale';


export type AppId = 'home' | 'messages' | 'contacts' | 'camera' | 'photos' | 'bank' | 'property' | 'homes' | 'garage' | 'weather' | 'jobs' | 'taxi' | 'settings';

const APPS: { id: AppId | 'map'; label: string; icon: string; color: string }[] = [
  { id: 'messages', label: 'Messages', icon: 'message', color: '#2ee6c9' },
  { id: 'contacts', label: 'Contacts', icon: 'contacts', color: '#5ab8ff' },
  { id: 'map', label: 'Map', icon: 'map', color: '#6ce07a' },
  { id: 'camera', label: 'Camera', icon: 'camera', color: '#ff3e6c' },
  { id: 'photos', label: 'Photos', icon: 'photo', color: '#ffb347' },
  { id: 'bank', label: 'Bank', icon: 'bank', color: '#8ff07a' },
  { id: 'property', label: 'Property', icon: 'home', color: '#ff9b5a' },
  { id: 'homes', label: 'Homes', icon: 'home', color: '#5ad1ff' },
  { id: 'garage', label: 'Garage', icon: 'car', color: '#ff6b9b' },
  { id: 'weather', label: 'Weather', icon: 'sun', color: '#ffd24a' },
  { id: 'taxi', label: 'Taxi', icon: 'car', color: '#ffd24a' },
  { id: 'jobs', label: 'Jobs', icon: 'target', color: '#b18cff' },
  { id: 'settings', label: 'Settings', icon: 'gear', color: '#a79fc4' },
];

const WALLPAPERS = ['sunset', 'neon', 'ocean', 'mono'];
/** People you can reach, as the story introduces them (`after`: a finished mission). */
const CONTACTS: { id: string; name: string; note: string; speaker: string | null; after?: string }[] = [
  { id: 'dez', name: 'Dez Okafor', note: 'Garage · The Flats', speaker: 'dez', after: 'p1' },
  { id: 'cole', name: 'Cole Brandt', note: 'Truck stop diner · Route 9', speaker: 'cole', after: 'c1b' },
  { id: 'nina', name: 'Nina Voss', note: 'Cold Storage · Harbor', speaker: 'nina', after: 'c2a' },
  { id: 'kiki', name: 'Kiki Lau', note: 'Street races · Bayside Mall', speaker: 'kiki', after: 'c2b' },
  { id: 'nico', name: 'Nico', note: 'Your brother', speaker: 'nico', after: 'c3a' },
  { id: 'ortega', name: 'Augusto Ortega', note: 'Club · Main Street', speaker: 'ortega', after: 'c4a' },
  { id: 'cab', name: 'Bay Cabs', note: '24/7 dispatch', speaker: null },
];

/**
 * The burner phone: slides up from the bottom of the screen and hosts small
 * apps. Built so that later phases can register real apps (jobs, contacts
 * calling crews, banking, social feeds).
 */
export class PhoneScreen extends Screen {
  muffles = false;
  private view: AppId = 'home';
  private screenEl = h('div.phone__screen');
  private titleEl = h('div.phone__app-title');
  private clockEl = h('span.phone__time');
  private device!: HTMLElement;
  private closing = false;
  private taxiBox = h('div.phone__taxi');
  private taxiKey = '';

  constructor(
    private start: AppId = 'home',
    private garageHome: number | null = null,
  ) {
    super('screen--phone');
    this.transition = 'none';
    this.showsHud = true;
  }

  protected build(): void {
    this.device = h(
      'div.phone',
      { data: { wallpaper: Storage.get('phoneWallpaper', 'sunset') } },
      h('div.phone__bezel', null, h('span.phone__speaker')),
      h('div.phone__status', null, this.clockEl, h('span.phone__carrier', { text: 'BAYTEL' }), h('span.phone__icons', null, icon('wifi'), icon('battery'))),
      this.titleEl,
      this.screenEl,
      h('button.phone__home', { attrs: { type: 'button', 'aria-label': 'Home' }, on: { click: () => this.back() } }),
    );
    this.root.append(h('div.phone__dim'), this.device, hintBar([['uiConfirm', 'Open'], ['uiBack', 'Back', () => this.back()]], 'phone__hints'));
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root || (e.target as HTMLElement).classList.contains('phone__dim')) this.close();
    });
    this.show(this.start);
  }

  override onEnter(): void {
    super.onEnter();
    this.app.audio.play('phoneOpen');
  }

  private show(v: AppId): void {
    this.view = v;
    this.device.dataset.view = v;
    const app = this.app;
    const s = app.session!;
    let content: HTMLElement;
    this.titleEl.textContent = v === 'home' ? '' : (APPS.find((a) => a.id === v)?.label ?? '');
    switch (v) {
      case 'home': {
        const grid = h('div.phone__apps');
        for (const a of APPS) {
          const badge = a.id === 'messages' && s.unreadMessages ? h('span.phone__badge', { text: String(s.unreadMessages) }) : null;
          const b = h('button.phone__app', { attrs: { type: 'button', 'data-autofocus': a.id === 'messages' }, style: { '--c': a.color } as Record<string, string> }, h('span.phone__app-icon', null, icon(a.icon)), h('span.phone__app-label', { text: a.label }), badge);
          focusable(b);
          b.addEventListener('click', () => {
            app.audio.play('select');
            if (a.id === 'map') {
              this.manager.replace(new HubScreen(0), 'fade');
              app.audio.play('phoneClose');
            } else this.show(a.id);
          });
          grid.append(b);
        }
        content = h('div', null, h('div.phone__widget', null, h('div.phone__big-time', { text: formatTime(s.data.clock, !app.settings.gameplay.clock24h) }), h('div.phone__date', { text: `Day ${Math.floor(s.data.clock / 1440) + 1} · ${WEATHER_LABELS[app.env.weather]}` })), grid);
        break;
      }
      case 'messages': {
        const list = h('div.phone__list');
        if (!s.data.messages.length) list.append(h('div.phone__empty', { text: 'No messages.' }));
        for (const m of s.data.messages) {
          const item = h('button.phone__msg', { attrs: { type: 'button' }, class: { 'is-unread': !m.read } }, h('div.phone__msg-from', null, h('span', { text: m.from }), h('small', { text: formatTime(m.time) })), h('div.phone__msg-text', { text: m.text }));
          focusable(item, { onFocus: () => (m.read = true) });
          item.addEventListener('click', () => {
            item.classList.toggle('is-open');
            m.read = true;
            item.classList.remove('is-unread');
          });
          list.append(item);
        }
        content = list;
        break;
      }
      case 'contacts': {
        const list = h('div.phone__list');
        const done = app.session?.data.missions.completed ?? [];
        for (const c of CONTACTS.filter((x) => !x.after || done.includes(x.after))) {
          const sp = c.speaker ? SPEAKERS[c.speaker] : null;
          const avatar = sp?.appearance ? drawPortrait({ ...defaultAppearance(), ...sp.appearance }, 24, '#1f1b3a') : h('span.phone__avatar-blank', null, icon(c.id === 'unknown' ? 'warn' : 'person'));
          (avatar as HTMLElement).classList.add('phone__avatar');
          const item = h('button.phone__contact', { attrs: { type: 'button' } }, avatar, h('div', null, h('div.phone__contact-name', { text: c.name }), h('small', { text: c.note })), icon('phone', 'phone__call'));
          focusable(item);
          item.addEventListener('click', () => this.call(c.name));
          list.append(item);
        }
        content = list;
        break;
      }
      case 'camera': {
        const shutter = h('button.phone__shutter', { attrs: { type: 'button', 'data-autofocus': true, 'aria-label': 'Take photo' } });
        focusable(shutter);
        shutter.addEventListener('click', () => this.snap());
        content = h('div.phone__camera', null, h('div.phone__viewfinder', null, h('i'), h('i'), h('i'), h('i'), h('span.phone__rec', { text: '● REC' })), shutter, h('div.phone__cam-note', { text: `${s.data.photos.length} / 8 photos` }));
        this.root.classList.add('is-camera');
        break;
      }
      case 'photos': {
        const grid = h('div.phone__photos');
        if (!s.data.photos.length) grid.append(h('div.phone__empty', { text: 'No photos yet. Try the Camera app.' }));
        s.data.photos.forEach((src, i) => {
          const b = h('button.phone__photo', { attrs: { type: 'button' } }, h('img', { attrs: { src, alt: `Photo ${i + 1}` } }));
          focusable(b);
          b.addEventListener('click', () => b.classList.toggle('is-zoomed'));
          grid.append(b);
        });
        content = grid;
        break;
      }
      case 'bank': {
        const d = s.data;
        const r = rankOf(d.respect ?? 0);
        const from = RANKS[r.rank].at;
        const k = r.next === null ? 1 : Math.min(1, ((d.respect ?? 0) - from) / (r.next - from));
        const owned = Object.keys(d.businesses);
        content = h(
          'div.phone__bank',
          null,
          h('div.eyebrow', { text: 'Bay Federal · Checking' }),
          h('div.phone__balance.money', { text: formatMoney(d.money) }),
          h('div.phone__rank', null, h('div.phone__tx', null, h('span', { text: 'Street rank' }), h('strong', { text: r.name })), h('div.phone__bar', null, h('i', { style: { width: `${Math.round(k * 100)}%` } })), h('small', { text: r.next === null ? `${d.respect ?? 0} respect · top rank` : `${d.respect ?? 0} / ${r.next} respect` })),
          h('div.phone__tx', null, h('span', { text: 'Business income' }), h('span.money', { text: `${formatMoney(dailyIncome(d.businesses))} / day` })),
          h('div.phone__tx', null, h('span', { text: 'Properties' }), h('span', { text: `${owned.length} / ${BUSINESSES.length}` })),
          h('div.phone__tx', null, h('span', { text: 'Jobs done' }), h('span', { text: String(d.missions.completed.length) })),
        );
        break;
      }
      case 'property': {
        const list = h('div.phone__list');
        const d = s.data;
        const done = d.missions.completed;
        const open = BUSINESSES.filter((b) => done.includes(b.after) || d.businesses[b.id] !== undefined);
        list.append(h('div.phone__note', { text: open.length ? 'Each property pays its takings every morning at 6:00.' : 'Nothing on the market for someone like you. Yet. Keep working.' }));
        for (const b of open) {
          const mine = d.businesses[b.id] !== undefined;
          const item = h(
            'div.phone__prop',
            { class: { 'is-owned': mine } },
            h('div.phone__contact-name', { text: b.name }),
            h('small', { text: b.blurb }),
            h('div.phone__tx', null, h('span', { text: mine ? 'Owned' : formatMoney(b.price) }), h('span.money', { text: `+${formatMoney(b.income)} / day` })),
          );
          const row = h('div.phone__prop-actions');
          const where = h('button.btn.btn--small', { attrs: { type: 'button' } }, icon('pin'), 'Show on map');
          focusable(where);
          where.addEventListener('click', () => {
            const sp = placeSpot(app.city, b.place);
            s.setWaypoint({ x: sp.x, z: sp.z });
            app.audio.play('select');
            app.notify.toast({ kind: 'info', title: b.name, body: 'Waypoint set', icon: 'pin', duration: 2 });
          });
          row.append(where);
          if (!mine) {
            const buy = h('button.btn.btn--small.btn--primary', { attrs: { type: 'button', disabled: d.money < b.price || !!app.sandbox?.missions.active } }, icon('money'), 'Buy');
            focusable(buy);
            buy.addEventListener('click', () => {
              if (d.money < b.price || d.businesses[b.id] !== undefined || app.sandbox?.missions.active) return;
              s.addMoney(-b.price);
              d.businesses[b.id] = payDay(d.clock);
              app.audio.play('buy');
              app.notify.toast({ kind: 'money', title: `-${formatMoney(b.price)}`, body: `${b.name} is yours`, icon: 'home' });
              if (app.canSave && app.settings.gameplay.autosave) app.saveGame('auto', false);
              this.show('property');
            });
            row.append(buy);
          }
          item.append(row);
          list.append(item);
        }
        content = list;
        break;
      }
      case 'homes': {
        content = this.homesApp();
        break;
      }
      case 'garage': {
        content = this.garageApp();
        break;
      }
      case 'weather': {
        const w = app.env.weather;
        const ICON: Record<WeatherType, string> = { clear: 'sun', cloudy: 'cloud', rain: 'rain', storm: 'storm', fog: 'fog' };
        const hour = app.env.hour;
        const temp = Math.round(24 + Math.sin(((hour - 9) / 24) * Math.PI * 2) * 5 - (w === 'rain' || w === 'storm' ? 4 : 0));
        content = h(
          'div.phone__weather',
          null,
          h('div.phone__weather-now', null, icon(ICON[w], 'phone__weather-icon'), h('div', null, h('div.phone__temp', { text: `${temp}°` }), h('div', { text: WEATHER_LABELS[w] }))),
          h('div.phone__forecast', null, ...['+3h', '+6h', '+9h', '+12h'].map((t, i) => h('div', null, h('small', { text: t }), icon(i % 2 ? 'cloud' : ICON[w]), h('span', { text: `${temp - i}°` })))),
          h('div.phone__note', { text: 'Solmera Bay Weather Service. Forecasts are approximate.' }),
        );
        break;
      }
      case 'taxi': {
        this.taxiKey = '';
        content = this.taxiBox;
        this.refreshTaxi();
        break;
      }
      case 'jobs': {
        const list = h('div.phone__list');
        const d = s.data;
        const done = d.missions.completed;
        const active = app.sandbox?.missions.active ?? null;
        const avail = MISSIONS.filter((m) => !done.includes(m.id) && (m.after ?? []).every((x) => done.includes(x)));
        const row = (m: MissionDef) => {
          const tag = m.type === 'main' ? chapterName(m.chapter) : 'Side job';
          const hours = m.hours ? ` · ${String(m.hours[0]).padStart(2, '0')}:00–${String(m.hours[1]).padStart(2, '0')}:00` : '';
          const item = h(
            'div.phone__prop',
            { class: { 'is-owned': active?.id === m.id } },
            h('div.eyebrow', { text: `${tag}${hours}` }),
            h('div.phone__contact-name', { text: m.title }),
            h('small', { text: m.description }),
            h('div.phone__tx', null, h('span', { text: active?.id === m.id ? 'In progress' : m.start === 'phone' ? 'Wait for the call' : `Meet ${SPEAKERS[m.giver]?.name ?? m.giver}` }), h('span.money', { text: `+${formatMoney(m.reward)}` })),
          );
          if (m.start !== 'phone' && active?.id !== m.id) {
            const where = h('button.btn.btn--small', { attrs: { type: 'button' } }, icon('pin'), 'Show on map');
            focusable(where);
            where.addEventListener('click', () => {
              const sp = placeSpot(app.city, m.start as Exclude<MissionDef['start'], 'phone'>);
              s.setWaypoint({ x: sp.x, z: sp.z });
              app.audio.play('select');
              app.notify.toast({ kind: 'info', title: m.title, body: 'Waypoint set', icon: 'pin', duration: 2 });
            });
            item.append(h('div.phone__prop-actions', null, where));
          }
          return item;
        };
        const main = avail.filter((m) => m.type === 'main');
        const side = avail.filter((m) => m.type === 'side');
        if (!main.length && !side.length) list.append(h('div.phone__empty', { text: 'Nothing on the board right now.' }));
        if (main.length) list.append(h('div.eyebrow', { text: 'Story' }), ...main.map(row));
        if (side.length) list.append(h('div.eyebrow', { text: 'Side jobs' }), ...side.map(row));
        content = list;
        break;
      }
      case 'settings': {
        const list = h('div.phone__list');
        for (const wp of WALLPAPERS) {
          const b = h('button.phone__setting', { attrs: { type: 'button' }, class: { 'is-on': this.device.dataset.wallpaper === wp } }, h('span.phone__swatch', { data: { wallpaper: wp } }), h('span', { text: `Wallpaper: ${wp[0].toUpperCase()}${wp.slice(1)}` }));
          focusable(b);
          b.addEventListener('click', () => {
            this.device.dataset.wallpaper = wp;
            Storage.set('phoneWallpaper', wp);
            list.querySelectorAll('.phone__setting').forEach((x) => x.classList.toggle('is-on', x === b));
            app.audio.play('toggle');
          });
          list.append(b);
        }
        content = list;
        break;
      }
    }
    if (v !== 'camera') this.root.classList.remove('is-camera');
    content.classList.add('phone__view');
    this.screenEl.replaceChildren(content);
    this.focus.focusFirst();
  }

  private call(name: string): void {
    const app = this.app;
    app.audio.play('select');
    const callEl = h('div.phone__calling', null, h('div.phone__calling-name', { text: name }), h('div.phone__calling-state', { text: 'Calling…' }));
    this.screenEl.append(callEl);
    setTimeout(() => {
      callEl.querySelector('.phone__calling-state')!.textContent = 'No answer';
      app.audio.play('error', { volume: 0.5 });
    }, 1400);
    setTimeout(() => callEl.remove(), 2600);
  }

  private snap(): void {
    const app = this.app;
    const s = app.session!;
    this.device.classList.add('is-hidden-for-photo');
    // Capture without the desaturated pause grade.
    const sat = app.renderer.grade.saturation;
    app.renderer.grade.saturation = app.env.grade.saturation;
    const img = app.capture(320);
    app.renderer.grade.saturation = sat;
    this.device.classList.remove('is-hidden-for-photo');
    s.data.photos.unshift(img);
    if (s.data.photos.length > 8) s.data.photos.length = 8;
    app.audio.play('shutter');
    this.root.classList.remove('is-flash');
    void this.root.offsetWidth;
    this.root.classList.add('is-flash');
    const note = this.screenEl.querySelector('.phone__cam-note');
    if (note) note.textContent = `${s.data.photos.length} / 8 photos · saved`;
  }

  /** Real estate: the homes on the market around the bay, and the ones you own. */
  private homesApp(): HTMLElement {
    const app = this.app;
    const s = app.session!;
    const homes = app.sandbox?.homes;
    const list = h('div.phone__list');
    if (!homes) {
      list.append(h('div.phone__empty', { text: 'No signal.' }));
      return list;
    }
    list.append(h('div.phone__note', { text: 'Bay Realty. Own a place and walk in without a lockpick. The garage keeps your cars safe and registered to you.' }));
    const sorted = [...homes.listings].sort((a, b) => Number(homes.owns(b.si)) - Number(homes.owns(a.si)) || a.price - b.price);
    for (const l of sorted) {
      const mine = homes.owns(l.si);
      const kind = app.city.structures[l.si].kind === 'mansion' ? 'Gated mansion' : 'Family home';
      const item = h(
        'div.phone__prop.phone__listing',
        { class: { 'is-owned': mine } },
        h('div.phone__contact-name', { text: homes.homeName(l.si) }),
        h('small', { text: `${kind} · ${l.bays}-car garage` }),
        h('div.phone__tx', null, h('span', { text: mine ? 'Yours' : formatMoney(l.price) }), h('span', { text: mine ? `${homes.carsIn(l.si).filter(Boolean).length}/${l.bays} parked` : 'For sale' })),
      );
      const row = h('div.phone__prop-actions');
      const pin = h('button.btn.btn--small', { attrs: { type: 'button' } }, icon('pin'), 'Show on map');
      focusable(pin);
      pin.addEventListener('click', () => {
        const sp = homes.spotOf(l.si);
        s.setWaypoint({ x: sp.x, z: sp.z });
        app.audio.play('select');
        app.notify.toast({ kind: 'info', title: homes.homeName(l.si), body: 'Waypoint set', icon: 'pin', duration: 2 });
      });
      row.append(pin);
      if (mine) {
        const gar = h('button.btn.btn--small', { attrs: { type: 'button' } }, icon('car'), 'Garage');
        focusable(gar);
        gar.addEventListener('click', () => {
          this.garageHome = l.si;
          app.audio.play('select');
          this.show('garage');
        });
        row.append(gar);
      } else {
        const blocked = !!app.sandbox?.missions.active;
        const buy = h('button.btn.btn--small.btn--primary', { attrs: { type: 'button', disabled: s.data.money < l.price || blocked } }, icon('money'), 'Buy');
        focusable(buy);
        buy.addEventListener('click', () => {
          if (blocked) return;
          const err = homes.buy(l);
          if (err) {
            app.audio.play('error');
            app.notify.toast({ kind: 'warning', title: 'Bay Realty', body: err, icon: 'home', duration: 2 });
            return;
          }
          if (app.canSave && app.settings.gameplay.autosave) app.saveGame('auto', false);
          this.show('homes');
        });
        row.append(buy);
      }
      item.append(row);
      list.append(item);
    }
    return list;
  }

  /** Your cars: what's in which garage, in what state; take one out or sell it. */
  private garageApp(): HTMLElement {
    const app = this.app;
    const homes = app.sandbox?.homes;
    const list = h('div.phone__list');
    if (!homes) {
      list.append(h('div.phone__empty', { text: 'No signal.' }));
      return list;
    }
    const owned = homes.ownedListings();
    const all = homes.titled();
    if (!owned.length && !all.length) {
      list.append(h('div.phone__empty', { text: 'You own no vehicles yet. Buy a home with a garage in the Homes app, then park a car inside it, or buy one at a dealer.' }));
      return list;
    }
    const here = this.garageHome;
    const groups: { title: string; home: number | null; cars: Vehicle[] }[] = [];
    for (const l of owned) groups.push({ title: homes.homeName(l.si), home: l.si, cars: [] });
    const away: Vehicle[] = [];
    for (const v of all) {
      const hm = homes.homeOf(v);
      const g = groups.find((x) => x.home === hm && hm !== null);
      if (g) g.cars.push(v);
      else away.push(v);
    }
    if (away.length) groups.push({ title: 'Out on the street', home: null, cars: away });
    groups.sort((a, b) => Number(b.home === here && here !== null) - Number(a.home === here && here !== null));
    for (const g of groups) {
      const bays = g.home !== null ? (owned.find((l) => l.si === g.home)?.bays ?? 0) : 0;
      list.append(h('div.phone__garage-head', null, h('span', { text: g.title }), h('small', { text: g.home !== null ? `${g.cars.length}/${bays} bays` : `${g.cars.length}` })));
      if (!g.cars.length) list.append(h('div.phone__note', { text: 'Empty. Drive a car in and leave it: it becomes yours.' }));
      for (const v of g.cars) list.append(this.carCard(v, g.home));
    }
    return list;
  }

  private carCard(v: Vehicle, home: number | null): HTMLElement {
    const app = this.app;
    const homes = app.sandbox!.homes;
    const sb = app.sandbox!;
    const hp = Math.round(v.health);
    const fuel = Math.round((v.fuel / v.spec.fuel.cap) * 100);
    const cond = v.condition === 'ok' ? (hp > 80 ? 'Mint' : hp > 50 ? 'Scuffed' : hp > 25 ? 'Battered' : 'Barely running') : v.condition === 'sunk' ? 'Sunk' : 'Wrecked';
    const value = resaleValue(v.spec, v.tune, v.health, v.condition);
    const swatch = h('span.phone__swatch', { style: { background: `#${v.paint.primary.toString(16).padStart(6, '0')}` } });
    const bar = (k: number, cls: string): HTMLElement => h(`div.phone__bar.${cls}`, null, h('i', { style: { width: `${Math.max(0, Math.min(100, k))}%` } }));
    const card = h(
      'div.phone__prop.phone__car',
      null,
      h('div.phone__contact-name', null, swatch, h('span', { text: vehicleName(v.spec) })),
      h('small', { text: `${cond} · ${v.spec.cls === 'moto' ? 'Bike' : 'Car'}` }),
      h('div.phone__bars', null, h('span', { text: 'Body' }), bar(hp, 'is-hp'), h('span', { text: 'Fuel' }), bar(fuel, 'is-fuel')),
    );
    const row = h('div.phone__prop-actions');
    const near = Math.hypot(v.body.x - sb.position.x, v.body.z - sb.position.z) < 30;
    const inCar = sb.drive.inVehicle;
    if (v.condition === 'ok') {
      const out = h('button.btn.btn--small.btn--primary', { attrs: { type: 'button', disabled: !near || inCar || v.occupant !== null } }, icon('car'), near ? 'Take out' : 'Too far');
      focusable(out);
      out.addEventListener('click', () => {
        if (!near || sb.drive.inVehicle) return;
        app.audio.play('select');
        this.close();
        homes.takeOut(v);
      });
      row.append(out);
    }
    const pin = h('button.btn.btn--small', { attrs: { type: 'button' } }, icon('pin'), 'Locate');
    focusable(pin);
    pin.addEventListener('click', () => {
      app.session!.setWaypoint({ x: v.body.x, z: v.body.z });
      app.audio.play('select');
      app.notify.toast({ kind: 'info', title: vehicleName(v.spec), body: home !== null ? `In the garage at ${homes.homeName(home)}` : 'Waypoint set', icon: 'pin', duration: 2 });
    });
    row.append(pin);
    const sell = h('button.btn.btn--small', { attrs: { type: 'button', disabled: v.occupant !== null } }, icon('money'), `Sell ${formatMoney(value)}`);
    focusable(sell);
    let armed = false;
    sell.addEventListener('click', () => {
      if (v.occupant !== null) return;
      if (!armed) {
        armed = true;
        sell.lastChild!.textContent = `Confirm ${formatMoney(value)}`;
        sell.classList.add('btn--primary');
        app.audio.play('select');
        return;
      }
      homes.sell(v);
      if (app.canSave && app.settings.gameplay.autosave) app.saveGame('auto', false);
      this.show('garage');
    });
    row.append(sell);
    card.append(row);
    return card;
  }

  private back(): void {
    if (this.view === 'home') this.close();
    else {
      this.app.audio.play('back');
      this.show('home');
    }
  }

  private close(): void {
    if (this.closing) return;
    this.closing = true;
    this.app.audio.play('phoneClose');
    this.root.classList.add('is-closing');
    setTimeout(() => this.manager.remove(this), this.app.reduceMotion ? 0 : 220);
  }

  /** Bay Cabs: call a taxi to the nearest road, watch it arrive, or send it away. */
  private refreshTaxi(): void {
    const t = this.app.sandbox?.taxi;
    if (!t) return;
    const key = `${t.state}|${t.eta ?? ''}`;
    if (key === this.taxiKey) return;
    this.taxiKey = key;
    const note = (text: string) => h('div.phone__note', { text });
    const act = (label: string, fn: () => void) => {
      const b = h('button.phone__setting', { attrs: { type: 'button' } }, h('span', { text: label }));
      focusable(b);
      b.addEventListener('click', () => {
        fn();
        this.taxiKey = '';
        this.refreshTaxi();
      });
      return b;
    };
    const rows: HTMLElement[] = [h('div.eyebrow', { text: 'Bay Cabs · 24/7' })];
    if (t.state === 'idle') {
      rows.push(
        note('Call a cab to the closest road. When it arrives, get in, pick a spot on the map, and pay the fare shown before you go.'),
        act('Call a taxi here', () => {
          const err = t.call();
          if (err) this.app.notify.toast({ kind: 'warning', title: 'Bay Cabs', body: err, icon: 'car' });
          else this.app.audio.play('select');
        }),
      );
    } else if (t.state === 'coming') {
      rows.push(note(`Your cab is on its way. About ${t.eta ?? '…'} s. Wait by the road.`), act('Cancel', () => t.cancel()));
    } else if (t.state === 'waiting') rows.push(note('Your taxi is here. Walk up to the rear door and get in.'), act('Cancel', () => t.cancel()));
    else rows.push(note('Taxi in service.'));
    this.taxiBox.replaceChildren(...rows);
    this.focus.focusFirst();
  }

  override update(): void {
    const s = this.app.session;
    if (s) this.clockEl.textContent = formatTime(s.data.clock, !this.app.settings.gameplay.clock24h);
    if (this.view === 'taxi') this.refreshTaxi();
  }

  override handle(p: InputPress): boolean {
    if (!p.repeat && p.game.includes('phone')) {
      this.close();
      return true;
    }
    if (!p.repeat && this.view === 'camera' && (p.ui === 'uiConfirm' || p.game.includes('interact'))) {
      this.snap();
      return true;
    }
    return super.handle(p);
  }

  override onBack(): void {
    this.back();
  }
}

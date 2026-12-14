import { chapterName } from '@/data/missions';
import { ITEMS } from '@/data/items';
import { h } from '../core/dom';
import { icon } from '../components/icons';
import { meter, actionKey } from '../components';
import { MapRenderer, drawBlip } from '../systems/MapRenderer';
import { formatMoney, formatTime } from '@/core/math';
import { WEATHER_LABELS } from '@/render/Environment';
import type { App } from '@/App';
import type { GameSession } from '@/world/GameSession';

const WEATHER_ICON = { clear: 'sun', cloudy: 'cloud', rain: 'rain', storm: 'storm', fog: 'fog' } as const;
const MINI = 104; // minimap canvas resolution (pixels)

/**
 * Gameplay HUD. Pure presentation: it reads the session/sandbox every frame
 * and animates changes (money roll-up, damage ghost bars, objective swaps).
 */
export class HUD {
  readonly root: HTMLElement;
  private session: GameSession | null = null;
  private offs: (() => void)[] = [];
  private mini: HTMLCanvasElement;
  private miniCtx: CanvasRenderingContext2D;
  private north: HTMLElement;
  private clock: HTMLElement;
  private weatherIcon: HTMLElement;
  private weatherLabel: HTMLElement;
  private money: HTMLElement;
  private moneyDelta: HTMLElement;
  private shownMoney = 0;
  private health = meter('meter--health', 1, 10);
  private armor = meter('meter--armor', 0, 10);
  private stamina = meter('meter--stamina', 1, 0);
  private fuel = meter('meter--fuel', 1, 0);
  private carHealth = meter('meter--car', 1, 10);
  private vehicleRows: HTMLElement;
  private gps: HTMLElement;
  private gpsArrow: HTMLElement;
  private gpsTurn: HTMLElement;
  private gpsInfo: HTMLElement;
  private gpsKind = '';
  private objective: HTMLElement;
  private objTitle: HTMLElement;
  private objText: HTMLElement;
  private objDist: HTMLElement;
  private objKey = '';
  private districtLabel: HTMLElement;
  private idle = 0;
  private visible = false;
  private lastWeather = '';
  private phoneBadge: HTMLElement;
  private stars: HTMLElement;
  private calling = h('div.hud-calling', null, icon('phone'), h('span', { text: 'Witness calling 911' }));
  private starIcons: HTMLElement[] = [];
  private shownStars = -1;
  private weaponIcon: HTMLElement;
  private weaponAmmo: HTMLElement;
  private weaponName: HTMLElement;
  private shownWeapon = '';
  private blinkT = 0;

  constructor(private app: App) {
    this.mini = h('canvas.hud-minimap__canvas', { attrs: { width: MINI, height: MINI } }) as HTMLCanvasElement;
    this.miniCtx = this.mini.getContext('2d')!;
    this.north = h('span.hud-minimap__north', { text: 'N' });
    this.districtLabel = h('span.hud-minimap__district');
    this.gpsArrow = h('span.hud-gps__arrow', null, icon('back'));
    this.gpsTurn = h('div.hud-gps__turn');
    this.gpsInfo = h('div.hud-gps__info');
    this.gps = h('div.hud-gps', null, this.gpsArrow, h('div.hud-gps__text', null, this.gpsTurn, this.gpsInfo));
    this.vehicleRows = h(
      'div.hud-vehicle',
      null,
      h('div.hud-vital.hud-vital--fuel', null, icon('fuel'), this.fuel),
      h('div.hud-vital.hud-vital--car', null, icon('car'), this.carHealth),
    );
    this.clock = h('span.hud-clock__time');
    this.weatherIcon = h('span.hud-clock__icon');
    this.weatherLabel = h('span.hud-clock__weather');
    this.money = h('span.hud-money__value');
    this.moneyDelta = h('span.hud-money__delta');
    this.objTitle = h('div.hud-objective__title');
    this.objText = h('div.hud-objective__text');
    this.objDist = h('div.hud-objective__dist');
    this.objective = h('div.hud-objective', null, h('div.hud-objective__eyebrow', null, icon('mission'), h('span', { text: 'Objective' })), this.objTitle, this.objText, this.objDist);
    this.phoneBadge = h('span.hud-phone__badge');
    const stars = h('div.hud-wanted', { attrs: { title: 'Wanted level' } });
    this.stars = stars;
    for (let i = 0; i < 5; i++) {
      const st = h('span.hud-wanted__slot', null, icon('starEmpty', 'hud-wanted__star'));
      this.starIcons.push(st);
      stars.append(st);
    }
    this.weaponIcon = h('span.hud-weapon__iconwrap', null, icon('fist', 'hud-weapon__icon'));
    this.weaponAmmo = h('span.hud-weapon__ammo', { text: '∞' });
    this.weaponName = h('span.hud-weapon__name');

    this.root = h(
      'div.hud',
      null,
      h(
        'div.hud-topright',
        null,
        h('div.hud-clock', null, this.weatherIcon, this.clock, this.weatherLabel),
        h('div.hud-money', null, this.moneyDelta, this.money),
        stars,
        this.calling,
        h('div.hud-weapon', null, this.weaponIcon, h('div.hud-weapon__text', null, this.weaponName, this.weaponAmmo)),
      ),
      this.objective,
      this.gps,
      h(
        'div.hud-bottomleft',
        null,
        h('div.hud-minimap', null, this.mini, h('span.hud-minimap__frame'), this.north, h('span.hud-minimap__hint', null, actionKey('map'))),
        h(
          'div.hud-vitals',
          null,
          h('div.hud-vital', null, icon('heart'), this.health),
          h('div.hud-vital', null, icon('shield'), this.armor),
          h('div.hud-vital.hud-vital--stamina', null, icon('play'), this.stamina),
          this.vehicleRows,
        ),
        this.districtLabel,
      ),
      h('div.hud-phone', null, actionKey('phone'), icon('phone'), this.phoneBadge),
    );
    app.layers.hud.append(this.root);
    this.setVisible(false);
  }

  bindSession(s: GameSession): void {
    this.unbind();
    this.session = s;
    this.shownMoney = s.data.money;
    this.money.textContent = formatMoney(s.data.money);
    this.objKey = '';
    this.offs.push(
      s.events.on('money', ({ delta }) => {
        this.moneyDelta.textContent = `${delta >= 0 ? '+' : '-'}${formatMoney(Math.abs(delta))}`;
        this.moneyDelta.classList.toggle('is-neg', delta < 0);
        this.moneyDelta.classList.remove('is-on');
        void this.moneyDelta.offsetWidth;
        this.moneyDelta.classList.add('is-on');
        this.root.querySelector('.hud-money')?.classList.add('is-flash');
        setTimeout(() => this.root.querySelector('.hud-money')?.classList.remove('is-flash'), 600);
        this.wake();
      }),
      s.events.on('mission', () => this.wake()),
    );
  }

  unbind(): void {
    this.offs.forEach((f) => f());
    this.offs = [];
    this.session = null;
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.root.classList.toggle('is-on', v);
  }

  private wake(): void {
    this.idle = 0;
  }

  update(dt: number): void {
    const s = this.session;
    const app = this.app;
    const sb = app.sandbox;
    const show = this.visible && !!s && app.mode === 'game' && app.screens.showsHud;
    this.root.classList.toggle('is-hidden-by-screen', !show);
    app.tutorial?.setVisible(show);
    app.tutorial?.update(dt);
    if (!s || !sb || !show) return;
    const d = s.data;

    // Dynamic HUD fades secondary elements while idle.
    this.idle += dt;
    if (app.input.moveVector().x !== 0 || app.input.moveVector().y !== 0) this.idle = Math.min(this.idle, 3);
    this.root.classList.toggle('is-idle', app.settings.gameplay.hud === 'dynamic' && this.idle > 6);

    this.clock.textContent = formatTime(d.clock, !app.settings.gameplay.clock24h);
    const w = app.env.weather;
    if (w !== this.lastWeather) {
      this.lastWeather = w;
      this.weatherIcon.replaceChildren(icon(app.env.isNight && w === 'clear' ? 'moon' : WEATHER_ICON[w]));
      this.weatherLabel.textContent = WEATHER_LABELS[w];
    }

    // Money roll-up.
    if (this.shownMoney !== d.money) {
      const diff = d.money - this.shownMoney;
      this.shownMoney += Math.sign(diff) * Math.max(1, Math.ceil(Math.abs(diff) * Math.min(1, dt * 6)));
      if (Math.abs(d.money - this.shownMoney) < 1) this.shownMoney = d.money;
      this.money.textContent = formatMoney(this.shownMoney);
    }

    const staminaMax = d.appearance.origin === 'drifter' ? 125 : 100;
    this.health.set(d.health / 100);
    this.armor.set(d.armor / 100);
    this.stamina.set(d.stamina / staminaMax);
    this.root.classList.toggle('is-low-health', d.health < 25);
    this.root.querySelector('.hud-vital--stamina')?.classList.toggle('is-full', d.stamina >= staminaMax);
    // Wanted stars: filled up to the level; they flash while the police can't see you.
    const wanted = sb.wanted;
    if (wanted.stars !== this.shownStars) {
      if (wanted.stars > this.shownStars && this.shownStars >= 0) this.stars.classList.add('is-up');
      setTimeout(() => this.stars.classList.remove('is-up'), 900);
      this.shownStars = wanted.stars;
      this.starIcons.forEach((el, i) => el.replaceChildren(icon(i < wanted.stars ? 'star' : 'starEmpty', 'hud-wanted__star')));
      this.stars.classList.toggle('is-wanted', wanted.stars > 0);
    }
    // Someone is on the phone to the police: a few seconds to stop them, or get away.
    const call = wanted.callIn;
    this.calling.classList.toggle('is-on', call !== null);
    if (call !== null) this.calling.classList.toggle('is-flash', Math.floor(this.blinkT * 3) % 2 === 0);
    this.blinkT += dt;
    const blink = wanted.stars > 0 && !wanted.seen && wanted.unseen > 1.5;
    this.stars.classList.toggle('is-blink', blink && Math.floor(this.blinkT * (2 + wanted.escapeProgress * 4)) % 2 === 0);
    // Weapon in hand and its ammo.
    const wpn = sb.combat.weapon;
    const ammo = sb.combat.ammoOf();
    if (wpn.id !== this.shownWeapon) {
      this.shownWeapon = wpn.id;
      this.weaponIcon.replaceChildren(icon(ITEMS[wpn.item]?.icon ?? 'fist', 'hud-weapon__icon'));
      this.weaponName.textContent = wpn.name;
    }
    this.weaponAmmo.textContent = wpn.kind === 'melee' ? '∞' : wpn.kind === 'gun' ? (sb.combat.reloadT > 0 ? 'RELOADING' : `${ammo.clip} / ${ammo.spare}`) : `×${ammo.clip}`;
    // Vehicle bars: only while in a vehicle.
    const car = sb.drive.inVehicle ? sb.drive.car : null;
    this.vehicleRows.classList.toggle('is-shown', !!car);
    if (car) {
      this.fuel.set(car.fuelFraction);
      this.carHealth.set(car.health / 100);
      this.vehicleRows.classList.toggle('is-low-fuel', car.fuelFraction < 0.12);
      this.vehicleRows.classList.toggle('is-low-car', car.health < 25);
    }

    // Objective tracker.
    const m = s.mission;
    const o = s.objective;
    const key = m && o ? `${m.id}:${o.id}` : 'none';
    if (key !== this.objKey) {
      this.objKey = key;
      this.objTitle.textContent = m ? `${m.type === 'main' ? chapterName(m.chapter) : 'Side job'} · ${m.title}` : 'Free Roam';
      this.objText.textContent = o ? o.text : 'Explore Solmera Bay. Yellow markers are jobs: walk up and talk.';
      this.objective.classList.remove('is-new');
      void this.objective.offsetWidth;
      this.objective.classList.add('is-new');
    }
    if (o?.target) {
      const dist = Math.hypot(o.target.x - sb.position.x, o.target.z - sb.position.z);
      const imperial = app.settings.gameplay.units === 'imperial';
      const d = imperial ? `${Math.round(dist * 3.281)} ft` : `${Math.round(dist)} m`;
      this.objDist.textContent = o.extra ? `${d} · ${o.extra}` : d;
    } else this.objDist.textContent = o?.extra ?? '';

    const unread = s.unreadMessages;
    this.phoneBadge.textContent = unread ? String(unread) : '';
    this.phoneBadge.classList.toggle('is-on', unread > 0);
    this.districtLabel.textContent = app.cityQuery.district(sb.position.x, sb.position.z).name;

    this.updateGps();
    this.drawMinimap();
  }

  private updateGps(): void {
    const sb = this.app.sandbox!;
    const v = sb.gps.view();
    this.gps.classList.toggle('is-on', !!v);
    if (!v) return;
    const imperial = this.app.settings.gameplay.units === 'imperial';
    const dist = (m: number) => (imperial ? (m > 400 ? `${(m / 1609).toFixed(1)} mi` : `${Math.round((m * 3.281) / 10) * 10} ft`) : m > 950 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 5) * 5} m`);
    const n = v.next;
    const kind = v.recalculating ? 'recalc' : (n?.kind ?? 'arrive');
    if (kind !== this.gpsKind) {
      this.gpsKind = kind;
      this.gps.dataset.turn = kind;
    }
    const label = v.recalculating ? 'Recalculating' : !n || n.kind === 'arrive' ? 'Waypoint ahead' : n.kind === 'left' ? 'Turn left' : n.kind === 'right' ? 'Turn right' : 'U-turn';
    this.gpsTurn.textContent = n && !v.recalculating ? `${label} · ${dist(v.nextIn)}` : label;
    const clock = this.session!.data.clock + v.minutes;
    const mins = Math.round(v.minutes);
    const dur = mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`;
    const lights = v.lights ? ` · ${v.lights} light${v.lights > 1 ? 's' : ''}` : '';
    this.gpsInfo.textContent = `${v.mode === 'drive' ? 'By car' : 'On foot'} · ${dist(v.remaining)} · ${dur} · ETA ${formatTime(clock, !this.app.settings.gameplay.clock24h)}${lights}`;
  }

  private drawMinimap(): void {
    const s = this.session!;
    const sb = this.app.sandbox!;
    const ctx = this.miniCtx;
    const rot = this.app.settings.gameplay.minimapRotation ? sb.cameraYaw : 0;
    const scale = 0.9;
    const px = sb.position.x;
    const pz = sb.position.z;
    this.app.map.drawView(ctx, MINI, MINI, px, pz, scale, rot);
    const edge = (x: number, y: number): [number, number] => {
      const m = 7;
      return [Math.max(m, Math.min(MINI - m, x)), Math.max(m + 4, Math.min(MINI - m, y))];
    };
    const o = s.objective;
    if (o?.target) {
      const [x, y] = edge(...MapRenderer.project(o.target.x, o.target.z, MINI, MINI, px, pz, scale, rot));
      drawBlip(ctx, 'mission', x, y);
    }
    // GPS route still ahead.
    const line = sb.gps.ahead();
    if (line.length) {
      ctx.save();
      ctx.strokeStyle = '#ff3e6c';
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(MINI / 2, MINI / 2);
      for (const p of line) {
        const [x, y] = MapRenderer.project(p.x, p.z, MINI, MINI, px, pz, scale, rot);
        ctx.lineTo(Math.round(x) + 0.5, Math.round(y) + 0.5);
        if (Math.abs(x - MINI / 2) > MINI && Math.abs(y - MINI / 2) > MINI) break;
      }
      ctx.stroke();
      ctx.restore();
    }
    const wp = s.data.waypoint;
    if (wp) {
      const [x, y] = edge(...MapRenderer.project(wp.x, wp.z, MINI, MINI, px, pz, scale, rot));
      drawBlip(ctx, 'waypoint', x, y);
    }
    drawBlip(ctx, 'player', MINI / 2, MINI / 2, Math.PI - (sb.facing - rot));
    // North marker travels around the frame.
    const nx = Math.sin(rot);
    const ny = -Math.cos(rot);
    const k = 0.5 / Math.max(Math.abs(nx), Math.abs(ny));
    this.north.style.left = `${50 + nx * k * 92}%`;
    this.north.style.top = `${50 + ny * k * 92}%`;
  }
}

import { h } from '../core/dom';
import { Screen } from '../core/Screen';
import { button, hintBar } from '../components';
import { logo } from '../components/logo';
import { icon } from '../components/icons';
import { SettingsScreen } from './SettingsScreen';
import { SavesScreen } from './SavesScreen';
import { CreditsScreen } from './CreditsScreen';
import { ConfirmScreen } from './ConfirmScreen';
import { VERSION, BUILD } from '@/version';
import { DISTRICTS } from '@/world/CityData';
import { WEATHER_LABELS } from '@/render/Environment';
import { formatDuration, formatTime } from '@/core/math';
import type { Shot, Mood } from '@/render/CinematicDirector';

const HEADLINES = [
  'Harbor warehouse fire ruled "accidental" — third this month',
  'Halloran Tower breaks ground in Downtown; protesters cite evictions',
  'Neon Mile club owner denies ties to Ortega crew',
  'Marrow Keys bridge toll rises again; commuters furious',
  'Heatwave grips The Flats — city opens cooling centres',
  'Solmera PD promises "zero tolerance" ahead of election',
  'Mystery buyer snaps up Ironside dry dock for cash',
  'Palmcrest HOA bans flamingos. Residents vow to fight',
  'Kaiju Cola announces new flavour: "Stomp Lime"',
  'Ferris wheel on Solmera Pier reopens after "electrical fault"',
];

function timeAgo(ts: number): string {
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

/**
 * Main menu over the live cinematic city. The camera director cycles shots,
 * hours and weather behind the menu; a "LIVE" caption reports where we are.
 */
export class MainMenuScreen extends Screen {
  private caption = h('div.live__place');
  private captionSub = h('div.live__meta');
  private live!: HTMLElement;
  private clockEl = h('span.live__clock');
  private menu!: HTMLElement;

  constructor() {
    super('screen--menu');
  }

  protected build(): void {
    const app = this.app;
    const latest = app.saves.latest();
    const items: HTMLElement[] = [];
    items.push(
      button({
        label: 'Continue',
        sub: latest ? `${latest.characterName} · ${latest.location} · ${timeAgo(latest.savedAt)}` : 'No saved games yet',
        icon: 'play',
        variant: 'menu',
        disabled: !latest,
        autofocus: !!latest,
        onClick: () => app.continueGame(),
      }),
      button({ label: 'New Game', sub: 'Create your character', icon: 'star', variant: 'menu', autofocus: !latest, onClick: () => this.newGame() }),
      button({ label: 'Saved Games', sub: `${app.saves.list().filter(Boolean).length} / 6 slots used`, icon: 'load', variant: 'menu', disabled: !app.saves.hasAny, onClick: () => this.manager.push(new SavesScreen('load')) }),
      button({ label: 'Settings', sub: 'Graphics · Controls · Audio · Accessibility', icon: 'gear', variant: 'menu', onClick: () => this.manager.push(new SettingsScreen(), 'slide') }),
      button({ label: 'Credits', sub: 'The people and tools behind the bay', icon: 'credits', variant: 'menu', onClick: () => this.manager.push(new CreditsScreen()) }),
    );
    this.menu = h('nav.menu.stagger', { attrs: { 'aria-label': 'Main menu' } }, ...items);

    const ticker = h('div.ticker__track');
    const line = HEADLINES.map((t) => `${t}`).join('   ◆   ');
    ticker.append(h('span', { text: line + '   ◆   ' }), h('span', { text: line + '   ◆   ', attrs: { 'aria-hidden': 'true' } }));

    this.live = h(
      'div.live',
      null,
      h('div.live__top', null, h('span.live__rec', null, h('i'), 'LIVE'), h('span.live__cam', { text: 'CAM 01' }), this.clockEl),
      this.caption,
      this.captionSub,
    );

    this.root.append(
      h('div.scrim-left'),
      h('div.menu-vignette'),
      h('div.menu__left', null, logo('m'), this.menu),
      this.live,
      h(
        'div.menu__latest',
        { class: { 'is-hidden': !latest } },
        latest ? h('div.menu__latest-card', null, latest.thumbnail ? h('img', { attrs: { src: latest.thumbnail, alt: '' } }) : null, h('div', null, h('div.eyebrow', { text: 'Last played' }), h('div.menu__latest-name', { text: latest.characterName }), h('div.menu__latest-meta', { text: `${latest.mission} · ${formatDuration(latest.playTime)}` }))) : null,
      ),
      h(
        'div.footer-bar.menu__footer',
        null,
        h('div.ticker', null, h('span.ticker__label', null, icon('info'), 'Solmera Sentinel'), h('div.ticker__window', null, ticker)),
        h('div.menu__bottom', null, h('span.menu__version', { text: `v${VERSION} · ${BUILD}` }), hintBar([
          ['uiConfirm', 'Select'],
          ['uiUp', 'Navigate'],
        ])),
      ),
    );

    app.director.onShot = (shot, mood) => this.onShot(shot, mood);
    if (app.director.current) this.onShot(app.director.current, null);
  }

  private newGame(): void {
    const app = this.app;
    if (app.saves.hasAny) {
      this.manager.push(
        new ConfirmScreen({
          title: 'Start a new story?',
          body: 'Your saved games are safe — a new game only uses a save slot when you save it.',
          confirm: 'New Game',
          icon: 'star',
          onConfirm: () => app.openCreator(),
        }),
      );
    } else app.openCreator();
  }

  private onShot(shot: Shot, _mood: Mood | null): void {
    const d = DISTRICTS[shot.district];
    this.caption.textContent = shot.caption || d.name;
    this.caption.style.setProperty('--district', d.color);
    this.captionSub.textContent = d.tagline;
    this.live.classList.remove('is-cut');
    void this.live.offsetWidth;
    this.live.classList.add('is-cut');
  }

  override update(): void {
    const env = this.app.env;
    if (!env) return;
    this.clockEl.textContent = `${formatTime(Math.floor(env.hour * 60), !this.app.settings.gameplay.clock24h)} · ${WEATHER_LABELS[env.weather]}`;
  }

  override onEnter(): void {
    super.onEnter();
    this.focus.focusFirst();
  }

  override onUncover(): void {
    this.app.mode = 'menu';
    this.refresh();
  }

  /** Rebuilds the menu (save slots or Continue may have changed). */
  refresh(): void {
    const focusedLabel = this.focus.current?.querySelector('.btn__label')?.textContent;
    this.root.replaceChildren();
    this.build();
    const again = [...this.root.querySelectorAll<HTMLElement>('.btn')].find((b) => b.querySelector('.btn__label')?.textContent === focusedLabel && !b.hasAttribute('disabled'));
    if (again) this.focus.focus(again, false);
    else this.focus.focusFirst();
    this.menu.classList.remove('stagger');
  }

  override onExit(): void {
    if (this.app.director.onShot) this.app.director.onShot = undefined;
  }

  override onBack(): void {}
}

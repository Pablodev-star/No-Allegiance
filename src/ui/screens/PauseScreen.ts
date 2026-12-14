import { chapterName } from '@/data/missions';
import { dailyIncome } from '@/data/businesses';
import { rankOf } from '@/world/missions/MissionRunner';
import { h } from '../core/dom';
import { Screen } from '../core/Screen';
import { button, hintBar, meter } from '../components';
import { icon } from '../components/icons';
import { HubScreen } from './HubScreen';
import { SavesScreen } from './SavesScreen';
import { SettingsScreen } from './SettingsScreen';
import { ConfirmScreen } from './ConfirmScreen';
import { drawPortrait } from '@/render/CharacterModel';
import { ORIGINS } from '@/data/appearance';
import { formatDuration, formatMoney, formatTime } from '@/core/math';
import { WEATHER_LABELS } from '@/render/Environment';
import type { InputPress } from '@/core/Input';

/** Pause menu with a character status card. The world keeps rendering, desaturated. */
export class PauseScreen extends Screen {
  constructor() {
    super('screen--pause');
    this.transition = 'slide';
  }

  protected build(): void {
    const app = this.app;
    const s = app.session!;
    const d = s.data;
    const a = d.appearance;
    const sb = app.sandbox;
    const pos = sb ? sb.position : { x: d.position.x, z: d.position.z };
    const district = app.cityQuery.district(pos.x, pos.z);
    const origin = ORIGINS.find((o) => o.id === a.origin)!;
    const portrait = drawPortrait(a, 48, '#2c2752');
    portrait.className = 'status__portrait';
    const m = s.mission;
    const o = s.objective;

    const menu = h(
      'nav.menu.pause__menu.stagger',
      null,
      button({ label: 'Resume', icon: 'play', variant: 'menu', autofocus: true, onClick: () => this.resume() }),
      button({ label: 'Map', icon: 'map', variant: 'menu', onClick: () => this.manager.replace(new HubScreen(0), 'fade') }),
      button({ label: 'Inventory', icon: 'bag', variant: 'menu', onClick: () => this.manager.replace(new HubScreen(1), 'fade') }),
      button({ label: 'Journal', icon: 'journal', variant: 'menu', onClick: () => this.manager.replace(new HubScreen(2), 'fade') }),
      button({ label: 'Save Game', icon: 'save', variant: 'menu', onClick: () => this.manager.push(new SavesScreen('save')) }),
      button({ label: 'Settings', icon: 'gear', variant: 'menu', onClick: () => this.manager.push(new SettingsScreen(), 'slide') }),
      button({
        label: 'Quit to Main Menu',
        icon: 'exit',
        variant: 'menu',
        onClick: () =>
          this.manager.push(
            new ConfirmScreen({
              title: 'Quit to main menu?',
              body: app.settings.gameplay.autosave ? 'Your progress will be autosaved before you leave.' : 'Unsaved progress will be lost. Autosave is off.',
              confirm: 'Quit',
              danger: !app.settings.gameplay.autosave,
              icon: 'exit',
              onConfirm: () => {
                if (app.settings.gameplay.autosave) app.saveGame('auto', false);
                app.quitToMenu();
              },
            }),
          ),
      }),
    );

    const status = h(
      'div.panel.status',
      null,
      h('div.status__head', null, portrait, h('div', null, h('div.status__name', { text: `${a.firstName} ${a.lastName}` }), a.nickname ? h('div.status__nick', { text: `“${a.nickname}”` }) : null, h('div.status__origin', null, icon('star'), `${origin.title} · ${origin.perk}`))),
      h(
        'div.status__grid',
        null,
        h('div.stat', null, h('span.stat__k', { text: 'Cash' }), h('span.stat__v.money', { text: formatMoney(d.money) })),
        h('div.stat', null, h('span.stat__k', { text: 'Rank' }), h('span.stat__v', { text: `${rankOf(d.respect ?? 0).name} · ${d.respect ?? 0}` })),
        h('div.stat', null, h('span.stat__k', { text: 'Income' }), h('span.stat__v.money', { text: `${formatMoney(dailyIncome(d.businesses))}/day` })),
        h('div.stat', null, h('span.stat__k', { text: 'Played' }), h('span.stat__v', { text: formatDuration(d.playTime) })),
        h('div.stat', null, h('span.stat__k', { text: 'Location' }), h('span.stat__v', { style: { color: district.color }, text: district.name })),
        h('div.stat', null, h('span.stat__k', { text: 'Time' }), h('span.stat__v', { text: `${formatTime(d.clock, !app.settings.gameplay.clock24h)} · ${WEATHER_LABELS[app.env.weather]}` })),
      ),
      h('div.status__vital', null, icon('heart'), meter('meter--health', d.health / 100, 10)),
      h('div.status__vital', null, icon('shield'), meter('meter--armor', d.armor / 100, 10)),
      h(
        'div.status__mission',
        null,
        h('div.eyebrow', { text: m ? `${m.type === 'main' ? chapterName(m.chapter) : 'Side job'} · Current mission` : 'Free roam' }),
        h('div.status__mission-title', { text: m ? m.title : s.missionTitle }),
        o ? h('div.status__objective', null, icon('target'), h('span', { text: o.text })) : null,
      ),
    );

    this.root.append(
      h('div.scrim-full.pause__scrim'),
      h('div.pause__left', null, h('div.pause__title', null, h('span.pause__stamp', { text: 'Paused' }), h('span.pause__district', { style: { color: district.color }, text: district.name })), menu),
      h('div.pause__right', null, status),
      h('div.footer-bar', null, h('span.eyebrow', { text: `Day ${Math.floor(d.clock / 1440) + 1}` }), hintBar([
        ['uiConfirm', 'Select'],
        ['uiBack', 'Resume', () => this.resume()],
      ])),
    );
  }

  private resume(): void {
    this.app.audio.play('back');
    this.manager.pop();
  }

  override handle(p: InputPress): boolean {
    if (!p.repeat && p.game.includes('pause') && p.ui !== 'uiBack') {
      this.resume();
      return true;
    }
    return super.handle(p);
  }
}

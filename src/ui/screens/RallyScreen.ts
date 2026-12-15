import { h } from '../core/dom';
import { Screen } from '../core/Screen';
import { focusable } from '../core/Focus';
import { button, hintBar } from '../components';
import { icon } from '../components/icons';
import { formatMoney } from '@/core/math';
import { lapTime } from '@/world/rally/track';
import type { RallyLevel, RallyMode, RallyResult } from '@/world/rally/RallyRace';
import type { RallyRecords } from '@/world/GameSession';

export interface RallyMenuOpts {
  car: string | null;
  /** Why a race can't start right now (no car, wanted…). */
  blocked: string | null;
  records: RallyRecords;
  money: number;
  fee: (mode: RallyMode, level: RallyLevel) => number;
  prize: (level: RallyLevel, rivals: number) => number;
  start: (o: { mode: RallyMode; laps: number; rivals: number; level: Exclude<RallyLevel, 'story'> }) => void;
}

export interface RallyResultOpts {
  result: RallyResult;
  /** "New lap record", "New 3-lap record". */
  records: string[];
  prize: number;
  title?: string;
  onClose: () => void;
}

let lastPick = { mode: 'race' as RallyMode, laps: 3, rivals: 3, level: 'club' as Exclude<RallyLevel, 'story'> };

/**
 * The race desk: pick time trial or a race against the field, laps,
 * rivals and class, see your records. Also shows the results card after a
 * race (`results`).
 */
export class RallyScreen extends Screen {
  constructor(private o: { menu?: RallyMenuOpts; results?: RallyResultOpts }) {
    super('screen--rally');
    this.transition = 'zoom';
  }

  protected build(): void {
    this.root.append(h('div.scrim-full'), this.o.results ? this.resultsCard(this.o.results) : this.menuCard(this.o.menu!));
  }

  private head(sub: string): HTMLElement {
    return h('header.rally__head', null, h('div.rally__flag'), h('div', null, h('h2.rally__title', { text: 'Gravel Point Rally Park' }), h('div.rally__sub', { text: sub })));
  }

  private menuCard(m: RallyMenuOpts): HTMLElement {
    const pick = { ...lastPick };
    const opts = h('div.rally__opts');
    const info = h('div.rally__info');
    const go = button({ label: 'Start', variant: 'primary', autofocus: true, onClick: () => this.start(m, pick) });
    const render = (): void => {
      const row = (label: string, value: string, next: () => void, prev: () => void, hidden = false): HTMLElement => {
        const el = h('div.rally__opt', { class: { 'is-hidden': hidden } }, h('span.rally__opt-label', { text: label }), h('button.rally__arrow', { attrs: { type: 'button', 'aria-label': `Previous ${label}` }, text: '◂' }), h('span.rally__opt-value', { text: value }), h('button.rally__arrow', { attrs: { type: 'button', 'aria-label': `Next ${label}` }, text: '▸' }));
        const [a, b] = el.querySelectorAll('button');
        a.addEventListener('click', (e) => {
          e.stopPropagation();
          prev();
          this.app.audio.play('select');
          render();
        });
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          next();
          this.app.audio.play('select');
          render();
        });
        focusable(el, {
          activate: () => {
            next();
            this.app.audio.play('select');
            render();
          },
        });
        el.addEventListener('keydown', (e) => {
          if (e.key === 'ArrowLeft') {
            prev();
            render();
          } else if (e.key === 'ArrowRight') {
            next();
            render();
          }
        });
        return el;
      };
      const cyc = <T,>(list: T[], v: T, d: number): T => list[(list.indexOf(v) + d + list.length) % list.length];
      const focusedIdx = [...opts.children].indexOf(document.activeElement as HTMLElement);
      opts.replaceChildren(
        row('Event', pick.mode === 'race' ? 'Race the field' : 'Time trial', () => (pick.mode = pick.mode === 'race' ? 'solo' : 'race'), () => (pick.mode = pick.mode === 'race' ? 'solo' : 'race')),
        row('Laps', String(pick.laps), () => (pick.laps = (pick.laps % 5) + 1), () => (pick.laps = ((pick.laps + 3) % 5) + 1)),
        row('Rivals', String(pick.rivals), () => (pick.rivals = (pick.rivals % 5) + 1), () => (pick.rivals = ((pick.rivals + 3) % 5) + 1), pick.mode !== 'race'),
        row('Class', pick.level === 'pro' ? 'Pro (fast field)' : 'Club', () => (pick.level = cyc(['club', 'pro'], pick.level, 1)), () => (pick.level = cyc(['club', 'pro'], pick.level, -1)), pick.mode !== 'race'),
      );
      if (focusedIdx >= 0) {
        const el = opts.children[focusedIdx] as HTMLElement | undefined;
        if (el) this.focus.focus(el, false);
      }
      const fee = m.fee(pick.mode, pick.level);
      const prize = pick.mode === 'race' ? m.prize(pick.level, pick.rivals) : 0;
      info.replaceChildren(
        h('div', null, h('small', { text: 'Entry' }), h('b', { text: fee ? formatMoney(fee) : 'Free' })),
        h('div', null, h('small', { text: pick.mode === 'race' ? 'Win' : 'Prize' }), h('b', { text: prize ? formatMoney(prize) : 'Bragging rights' })),
        h('div', null, h('small', { text: 'Your car' }), h('b', { text: m.car ?? 'None' })),
      );
      const blocked = m.blocked ?? (m.money < fee ? 'Not enough cash for the entry fee.' : null);
      go.toggleAttribute('disabled', !!blocked);
      note.textContent = blocked ?? (pick.mode === 'race' ? 'You start at the back. Beat the field over the distance.' : 'Just you and the clock. Set a lap record.');
    };
    const note = h('p.rally__note');
    const r = m.records;
    const races = Object.entries(r.bestRace).sort((a, b) => Number(a[0]) - Number(b[0]));
    const recs = h(
      'div.rally__records',
      null,
      h('div.rally__rec-title', null, icon('star'), h('span', { text: 'Records' })),
      h('div.rally__rec', null, h('span', { text: 'Best lap' }), h('b', { text: lapTime(r.bestLap ?? NaN) }), h('small', { text: r.bestLapCar })),
      ...races.map(([n, t]) => h('div.rally__rec', null, h('span', { text: `${n}-lap race` }), h('b', { text: lapTime(t) }), h('small', { text: '' }))),
      h('div.rally__rec', null, h('span', { text: 'Wins' }), h('b', { text: `${r.wins} / ${r.races}` }), h('small', { text: 'races' })),
    );
    render();
    return h(
      'div.panel.rally',
      null,
      this.head('Race desk'),
      h('div.rally__body', null, h('div.rally__left', null, opts, info, note), recs),
      h('div.rally__actions', null, button({ label: 'Close', variant: 'ghost', onClick: () => this.onBack() }), go),
      hintBar([
        ['uiConfirm', 'Change / start'],
        ['uiBack', 'Close', () => this.onBack()],
      ]),
    );
  }

  private start(m: RallyMenuOpts, pick: typeof lastPick): void {
    const fee = m.fee(pick.mode, pick.level);
    if (m.blocked || m.money < fee) {
      this.app.audio.play('error');
      return;
    }
    lastPick = { ...pick };
    this.app.audio.play('success');
    this.manager.pop();
    m.start({ ...pick });
  }

  private resultsCard(o: RallyResultOpts): HTMLElement {
    const r = o.result;
    const place = r.rows.length > 1 ? `${r.place}${['st', 'nd', 'rd'][r.place - 1] ?? 'th'} of ${r.rows.length}` : 'Time trial';
    const table = h(
      'ol.rally__results',
      null,
      ...r.rows.map((row, i) => h('li', { class: { 'is-you': row.you } }, h('span.rally__pos', { text: String(i + 1) }), h('span.rally__name', null, h('b', { text: row.name }), h('small', { text: row.car })), h('span.rally__t', { text: lapTime(row.time ?? NaN) }))),
    );
    return h(
      'div.panel.rally.rally--results',
      null,
      this.head(o.title ?? 'Results'),
      h('div.rally__place', { class: { 'is-win': r.place === 1 && r.rows.length > 1 } }, h('b', { text: place }), h('small', { text: `Total ${lapTime(r.total)} · best lap ${lapTime(r.bestLap ?? NaN)}` })),
      table,
      o.records.length ? h('div.rally__new', null, ...o.records.map((t) => h('span', null, icon('star'), t))) : null,
      o.prize ? h('div.rally__prize', { text: `Prize money +${formatMoney(o.prize)}` }) : null,
      h('div.rally__actions', null, button({ label: 'Continue', variant: 'primary', autofocus: true, onClick: () => this.onBack() })),
      hintBar([['uiConfirm', 'Continue']]),
    );
  }

  override onBack(): void {
    this.app.audio.play('back');
    this.manager.pop();
    this.o.results?.onClose();
  }
}

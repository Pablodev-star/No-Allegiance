import { h } from '../core/dom';
import { lapTime } from '@/world/rally/track';
import type { RallyRace } from '@/world/rally/RallyRace';

/**
 * Race overlay: position and lap up top, the running lap clock, last/best
 * lap, the live delta to your record at each sector gate, a small
 * leaderboard and the start lights.
 */
export class RallyHud {
  readonly root = h('div.rally-hud');
  private pos = h('div.rally-hud__big');
  private lap = h('div.rally-hud__big');
  private time = h('div.rally-hud__time');
  private last = h('span');
  private best = h('span');
  private delta = h('div.rally-hud__delta');
  private board = h('ol.rally-hud__board');
  private lights = h('div.rally-hud__lights', null, ...Array.from({ length: 5 }, () => h('i')));
  private warn = h('div.rally-hud__warn');
  private keys = new Map<HTMLElement, string>();
  private deltaT = 0;

  constructor(parent: HTMLElement) {
    this.root.append(
      h(
        'div.rally-hud__panel',
        null,
        h('div.rally-hud__cells', null, h('div.rally-hud__cell', null, h('small', { text: 'POS' }), this.pos), h('div.rally-hud__cell', null, h('small', { text: 'LAP' }), this.lap)),
        this.time,
        h('div.rally-hud__rows', null, h('div', null, h('small', { text: 'LAST' }), this.last), h('div', null, h('small', { text: 'BEST' }), this.best)),
        this.delta,
      ),
      this.board,
      this.lights,
      this.warn,
    );
    this.root.hidden = true;
    parent.append(this.root);
  }

  private set(el: HTMLElement, text: string): void {
    if (this.keys.get(el) === text) return;
    this.keys.set(el, text);
    el.textContent = text;
  }

  show(on: boolean): void {
    this.root.hidden = !on;
  }

  /** Flash the delta at a sector gate. */
  flash(): void {
    this.deltaT = 3;
  }

  update(r: RallyRace, dt: number, record: number | null): void {
    const solo = r.rivals.length === 0;
    this.set(this.pos, solo ? '—' : `${r.position()}/${r.rivals.length + 1}`);
    this.set(this.lap, `${Math.min(r.laps, r.lap + 1)}/${r.laps}`);
    this.set(this.time, lapTime(r.phase === 'count' ? 0 : r.lapTime));
    this.set(this.last, lapTime(r.lastLap ?? NaN));
    this.set(this.best, lapTime(r.bestLap ?? record ?? NaN));
    this.deltaT = Math.max(0, this.deltaT - dt);
    const d = r.delta;
    this.delta.hidden = d === null || this.deltaT <= 0;
    if (d !== null) {
      this.set(this.delta, `${d <= 0 ? '−' : '+'}${Math.abs(d).toFixed(2)}`);
      this.delta.classList.toggle('is-up', d <= 0);
    }
    // Lights: one more red each second, then all green and gone.
    const lit = r.phase === 'count' ? Math.max(0, Math.min(5, Math.floor(5 - r.count + 0.6))) : 5;
    this.lights.hidden = r.phase !== 'count' && r.clock > 1.2;
    [...this.lights.children].forEach((el, i) => {
      el.className = r.phase === 'count' ? (i < lit ? 'is-red' : '') : 'is-green';
    });
    // Leaderboard.
    if (!solo) {
      const rows = [r.me, ...r.rivals].map((x) => ({ name: x.name, you: x === r.me, prog: x.finished !== null ? 1e9 - x.finished : x.prog })).sort((a, b) => b.prog - a.prog);
      const key = rows.map((x) => x.name).join('|');
      if (this.keys.get(this.board) !== key) {
        this.keys.set(this.board, key);
        this.board.replaceChildren(...rows.map((x) => h('li', { class: { 'is-you': x.you }, text: x.name })));
      }
    }
    this.board.hidden = solo;
    const warn = r.wrongWay > 0.8 ? 'WRONG WAY' : r.offTrack > 2 ? 'Off the stage · R to reset' : '';
    this.set(this.warn, warn);
    this.warn.hidden = !warn;
  }

  dispose(): void {
    this.root.remove();
  }
}

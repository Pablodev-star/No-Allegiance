import { h } from '../core/dom';

export interface BoardRow {
  cells: string[];
  /** Colour of the status cell. */
  tone?: 'ok' | 'bad' | 'done' | 'plain';
}

/**
 * The departures board up close: when you stand in front of a screen in the
 * terminal its contents are shown here, large and readable.
 */
export class FlightBoard {
  private el: HTMLElement;
  private title: HTMLElement;
  private body: HTMLElement;
  private shown = false;
  private last = '';

  constructor(parent: HTMLElement) {
    this.title = h('div.fids__title');
    this.body = h('div.fids__body');
    this.el = h('div.fids', null, this.title, this.body);
    parent.append(this.el);
  }

  show(title: string, head: string[], rows: BoardRow[]): void {
    const key = title + JSON.stringify(rows);
    if (key !== this.last) {
      this.last = key;
      this.title.textContent = title;
      this.body.replaceChildren(
        h('div.fids__row.is-head', null, ...head.map((c) => h('span', { text: c }))),
        ...rows.map((r) => h(`div.fids__row.is-${r.tone ?? 'plain'}`, null, ...r.cells.map((c) => h('span', { text: c })))),
      );
    }
    if (!this.shown) {
      this.shown = true;
      this.el.classList.add('is-on');
    }
  }

  hide(): void {
    if (!this.shown) return;
    this.shown = false;
    this.el.classList.remove('is-on');
  }

  destroy(): void {
    this.el.remove();
  }
}

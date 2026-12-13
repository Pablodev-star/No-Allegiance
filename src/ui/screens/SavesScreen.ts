import { h } from '../core/dom';
import { Screen } from '../core/Screen';
import { focusable } from '../core/Focus';
import { hintBar } from '../components';
import { icon } from '../components/icons';
import { ConfirmScreen } from './ConfirmScreen';
import { SLOTS, slotLabel, type SaveMeta, type SlotId } from '@/world/SaveSystem';
import { formatDuration, formatMoney, formatTime } from '@/core/math';
import type { InputPress } from '@/core/Input';

/** Load / save slot browser with thumbnails, overwrite and delete confirmation. */
export class SavesScreen extends Screen {
  private grid = h('div.saves__grid');

  constructor(private mode: 'load' | 'save') {
    super('screen--saves');
    this.transition = 'zoom';
  }

  protected build(): void {
    this.root.append(
      h('div.scrim-full'),
      h(
        'div.saves.panel',
        null,
        h('div.saves__head', null, h('div.eyebrow', { text: this.mode === 'load' ? 'Continue a story' : 'Keep your progress' }), h('h2.saves__title', null, icon(this.mode === 'load' ? 'load' : 'save'), this.mode === 'load' ? 'Saved Games' : 'Save Game')),
        this.grid,
        hintBar([
          ['uiConfirm', this.mode === 'load' ? 'Load' : 'Save'],
          ['uiAlt', 'Delete', () => this.deleteFocused()],
          ['uiBack', 'Back', () => this.onBack()],
        ]),
      ),
    );
    this.render();
  }

  private render(focusSlot?: SlotId): void {
    const app = this.app;
    const metas = app.saves.list();
    const latest = app.saves.latest();
    this.grid.replaceChildren(
      ...SLOTS.map((slot, i) => {
        const m = metas[i];
        const locked = this.mode === 'save' && slot === 'auto';
        return this.card(slot, m, locked, latest?.slot === slot);
      }),
    );
    this.grid.classList.remove('stagger');
    void this.grid.offsetWidth;
    this.grid.classList.add('stagger');
    const target = focusSlot ? this.grid.querySelector<HTMLElement>(`[data-slot="${focusSlot}"]`) : null;
    if (target) this.focus.focus(target);
    else this.focus.focusFirst();
  }

  private card(slot: SlotId, m: SaveMeta | null, locked: boolean, isLatest: boolean): HTMLElement {
    const thumb = h('div.slot__thumb', null, m?.thumbnail ? h('img', { attrs: { src: m.thumbnail, alt: '' } }) : h('span.slot__empty-icon', null, icon(slot === 'auto' ? 'undo' : 'save')));
    const el = h(
      'button.slot',
      {
        attrs: { type: 'button', 'data-autofocus': isLatest || (!m && this.mode === 'save' && slot === 'slot1') },
        class: { 'is-empty': !m, 'is-locked': locked, 'is-latest': isLatest },
        data: { slot },
      },
      thumb,
      h(
        'div.slot__info',
        null,
        h('div.slot__label', null, h('span', { text: slotLabel(slot) }), isLatest ? h('span.slot__tag', { text: 'Latest' }) : null),
        m
          ? [
              h('div.slot__name', { text: m.characterName }),
              h('div.slot__meta', null, icon('pin'), h('span', { text: m.location })),
              h('div.slot__meta', null, icon('mission'), h('span', { text: m.mission })),
              h('div.slot__row', null, h('span', { text: formatDuration(m.playTime) }), h('span.money', { text: formatMoney(m.money) }), h('span', { text: formatTime(m.clock) })),
              h('div.slot__date', { text: new Date(m.savedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) }),
            ]
          : h('div.slot__name.slot__name--empty', { text: locked ? 'Autosave only' : this.mode === 'save' ? 'Empty — save here' : 'Empty' }),
      ),
    );
    focusable(el);
    el.addEventListener('click', () => this.choose(slot, m, locked));
    return el;
  }

  private choose(slot: SlotId, m: SaveMeta | null, locked: boolean): void {
    const app = this.app;
    if (this.mode === 'load') {
      if (!m) return app.audio.play('error');
      app.audio.play('select');
      if (app.session) {
        this.manager.push(
          new ConfirmScreen({
            title: 'Load this save?',
            body: 'Any unsaved progress in your current game will be lost.',
            confirm: 'Load',
            danger: true,
            onConfirm: () => app.loadGame(slot),
          }),
        );
      } else app.loadGame(slot);
      return;
    }
    if (locked) {
      app.audio.play('error');
      app.notify.toast({ kind: 'info', title: 'Autosave slot', body: 'This slot is written automatically. Pick another slot.', silent: true });
      return;
    }
    const doSave = () => {
      const meta = app.saveGame(slot, true);
      if (meta) this.render(slot);
    };
    if (m)
      this.manager.push(
        new ConfirmScreen({ title: `Overwrite ${slotLabel(slot)}?`, body: `${m.characterName} · ${m.location} · ${formatDuration(m.playTime)} will be replaced.`, confirm: 'Overwrite', danger: true, onConfirm: doSave }),
      );
    else doSave();
  }

  private deleteFocused(): void {
    const el = this.focus.current;
    const slot = el?.dataset.slot as SlotId | undefined;
    if (!slot) return;
    const m = this.app.saves.meta(slot);
    if (!m) return this.app.audio.play('error');
    this.manager.push(
      new ConfirmScreen({
        title: `Delete ${slotLabel(slot)}?`,
        body: `${m.characterName} · ${m.location}. This cannot be undone.`,
        confirm: 'Delete',
        danger: true,
        icon: 'cross',
        onConfirm: () => {
          this.app.saves.delete(slot);
          this.app.audio.play('back');
          this.render(slot);
          if (this.mode === 'load' && !this.app.saves.hasAny) this.onBack();
        },
      }),
    );
  }

  override handle(p: InputPress): boolean {
    if (p.ui === 'uiAlt' && !p.repeat) {
      this.deleteFocused();
      return true;
    }
    return super.handle(p);
  }

}

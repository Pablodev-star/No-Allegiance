import { h } from '../core/dom';
import { Screen } from '../core/Screen';
import { button, hintBar } from '../components';
import { icon } from '../components/icons';

export interface ConfirmOpts {
  title: string;
  body: string;
  confirm?: string;
  cancel?: string;
  danger?: boolean;
  icon?: string;
  onConfirm: () => void;
  onCancel?: () => void;
}

/** Modal yes/no dialog. Cancel is focused by default for destructive actions. */
export class ConfirmScreen extends Screen {
  constructor(private o: ConfirmOpts) {
    super('screen--confirm');
    this.transition = 'zoom';
  }

  protected build(): void {
    const close = (ok: boolean) => {
      this.manager.pop();
      if (ok) this.o.onConfirm();
      else this.o.onCancel?.();
    };
    this.root.append(
      h('div.scrim-full'),
      h(
        'div.panel.confirm',
        { class: { 'confirm--danger': !!this.o.danger } },
        h('div.confirm__icon', null, icon(this.o.icon ?? (this.o.danger ? 'warn' : 'info'))),
        h('h2.confirm__title', { text: this.o.title }),
        h('p.confirm__body', { text: this.o.body }),
        h(
          'div.confirm__actions',
          null,
          button({ label: this.o.cancel ?? 'Cancel', variant: 'ghost', autofocus: !!this.o.danger, onClick: () => close(false) }),
          button({ label: this.o.confirm ?? 'Confirm', variant: this.o.danger ? 'danger' : 'primary', autofocus: !this.o.danger, onClick: () => close(true) }),
        ),
        hintBar([
          ['uiConfirm', 'Select'],
          ['uiBack', 'Cancel'],
        ]),
      ),
    );
  }

  override onBack(): void {
    this.app.audio.play('back');
    this.manager.pop();
    this.o.onCancel?.();
  }
}
